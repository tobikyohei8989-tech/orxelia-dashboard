-- Keep the existing sales approval and legal checks.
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
  offer jsonb;
  screening jsonb;
  screen_count integer;
begin
  if auth.uid() is null then raise exception 'ログインが必要です。'; end if;
  select * into proposal from public.orxelia_proposals where id=p_id and owner_id=auth.uid()
    and brief->>'dashboard_deleted_at' is null for update;
  if not found then raise exception '対象の案件が見つかりません。'; end if;
  is_partner_link := proposal.id = '9322fe5e-74a2-43dc-ae6e-b8615af4f455';
  terms := proposal.brief -> 'product_details';
  offer := proposal.sales_review -> 'launch_offer';
  if p_action in ('request_revision','request_prototype_revision') and
    length(btrim(coalesce(p_feedback,''))) not between 3 and 3000 then raise exception '修正指示は3〜3000文字で入力してください。'; end if;
  if p_action='screen_product_name' and proposal.status='awaiting_first_approval' then
    screening := p_feedback::jsonb;
    if coalesce(screening->>'source_url','') !~ '^https://[^[:space:]]+ proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    update public.orxelia_proposals set status='revision_requested',revision_request=btrim(p_feedback),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='approve_development' and proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    if p_feedback is not null and not exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(proposal.brief->'name_candidates')='array'
        then proposal.brief->'name_candidates' else '[]'::jsonb end) candidate
      where candidate->>'name'=btrim(p_feedback) and candidate->>'status'='screened'
        and coalesce(candidate->>'evidence','') ~ '[^[:space:]]'
    ) then raise exception '候補名と事前確認の記録を確認してください。'; end if;
    update public.orxelia_proposals set status='approved_for_development',approved_at=now(),updated_at=now(),
      brief=case when p_feedback is null then brief else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_product_name}',to_jsonb(btrim(p_feedback))) end
    where id=p_id returning * into proposal;
  elsif p_action='request_prototype_revision' and proposal.status in ('development_ready','awaiting_final_approval') and proposal.prototype_html is not null then
    update public.orxelia_proposals set status='prototype_revision_requested',prototype_revision_request=btrim(p_feedback),sales_review=coalesce(sales_review,'{}'::jsonb)-'launch_checks'-'recommendation',updated_at=now() where id=p_id returning * into proposal;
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
    if not is_partner_link and (
      jsonb_typeof(offer->'price_yen') is distinct from 'number'
      or coalesce(offer->>'price_yen','') !~ '^[1-9][0-9]{0,11}
      coalesce(proposal.test_report->>'passed','false') <> 'true'
      or coalesce(proposal.brief->>'product_page_html','') !~ '[^[:space:]]'
      or exists (
        select 1 from unnest(array['mobile_core','access','terms','billing']) as required(check_key)
        where coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'status'],'')
          not in ('passed','not_applicable')
          or coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'evidence'],'') !~ '[^[:space:]]'
      )
    ) then
      raise exception '販売前の確認記録を完了してください。';
    end if;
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
        brief=case when is_partner_link then jsonb_set(brief,'{partner_link_approval_terms}',terms) else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_launch_snapshot}',jsonb_build_object(
          'approved_at',now(),
          'name',coalesce(nullif(brief->>'approved_product_name',''),nullif(proposal.display_name,''),proposal.title),
          'prototype_revision',coalesce(proposal.prototype_revision_number,1),
          'prototype_digest',md5(proposal.prototype_html),
          'product_page_digest',md5(brief->>'product_page_html'),
          'offer',proposal.sales_review->'launch_offer',
          'checks',proposal.sales_review->'launch_checks'
        )) end
    where id=p_id returning * into proposal;
  else raise exception '現在の段階ではこの操作を行えません。'; end if;
  return proposal;
end $function$;

      or length(coalesce(screening->>'source_url','')) > 1000
      or coalesce(screening->>'checked_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2} proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    update public.orxelia_proposals set status='revision_requested',revision_request=btrim(p_feedback),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='approve_development' and proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    if p_feedback is not null and not exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(proposal.brief->'name_candidates')='array'
        then proposal.brief->'name_candidates' else '[]'::jsonb end) candidate
      where candidate->>'name'=btrim(p_feedback) and candidate->>'status'='screened'
        and coalesce(candidate->>'evidence','') ~ '[^[:space:]]'
    ) then raise exception '候補名と事前確認の記録を確認してください。'; end if;
    update public.orxelia_proposals set status='approved_for_development',approved_at=now(),updated_at=now(),
      brief=case when p_feedback is null then brief else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_product_name}',to_jsonb(btrim(p_feedback))) end
    where id=p_id returning * into proposal;
  elsif p_action='request_prototype_revision' and proposal.status in ('development_ready','awaiting_final_approval') and proposal.prototype_html is not null then
    update public.orxelia_proposals set status='prototype_revision_requested',prototype_revision_request=btrim(p_feedback),sales_review=coalesce(sales_review,'{}'::jsonb)-'launch_checks'-'recommendation',updated_at=now() where id=p_id returning * into proposal;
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
    if not is_partner_link and (
      coalesce(proposal.test_report->>'passed','false') <> 'true'
      or coalesce(proposal.brief->>'product_page_html','') !~ '[^[:space:]]'
      or exists (
        select 1 from unnest(array['mobile_core','access','terms','billing']) as required(check_key)
        where coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'status'],'')
          not in ('passed','not_applicable')
          or coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'evidence'],'') !~ '[^[:space:]]'
      )
    ) then
      raise exception '販売前の確認記録を完了してください。';
    end if;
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
        brief=case when is_partner_link then jsonb_set(brief,'{partner_link_approval_terms}',terms) else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_launch_snapshot}',jsonb_build_object(
          'approved_at',now(),
          'name',coalesce(nullif(brief->>'approved_product_name',''),nullif(proposal.display_name,''),proposal.title),
          'prototype_revision',coalesce(proposal.prototype_revision_number,1),
          'prototype_digest',md5(proposal.prototype_html),
          'product_page_digest',md5(brief->>'product_page_html'),
          'offer',proposal.sales_review->'launch_offer',
          'checks',proposal.sales_review->'launch_checks'
        )) end
    where id=p_id returning * into proposal;
  else raise exception '現在の段階ではこの操作を行えません。'; end if;
  return proposal;
end $function$;

      or (screening->>'checked_on')::date > (now() at time zone 'Asia/Tokyo')::date
      or length(btrim(coalesce(screening->>'scope',''))) not between 2 and 300
      or length(btrim(coalesce(screening->>'notes',''))) not between 2 and 1000
    then raise exception '出典・確認日・対象役務・確認結果を入力してください。'; end if;
    select count(*) into screen_count
    from jsonb_array_elements(coalesce(proposal.brief->'name_candidates','[]'::jsonb)) candidate
    where candidate->>'name'=screening->>'name' and candidate->>'status'='pending';
    if screen_count<>1 then raise exception '調査待ちの候補名を選んでください。'; end if;
    update public.orxelia_proposals
    set brief=jsonb_set(brief,'{name_candidates}',(
      select jsonb_agg(case when candidate->>'name'=screening->>'name'
        then candidate||jsonb_build_object('status','screened','source_url',screening->>'source_url',
          'checked_on',screening->>'checked_on','scope',screening->>'scope',
          'evidence',concat_ws(' ／ ',screening->>'checked_on',screening->>'scope',screening->>'notes',screening->>'source_url'))
        else candidate end order by position)
      from jsonb_array_elements(brief->'name_candidates') with ordinality as entries(candidate,position)
    )),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='request_revision' and proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    update public.orxelia_proposals set status='revision_requested',revision_request=btrim(p_feedback),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='approve_development' and proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    if p_feedback is not null and not exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(proposal.brief->'name_candidates')='array'
        then proposal.brief->'name_candidates' else '[]'::jsonb end) candidate
      where candidate->>'name'=btrim(p_feedback) and candidate->>'status'='screened'
        and coalesce(candidate->>'evidence','') ~ '[^[:space:]]'
    ) then raise exception '候補名と事前確認の記録を確認してください。'; end if;
    update public.orxelia_proposals set status='approved_for_development',approved_at=now(),updated_at=now(),
      brief=case when p_feedback is null then brief else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_product_name}',to_jsonb(btrim(p_feedback))) end
    where id=p_id returning * into proposal;
  elsif p_action='request_prototype_revision' and proposal.status in ('development_ready','awaiting_final_approval') and proposal.prototype_html is not null then
    update public.orxelia_proposals set status='prototype_revision_requested',prototype_revision_request=btrim(p_feedback),sales_review=coalesce(sales_review,'{}'::jsonb)-'launch_checks'-'recommendation',updated_at=now() where id=p_id returning * into proposal;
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
    if not is_partner_link and (
      coalesce(proposal.test_report->>'passed','false') <> 'true'
      or coalesce(proposal.brief->>'product_page_html','') !~ '[^[:space:]]'
      or exists (
        select 1 from unnest(array['mobile_core','access','terms','billing']) as required(check_key)
        where coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'status'],'')
          not in ('passed','not_applicable')
          or coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'evidence'],'') !~ '[^[:space:]]'
      )
    ) then
      raise exception '販売前の確認記録を完了してください。';
    end if;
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
        brief=case when is_partner_link then jsonb_set(brief,'{partner_link_approval_terms}',terms) else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_launch_snapshot}',jsonb_build_object(
          'approved_at',now(),
          'name',coalesce(nullif(brief->>'approved_product_name',''),nullif(proposal.display_name,''),proposal.title),
          'prototype_revision',coalesce(proposal.prototype_revision_number,1),
          'prototype_digest',md5(proposal.prototype_html),
          'product_page_digest',md5(brief->>'product_page_html'),
          'offer',proposal.sales_review->'launch_offer',
          'checks',proposal.sales_review->'launch_checks'
        )) end
    where id=p_id returning * into proposal;
  else raise exception '現在の段階ではこの操作を行えません。'; end if;
  return proposal;
end $function$;

      or offer->>'currency' is distinct from 'JPY'
      or coalesce(offer->>'interval','') not in ('month','year','one_time')
      or coalesce(offer->>'terms','') !~ '[^[:space:]]'
    ) then raise exception '確定価格・通貨・課金周期・提供条件を入力してください。'; end if;
    if not is_partner_link and (
      coalesce(proposal.test_report->>'passed','false') <> 'true'
      or coalesce(proposal.brief->>'product_page_html','') !~ '[^[:space:]]'
      or exists (
        select 1 from unnest(array['mobile_core','access','terms','billing']) as required(check_key)
        where coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'status'],'')
          not in ('passed','not_applicable')
          or coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'evidence'],'') !~ '[^[:space:]]'
      )
    ) then
      raise exception '販売前の確認記録を完了してください。';
    end if;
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
        brief=case when is_partner_link then jsonb_set(brief,'{partner_link_approval_terms}',terms) else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_launch_snapshot}',jsonb_build_object(
          'approved_at',now(),
          'name',coalesce(nullif(brief->>'approved_product_name',''),nullif(proposal.display_name,''),proposal.title),
          'prototype_revision',coalesce(proposal.prototype_revision_number,1),
          'prototype_digest',md5(proposal.prototype_html),
          'product_page_digest',md5(brief->>'product_page_html'),
          'offer',proposal.sales_review->'launch_offer',
          'checks',proposal.sales_review->'launch_checks'
        )) end
    where id=p_id returning * into proposal;
  else raise exception '現在の段階ではこの操作を行えません。'; end if;
  return proposal;
end $function$;

      or length(coalesce(screening->>'source_url','')) > 1000
      or coalesce(screening->>'checked_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2} proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    update public.orxelia_proposals set status='revision_requested',revision_request=btrim(p_feedback),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='approve_development' and proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    if p_feedback is not null and not exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(proposal.brief->'name_candidates')='array'
        then proposal.brief->'name_candidates' else '[]'::jsonb end) candidate
      where candidate->>'name'=btrim(p_feedback) and candidate->>'status'='screened'
        and coalesce(candidate->>'evidence','') ~ '[^[:space:]]'
    ) then raise exception '候補名と事前確認の記録を確認してください。'; end if;
    update public.orxelia_proposals set status='approved_for_development',approved_at=now(),updated_at=now(),
      brief=case when p_feedback is null then brief else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_product_name}',to_jsonb(btrim(p_feedback))) end
    where id=p_id returning * into proposal;
  elsif p_action='request_prototype_revision' and proposal.status in ('development_ready','awaiting_final_approval') and proposal.prototype_html is not null then
    update public.orxelia_proposals set status='prototype_revision_requested',prototype_revision_request=btrim(p_feedback),sales_review=coalesce(sales_review,'{}'::jsonb)-'launch_checks'-'recommendation',updated_at=now() where id=p_id returning * into proposal;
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
    if not is_partner_link and (
      coalesce(proposal.test_report->>'passed','false') <> 'true'
      or coalesce(proposal.brief->>'product_page_html','') !~ '[^[:space:]]'
      or exists (
        select 1 from unnest(array['mobile_core','access','terms','billing']) as required(check_key)
        where coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'status'],'')
          not in ('passed','not_applicable')
          or coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'evidence'],'') !~ '[^[:space:]]'
      )
    ) then
      raise exception '販売前の確認記録を完了してください。';
    end if;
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
        brief=case when is_partner_link then jsonb_set(brief,'{partner_link_approval_terms}',terms) else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_launch_snapshot}',jsonb_build_object(
          'approved_at',now(),
          'name',coalesce(nullif(brief->>'approved_product_name',''),nullif(proposal.display_name,''),proposal.title),
          'prototype_revision',coalesce(proposal.prototype_revision_number,1),
          'prototype_digest',md5(proposal.prototype_html),
          'product_page_digest',md5(brief->>'product_page_html'),
          'offer',proposal.sales_review->'launch_offer',
          'checks',proposal.sales_review->'launch_checks'
        )) end
    where id=p_id returning * into proposal;
  else raise exception '現在の段階ではこの操作を行えません。'; end if;
  return proposal;
end $function$;

      or (screening->>'checked_on')::date > (now() at time zone 'Asia/Tokyo')::date
      or length(btrim(coalesce(screening->>'scope',''))) not between 2 and 300
      or length(btrim(coalesce(screening->>'notes',''))) not between 2 and 1000
    then raise exception '出典・確認日・対象役務・確認結果を入力してください。'; end if;
    select count(*) into screen_count
    from jsonb_array_elements(coalesce(proposal.brief->'name_candidates','[]'::jsonb)) candidate
    where candidate->>'name'=screening->>'name' and candidate->>'status'='pending';
    if screen_count<>1 then raise exception '調査待ちの候補名を選んでください。'; end if;
    update public.orxelia_proposals
    set brief=jsonb_set(brief,'{name_candidates}',(
      select jsonb_agg(case when candidate->>'name'=screening->>'name'
        then candidate||jsonb_build_object('status','screened','source_url',screening->>'source_url',
          'checked_on',screening->>'checked_on','scope',screening->>'scope',
          'evidence',concat_ws(' ／ ',screening->>'checked_on',screening->>'scope',screening->>'notes',screening->>'source_url'))
        else candidate end order by position)
      from jsonb_array_elements(brief->'name_candidates') with ordinality as entries(candidate,position)
    )),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='request_revision' and proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    update public.orxelia_proposals set status='revision_requested',revision_request=btrim(p_feedback),updated_at=now() where id=p_id returning * into proposal;
  elsif p_action='approve_development' and proposal.status='awaiting_first_approval' and proposal.design_status='ready' then
    if p_feedback is not null and not exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(proposal.brief->'name_candidates')='array'
        then proposal.brief->'name_candidates' else '[]'::jsonb end) candidate
      where candidate->>'name'=btrim(p_feedback) and candidate->>'status'='screened'
        and coalesce(candidate->>'evidence','') ~ '[^[:space:]]'
    ) then raise exception '候補名と事前確認の記録を確認してください。'; end if;
    update public.orxelia_proposals set status='approved_for_development',approved_at=now(),updated_at=now(),
      brief=case when p_feedback is null then brief else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_product_name}',to_jsonb(btrim(p_feedback))) end
    where id=p_id returning * into proposal;
  elsif p_action='request_prototype_revision' and proposal.status in ('development_ready','awaiting_final_approval') and proposal.prototype_html is not null then
    update public.orxelia_proposals set status='prototype_revision_requested',prototype_revision_request=btrim(p_feedback),sales_review=coalesce(sales_review,'{}'::jsonb)-'launch_checks'-'recommendation',updated_at=now() where id=p_id returning * into proposal;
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
    if not is_partner_link and (
      coalesce(proposal.test_report->>'passed','false') <> 'true'
      or coalesce(proposal.brief->>'product_page_html','') !~ '[^[:space:]]'
      or exists (
        select 1 from unnest(array['mobile_core','access','terms','billing']) as required(check_key)
        where coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'status'],'')
          not in ('passed','not_applicable')
          or coalesce(proposal.sales_review #>> array['launch_checks',required.check_key,'evidence'],'') !~ '[^[:space:]]'
      )
    ) then
      raise exception '販売前の確認記録を完了してください。';
    end if;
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
        brief=case when is_partner_link then jsonb_set(brief,'{partner_link_approval_terms}',terms) else jsonb_set(coalesce(brief,'{}'::jsonb),'{approved_launch_snapshot}',jsonb_build_object(
          'approved_at',now(),
          'name',coalesce(nullif(brief->>'approved_product_name',''),nullif(proposal.display_name,''),proposal.title),
          'prototype_revision',coalesce(proposal.prototype_revision_number,1),
          'prototype_digest',md5(proposal.prototype_html),
          'product_page_digest',md5(brief->>'product_page_html'),
          'offer',proposal.sales_review->'launch_offer',
          'checks',proposal.sales_review->'launch_checks'
        )) end
    where id=p_id returning * into proposal;
  else raise exception '現在の段階ではこの操作を行えません。'; end if;
  return proposal;
end $function$;
