begin;
create or replace function public.orxelia_check_sales_launch_readiness()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  checks jsonb;
  item jsonb;
  idx integer;
begin
  if new.brief #>> '{sales_launch,stage}' is distinct from 'started' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if row(old.status, old.final_approved_at, old.title, old.brief -> 'sales_launch',
           old.brief #> '{sales_readiness,checks}', old.brief -> 'product_details',
           old.brief -> 'partner_link_approval_terms', old.brief -> 'dashboard_deleted_at')
       is not distinct from
       row(new.status, new.final_approved_at, new.title, new.brief -> 'sales_launch',
           new.brief #> '{sales_readiness,checks}', new.brief -> 'product_details',
           new.brief -> 'partner_link_approval_terms', new.brief -> 'dashboard_deleted_at') then
      return new;
    end if;
  end if;
  if new.status is distinct from 'final_approved'
    or new.final_approved_at is null
    or new.brief ->> 'dashboard_deleted_at' is not null
    or upper(regexp_replace(btrim(new.title), '[[:space:]]+', '', 'g')) in ('GENBAARC', '現場アーク') then
    raise exception '販売開始には対象案件の第2承認が必要です。';
  end if;
  checks := new.brief #> '{sales_readiness,checks}';
  if jsonb_typeof(checks) is distinct from 'array' then
    raise exception '販売準備の16項目を確認してください。';
  end if;
  if jsonb_array_length(checks) <> 16 then
    raise exception '販売準備の16項目を確認してください。';
  end if;
  for idx in 0..15 loop
    item := checks -> idx;
    if item -> 'passed' is distinct from 'true'::jsonb
       or jsonb_typeof(item -> 'evidence') is distinct from 'string'
       or coalesce(item ->> 'evidence', '') !~ '[^[:space:]]' then
      raise exception '販売準備の項目%に確認結果と証跡が必要です。', idx + 1;
    end if;
  end loop;
  if new.id = '9322fe5e-74a2-43dc-ae6e-b8615af4f455'
    and (new.brief -> 'partner_link_approval_terms' is null
      or new.brief -> 'partner_link_approval_terms' is distinct from new.brief -> 'product_details') then
    raise exception '現在の商品条件で第2承認を行ってください。';
  end if;
  return new;
end
$$;
drop trigger if exists orxelia_check_sales_launch_readiness on public.orxelia_proposals;
create trigger orxelia_check_sales_launch_readiness
before insert or update of brief, status, final_approved_at, title on public.orxelia_proposals
for each row execute function public.orxelia_check_sales_launch_readiness();
CREATE OR REPLACE FUNCTION public.orxelia_proposal_transition(p_id uuid, p_action text, p_feedback text DEFAULT NULL::text)
 RETURNS orxelia_proposals
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  proposal public.orxelia_proposals;
  is_partner_link boolean;
  terms jsonb;
begin
  if auth.uid() is null then raise exception 'ログインが必要です。'; end if;
  select * into proposal from public.orxelia_proposals where id=p_id and owner_id=auth.uid()
    and brief->>'dashboard_deleted_at' is null for update;
  if not found then raise exception '対象の案件が見つかりません。'; end if;
  is_partner_link := proposal.id = '9322fe5e-74a2-43dc-ae6e-b8615af4f455';
  terms := proposal.brief -> 'product_details';
  if p_action in ('request_revision','request_prototype_revision') and
    length(btrim(coalesce(p_feedback,''))) not between 3 and 3000 then raise exception '修正指示は3〜3000文字で入力してください。'; end if;
  if p_action='request_revision' and proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    update public.orxelia_proposals set status='revision_requested',revision_request=btrim(p_feedback),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='approve_development' and proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    update public.orxelia_proposals set status='approved_for_development',approved_at=now(),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='request_prototype_revision' and proposal.status in ('development_ready','awaiting_final_approval') and proposal.prototype_html is not null then
    update public.orxelia_proposals set status='prototype_revision_requested',prototype_revision_request=btrim(p_feedback),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='hold' and proposal.status in ('awaiting_selection','awaiting_first_approval') then
    update public.orxelia_proposals set status='on_hold',updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='request_sales_review' and proposal.status='development_ready'
    and ((coalesce(proposal.test_report->>'passed','false')='true'
      and coalesce(proposal.brief->>'classification','')<>'internal_validation_not_commercial_proposal')
      or (proposal.id='9322fe5e-74a2-43dc-ae6e-b8615af4f455' and proposal.brief#>>'{manual_implementation,kind}'='partner_link')) then
    update public.orxelia_proposals set status='sales_review_requested',sales_review=coalesce(sales_review,'{}'::jsonb)-'recommendation'-'last_researched_at'-'research_plan',updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='approve_sales' and (proposal.status='awaiting_final_approval'
    or (is_partner_link and proposal.status='final_approved'
      and proposal.brief #>> '{sales_launch,stage}' is distinct from 'started'
      and proposal.brief -> 'partner_link_approval_terms' is distinct from terms))
    and proposal.sales_review->>'recommendation' in ('ready','ready_for_approval')
    and (coalesce(proposal.brief->>'classification','')<>'internal_validation_not_commercial_proposal'
      or (proposal.id='9322fe5e-74a2-43dc-ae6e-b8615af4f455' and proposal.brief#>>'{manual_implementation,kind}'='partner_link')) then
    if not coalesce((select eligible and design_revision=coalesce(proposal.revision_number,1)
      from public.orxelia_legal_reviews where proposal_id=p_id order by version desc limit 1),false) then
      raise exception '現在のデザイン版の法務審査を完了してください。';
    end if;
    if is_partner_link and (
      jsonb_typeof(terms -> 'price_yen') is distinct from 'number'
      or coalesce(terms ->> 'terms','') !~ '[^[:space:]]'
      or coalesce(terms ->> 'planned_scope','') not in ('limited','public')
    ) then
      raise exception '料金・契約条件・公開範囲を保存してから第2承認を行ってください。';
    end if;
    update public.orxelia_proposals
    set status='final_approved',final_approved_at=now(),updated_at=now(),
        brief=case when is_partner_link then jsonb_set(brief,'{partner_link_approval_terms}',terms) else brief end
    where id=p_id returning * into proposal;
  else raise exception '現在の段階ではこの操作を行えません。'; end if;
  return proposal;
end $function$;

commit;
