create or replace function public.orxelia_launch_review_status(p_ids uuid[])
returns table(proposal_id uuid, design_revision integer, eligible boolean, can_review boolean)
language sql stable security definer set search_path = ''
as $$
  select p.id, r.design_revision, coalesce(r.eligible,false),
         coalesce(u.raw_app_meta_data->>'orxelia_legal_reviewer'='true',false)
  from public.orxelia_proposals p
  join auth.users u on u.id=p.owner_id
  left join lateral (
    select v.design_revision,v.eligible from public.orxelia_legal_reviews v
    where v.proposal_id=p.id order by v.version desc limit 1
  ) r on true
  where p.owner_id=auth.uid() and p.id=any(p_ids);
$$;

create or replace function public.orxelia_prepare_launch(
  p_id uuid, p_expected_updated_at timestamptz, p_action text, p_input jsonb
) returns public.orxelia_proposals
language plpgsql security definer set search_path = ''
as $$
declare
  proposal public.orxelia_proposals;
  offer jsonb;
  review public.orxelia_legal_reviews;
  note text;
  revision integer;
begin
  select p.* into proposal from public.orxelia_proposals p
    where p.id=p_id and p.owner_id=auth.uid()
      and p.status='awaiting_final_approval'
      and p.brief->>'dashboard_deleted_at' is null for update;
  if not found then raise exception '販売承認待ちの案件を選択してください。'; end if;
  if proposal.updated_at is distinct from p_expected_updated_at then
    raise exception '案件が更新されました。再読み込みしてから保存してください。';
  end if;
  revision := coalesce(proposal.revision_number,1);
  if p_action='save_offer' then
    offer := coalesce(proposal.sales_review->'launch_offer','{}'::jsonb) ||
      jsonb_build_object('price_yen',p_input->'price_yen','currency','JPY',
        'interval',p_input->>'interval','terms',btrim(p_input->>'terms'),
        'public_url',btrim(p_input->>'public_url'));
  elsif p_action='record_review' then
    if not exists (select 1 from auth.users u where u.id=auth.uid()
       and u.raw_app_meta_data->>'orxelia_legal_reviewer'='true') then
      raise exception '法務審査を記録する権限がありません。';
    end if;
    note := btrim(coalesce(p_input->>'note',''));
    if length(note) not between 2 and 2000 then
      raise exception '法務審査で確認した内容を入力してください。';
    end if;
    offer := proposal.sales_review->'launch_offer';
  else
    raise exception '操作を確認してください。';
  end if;
  if jsonb_typeof(offer->'price_yen') is distinct from 'number'
     or coalesce(offer->>'price_yen','') !~ '^[1-9][0-9]{0,11}$'
     or offer->>'currency' is distinct from 'JPY'
     or coalesce(offer->>'interval','') not in ('month','year','one_time')
     or coalesce(offer->>'terms','') !~ '[^[:space:]]'
     or length(offer->>'terms') > 3000
     or coalesce(offer->>'public_url','') !~ '^https://[^[:space:]/?#]+([/?#][^[:space:]]*)?$'
     or length(offer->>'public_url') > 2000 then
    raise exception '料金・課金周期・提供条件・HTTPS公開URLを確認してください。';
  end if;

  if p_action='save_offer' and offer is not distinct from proposal.sales_review->'launch_offer' then
    return proposal;
  end if;

  lock table public.orxelia_legal_reviews in share row exclusive mode;
  select v.* into review from public.orxelia_legal_reviews v
    where v.proposal_id=p_id order by v.version desc limit 1;
  if p_action='record_review' or coalesce(review.eligible,false) then
    insert into public.orxelia_legal_reviews
      (version,proposal_id,reviewer_id,design_revision,checks,risks,eligible)
    select coalesce(max(v.version),0)+1,p_id,auth.uid(),revision,
      case when p_action='record_review' then jsonb_build_object(
        'review_note',note,'offer',offer,
        'prototype_revision',coalesce(proposal.prototype_revision_number,1))
        else jsonb_build_object('reason','launch_offer_changed') end,
      '[]'::jsonb,p_action='record_review'
    from public.orxelia_legal_reviews v;
  end if;
  update public.orxelia_proposals p
    set sales_review=jsonb_set(coalesce(p.sales_review,'{}'::jsonb),'{launch_offer}',offer),
        updated_at=clock_timestamp()
    where p.id=p_id returning p.* into proposal;
  return proposal;
end;
$$;

revoke all on function public.orxelia_launch_review_status(uuid[]) from public, anon;
revoke all on function public.orxelia_prepare_launch(uuid,timestamptz,text,jsonb) from public, anon;
grant execute on function public.orxelia_launch_review_status(uuid[]) to authenticated;
grant execute on function public.orxelia_prepare_launch(uuid,timestamptz,text,jsonb) to authenticated;
