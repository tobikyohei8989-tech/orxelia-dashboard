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
    )) and (s.billing_slug is null or (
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
