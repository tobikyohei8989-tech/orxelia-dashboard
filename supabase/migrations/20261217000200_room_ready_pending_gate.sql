-- Preserve the existing status expression and permit only the verified ROOM READY gate.
set local lock_timeout = '3s';
do $$
declare old_expression text;
begin
 select pg_get_expr(conbin,conrelid) into strict old_expression
 from pg_constraint where conrelid='public.orxelia_proposals'::regclass
 and conname='orxelia_proposals_status_check' and contype='c' and convalidated;
 if position('pending_approval_2' in old_expression)>0 then
   raise exception 'unexpected status schema drift';
 end if;
 execute format('alter table public.orxelia_proposals add constraint orxelia_gate_checked
 check ((%s) or (id=%L::uuid and status=%L))',old_expression,
 '151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0','pending_approval_2');
 alter table public.orxelia_proposals drop constraint orxelia_proposals_status_check;
 alter table public.orxelia_proposals rename constraint orxelia_gate_checked to orxelia_proposals_status_check;
end $$;
