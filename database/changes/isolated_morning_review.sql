-- Isolated PostgreSQL 17 only. Requires proposals, development jobs, important events and Supabase roles.
begin;
-- Existing jobs stay unlinked. A title or a date cannot establish identity.
alter table public.orxelia_development_jobs add column proposal_id uuid
 references public.orxelia_proposals(id);
create index orxelia_development_jobs_proposal_idx
 on public.orxelia_development_jobs(proposal_id) where proposal_id is not null;

-- Keep the existing event keys and precedence. Skip archived or rejected rows
-- before any prototype, test or approval branch can enqueue a notification.
create or replace function public.orxelia_capture_important_event() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare kind text; k text;
begin
 if new.status='rejected' or new.brief->>'dashboard_deleted_at' is not null then
   return new;
 end if;
 if tg_op='INSERT' then
   if new.status in ('awaiting_first_approval','awaiting_final_approval') then kind:='approval'; end if;
 elsif new.prototype_revision_number is distinct from old.prototype_revision_number
   and new.prototype_html is distinct from old.prototype_html then kind:='prototype';
 elsif (new.test_report->>'passed') is distinct from (old.test_report->>'passed')
   and new.test_report ? 'passed' then kind:='test';
 elsif new.status is distinct from old.status and new.status in ('awaiting_first_approval','awaiting_final_approval') then kind:='approval';
 elsif new.status is distinct from old.status and new.status='awaiting_selection' then kind:='proposal';
 end if;
 if kind is not null then
   k:=new.id::text||':'||kind||':'||coalesce(new.prototype_revision_number::text,'0')||':'||
     coalesce(new.status,'')||':'||coalesce(new.test_report->>'passed','');
   insert into public.orxelia_important_events(owner_id,proposal_id,event_type,event_key,title)
    values(new.owner_id,new.id,kind,k,new.title) on conflict(event_key) do nothing;
 end if;
 return new;
end $$;
revoke execute on function public.orxelia_capture_important_event() from public,anon,authenticated;
create or replace trigger orxelia_important_event_trigger after insert or update on public.orxelia_proposals
 for each row execute function public.orxelia_capture_important_event();

create function public.orxelia_review_title(t text) returns text
language sql immutable strict set search_path = pg_catalog as $$
 select regexp_replace(lower(normalize(t,NFKC)), '[[:space:]・‐‑–—_()「」【】]+','','g')
$$;
create table public.orxelia_idea_reviews(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null,
 review_date date not null default (now() at time zone 'Asia/Tokyo')::date,
 candidate_id uuid, title text,
 normalized_title text generated always as (public.orxelia_review_title(title)) stored,
 decision text not null check(decision in ('adopted','rejected','on_hold','no_adoption','incomplete')),
 criteria_version text default '2026-12-27.v1', threshold integer default 80,
 score integer, score_breakdown jsonb, mandatory_checks jsonb,
 evidence jsonb, decision_reason text, brief jsonb not null default '{}',
 created_at timestamptz not null default clock_timestamp(),
 outcome text check(outcome in ('adopted','rejected','on_hold','duplicate','incomplete','title_length_invalid','no_adoption')),
 finalized_at timestamptz,
 unique(owner_id,id),
 check ((outcome is null) = (finalized_at is null))
);
alter table public.orxelia_idea_reviews enable row level security;
revoke all on public.orxelia_idea_reviews from public,anon,authenticated,service_role;
grant select, insert(id,owner_id,review_date,candidate_id,title,decision,criteria_version,threshold,
 score,score_breakdown,mandatory_checks,evidence,decision_reason,brief)
 on public.orxelia_idea_reviews to service_role;
-- service_role normally has BYPASSRLS. Support isolated non-bypass roles as well.
create policy review_read on public.orxelia_idea_reviews for select to service_role using(true);
create policy review_add on public.orxelia_idea_reviews for insert to service_role with check(outcome is null);
create unique index morning_one_day on public.orxelia_idea_reviews(owner_id,review_date) where outcome='adopted';
create unique index morning_one_candidate on public.orxelia_idea_reviews(owner_id,candidate_id) where outcome='adopted';
create unique index morning_one_title on public.orxelia_idea_reviews(owner_id,normalized_title) where outcome='adopted';
alter table public.orxelia_proposals add column adoption_review_id uuid unique,
 add constraint proposal_review_owner foreign key(owner_id,adoption_review_id)
 references public.orxelia_idea_reviews(owner_id,id);
-- Prevent new daily inserts without a finalized matching review. Existing rows are untouched.
create function public.orxelia_check_morning_insert() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if new.brief->>'source' in ('daily_researched_idea','official_morning_review')
    or new.adoption_review_id is not null then
   if not exists(select from public.orxelia_idea_reviews r where r.id=new.adoption_review_id
     and r.owner_id=new.owner_id and r.title=new.title and r.outcome='adopted')
   then raise exception 'finalized morning review required'; end if;
 end if;
 return new;
end $$;
revoke execute on function public.orxelia_check_morning_insert() from public,anon,authenticated;
create trigger check_morning_insert before insert on public.orxelia_proposals
 for each row execute function public.orxelia_check_morning_insert();

-- The existing archive RPC resets every restored row to on_hold.
create function public.orxelia_restore_rejected() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
 if old.brief->>'dashboard_deleted_at' is not null and new.brief->>'dashboard_deleted_at' is null
    and old.brief->>'dashboard_previous_status'='rejected' and new.status='on_hold'
 then new.status:='rejected'; end if;
 return new;
end $$;
revoke execute on function public.orxelia_restore_rejected() from public,anon,authenticated;
create trigger restore_rejected before update of brief on public.orxelia_proposals
 for each row execute function public.orxelia_restore_rejected();

create function public.finalize_morning_review(p_review_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
 r public.orxelia_idea_reviews%rowtype;
 pid uuid;
 required_checks constant text[]:=array[
 'paid_competitor_confirmed','usage_evidence_confirmed','free_alternative_compared',
 'switching_reason_verified','customer_acquisition_verified','recurring_profit_verified',
 'initial_cost_within_3000_jpy','fixed_cost_before_revenue_zero','single_operator_feasible',
 'legal_risk_checked','duplicate_checked'];
 valid_scores boolean;
begin
 select * into strict r from public.orxelia_idea_reviews where id=p_review_id for update;
 if r.outcome is null then
   perform pg_advisory_xact_lock(hashtextextended(r.owner_id::text,413));
   select bool_and(coalesce(jsonb_typeof(r.score_breakdown->k)='number'
     and (r.score_breakdown->>k) ~ '^[0-9]{1,2}$'
     and (r.score_breakdown->k) between to_jsonb(lo) and to_jsonb(hi),false))
     and sum(case when (r.score_breakdown->>k) ~ '^[0-9]{1,2}$' then (r.score_breakdown->>k)::int end)=r.score
   into valid_scores from (values ('first_revenue',16,25),('competitive_advantage',12,20),
     ('acquisition',12,20),('recurring_profit',12,20),('operability',10,15)) s(k,lo,hi);
   if r.decision <> 'adopted' then
     r.outcome:=r.decision;
   elsif (char_length(btrim(r.title)) between 1 and 180 and char_length(r.title) <= 180) is not true then
     r.outcome:='title_length_invalid';
   elsif (r.criteria_version='2026-12-27.v1' and r.threshold=80 and r.score between 80 and 100
     and valid_scores and r.candidate_id is not null and r.normalized_title<>''
     and jsonb_typeof(r.brief)='object' and jsonb_typeof(r.mandatory_checks)='object'
     and not exists(select from unnest(required_checks) as t(k)
        where (r.mandatory_checks->>k) is distinct from 'pass')
     and jsonb_typeof(r.evidence)='object' and jsonb_typeof(r.evidence->'sources')='array'
     and jsonb_typeof(r.evidence->'sources'->0)='string'
     and btrim(r.evidence->'sources'->>0)<>''
     and btrim(r.decision_reason)<>'') is not true then
     r.outcome:='incomplete';
   elsif exists(select from public.orxelia_idea_reviews h where h.owner_id=r.owner_id
     and h.id<>r.id and ((h.review_date=r.review_date and h.outcome='adopted')
     or ((h.candidate_id=r.candidate_id or h.normalized_title=r.normalized_title)
         and (h.outcome in ('adopted','on_hold','rejected') or h.decision in ('on_hold','rejected')))))
     or exists(select from public.orxelia_proposals p where p.owner_id=r.owner_id
                and public.orxelia_review_title(p.title)=r.normalized_title) then
     r.outcome:='duplicate';
   else
     r.outcome:='adopted';
   end if;
   update public.orxelia_idea_reviews set outcome=r.outcome,finalized_at=clock_timestamp() where id=r.id;
   if r.outcome='adopted' then
     insert into public.orxelia_proposals(id,owner_id,title,status,design_status,brief,adoption_review_id)
     values(gen_random_uuid(),r.owner_id,r.title,'awaiting_selection','pending',
       jsonb_build_object('source','official_morning_review','research_date',r.review_date,
         'problem',r.brief->>'problem','target',r.brief->>'target','solution',r.brief->>'solution',
         'references',r.evidence->'sources','competitive_position',r.brief->>'competitive_position',
         'adoption_evidence',r.evidence,'adoption',jsonb_build_object('review_id',r.id,
         'score',r.score,'decision',r.outcome,'criteria_version',r.criteria_version,'threshold',r.threshold)),r.id)
       returning id into strict pid;
   end if;
 elsif r.outcome='adopted' then
   select id into strict pid from public.orxelia_proposals where adoption_review_id=r.id;
 end if;
 return jsonb_build_object('review_id',r.id,'outcome',r.outcome,'proposal_id',pid,
   'score',r.score,'threshold',r.threshold,'criteria_version',r.criteria_version);
end $$;
revoke all on function public.finalize_morning_review(uuid) from public,anon,authenticated;
grant execute on function public.finalize_morning_review(uuid) to service_role;
commit;
