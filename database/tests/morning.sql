begin;
set local role service_role;
do $$
declare
 own uuid:=gen_random_uuid(); rid uuid; res jsonb; n int; prev int; t text; c text;
 checks jsonb:= '{"paid_competitor_confirmed":"pass","usage_evidence_confirmed":"pass","free_alternative_compared":"pass","switching_reason_verified":"pass","customer_acquisition_verified":"pass","recurring_profit_verified":"pass","initial_cost_within_3000_jpy":"pass","fixed_cost_before_revenue_zero":"pass","single_operator_feasible":"pass","legal_risk_checked":"pass","duplicate_checked":"pass"}';
 points jsonb:='{"first_revenue":20,"competitive_advantage":16,"acquisition":16,"recurring_profit":16,"operability":12}';
begin
 foreach c in array array['A01','A02','A03','A04','A05','A06','A07','A08','A09','A10','B01','B05','B06','B09','missing','unknown','floor','above_max','bad_sum','wrong_version'] loop
  n:=coalesce(n,0)+1;
  t:=case when c='B01' then 'Ａ ０５' else c end;
  select count(*) into prev from public.orxelia_proposals where owner_id=own;
  if c in ('B05','B06') then
   insert into public.orxelia_idea_reviews(owner_id,title,decision)
    values(own,t,case when c='B05' then 'rejected' else 'on_hold' end) returning id into rid;
   perform public.finalize_morning_review(rid);
  end if;
  if c='A03' then
   begin
    insert into public.orxelia_proposals(owner_id,title,status,design_status,brief)
    values(own,t,'awaiting_selection','pending','{"source":"daily_researched_idea"}');
    raise exception 'ungated insert';
   exception when raise_exception then
    if sqlerrm<>'finalized morning review required' then raise; end if;
   end;
  else
   insert into public.orxelia_idea_reviews(owner_id,review_date,title,candidate_id,decision,score,
      threshold,criteria_version,mandatory_checks,score_breakdown,evidence,decision_reason,brief)
   values(own,date '2026-01-01'+n,t,gen_random_uuid(),
     case c when 'A01' then 'no_adoption' when 'A02' then 'rejected' else 'adopted' end,
     case c when 'A04' then 79 when 'A07' then 100 when 'A10' then 81 when 'above_max' then 86 when 'bad_sum' then 91 else 80 end,
     case when c<>'A08' then 80 end,
     case when c='wrong_version' then 'old' when c<>'A09' then '2026-12-27.v1' end,
     case c when 'A06' then checks||'{"duplicate_checked":"fail"}' when 'missing' then checks-'duplicate_checked'
       when 'unknown' then checks||'{"duplicate_checked":"unknown"}' else checks end,
     case c when 'A04' then points||'{"first_revenue":19}' when 'A10' then points||'{"first_revenue":21}'
       when 'floor' then points||'{"first_revenue":25,"acquisition":11}'
       when 'above_max' then points||'{"first_revenue":26}'
       when 'A07' then '{"first_revenue":25,"competitive_advantage":20,"acquisition":20,"recurring_profit":20,"operability":15}'::jsonb else points end,
     case when c<>'A07' then '{"sources":["https://example.invalid"]}'::jsonb end,'fixture','{"verdict":"prototype"}')
    returning id into rid;
   res:=public.finalize_morning_review(rid);
   if res->>'outcome' is distinct from (case when c in ('A05','A10','B09') then 'adopted'
      when c='A01' then 'no_adoption' when c='A02' then 'rejected' when c in ('B01','B05','B06') then 'duplicate'
      else 'incomplete' end) then raise exception '% %',c,res; end if;
   if c='B09' and res is distinct from public.finalize_morning_review(rid) then raise exception 'retry mismatch'; end if;
  end if;
  if (select count(*) from public.orxelia_proposals where owner_id=own)<>prev+(c in ('A05','A10','B09'))::int then raise exception '% count',c; end if;
  raise notice '% PASS',c;
 end loop;
end $$;
rollback;
