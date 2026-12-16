-- Apply after 20261217000400. Empty catalog denies all until explicitly configured.
alter table public.rr_billing_accounts alter column stripe_customer_id drop not null,
 add column sync_version bigint not null default 0,
 add column attempt_at timestamptz;
create table public.rr_catalog(
 singleton boolean primary key default true check(singleton),
 price_id text not null, product_id text not null, live boolean not null,
 amount int not null check(amount=4980), currency text not null check(currency='jpy'),
 cadence text not null check(cadence='month'), tax_behavior text not null check(tax_behavior='inclusive'));
create table public.rr_subscriptions(
 facility_id uuid primary key references public.rr_billing_accounts on delete cascade,
 stripe_subscription_id text unique not null, stripe_customer_id text not null,
 stripe_price_id text not null, product_id text not null, live boolean not null,
 verified boolean not null, status text not null, current_period_end timestamptz not null,
 cancel_at_period_end boolean not null, last_synced_at timestamptz not null default now(),
 stripe_created bigint not null);
create table public.rr_webhook_events(
 stripe_event_id text primary key, event_type text not null, processing_status text not null,
 processed_at timestamptz, error_message text,
 facility_id uuid not null references public.rr_billing_accounts on delete cascade,
 version bigint not null, started_at timestamptz not null default now());
alter table public.rr_catalog enable row level security;
alter table public.rr_subscriptions enable row level security;
alter table public.rr_webhook_events enable row level security;
revoke all on public.rr_catalog,public.rr_subscriptions,public.rr_webhook_events from public,anon,authenticated;
grant select on public.rr_catalog,public.rr_subscriptions,public.rr_webhook_events to service_role;
grant update(stripe_customer_id) on public.rr_billing_accounts to service_role;

create function public.rr_has_entitlement(f uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.rr_member(f) and exists(
 select from public.rr_billing_accounts a join public.rr_subscriptions s using(facility_id,stripe_customer_id)
 join public.rr_catalog c on (c.price_id,c.product_id,c.live)=(s.stripe_price_id,s.product_id,s.live)
 where a.facility_id=f and s.verified and s.status='active' and s.current_period_end>now()) $$;
revoke all on function public.rr_has_entitlement(uuid) from public,anon;
grant execute on function public.rr_has_entitlement(uuid) to authenticated;
do $$ declare t text; begin
 foreach t in array array['rr_facilities','rr_members','rr_rooms','rr_lost','rr_defects'] loop
 execute format('create policy paid on public.%I as restrictive for all to authenticated using(public.rr_has_entitlement(facility_id)) with check(public.rr_has_entitlement(facility_id))',t);
 end loop;
end $$;
create or replace function public.rr_photo_allowed(path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.rr_rooms r where split_part(path,'/',1)=r.facility_id::text
 and split_part(path,'/',2)=r.room_id::text and public.rr_has_entitlement(r.facility_id)
 and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f-]{36}\.(jpg|png|webp)$') $$;
revoke all on function public.rr_photo_allowed(text) from public,anon;

-- Only disclose caller's own billing context. No customer IDs or business data.
create function public.rr_context() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); result jsonb;
begin
 if not exists(select from auth.sessions where user_id=u and id=(auth.jwt()->>'session_id')::uuid and (not_after is null or not_after>now())) then raise insufficient_privilege; end if;
 select jsonb_build_object('user_id',u,'facility_id',m.facility_id,'manager',coalesce(a.manager_id=u,false),
 'customer_ready',a.stripe_customer_id is not null,'paid',public.rr_has_entitlement(m.facility_id),
 'status',s.status,'ends',s.current_period_end,'cancel',s.cancel_at_period_end)
 into result from public.rr_members m left join public.rr_billing_accounts a using(facility_id)
 left join public.rr_subscriptions s using(facility_id)
 where m.user_id=u and public.rr_member(m.facility_id) order by m.facility_id limit 1;
 return coalesce(result,jsonb_build_object('user_id',u,'paid',false));
end $$;
revoke all on function public.rr_context() from public,anon;
grant execute on function public.rr_context() to authenticated;

create function public.rr_register(p_user uuid,p_name text) returns uuid language plpgsql security definer set search_path='' as $$
declare f uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 if not exists(select from auth.users where id=p_user and email_confirmed_at is not null) then raise insufficient_privilege; end if;
 select facility_id into f from public.rr_members where user_id=p_user limit 1;
 if f is not null then
   if not exists(select from public.rr_billing_accounts where facility_id=f and manager_id=p_user) then raise insufficient_privilege; end if;
   return f;
 end if;
 if length(trim(p_name)) not between 1 and 100 then raise exception 'facility name'; end if;
 insert into public.rr_facilities(name) values(trim(p_name)) returning facility_id into f;
 insert into public.rr_members values(f,p_user);
 insert into public.rr_billing_accounts(facility_id,manager_id) values(f,p_user);
 return f;
end $$;

create function public.rr_attempt(f uuid) returns uuid language sql set search_path='' as $$
 update public.rr_billing_accounts set
 attempt_id=case when attempt_at is null or attempt_at<now()-interval '31 minutes' then gen_random_uuid() else attempt_id end,
 attempt_at=case when attempt_at is null or attempt_at<now()-interval '31 minutes' then now() else attempt_at end
 where facility_id=f returning attempt_id $$;

-- Fence concurrent deliveries before fetching Stripe. Stale workers return retryable failures.
create function public.rr_claim(f uuid,e text,t text) returns bigint language plpgsql set search_path='' as $$
declare v bigint; prior public.rr_webhook_events;
begin
 perform from public.rr_billing_accounts where facility_id=f for update;
 select * into prior from public.rr_webhook_events where stripe_event_id=e for update;
 if found then
  if prior.facility_id<>f or prior.event_type<>t then raise exception 'event mismatch'; end if;
  if prior.processing_status='done' then return 0; end if;
  if prior.processing_status='processing' and prior.started_at>now()-interval '60 seconds' then raise exception 'in flight'; end if;
 end if;
 update public.rr_billing_accounts set sync_version=sync_version+1 where facility_id=f returning sync_version into v;
 insert into public.rr_webhook_events(stripe_event_id,event_type,processing_status,facility_id,version) values(e,t,'processing',f,v)
 on conflict(stripe_event_id) do update set processing_status='processing',started_at=now(),version=v,error_message=null;
 return v;
end $$;

create function public.rr_finish(f uuid,e text,v bigint,d jsonb) returns boolean language plpgsql set search_path='' as $$
declare a public.rr_billing_accounts; prev public.rr_subscriptions;
begin
 select * into strict a from public.rr_billing_accounts where facility_id=f for update;
 if not exists(select from public.rr_webhook_events where stripe_event_id=e and facility_id=f and version=v and processing_status='processing') then return false; end if;
 if a.sync_version<>v or d is null then
  update public.rr_webhook_events set processing_status='failed',error_message=case when d is null then 'sync failed' else 'superseded' end where stripe_event_id=e;
  return false;
 end if;
 if a.stripe_customer_id is distinct from d->>'customer' then raise exception 'customer mismatch'; end if;
 select * into prev from public.rr_subscriptions where facility_id=f;
 if not found or prev.stripe_subscription_id=d->>'id' or prev.stripe_created<(d->>'created')::bigint
 or (prev.stripe_created=(d->>'created')::bigint and prev.status='canceled' and d->>'status'<>'canceled') then
  insert into public.rr_subscriptions values(f,d->>'id',d->>'customer',d->>'price',d->>'product',
   (d->>'live')::boolean,(d->>'verified')::boolean,d->>'status',to_timestamp((d->>'end')::bigint),
   (d->>'cancel')::boolean,now(),(d->>'created')::bigint)
  on conflict(facility_id) do update set stripe_subscription_id=excluded.stripe_subscription_id,
   stripe_customer_id=excluded.stripe_customer_id,stripe_price_id=excluded.stripe_price_id,
   product_id=excluded.product_id,live=excluded.live,verified=excluded.verified,status=excluded.status,
   current_period_end=excluded.current_period_end,cancel_at_period_end=excluded.cancel_at_period_end,
   last_synced_at=now(),stripe_created=excluded.stripe_created;
  if d->>'status' in ('canceled','incomplete_expired') and prev.status is distinct from d->>'status' then
    update public.rr_billing_accounts set attempt_at=null where facility_id=f;
  end if;
 end if;
 update public.rr_webhook_events set processing_status='done',processed_at=now() where stripe_event_id=e;
 return true;
end $$;
revoke all on function public.rr_register(uuid,text),public.rr_attempt(uuid),public.rr_claim(uuid,text,text),public.rr_finish(uuid,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.rr_register(uuid,text),public.rr_attempt(uuid),public.rr_claim(uuid,text,text),public.rr_finish(uuid,text,bigint,jsonb) to service_role;
