-- Private candidate only. Apply in isolated test project after review, never existing KUMIRATO schema.
begin;
create schema room_ready;
create table room_ready.facilities (
 id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 1 and 120)
);
create table room_ready.members (
 facility_id uuid not null references room_ready.facilities(id), user_id uuid not null references auth.users(id),
 role text not null check(role in ('manager','front','cleaner')), primary key(facility_id,user_id)
);
create table room_ready.rooms (
 facility_id uuid not null references room_ready.facilities(id), id uuid not null default gen_random_uuid(),
 label text not null check(length(label) between 1 and 40), primary key(facility_id,id), unique(facility_id,label)
);
create table room_ready.events (
 id uuid primary key default gen_random_uuid(), facility_id uuid not null, room_id uuid not null,
 cycle_id uuid not null, kind text not null check(kind in ('clean_start','clean_check','clean_finish','occupy','vacate','lost','defect','defect_resolved')),
 actor_id uuid not null references auth.users(id), device_id uuid not null,
 occurred_at timestamptz not null, recorded_at timestamptz not null default now(),
 payload jsonb not null default '{}'::jsonb check(jsonb_typeof(payload)='object'),
 foreign key(facility_id,room_id) references room_ready.rooms(facility_id,id)
);
create index room_ready_event_lookup on room_ready.events(facility_id, room_id, recorded_at desc);
alter table room_ready.facilities enable row level security;
alter table room_ready.members enable row level security;
alter table room_ready.rooms enable row level security;
alter table room_ready.events enable row level security;
create policy own_membership on room_ready.members for select to authenticated using(user_id=(select auth.uid()));
create policy facility_read on room_ready.facilities for select to authenticated using(exists(select 1 from room_ready.members m where m.facility_id=facilities.id and m.user_id=(select auth.uid())));
create policy room_read on room_ready.rooms for select to authenticated using(exists(select 1 from room_ready.members m where m.facility_id=rooms.facility_id and m.user_id=(select auth.uid())));
create policy event_read on room_ready.events for select to authenticated using(exists(select 1 from room_ready.members m where m.facility_id=events.facility_id and m.user_id=(select auth.uid())));
revoke all on schema room_ready from public,anon,authenticated;
revoke all on all tables in schema room_ready from public,anon,authenticated;
grant usage on schema room_ready to authenticated;
grant select on all tables in schema room_ready to authenticated;
-- Direct client writes intentionally disabled. Next: transactional backend validates role, current cycle,
-- subscription entitlement, signed photo reference, idempotency and actor from authenticated session.
-- Do not expose schema via API until authorization and cross-facility negative tests pass.
commit;
