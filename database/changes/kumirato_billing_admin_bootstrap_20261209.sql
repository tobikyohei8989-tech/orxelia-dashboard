do $$
declare
  v_count integer;
  v_owner uuid;
begin
  select count(*) into v_count from public.orxelia_workspace;
  if v_count <> 1 then
    raise exception 'Expected exactly one ORXELIA dashboard workspace before billing-admin bootstrap';
  end if;
  select owner_id into v_owner from public.orxelia_workspace limit 1;
  insert into public.orxelia_billing_admins(user_id)
    values (v_owner)
    on conflict (user_id) do nothing;
end $$;
