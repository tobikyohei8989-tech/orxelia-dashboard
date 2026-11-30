begin;

create or replace function public.orxelia_register_billing_customer(p_name text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  caller_id uuid := auth.uid();
  billing_customer_id uuid;
begin
  if caller_id is null or coalesce(length(btrim(p_name)), 0) not between 1 and 140 then
    raise exception 'ログインと会社名が必要です。';
  end if;

  if exists (
    select 1 from public.tobita_match_members m
    where m.user_id = caller_id and (
      m.owner_id <> caller_id or m.role <> 'admin' or not exists (
        select 1 from public.orxelia_partner_link_tenants t where t.owner_id = caller_id
      )
    )
  ) then
    raise exception '既存の職人・社内アカウントから会社を登録できません。';
  end if;

  insert into public.orxelia_billing_customers(name, registered_by)
    values (btrim(p_name), caller_id)
    on conflict (registered_by) do nothing;

  select c.id into strict billing_customer_id
    from public.orxelia_billing_customers c where c.registered_by = caller_id
    for update;

  insert into public.orxelia_billing_members(customer_id, user_id)
    values (billing_customer_id, caller_id) on conflict do nothing;

  insert into public.orxelia_partner_link_tenants(owner_id, customer_id)
    values (caller_id, billing_customer_id) on conflict (owner_id) do nothing;

  if not exists (
    select 1 from public.orxelia_partner_link_tenants t
    where t.owner_id = caller_id and t.customer_id = billing_customer_id
  ) then
    raise exception '登録済みの会社との紐付けを確認してください。';
  end if;

  insert into public.tobita_match_members(user_id, owner_id, role)
    values (caller_id, caller_id, 'admin') on conflict (user_id) do nothing;

  if not exists (
    select 1 from public.tobita_match_members m
    where m.user_id = caller_id and m.owner_id = caller_id and m.role = 'admin'
  ) then
    raise exception '登録済みの所属先を確認してください。';
  end if;

  return billing_customer_id;
end
$function$;

commit;
