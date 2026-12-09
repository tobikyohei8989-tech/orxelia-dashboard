-- Apply only after review; no existing data updates.
begin;
create or replace function public.orxelia_register_prompt_proposal(p_prompt text)
returns public.orxelia_proposals
language plpgsql security definer set search_path = ''
as $$
declare u uuid := auth.uid(); normalized text := btrim(coalesce(p_prompt,'')); result public.orxelia_proposals;
begin
 if u is null or not exists(select 1 from public.orxelia_billing_admins a where a.user_id=u)
 or not exists(select 1 from public.orxelia_workspace w where w.owner_id=u) then
  raise exception '経営管理者のみ登録できます。' using errcode='42501';
 end if;
 if length(normalized) not between 20 and 20000 then raise exception '20〜20000文字で入力してください。'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,0));
 select * into result from public.orxelia_proposals where owner_id=u and brief->>'source'='manual_prompt' and brief->>'original_prompt'=normalized order by created_at limit 1;
 if found then
  if result.brief->>'dashboard_deleted_at' is not null then raise exception '同じ案件は削除済み一覧にあります。復元してください。'; end if;
  return result;
 end if;
 insert into public.orxelia_proposals(owner_id,title,status,design_status,brief)
 values(u,'新規案件（AI要件整理待ち）','awaiting_selection','pending',
 jsonb_build_object('source','manual_prompt','original_prompt',normalized,'intake_state','queued','priority_rank',99,'approval_scope','private_preparation_only'))
 returning * into result;
 return result;
end $$;
revoke all on function public.orxelia_register_prompt_proposal(text) from public, anon;
grant execute on function public.orxelia_register_prompt_proposal(text) to authenticated;
commit;
