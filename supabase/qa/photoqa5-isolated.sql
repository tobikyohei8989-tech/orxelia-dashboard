create table public.photoqa5_sites (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 owner_id uuid not null references auth.users(id),
 completed_objects uuid[] not null default '{}'
);
create table public.photoqa5_items (
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references public.photoqa5_sites(id),
 assignee_id uuid not null references auth.users(id),
 title text not null
);
alter table public.photoqa5_sites enable row level security;
alter table public.photoqa5_items enable row level security;
revoke all on public.photoqa5_sites,public.photoqa5_items from anon, authenticated;
grant select(id,name,owner_id) on public.photoqa5_sites to authenticated;
grant select on public.photoqa5_items to authenticated;
create function public.photoqa5_site_visible(p_site uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (
  exists(select 1 from public.photoqa5_sites s where s.id=p_site and s.owner_id=auth.uid())
  or exists(select 1 from public.photoqa5_items i where i.site_id=p_site and i.assignee_id=auth.uid())
 );
$$;
revoke all on function public.photoqa5_site_visible(uuid) from public,anon;
grant execute on function public.photoqa5_site_visible(uuid) to authenticated;
create policy photoqa5_site_read on public.photoqa5_sites for select to authenticated
 using (public.photoqa5_site_visible(id));
create policy photoqa5_item_read on public.photoqa5_items for select to authenticated
 using (assignee_id=auth.uid());
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('photoqa5-private','photoqa5-private',false,3145728,array['image/jpeg']);
create function public.photoqa5_key_owned(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.photoqa5_items i where i.assignee_id=auth.uid()
   and p_key=i.site_id::text||'/'||i.id::text||'.jpg');
$$;
revoke all on function public.photoqa5_key_owned(text) from public,anon;
grant execute on function public.photoqa5_key_owned(text) to authenticated;
create policy photoqa5_object_read on storage.objects for select to authenticated
 using (bucket_id='photoqa5-private' and public.photoqa5_key_owned(name));
create policy photoqa5_object_add on storage.objects for insert to authenticated
 with check (bucket_id='photoqa5-private' and public.photoqa5_key_owned(name));
create policy photoqa5_object_remove on storage.objects for delete to authenticated
 using (bucket_id='photoqa5-private' and public.photoqa5_key_owned(name));
create function public.photoqa5_status(p_site uuid,p_complete boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.photoqa5_sites; required integer; uploaded uuid[];
begin
 if not public.photoqa5_site_visible(p_site) then raise exception '対象の現場を開けません。' using errcode='42501'; end if;
 select * into strict s from public.photoqa5_sites where id=p_site for update;
 select count(i.id),coalesce(array_agg(o.id order by i.id) filter(where o.id is not null),'{}'::uuid[])
 into required,uploaded from public.photoqa5_items i left join storage.objects o
 on o.bucket_id='photoqa5-private' and o.name=i.site_id::text||'/'||i.id::text||'.jpg'
 where i.site_id=p_site;
 if p_complete then
   if s.owner_id is distinct from auth.uid() then raise exception '確認完了の権限がありません。' using errcode='42501'; end if;
   if required=0 or cardinality(uploaded)<>required then raise exception '必須写真が未撮影です。' using errcode='23514'; end if;
   update public.photoqa5_sites set completed_objects=uploaded where id=p_site;
   s.completed_objects:=uploaded;
 end if;
 return jsonb_build_object('required',required,'uploaded',cardinality(uploaded),
 'complete',required>0 and cardinality(uploaded)=required and s.completed_objects=uploaded);
end;
$$;
revoke all on function public.photoqa5_status(uuid,boolean) from public,anon;
grant execute on function public.photoqa5_status(uuid,boolean) to authenticated;
