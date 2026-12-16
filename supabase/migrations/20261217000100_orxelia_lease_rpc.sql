create function public.orxelia_lease(p_id uuid,p_actor text,p_action text,
 p_version integer default null,p_result jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 x public.orxelia_proposals%rowtype;
 ts timestamptz;
 meta jsonb;
 step text;
 seconds integer;
 wait_seconds integer;
begin
 if nullif(trim(p_actor),'') is null then raise exception 'actor required'; end if;
 select * into strict x from public.orxelia_proposals where id=p_id for update;
 ts:=clock_timestamp();
 meta:=coalesce(x.evidence_payload,'{}');
 step:=coalesce(x.resume_step,'prototype');
 if p_action='claim' then
   if x.lock_expires_at>ts then return '{"status":"SKIPPED_LOCKED"}'; end if;
   if x.consecutive_error_count>=2 then return '{"status":"STOPPED"}'; end if;
   if x.status is distinct from 'development_ready' or step='approval' then return '{"status":"INELIGIBLE"}'; end if;
   wait_seconds:=greatest(0,extract(epoch from ts-(meta->>'wait_since')::timestamptz)::integer);
   update public.orxelia_proposals set locked_by=p_actor,lock_version=lock_version+1,
    lock_expires_at=ts+interval '25 minutes',resume_step=step,
    external_wait_sec=external_wait_sec+case when meta->>'wait'='external' then wait_seconds else 0 end,
    approval_wait_sec=approval_wait_sec+case when meta->>'wait'='approval' then wait_seconds else 0 end,
    evidence_payload=(meta-'wait'-'wait_since')||jsonb_build_object('started',ts)
    where id=p_id;
   return jsonb_build_object('status','LOCK_ACQUIRED','version',x.lock_version+1,'step',step);
 end if;
 if x.locked_by is distinct from p_actor or x.lock_version is distinct from p_version
    or x.lock_expires_at is null or x.lock_expires_at<=ts then return '{"status":"STALE"}'; end if;
 seconds:=greatest(0,extract(epoch from ts-(meta->>'started')::timestamptz)::integer);
 if p_action='pass' then
   if coalesce(p_result->>'ref','') !~ '^(sha:[0-9a-f]{40}|test:.+|resolved:.+)$'
      or nullif(p_result->>'next','') is null or p_result->>'next'=step then raise exception 'progress required'; end if;
   x.last_evidence_ref:=p_result->>'ref';
   x.canonical_repo_ref:=coalesce(p_result->>'repo',x.canonical_repo_ref);
   x.resume_step:=p_result->>'next';
   x.consecutive_error_count:=0;
 elsif p_action='error' then
   x.consecutive_error_count:=x.consecutive_error_count+1;
 elsif p_action is distinct from 'wait' then raise exception 'invalid action';
 end if;
 if p_result->>'wait' in ('approval','external') then
   meta:=meta||jsonb_build_object('wait',p_result->>'wait','wait_since',ts);
 end if;
 update public.orxelia_proposals set
   active_work_sec=active_work_sec+seconds, locked_by=null,lock_expires_at=null,
   last_evidence_ref=x.last_evidence_ref,canonical_repo_ref=x.canonical_repo_ref,
   resume_step=x.resume_step,consecutive_error_count=x.consecutive_error_count,
   evidence_payload=(meta-'started')||jsonb_build_object('attempts',coalesce(meta->'attempts','[]')||
    jsonb_build_array(jsonb_build_object('step',step,'actor',p_actor,'at',ts,'action',p_action,'result',p_result)))
 where id=p_id;
 return jsonb_build_object('status',case when x.consecutive_error_count>=2 then 'STOPPED' else 'RELEASED' end);
end $$;
revoke all on function public.orxelia_lease(uuid,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.orxelia_lease(uuid,text,text,integer,jsonb) to service_role;
