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
COMMIT;
