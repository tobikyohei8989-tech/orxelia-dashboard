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


CREATE TABLE public.orxelia_billing_customers(id uuid PRIMARY KEY,name text);
CREATE TABLE public.orxelia_partner_link_branding(owner_id uuid PRIMARY KEY,company_line1 text,company_line2 text,logo_data text);
INSERT INTO public.orxelia_billing_customers VALUES('00000000-0000-4000-8000-000000000031','QA company');

CREATE OR REPLACE FUNCTION public.orxelia_kumirato_brand()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_owner uuid; result jsonb;
BEGIN
 SELECT owner_id INTO v_owner FROM public.tobita_match_members WHERE user_id=auth.uid();
 IF v_owner IS NULL OR public.orxelia_kumirato_workflow_allowed(v_owner) IS DISTINCT FROM true THEN RAISE EXCEPTION '利用可能な契約を確認してください。'; END IF;
 SELECT to_jsonb(b)-'owner_id' INTO result FROM public.orxelia_partner_link_branding b WHERE b.owner_id=v_owner;
 IF result IS NULL THEN
  SELECT jsonb_build_object('company_line1','','company_line2',c.name,'logo_data',null) INTO result FROM public.orxelia_billing_customers c JOIN public.orxelia_partner_link_tenants t ON t.customer_id=c.id WHERE t.owner_id=v_owner;
 END IF;
 RETURN coalesce(result,jsonb_build_object('company_line1','','company_line2','企業名未設定','logo_data',null));
END $$;
CREATE OR REPLACE FUNCTION public.orxelia_kumirato_save_brand(p_line1 text,p_line2 text,p_logo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.tobita_match_members WHERE user_id=auth.uid() AND owner_id=auth.uid() AND role='admin')
 OR public.orxelia_kumirato_workflow_allowed(auth.uid()) IS DISTINCT FROM true THEN RAISE EXCEPTION '自社の管理者として利用状態を確認してください。'; END IF;
 IF coalesce(length(p_line1),0)>80 OR coalesce(length(p_line2),0)>80 OR length(btrim(coalesce(p_line1,'')||coalesce(p_line2,'')))=0
 OR (p_logo IS NOT NULL AND (length(p_logo)>150000 OR p_logo !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')) THEN RAISE EXCEPTION '会社名とロゴの形式を確認してください。'; END IF;
 INSERT INTO public.orxelia_partner_link_branding(owner_id,company_line1,company_line2,logo_data) VALUES(auth.uid(),coalesce(p_line1,''),coalesce(p_line2,''),p_logo)
 ON CONFLICT(owner_id) DO UPDATE SET company_line1=excluded.company_line1,company_line2=excluded.company_line2,logo_data=excluded.logo_data;
 RETURN public.orxelia_kumirato_brand();
END $$;
REVOKE EXECUTE ON FUNCTION public.orxelia_kumirato_brand() FROM PUBLIC,anon;
REVOKE EXECUTE ON FUNCTION public.orxelia_kumirato_save_brand(text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.orxelia_kumirato_brand() TO authenticated;
GRANT EXECUTE ON FUNCTION public.orxelia_kumirato_save_brand(text,text,text) TO authenticated;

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
 IF public.orxelia_kumirato_brand()->>'company_line2'<>'QA company' THEN RAISE EXCEPTION 'default brand failed'; END IF;
 IF public.orxelia_kumirato_save_brand('株式会社','QA team',null)->>'company_line2'<>'QA team' THEN RAISE EXCEPTION 'brand save failed'; END IF;
 BEGIN PERFORM public.orxelia_kumirato_save_brand('A','B','javascript:bad'); RAISE EXCEPTION 'invalid logo accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%形式%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',w::text,true);
 IF NOT public.orxelia_partner_link_allowed(a) THEN RAISE EXCEPTION 'worker trial denied'; END IF;
 IF public.orxelia_kumirato_brand()->>'company_line2'<>'QA team' THEN RAISE EXCEPTION 'worker brand failed'; END IF;
 BEGIN PERFORM public.orxelia_kumirato_save_brand('A','B',null); RAISE EXCEPTION 'worker edited brand'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%管理者%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 IF public.orxelia_partner_link_allowed(a) OR public.orxelia_kumirato_workflow_allowed(a) THEN RAISE EXCEPTION 'other tenant allowed'; END IF;
 IF NOT public.orxelia_partner_link_allowed(b) OR public.orxelia_kumirato_workflow_allowed(b) THEN RAISE EXCEPTION 'legacy access did not separate'; END IF;
 BEGIN PERFORM public.orxelia_kumirato_brand(); RAISE EXCEPTION 'legacy brand exposed'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%契約%' THEN RAISE; END IF; END;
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
-- Dedicated RPC variant (transaction wrappers removed by CI in disposable DB only).
\i /tmp/kumirato-commercial-rpc-fixture.sql
DO $$
DECLARE a uuid:='00000000-0000-4000-8000-000000000021'; b uuid:='00000000-0000-4000-8000-000000000023'; token text;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 BEGIN PERFORM public.tobita_match_create_invite(); RAISE EXCEPTION 'legacy commercial invite accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%契約%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 BEGIN PERFORM public.tobita_match_create_invite(); RAISE EXCEPTION 'denied commercial invite accepted'; EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%契約%' THEN RAISE; END IF; END;
 DELETE FROM public.orxelia_billing_access_overrides;
 token:=public.tobita_match_create_invite();
 IF length(token)<>64 THEN RAISE EXCEPTION 'valid commercial invite failed'; END IF;
 RAISE NOTICE 'PASS commercial RPC direct access: legacy and denied rejected, active allowed';
END $$;
ROLLBACK;
