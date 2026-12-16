-- Only soqsewhbmvenemviirow. No grants to anon or client-side membership administration.
create table public.rr_facilities(facility_id uuid primary key default gen_random_uuid(), name text not null);
create table public.rr_members(facility_id uuid references public.rr_facilities on delete cascade,
 user_id uuid references auth.users on delete cascade, primary key(facility_id,user_id));
create table public.rr_rooms(facility_id uuid references public.rr_facilities on delete cascade,
 room_id uuid default gen_random_uuid(), label text not null, state jsonb not null default '{}',
 revision integer not null default 0, primary key(facility_id,room_id), unique(facility_id,label));
create function public.rr_member(f uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.rr_members m join auth.sessions s on s.user_id=m.user_id
 where m.user_id=auth.uid() and m.facility_id=f and s.id=(auth.jwt()->>'session_id')::uuid
 and (s.not_after is null or s.not_after>now())) $$;
revoke all on function public.rr_member(uuid) from public,anon;
grant execute on function public.rr_member(uuid) to authenticated;
create function public.rr_photo_allowed(path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.rr_rooms r where split_part(path,'/',1)=r.facility_id::text
 and split_part(path,'/',2)=r.room_id::text and public.rr_member(r.facility_id)
 and path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f-]{36}\.(jpg|png|webp)$') $$;
revoke all on function public.rr_photo_allowed(text) from public,anon;
grant execute on function public.rr_photo_allowed(text) to authenticated;
do $do$
declare t text;
begin
 foreach t in array array['rr_lost','rr_defects'] loop
 execute format('create table public.%I(id uuid primary key default gen_random_uuid(), facility_id uuid not null, room_id uuid not null,
 detail text not null, photo text not null unique, occurred_at timestamptz not null default now(), resolved boolean not null default false,
 foreign key(facility_id,room_id) references public.rr_rooms on delete cascade,
 check(split_part(photo,''/'',1)=facility_id::text and split_part(photo,''/'',2)=room_id::text))',t);
 end loop;
 foreach t in array array['rr_facilities','rr_members','rr_rooms','rr_lost','rr_defects'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 if t='rr_members' then
 execute 'create policy own on public.rr_members for select to authenticated using(user_id=auth.uid() and public.rr_member(facility_id))';
 else
 execute format('create policy scoped on public.%I to authenticated using(public.rr_member(facility_id)) with check(public.rr_member(facility_id))',t);
 end if;
 end loop;
end $do$;
grant insert,update on public.rr_rooms,public.rr_lost,public.rr_defects to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('room-ready-photos','room-ready-photos',false,10485760,array['image/jpeg','image/png','image/webp']);
create policy rr_add on storage.objects for insert to authenticated with check(bucket_id='room-ready-photos' and public.rr_photo_allowed(name));
create policy rr_read on storage.objects for select to authenticated using(bucket_id='room-ready-photos' and public.rr_photo_allowed(name));
create policy rr_remove_unlinked on storage.objects for delete to authenticated using(bucket_id='room-ready-photos'
 and owner_id=auth.uid()::text and public.rr_photo_allowed(name)
 and not exists(select from public.rr_lost l where l.photo=objects.name)
 and not exists(select from public.rr_defects d where d.photo=objects.name));
alter policy rr_read on storage.objects using (
 bucket_id='room-ready-photos' and public.rr_photo_allowed(name)
 and storage.allow_only_operation('object.delete_many')
);
