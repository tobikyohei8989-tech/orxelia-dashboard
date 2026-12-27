begin;
do $$
declare
 own uuid:=gen_random_uuid(); rid uuid; pid uuid; res jsonb; t text; hidden text;
 checks jsonb:='{"paid_competitor_confirmed":"pass","usage_evidence_confirmed":"pass","free_alternative_compared":"pass","switching_reason_verified":"pass","customer_acquisition_verified":"pass","recurring_profit_verified":"pass","initial_cost_within_3000_jpy":"pass","fixed_cost_before_revenue_zero":"pass","single_operator_feasible":"pass","legal_risk_checked":"pass","duplicate_checked":"pass"}';
begin
 if to_regclass('public.orxelia_development_jobs_proposal_idx') is null then raise exception 'index missing'; end if;
 begin
   insert into public.orxelia_development_jobs(owner_id,report_date,project,proposal_id)
     values(own,current_date,'invalid',gen_random_uuid());
   raise exception 'FK missing';
 exception when foreign_key_violation then null; end;
 foreach t in array array[repeat('あ',180),repeat('い',181),repeat('う',180)||' ','   '] loop
   insert into public.orxelia_idea_reviews(owner_id,title,candidate_id,decision,score,score_breakdown,
      mandatory_checks,evidence,decision_reason)
    values(own,t,gen_random_uuid(),'adopted',80,
     '{"first_revenue":20,"competitive_advantage":16,"acquisition":16,"recurring_profit":16,"operability":12}',
     checks,'{"sources":["fixture"]}','fixture') returning id into rid;
   res:=public.finalize_morning_review(rid);
   if char_length(t)=180 then
     pid:=(res->>'proposal_id')::uuid;
     if not exists(select from public.orxelia_proposals where id=pid and title=t) then raise exception '180';end if;
   elsif res->>'outcome' is distinct from 'title_length_invalid' or res->>'proposal_id' is not null
      or exists(select from public.orxelia_proposals where adoption_review_id=rid) then raise exception 'invalid title accepted';end if;
   if res is distinct from public.finalize_morning_review(rid) then raise exception 'inconsistent replay';end if;
   raise notice 'title length %, trimmed %, outcome % PASS',char_length(t),char_length(btrim(t)),res->>'outcome';
 end loop;
 insert into public.orxelia_development_jobs(owner_id,report_date,project,proposal_id)
    values(own,current_date,'valid',pid);
 raise notice 'proposal FK valid/invalid, index PASS';
 foreach hidden in array array['rejected','archived'] loop
   update public.orxelia_proposals set status=case when hidden='rejected' then 'rejected' else 'awaiting_first_approval' end,
      brief=case when hidden='archived' then '{"dashboard_deleted_at":"today"}'::jsonb else '{}'::jsonb end,
      test_report=null where id=pid;
   update public.orxelia_proposals set prototype_html=hidden,prototype_revision_number=prototype_revision_number+1 where id=pid;
   update public.orxelia_proposals set test_report='{"passed":true}' where id=pid;
   if exists(select from public.orxelia_important_events where proposal_id=pid) then raise exception 'event leaked';end if;
   raise notice '% prototype/test events=0 PASS',hidden;
 end loop;
 update public.orxelia_proposals set status='awaiting_final_approval',brief='{}' where id=pid;
 update public.orxelia_proposals set prototype_html='new',prototype_revision_number=4 where id=pid;
 update public.orxelia_proposals set test_report='{"passed":false}' where id=pid;
 if (select array_agg(event_type order by event_type) from public.orxelia_important_events where proposal_id=pid)
   is distinct from array['approval','prototype','test'] then raise exception 'positive controls'; end if;
 raise notice 'normal approval/prototype/test events=3 PASS';
end $$;
rollback;
