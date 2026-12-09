-- Restrict legacy global branding and direct worker registration to existing non-commercial admins.
CREATE OR REPLACE FUNCTION public.orxelia_kumirato_legacy_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 SELECT (select auth.uid()) IS NOT NULL
 AND EXISTS (SELECT 1 FROM public.tobita_match_members m WHERE m.user_id=(select auth.uid()) AND m.owner_id=m.user_id AND m.role='admin')
 AND NOT EXISTS (SELECT 1 FROM public.orxelia_partner_link_tenants t WHERE t.owner_id=(select auth.uid()))
$$;
REVOKE ALL ON FUNCTION public.orxelia_kumirato_legacy_admin() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.orxelia_kumirato_legacy_admin() TO authenticated;
CREATE POLICY kumirato_legacy_brand_insert ON public.tobita_match_branding AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((select public.orxelia_kumirato_legacy_admin()));
CREATE POLICY kumirato_legacy_brand_update ON public.tobita_match_branding AS RESTRICTIVE FOR UPDATE TO authenticated USING ((select public.orxelia_kumirato_legacy_admin())) WITH CHECK ((select public.orxelia_kumirato_legacy_admin()));
CREATE POLICY kumirato_legacy_brand_delete ON public.tobita_match_branding AS RESTRICTIVE FOR DELETE TO authenticated USING ((select public.orxelia_kumirato_legacy_admin()));
DO $guard$
DECLARE f regprocedure; src text; revised text;
BEGIN
 FOREACH f IN ARRAY ARRAY['public.tobita_match_register_worker(uuid,text)'::regprocedure,'public.tobita_match_register_worker_email(text,text)'::regprocedure] LOOP
  src:=pg_get_functiondef(f);
  revised:=regexp_replace(src,'(begin\s*)','\1 IF NOT public.orxelia_kumirato_legacy_admin() THEN RAISE EXCEPTION ''Legacy administrator required''; END IF; ', 'i');
  IF revised=src OR position('Legacy administrator required' in revised)=0 THEN RAISE EXCEPTION 'Unexpected function body'; END IF;
  EXECUTE revised;
 END LOOP;
END
$guard$;
