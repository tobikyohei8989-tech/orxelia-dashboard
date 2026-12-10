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
rollback;
