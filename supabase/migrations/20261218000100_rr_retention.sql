-- Start at first verified cancellation confirmation. Never use the reservation date.
create table public.rr_retention(
 facility_id uuid primary key references public.rr_billing_accounts on delete cascade,
 subscription_id text not null, confirmed_at timestamptz not null default clock_timestamp(),
 started_at timestamptz, completed_at timestamptz);
alter table public.rr_retention enable row level security;
revoke all on public.rr_retention from public,anon,authenticated;
grant select on public.rr_retention to service_role;

create function public.rr_track_end() returns trigger language plpgsql security definer set search_path='' as $$
declare r public.rr_retention;
begin
 select * into r from public.rr_retention where facility_id=new.facility_id for update;
 if r.subscription_id=new.stripe_subscription_id and new.status='canceled' then return new; end if;
 if r.started_at is not null and r.completed_at is null then raise exception 'purge in progress'; end if;
 if new.status='active' and new.verified and exists(
   select from public.rr_catalog c join public.rr_billing_accounts a on a.facility_id=new.facility_id
   where a.stripe_customer_id=new.stripe_customer_id and (c.live,c.product_id,c.price_id)=(new.live,new.product_id,new.stripe_price_id))
 then
   delete from public.rr_retention where facility_id=new.facility_id;
 elsif new.status='canceled' and new.verified then
   insert into public.rr_retention(facility_id,subscription_id) values(new.facility_id,new.stripe_subscription_id)
   on conflict(facility_id) do update set subscription_id=excluded.subscription_id,
   confirmed_at=excluded.confirmed_at,started_at=null,completed_at=null;
 end if;
 return new;
end $$;
revoke all on function public.rr_track_end() from public,anon,authenticated;
create trigger rr_track_end after insert or update on public.rr_subscriptions
 for each row execute function public.rr_track_end();
insert into public.rr_retention(facility_id,subscription_id)
 select facility_id,stripe_subscription_id from public.rr_subscriptions where verified and status='canceled';

-- Lock in the same order as rr_finish. Repeated calls drain one bucket page at a time.
create function public.rr_purge_page(f uuid, sub text, customer text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare paths jsonb;
begin
 perform from public.rr_billing_accounts where facility_id=f and stripe_customer_id=customer for update;
 if not found then return null; end if;
 perform from public.rr_retention r join public.rr_subscriptions s using(facility_id)
 join public.rr_catalog c on (c.live,c.product_id,c.price_id)=(s.live,s.product_id,s.stripe_price_id)
 where r.facility_id=f and r.subscription_id=sub and s.stripe_subscription_id=sub
 and s.stripe_customer_id=customer and s.status='canceled' and s.verified
 and r.completed_at is null and r.confirmed_at<=clock_timestamp()-interval '720 hours'
 and (r.started_at is not null or not exists(select from public.rr_webhook_events e
 where e.facility_id=f and e.processing_status='processing')) for update of r;
 if not found then return null; end if;
 update public.rr_retention set started_at=coalesce(started_at,clock_timestamp()) where facility_id=f;
 select jsonb_agg(name) into paths from (select name from storage.objects
 where bucket_id='room-ready-photos' and name like f::text||'/%' order by name limit 100) p;
 if paths is not null then return paths; end if;
 -- FK cascade removes only this facility's lost items and defects.
 delete from public.rr_rooms where facility_id=f;
 update public.rr_retention set completed_at=clock_timestamp() where facility_id=f;
 return '[]'::jsonb;
end $$;
revoke all on function public.rr_purge_page(uuid,text,text) from public,anon,authenticated;
grant execute on function public.rr_purge_page(uuid,text,text) to service_role;
