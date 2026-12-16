set local lock_timeout = '3s';
alter table public.orxelia_proposals
 add column locked_by text,
 add column lock_expires_at timestamptz,
 add column lock_version integer not null default 1,
 add column consecutive_error_count integer not null default 0,
 add column canonical_repo_ref text,
 add column last_evidence_ref text,
 add column resume_step text,
 add column active_work_sec integer not null default 0,
 add column approval_wait_sec integer not null default 0,
 add column external_wait_sec integer not null default 0,
 add column evidence_payload jsonb;
