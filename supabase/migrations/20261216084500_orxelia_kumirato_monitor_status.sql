create or replace function public.orxelia_kumirato_monitor_status()
returns table(check_key text, down boolean, streak integer, last_observation timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.check_key,s.down,s.streak::integer,s.last_observation
    from public.orxelia_monitor_state s
   where s.check_key in ('kumirato:public-entry','kumirato:approval-gate')
     and exists (select 1 from public.orxelia_proposals p
        where p.id='9322fe5e-74a2-43dc-ae6e-b8615af4f455' and p.owner_id=auth.uid());
$$;
revoke all on function public.orxelia_kumirato_monitor_status() from public, anon;
grant execute on function public.orxelia_kumirato_monitor_status() to authenticated;
