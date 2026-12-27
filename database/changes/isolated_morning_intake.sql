-- PostgreSQL 17. Apply after isolated_morning_review.sql.
begin;
-- NULL run_id is reserved for historical records / the pre-existing API.
alter table public.orxelia_idea_reviews add column run_id uuid;
create unique index morning_daily_input
 on public.orxelia_idea_reviews(owner_id,review_date,candidate_id) nulls not distinct
 where run_id is not null;
create index morning_run_lookup on public.orxelia_idea_reviews(owner_id,review_date,run_id);
grant insert(run_id) on public.orxelia_idea_reviews to service_role;

-- A repeated candidate on a given JST day reuses its original review, even under
-- a different scheduler run. Never overwrite an already recorded decision.
create function public.record_morning_review(p_input jsonb) returns jsonb
language plpgsql security invoker set search_path=pg_catalog as $$
declare
 r public.orxelia_idea_reviews%rowtype;
 a uuid := (p_input->>'owner_id')::uuid;
 d date := (p_input->>'review_date')::date;
 run uuid := (p_input->>'run_id')::uuid;
 candidate uuid := (p_input->>'candidate_id')::uuid;
 details jsonb := coalesce(p_input->'brief','{}'::jsonb);
begin
 if a is null or d is null or run is null or
    (p_input->>'decision' in ('adopted','rejected','on_hold')) is not true then
   raise exception 'invalid review' using errcode='22023';
 end if;
 if candidate is null and (p_input->>'decision'='rejected'
    and p_input->>'decision_reason'='当日審査対象の候補なし'
    and p_input->>'title' is null and p_input->>'score' is null) is not true then
   raise exception 'invalid empty review' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(a::text,413));
 if exists(select from public.orxelia_idea_reviews h where h.owner_id=a and h.run_id is not null
    and ((h.run_id=run and h.review_date<>d) or
         (h.review_date=d and (h.candidate_id is null)<>(candidate is null)))) then
    raise exception 'inconsistent run' using errcode='PT409';
 end if;
 select * into r from public.orxelia_idea_reviews h where h.owner_id=a and h.review_date=d
   and h.run_id is not null and h.candidate_id is not distinct from candidate;
 if found then
   if row(r.title,r.score,r.score_breakdown,r.mandatory_checks,r.evidence,r.decision,r.decision_reason,r.brief)
      is distinct from row(p_input->>'title',(p_input->>'score')::integer,p_input->'score_breakdown',
        p_input->'mandatory_checks',p_input->'evidence',p_input->>'decision',p_input->>'decision_reason',details) then
     raise exception 'review content conflict' using errcode='PT409';
   end if;
 else
   if d<>(clock_timestamp() at time zone 'Asia/Tokyo')::date then
     raise exception 'outside current JST day' using errcode='22023';
   end if;
   insert into public.orxelia_idea_reviews(owner_id,review_date,run_id,candidate_id,title,score,
     score_breakdown,mandatory_checks,evidence,decision,decision_reason,brief,criteria_version,threshold)
   values(a,d,run,candidate,p_input->>'title',(p_input->>'score')::integer,p_input->'score_breakdown',
     p_input->'mandatory_checks',p_input->'evidence',p_input->>'decision',p_input->>'decision_reason',
     details,'2026-12-27.v1',80) returning * into strict r;
 end if;
 return jsonb_build_object('review_id',r.id,'review_date',r.review_date,'run_id',r.run_id,
   'normalized_title',r.normalized_title);
end $$;

-- Separate read after commit. Do not expose the underlying evidence or any other owner's data.
create function public.read_morning_result(p_owner_id uuid,p_review_id uuid) returns jsonb
language sql stable security invoker set search_path=pg_catalog as $$
 select jsonb_build_object('review_date',r.review_date,'run_id',r.run_id,'review_id',r.id,
   'candidate_id',r.candidate_id,'decision',r.decision,'outcome',r.outcome,'proposal_id',p.id,
   'score',r.score,'criteria_version',r.criteria_version,'threshold',r.threshold)
 from public.orxelia_idea_reviews r left join public.orxelia_proposals p
   on p.adoption_review_id=r.id and p.owner_id=r.owner_id
 where r.owner_id=p_owner_id and r.id=p_review_id and r.run_id is not null and r.finalized_at is not null
$$;
revoke all on function public.record_morning_review(jsonb), public.read_morning_result(uuid,uuid)
 from public,anon,authenticated;
grant execute on function public.record_morning_review(jsonb), public.read_morning_result(uuid,uuid)
 to service_role;
commit;
