-- Draft only. Do not apply to production. Billing integration and migration review required.
begin;
create schema room_ready;
create table room_ready.facilities (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(btrim(name)) between 1 and 100),
 created_at timestamptz not null default now()
);
create table room_ready.members (
 facility_id uuid not null references room_ready.facilities(id),
 user_id uuid not null references auth.users(id),
 role text not null check(role in ('manager','staff')),
 primary key(facility_id,user_id)
);
create table room_ready.rooms (
 facility_id uuid not null references room_ready.facilities(id),
 id uuid not null default gen_random_uuid(),
 label text not null check(length(btrim(label)) between 1 and 20),
 primary key(facility_id,id), unique(facility_id,label)
);
create table room_ready.cycles (
 facility_id uuid not null,
 id uuid not null default gen_random_uuid(),
 room_id uuid not null,
 started_by uuid not null,
 started_at timestamptz not null default now(),
 completed_at timestamptz,
 completed_by uuid,
 primary key(facility_id,id),
 unique(facility_id,id,room_id),
 foreign key(facility_id,room_id) references room_ready.rooms(facility_id,id),
 foreign key(facility_id,started_by) references room_ready.members(facility_id,user_id),
 foreign key(facility_id,completed_by) references room_ready.members(facility_id,user_id),
 check ((completed_at is null) = (completed_by is null)),
 check (completed_at is null or completed_at>=started_at)
);
create unique index room_ready_one_open_cycle on room_ready.cycles(facility_id,room_id) where completed_at is null;
create table room_ready.checks (
 facility_id uuid not null, cycle_id uuid not null,
 item text not null check(item in ('bed','bathroom','toilet','floor','amenities')),
 checked_by uuid not null, checked_at timestamptz not null default now(),
 primary key(facility_id,cycle_id,item),
 foreign key(facility_id,cycle_id) references room_ready.cycles(facility_id,id),
 foreign key(facility_id,checked_by) references room_ready.members(facility_id,user_id)
);
create table room_ready.incidents (
 facility_id uuid not null, id uuid not null default gen_random_uuid(),
 room_id uuid not null, cycle_id uuid,
 kind text not null check(kind in ('lost','defect')),
 observation_phase text not null check(observation_phase in ('before','after','unknown')),
 detail text not null check(length(btrim(detail)) between 1 and 300),
 recorded_by uuid not null, recorded_at timestamptz not null default now(),
 primary key(facility_id,id),
 foreign key(facility_id,room_id) references room_ready.rooms(facility_id,id),
 foreign key(facility_id,cycle_id,room_id) references room_ready.cycles(facility_id,id,room_id),
 foreign key(facility_id,recorded_by) references room_ready.members(facility_id,user_id)
);
-- Fail closed: no client access until verified membership + billing authorization RPCs exist.
alter table room_ready.facilities enable row level security;
alter table room_ready.members enable row level security;
alter table room_ready.rooms enable row level security;
alter table room_ready.cycles enable row level security;
alter table room_ready.checks enable row level security;
alter table room_ready.incidents enable row level security;
revoke all on schema room_ready from public, anon, authenticated;
revoke all on all tables in schema room_ready from public, anon, authenticated;
-- Intentionally no policies or public RPC, no live deployment.
-- Draft transaction rolls back even if run by an administrator.

-- Private authorization functions, not yet exposed via Data API.
create table room_ready.entitlements (
 facility_id uuid primary key references room_ready.facilities(id),
 valid_until timestamptz not null,
 enabled boolean not null default false
);
alter table room_ready.entitlements enable row level security;
revoke all on room_ready.entitlements from public,anon,authenticated;
create function room_ready.require_access(p_facility uuid,p_manager boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from room_ready.members m join room_ready.entitlements e using(facility_id)
 where m.facility_id=p_facility and m.user_id=u and (not p_manager or m.role='manager') and e.enabled and e.valid_until>now()) then
 raise exception 'access denied' using errcode='42501'; end if;
 return u;
end $$;
create function room_ready.start_cycle(p_facility uuid,p_room uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid; c uuid;
begin
 u:=room_ready.require_access(p_facility);
 insert into room_ready.cycles(facility_id,room_id,started_by) values(p_facility,p_room,u) returning id into c;
 return c;
end $$;
create function room_ready.check_item(p_facility uuid,p_cycle uuid,p_item text)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid;
begin
 u:=room_ready.require_access(p_facility);
 perform 1 from room_ready.cycles where facility_id=p_facility and id=p_cycle and completed_at is null for update;
 if not found then raise exception 'cycle not open'; end if;
 insert into room_ready.checks(facility_id,cycle_id,item,checked_by) values(p_facility,p_cycle,p_item,u)
 on conflict(facility_id,cycle_id,item) do nothing;
end $$;
create function room_ready.finish_cycle(p_facility uuid,p_cycle uuid)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid;
begin
 u:=room_ready.require_access(p_facility);
 perform 1 from room_ready.cycles where facility_id=p_facility and id=p_cycle and completed_at is null for update;
 if not found then raise exception 'cycle not open'; end if;
 if (select count(*) from room_ready.checks where facility_id=p_facility and cycle_id=p_cycle)<>5 then raise exception 'incomplete checklist'; end if;
 update room_ready.cycles set completed_at=now(),completed_by=u where facility_id=p_facility and id=p_cycle;
end $$;
revoke all on all functions in schema room_ready from public,anon,authenticated;
-- No grants to clients at this stage. A separately reviewed server endpoint is required.

create function room_ready.add_room(p_facility uuid,p_label text)
returns uuid language plpgsql security definer set search_path='' as $$
declare r uuid;
begin
 perform room_ready.require_access(p_facility,true);
 insert into room_ready.rooms(facility_id,label) values(p_facility,btrim(p_label)) returning id into r;
 return r;
end $$;
create function room_ready.record_incident(p_facility uuid,p_room uuid,p_cycle uuid,p_kind text,p_phase text,p_detail text)
returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid; i uuid;
begin
 u:=room_ready.require_access(p_facility);
 insert into room_ready.incidents(facility_id,room_id,cycle_id,kind,observation_phase,detail,recorded_by)
 values(p_facility,p_room,p_cycle,p_kind,p_phase,btrim(p_detail),u) returning id into i;
 return i;
end $$;
create function room_ready.room_history(p_facility uuid,p_room uuid,p_from date,p_to date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform room_ready.require_access(p_facility);
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>90 then raise exception 'invalid date range'; end if;
 if not exists(select 1 from room_ready.rooms where facility_id=p_facility and id=p_room) then raise exception 'room not found'; end if;
 select coalesce(jsonb_agg(to_jsonb(t) order by t.at desc,t.id desc),'[]'::jsonb) into result from (
 select id,'incident'::text as type,kind,observation_phase,detail,recorded_at as at
 from room_ready.incidents where facility_id=p_facility and room_id=p_room and recorded_at >= (p_from::timestamp at time zone 'Asia/Tokyo') and recorded_at < ((p_to+1)::timestamp at time zone 'Asia/Tokyo')
 union all
 select id,'cleaning'::text,null,null,null,completed_at from room_ready.cycles
 where facility_id=p_facility and room_id=p_room and completed_at >= (p_from::timestamp at time zone 'Asia/Tokyo') and completed_at < ((p_to+1)::timestamp at time zone 'Asia/Tokyo')
 ) t;
 return result;
end $$;
revoke all on all functions in schema room_ready from public,anon,authenticated;

-- Draft: public invoker RPCs delegate only to explicitly granted private functions.
create function room_ready.list_facilities() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'role',m.role) order by f.name),'[]'::jsonb)
 from room_ready.facilities f join room_ready.members m on m.facility_id=f.id
 join room_ready.entitlements e on e.facility_id=f.id where m.user_id=auth.uid() and e.enabled and e.valid_until>now()
$$;
create function room_ready.list_rooms(p_facility uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform room_ready.require_access(p_facility);
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'label',r.label,'open_cycle',c.id) order by r.label),'[]'::jsonb) into result
 from room_ready.rooms r left join room_ready.cycles c on c.facility_id=r.facility_id and c.room_id=r.id and c.completed_at is null where r.facility_id=p_facility;
 return result;
end $$;
create function room_ready.cycle_checks(p_facility uuid,p_cycle uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform room_ready.require_access(p_facility);
 if not exists(select 1 from room_ready.cycles where facility_id=p_facility and id=p_cycle) then raise exception 'cycle not found'; end if;
 select coalesce(jsonb_agg(item order by item),'[]'::jsonb) into result from room_ready.checks where facility_id=p_facility and cycle_id=p_cycle;
 return result;
end $$;
revoke all on all functions in schema room_ready from public,anon,authenticated;
grant usage on schema room_ready to authenticated;
grant execute on function room_ready.list_facilities(),room_ready.list_rooms(uuid),room_ready.cycle_checks(uuid,uuid),room_ready.add_room(uuid,text),room_ready.start_cycle(uuid,uuid),room_ready.check_item(uuid,uuid,text),room_ready.finish_cycle(uuid,uuid),room_ready.record_incident(uuid,uuid,uuid,text,text,text),room_ready.room_history(uuid,uuid,date,date) to authenticated;
create function public.room_ready_list_facilities() returns jsonb language sql security invoker set search_path='' as $$select room_ready.list_facilities()$$;
create function public.room_ready_list_rooms(p_facility uuid) returns jsonb language sql security invoker set search_path='' as $$select room_ready.list_rooms(p_facility)$$;
create function public.room_ready_cycle_checks(p_facility uuid,p_cycle uuid) returns jsonb language sql security invoker set search_path='' as $$select room_ready.cycle_checks(p_facility,p_cycle)$$;
create function public.room_ready_add_room(p_facility uuid,p_label text) returns uuid language sql security invoker set search_path='' as $$select room_ready.add_room(p_facility,p_label)$$;
create function public.room_ready_start_cycle(p_facility uuid,p_room uuid) returns uuid language sql security invoker set search_path='' as $$select room_ready.start_cycle(p_facility,p_room)$$;
create function public.room_ready_check_item(p_facility uuid,p_cycle uuid,p_item text) returns void language sql security invoker set search_path='' as $$select room_ready.check_item(p_facility,p_cycle,p_item)$$;
create function public.room_ready_finish_cycle(p_facility uuid,p_cycle uuid) returns void language sql security invoker set search_path='' as $$select room_ready.finish_cycle(p_facility,p_cycle)$$;
create function public.room_ready_record_incident(p_facility uuid,p_room uuid,p_cycle uuid,p_kind text,p_phase text,p_detail text) returns uuid language sql security invoker set search_path='' as $$select room_ready.record_incident(p_facility,p_room,p_cycle,p_kind,p_phase,p_detail)$$;
create function public.room_ready_history(p_facility uuid,p_room uuid,p_from date,p_to date) returns jsonb language sql security invoker set search_path='' as $$select room_ready.room_history(p_facility,p_room,p_from,p_to)$$;
revoke all on function public.room_ready_list_facilities(),public.room_ready_list_rooms(uuid),public.room_ready_cycle_checks(uuid,uuid),public.room_ready_add_room(uuid,text),public.room_ready_start_cycle(uuid,uuid),public.room_ready_check_item(uuid,uuid,text),public.room_ready_finish_cycle(uuid,uuid),public.room_ready_record_incident(uuid,uuid,uuid,text,text,text),public.room_ready_history(uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function public.room_ready_list_facilities(),public.room_ready_list_rooms(uuid),public.room_ready_cycle_checks(uuid,uuid),public.room_ready_add_room(uuid,text),public.room_ready_start_cycle(uuid,uuid),public.room_ready_check_item(uuid,uuid,text),public.room_ready_finish_cycle(uuid,uuid),public.room_ready_record_incident(uuid,uuid,uuid,text,text,text),public.room_ready_history(uuid,uuid,date,date) to authenticated;
-- Entitlements remain inaccessible to client roles. No live deployment.
rollback;
