begin;
alter table public.orxelia_proposals add column if not exists display_name text;
create or replace function public.orxelia_rename_proposal(p_id uuid,p_name text)
returns public.orxelia_proposals language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); n text:=btrim(coalesce(p_name,'')); result public.orxelia_proposals;
begin
 if u is null or not exists(select 1 from public.orxelia_billing_admins a where a.user_id=u) or not exists(select 1 from public.orxelia_workspace w where w.owner_id=u) then raise exception '管理者のみ変更できます。' using errcode='42501'; end if;
 if length(n) not between 1 and 140 or n ~ '[[:cntrl:]]' then raise exception '案件名は1〜140文字で入力してください。'; end if;
 update public.orxelia_proposals set display_name=n where id=p_id and owner_id=u and brief->>'dashboard_deleted_at' is null and id<>'9322fe5e-74a2-43dc-ae6e-b8615af4f455' returning * into result;
 if not found then raise exception '対象の案件が見つからないか、販売中の固定商品です。'; end if;
 return result;
end $$;
revoke all on function public.orxelia_rename_proposal(uuid,text) from public,anon;
grant execute on function public.orxelia_rename_proposal(uuid,text) to authenticated;
commit;
