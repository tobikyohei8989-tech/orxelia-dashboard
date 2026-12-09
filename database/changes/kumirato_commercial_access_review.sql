-- Review only. Not deployed. Requires existing billing and tenant tables.
BEGIN;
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

COMMIT;
