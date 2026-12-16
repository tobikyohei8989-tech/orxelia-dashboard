create table public.photoqa5_sites (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 owner_id uuid not null references auth.users(id),
 completed_objects uuid[] not null default '{}'
);
create table public.photoqa5_items (
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references public.photoqa5_sites(id),
 assignee_id uuid not null references auth.users(id),
 title text not null
);
alter table public.photoqa5_sites enable row level security;
alter table public.photoqa5_items enable row level security;
revoke all on public.photoqa5_sites,public.photoqa5_items from anon, authenticated;
grant select(id,name,owner_id) on public.photoqa5_sites to authenticated;
grant select on public.photoqa5_items to authenticated;
create function public.photoqa5_site_visible(p_site uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (
  exists(select 1 from public.photoqa5_sites s where s.id=p_site and s.owner_id=auth.uid())
  or exists(select 1 from public.photoqa5_items i where i.site_id=p_site and i.assignee_id=auth.uid())
 );
$$;
revoke all on function public.photoqa5_site_visible(uuid) from public,anon;
grant execute on function public.photoqa5_site_visible(uuid) to authenticated;
create policy photoqa5_site_read on public.photoqa5_sites for select to authenticated
 using (public.photoqa5_site_visible(id));
create policy photoqa5_item_read on public.photoqa5_items for select to authenticated
 using (assignee_id=auth.uid());

create function public.photoqa5_key_owned(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.photoqa5_items i where i.assignee_id=auth.uid()
   and p_key=i.site_id::text||'/'||i.id::text||'.jpg');
$$;
revoke all on function public.photoqa5_key_owned(text) from public,anon;
grant execute on function public.photoqa5_key_owned(text) to authenticated;
create policy photoqa5_object_read on storage.objects for select to authenticated
 using (bucket_id='photoqa5-private' and public.photoqa5_key_owned(name));
create policy photoqa5_object_add on storage.objects for insert to authenticated
 with check (bucket_id='photoqa5-private' and public.photoqa5_key_owned(name));
create policy photoqa5_object_remove on storage.objects for delete to authenticated
 using (bucket_id='photoqa5-private' and public.photoqa5_key_owned(name));
create function public.photoqa5_status(p_site uuid,p_complete boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.photoqa5_sites; required integer; uploaded uuid[];
begin
 if not public.photoqa5_site_visible(p_site) then raise exception '対象の現場を開けません。' using errcode='42501'; end if;
 select * into strict s from public.photoqa5_sites where id=p_site for update;
 select count(i.id),coalesce(array_agg(o.id order by i.id) filter(where o.id is not null),'{}'::uuid[])
 into required,uploaded from public.photoqa5_items i left join storage.objects o
 on o.bucket_id='photoqa5-private' and o.name=i.site_id::text||'/'||i.id::text||'.jpg'
 where i.site_id=p_site;
 if p_complete then
   if s.owner_id is distinct from auth.uid() then raise exception '確認完了の権限がありません。' using errcode='42501'; end if;
   if required=0 or cardinality(uploaded)<>required then raise exception '必須写真が未撮影です。' using errcode='23514'; end if;
   update public.photoqa5_sites set completed_objects=uploaded where id=p_site;
   s.completed_objects:=uploaded;
 end if;
 return jsonb_build_object('required',required,'uploaded',cardinality(uploaded),
 'complete',required>0 and cardinality(uploaded)=required and s.completed_objects=uploaded);
end;
$$;
revoke all on function public.photoqa5_status(uuid,boolean) from public,anon;
grant execute on function public.photoqa5_status(uuid,boolean) to authenticated;

create table public.orxelia_product_billing_qa (
 slug text primary key, proposal_id uuid not null unique references public.orxelia_proposals(id),
 approved_revision integer not null, offer jsonb not null, page_html text not null,
 enabled boolean not null default false
);
create table public.orxelia_product_subscriptions_qa (
 slug text not null references public.orxelia_product_billing_qa(slug),
 user_id uuid not null references auth.users(id),
 session_id text not null unique, subscription_id text unique,
 state text not null check(state in ('pending','active','cancels_at_period_end','canceled')),
 primary key(slug,user_id)
);
alter table public.orxelia_product_billing_qa enable row level security;
alter table public.orxelia_product_subscriptions_qa enable row level security;
revoke all on public.orxelia_product_billing_qa,public.orxelia_product_subscriptions_qa from anon,authenticated;
grant select on public.orxelia_product_billing_qa to service_role;
grant select,insert,update on public.orxelia_product_subscriptions_qa to service_role;

-- Isolated QA reference only. Production requires paid contract entitlement and production credentials.

-- photoqa5_subscription_access_term

alter table public.orxelia_product_subscriptions_qa add column current_period_end timestamptz, add column cancel_at_period_end boolean not null default false;
alter table public.photoqa5_sites add column billing_slug text;
alter table public.photoqa5_sites add constraint photoqa5_site_billing_fk foreign key (billing_slug,owner_id) references public.orxelia_product_subscriptions_qa(slug,user_id);
alter table public.photoqa5_sites add constraint photoqa5_site_billing_product check (billing_slug is null or billing_slug = 'photo-check-v5');

create function public.photoqa5_site_within_term(p_site uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.photoqa5_sites s
    left join public.orxelia_product_subscriptions_qa b on (b.slug,b.user_id) = (s.billing_slug,s.owner_id)
    where s.id=p_site and (s.owner_id=auth.uid() or exists (
      select 1 from public.photoqa5_items i where i.site_id=s.id and i.assignee_id=auth.uid()
    )) and ((
      b.state in ('active','cancels_at_period_end') and b.current_period_end > statement_timestamp()
    ))
  );
$$;
revoke all on function public.photoqa5_site_within_term(uuid) from public;
grant execute on function public.photoqa5_site_within_term(uuid) to authenticated;

create or replace function public.photoqa5_site_visible(p_site uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.photoqa5_site_within_term(p_site);
$$;
create or replace function public.photoqa5_key_owned(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.photoqa5_items i where i.assignee_id=auth.uid()
    and p_key=i.site_id::text||'/'||i.id::text||'.jpg' and public.photoqa5_site_within_term(i.site_id));
$$;
alter policy photoqa5_item_read on public.photoqa5_items
  using (assignee_id=auth.uid() and public.photoqa5_site_within_term(site_id));


-- photoqa5_atomic_subscription_sync

create function public.photoqa5_sync_subscription(p_user uuid,p_session text,p_subscription text,p_state text,p_end timestamptz,p_cancel boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_end is null or p_state not in ('active','cancels_at_period_end','canceled') then
    raise exception 'Invalid subscription observation';
  end if;
  update public.orxelia_product_subscriptions_qa
  set subscription_id=p_subscription,state=p_state,current_period_end=p_end,cancel_at_period_end=p_cancel
  where slug='photo-check-v5' and user_id=p_user and session_id=p_session
    and (subscription_id is null or subscription_id=p_subscription)
    and (state <> 'canceled' or p_state='canceled')
    and (current_period_end is null or current_period_end <= p_end);
  if not found then raise exception 'Subscription observation did not match'; end if;
  update public.photoqa5_sites set billing_slug='photo-check-v5'
  where owner_id=p_user and billing_slug is null;
end;
$$;
revoke all on function public.photoqa5_sync_subscription(uuid,text,text,text,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.photoqa5_sync_subscription(uuid,text,text,text,timestamptz,boolean) to service_role;

-- photoqa5_webhook_vault
create function public.photoqa5_webhook_secret(p_install text default null)
returns text language plpgsql security definer set search_path='' as $$
declare value text;
begin
 perform pg_catalog.pg_advisory_xact_lock(873881942);
 select decrypted_secret into value from vault.decrypted_secrets where name='photoqa5_stripe_webhook_signing';
 if p_install is not null then
   if value is not null then raise exception 'Webhook already configured'; end if;
   if p_install not like 'whsec_%' then raise exception 'Invalid signing secret'; end if;
   perform vault.create_secret(p_install,'photoqa5_stripe_webhook_signing');
   return null;
 end if;
 return value;
end $$;
revoke all on function public.photoqa5_webhook_secret(text) from public,anon,authenticated;
grant execute on function public.photoqa5_webhook_secret(text) to service_role;

-- photoqa5_retention_claim_and_retry

alter table public.photoqa5_items add column purge_attempts integer not null default 0,
 add column purge_next_at timestamptz, add column purge_error text;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'photoqa5_retention_token');
create function public.photoqa5_retention_authorized(p_token text) returns boolean
language sql security definer set search_path='' as $$
 select coalesce((select decrypted_secret=p_token from vault.decrypted_secrets where name='photoqa5_retention_token'),false)
$$;
create function public.photoqa5_retention_claim() returns table(item_id uuid, object_key text, attempt integer)
language sql security invoker set search_path='' as $$
 with due as (
  select i.id from public.photoqa5_items i join public.photoqa5_sites s on s.id=i.site_id
   join public.orxelia_product_subscriptions_qa b on (b.slug,b.user_id)=(s.billing_slug,s.owner_id)
   where b.state='canceled' and b.current_period_end <= now()-interval '720 hours'
   and (i.purge_next_at is null or i.purge_next_at<=now())
   order by b.current_period_end,i.id limit 25 for update of i skip locked
 ) update public.photoqa5_items i set purge_attempts=i.purge_attempts+1,purge_next_at=now()+interval '15 minutes'
 from due where i.id=due.id returning i.id,i.site_id::text||'/'||i.id::text||'.jpg',i.purge_attempts
$$;
create function public.photoqa5_retention_finish(p_item uuid,p_attempt integer,p_error text default null) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if p_error is not null then
  update public.photoqa5_items set purge_error=p_error where id=p_item and purge_attempts=p_attempt;
 else
  delete from public.photoqa5_items i using public.photoqa5_sites s,public.orxelia_product_subscriptions_qa b
  where i.id=p_item and i.purge_attempts=p_attempt and i.site_id=s.id and (s.billing_slug,s.owner_id)=(b.slug,b.user_id)
  and b.state='canceled' and b.current_period_end<=now()-interval '720 hours'
  and not exists(select 1 from storage.objects o where o.bucket_id='photoqa5-private' and o.name=i.site_id::text||'/'||i.id::text||'.jpg');
 end if;
 return found;
end $$;
revoke all on function public.photoqa5_retention_authorized(text),public.photoqa5_retention_claim(),public.photoqa5_retention_finish(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.photoqa5_retention_authorized(text),public.photoqa5_retention_claim(),public.photoqa5_retention_finish(uuid,integer,text) to service_role;

insert into public.orxelia_product_billing_qa(slug,proposal_id,approved_revision,offer,page_html,enabled)
select 'photo-check-v5',id,5,brief#>'{approved_launch_snapshot,offer}',brief->>'product_page_html',false
from public.orxelia_proposals where id='5579cac9-08c9-4214-9244-46d82610fec2' and status='final_approved'
and md5(brief->>'product_page_html')='1f161e1ef30f8221b562b5aa2b34a2f8';

select cron.schedule('photo-nuke-navi-retention','*/15 * * * *',$cron$select net.http_post(url:='https://yzlxcfncdtojajlhihap.supabase.co/functions/v1/photo-nuke-navi-retention',body:='{}',headers:=jsonb_build_object('x-photoqa-retention',(select decrypted_secret from vault.decrypted_secrets where name='photoqa5_retention_token')),timeout_milliseconds:=20000)$cron$);

grant select on public.photoqa5_sites to service_role;
grant update(billing_slug) on public.photoqa5_sites to service_role;
grant select,delete on public.photoqa5_items to service_role;
grant update(purge_attempts,purge_next_at,purge_error) on public.photoqa5_items to service_role;