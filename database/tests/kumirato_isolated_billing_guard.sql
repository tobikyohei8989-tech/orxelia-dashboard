-- Disposable CI only: actual hosted predicate snapshot, no real accounts.
\set ON_ERROR_STOP on
BEGIN;
CREATE TABLE public.orxelia_billing_contracts(customer_id uuid,app_id text,status text,cancel_at timestamptz,trial_until timestamptz,paid_until timestamptz,grace_until timestamptz);
CREATE TABLE public.orxelia_partner_link_tenants(owner_id uuid PRIMARY KEY,customer_id uuid);
CREATE TABLE public.orxelia_billing_access_overrides(id bigint,customer_id uuid,app_id text,action text,starts_at timestamptz,ends_at timestamptz);
CREATE FUNCTION public.orxelia_billing_access(p_contract public.orxelia_billing_contracts,p_at timestamptz) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
 select case
 when p_contract.status in ('incomplete','incomplete_expired') then 'pending'
 when p_contract.status in ('canceled','unpaid','paused') or p_contract.cancel_at <= p_at then 'stopped'
 when p_contract.status='trialing' and p_contract.trial_until>p_at then 'trial'
 when p_contract.status in ('active','past_due') and p_contract.paid_until>p_at then 'active'
 when p_contract.status='past_due' and p_contract.paid_until is not null and p_contract.grace_until>p_at then 'grace'
 else 'stopped' end
$$;
-- Same predicate body as staging metadata 2026-12-09. Changed only fixture table layout.
CREATE OR REPLACE FUNCTION public.orxelia_partner_link_allowed(p_owner uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select exists(select 1 from public.tobita_match_members where user_id=(select auth.uid()) and owner_id=p_owner)
 and (
 not exists(select 1 from public.orxelia_partner_link_tenants where owner_id=p_owner)
 or coalesce(
 (select o.action='allow' from public.orxelia_billing_access_overrides o join public.orxelia_partner_link_tenants t on t.customer_id=o.customer_id where t.owner_id=p_owner and o.app_id='partner-link' and o.starts_at<=now() and o.ends_at>now() order by o.id desc limit 1),
 exists(select 1 from public.orxelia_billing_contracts c join public.orxelia_partner_link_tenants t on t.customer_id=c.customer_id where t.owner_id=p_owner and c.app_id='partner-link' and public.orxelia_billing_access(c,now()) in ('active','trial','grace'))
 ));
$$;
-- Review only. Not deployed. Requires existing billing and tenant tables.

CREATE OR REPLACE FUNCTION public.orxelia_kumirato_workflow_allowed(p_owner uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 SELECT coalesce(
   (select auth.uid()) is not null
   AND EXISTS (
     SELECT 1 FROM public.tobita_match_members m
     JOIN public.orxelia_partner_link_tenants t ON t.owner_id=m.owner_id
     WHERE m.user_id=(select auth.uid()) AND m.owner_id=p_owner
   )
   AND public.orxelia_partner_link_allowed(p_owner),false
 )
$$;
REVOKE EXECUTE ON FUNCTION public.orxelia_kumirato_workflow_allowed(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.orxelia_kumirato_workflow_allowed(uuid) TO authenticated;


INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000021',now()),('00000000-0000-4000-8000-000000000022',now()),('00000000-0000-4000-8000-000000000023',now());
INSERT INTO public.tobita_match_members VALUES ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000021','admin','fixture admin'),('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000021','worker','fixture worker'),('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000023','admin','fixture other');
INSERT INTO public.orxelia_partner_link_tenants VALUES ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000031');
DO $$
DECLARE a uuid:='00000000-0000-4000-8000-000000000021'; w uuid:='00000000-0000-4000-8000-000000000022'; b uuid:='00000000-0000-4000-8000-000000000023'; c uuid:='00000000-0000-4000-8000-000000000031';
BEGIN
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 IF public.orxelia_partner_link_allowed(a) OR public.orxelia_kumirato_workflow_allowed(a) THEN RAISE EXCEPTION 'unpaid managed tenant allowed'; END IF;
 INSERT INTO public.orxelia_billing_contracts VALUES(c,'other-product','active',null,null,now()+interval '30 days',null);
 IF public.orxelia_partner_link_allowed(a) THEN RAISE EXCEPTION 'unrelated product allowed'; END IF;
 INSERT INTO public.orxelia_billing_contracts VALUES(c,'partner-link','trialing',null,now()+interval '30 days',null,null);
 IF NOT public.orxelia_partner_link_allowed(a) OR NOT public.orxelia_kumirato_workflow_allowed(a) THEN RAISE EXCEPTION 'trial denied'; END IF;
 PERFORM set_config('request.jwt.claim.sub',w::text,true);
 IF NOT public.orxelia_partner_link_allowed(a) THEN RAISE EXCEPTION 'worker trial denied'; END IF;
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 IF public.orxelia_partner_link_allowed(a) OR public.orxelia_kumirato_workflow_allowed(a) THEN RAISE EXCEPTION 'other tenant allowed'; END IF;
 IF NOT public.orxelia_partner_link_allowed(b) OR public.orxelia_kumirato_workflow_allowed(b) THEN RAISE EXCEPTION 'legacy access did not separate'; END IF;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 UPDATE public.orxelia_billing_contracts SET status='active',paid_until=now()+interval '30 days' WHERE app_id='partner-link';
 IF NOT public.orxelia_partner_link_allowed(a) THEN RAISE EXCEPTION 'active denied'; END IF;
 UPDATE public.orxelia_billing_contracts SET cancel_at=now() WHERE app_id='partner-link';
 IF public.orxelia_partner_link_allowed(a) THEN RAISE EXCEPTION 'past cancellation allowed'; END IF;
 UPDATE public.orxelia_billing_contracts SET status='past_due',cancel_at=null,paid_until=now()-interval '1 hour',grace_until=now()+interval '1 hour' WHERE app_id='partner-link';
 IF NOT public.orxelia_partner_link_allowed(a) THEN RAISE EXCEPTION 'grace denied'; END IF;
 UPDATE public.orxelia_billing_contracts SET grace_until=now()-interval '1 second' WHERE app_id='partner-link';
 IF public.orxelia_partner_link_allowed(a) THEN RAISE EXCEPTION 'expired grace allowed'; END IF;
 UPDATE public.orxelia_billing_contracts SET status='active',paid_until=now()+interval '30 days' WHERE app_id='partner-link';
 INSERT INTO public.orxelia_billing_access_overrides VALUES(1,c,'partner-link','deny',now()-interval '1 hour',now()+interval '1 hour');
 IF public.orxelia_partner_link_allowed(a) THEN RAISE EXCEPTION 'deny override ignored'; END IF;
 RAISE NOTICE 'PASS hosted billing predicate snapshot: managed no contract, product isolation, trial/admin/worker, tenant separation, active, cancellation, grace, deny override, legacy commercial separation';
END $$;
ROLLBACK;
