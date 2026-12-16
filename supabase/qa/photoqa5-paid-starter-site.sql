alter table public.photoqa5_sites add column starter_subscription_id text unique;
create function public.photoqa5_provision_starter_site() returns trigger
language plpgsql security definer set search_path='' as $$
declare new_site uuid;
begin
 if new.slug <> 'photo-check-v5' or new.state not in ('active','cancels_at_period_end')
    or new.subscription_id is null or new.current_period_end is null or new.current_period_end <= statement_timestamp()
    or (tg_op='UPDATE' and old.subscription_id is not null and old.state in ('active','cancels_at_period_end')) then
   return new;
 end if;
 insert into public.photoqa5_sites(name,owner_id,billing_slug,starter_subscription_id)
 values('サンプル現場',new.user_id,new.slug,new.subscription_id)
 on conflict (starter_subscription_id) do nothing returning id into new_site;
 if new_site is not null then
  insert into public.photoqa5_items(site_id,assignee_id,title) values
   (new_site,new.user_id,'作業前の写真'),(new_site,new.user_id,'作業後の写真');
 end if;
 return new;
end $$;
revoke all on function public.photoqa5_provision_starter_site() from public,anon,authenticated;
create trigger photoqa5_provision_starter_site after insert or update of state,subscription_id,current_period_end
on public.orxelia_product_subscriptions_qa for each row execute function public.photoqa5_provision_starter_site();