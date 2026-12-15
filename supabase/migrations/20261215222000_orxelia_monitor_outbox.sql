create table public.orxelia_monitor_state (
 check_key text primary key, down boolean not null default false,
 streak integer not null default 0, last_observation timestamptz, incident bigint not null default 0
);
create table public.orxelia_alert_outbox (
 id bigint generated always as identity primary key, check_key text not null,
 incident bigint not null, kind text not null check (kind in ('down','recovered')),
 created_at timestamptz not null default now(), sent_at timestamptz,
 unique (check_key,incident,kind)
);
alter table public.orxelia_monitor_state enable row level security;
alter table public.orxelia_alert_outbox enable row level security;
revoke all on public.orxelia_monitor_state, public.orxelia_alert_outbox from anon,authenticated;
grant select,insert,update on public.orxelia_monitor_state, public.orxelia_alert_outbox to service_role;
create function public.orxelia_record_probe(p_key text,p_ok boolean,p_at timestamptz)
returns void language plpgsql security invoker set search_path = '' as $$
declare s public.orxelia_monitor_state;
begin
 if p_key is null or p_key !~ '^[a-z0-9:_-]{1,80}$' or p_ok is null or p_at is null then
   raise exception 'invalid probe';
 end if;
 insert into public.orxelia_monitor_state(check_key) values (p_key) on conflict do nothing;
 select * into s from public.orxelia_monitor_state where check_key=p_key for update;
 if s.last_observation is not null and p_at<=s.last_observation then return; end if;
 if p_ok<>s.down then s.streak:=0;
 else
   s.streak:=s.streak+1;
   if s.streak>=2 then
     s.down:=not p_ok;
     s.streak:=0;
     if s.down then s.incident:=s.incident+1; end if;
     insert into public.orxelia_alert_outbox(check_key,incident,kind)
     values(p_key,s.incident,case when s.down then 'down' else 'recovered' end)
     on conflict do nothing;
   end if;
 end if;
 update public.orxelia_monitor_state
 set down=s.down,streak=s.streak,incident=s.incident,last_observation=p_at where check_key=p_key;
end;
$$;
revoke execute on function public.orxelia_record_probe(text,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.orxelia_record_probe(text,boolean,timestamptz) to service_role;
