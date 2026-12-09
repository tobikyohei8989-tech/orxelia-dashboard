-- Disposable PostgreSQL database only. Emulates auth identity and contract status.
\set ON_ERROR_STOP on
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE anon NOLOGIN;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email_confirmed_at timestamptz);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT '{"is_anonymous":false}'::jsonb$$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
CREATE TABLE public.fixture_contract(owner_id uuid PRIMARY KEY,active boolean NOT NULL);
CREATE FUNCTION public.orxelia_partner_link_allowed(p_owner uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT active FROM public.fixture_contract WHERE owner_id=p_owner),false)$$;
REVOKE EXECUTE ON FUNCTION public.orxelia_partner_link_allowed(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.orxelia_partner_link_allowed(uuid) TO authenticated;
CREATE TABLE public.tobita_match_members(user_id uuid PRIMARY KEY,owner_id uuid NOT NULL,role text NOT NULL,display_name text);
CREATE TABLE public.tobita_match_invites(id uuid PRIMARY KEY,owner_id uuid NOT NULL);
CREATE TABLE public.tobita_match_availability(id uuid PRIMARY KEY,owner_id uuid NOT NULL,worker_id uuid,work_date date,slot text,capacity integer);
CREATE TABLE public.tobita_match_requests(id uuid PRIMARY KEY,owner_id uuid NOT NULL,worker_id uuid,group_id uuid,job_name text,work_date date,slot text,status text,created_at timestamptz,updated_at timestamptz,meeting_time time,meeting_place text,headcount integer);
CREATE TABLE public.tobita_match_events(id uuid PRIMARY KEY,owner_id uuid NOT NULL,recipient_id uuid,request_id uuid,message text,event_type text,created_at timestamptz,read_at timestamptz);
-- Model the observed staging policies, not every Supabase setting.
ALTER TABLE public.tobita_match_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tobita_match_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tobita_match_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tobita_match_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tobita_match_invites ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.tobita_match_members,public.tobita_match_availability,public.tobita_match_requests,public.tobita_match_events,public.tobita_match_invites TO authenticated;
CREATE POLICY member_visible ON public.tobita_match_members FOR SELECT TO authenticated USING(user_id=auth.uid() OR owner_id=auth.uid());
CREATE POLICY avail_visible ON public.tobita_match_availability FOR SELECT TO authenticated USING(owner_id=auth.uid() OR worker_id=auth.uid());
CREATE POLICY request_visible ON public.tobita_match_requests FOR SELECT TO authenticated USING(owner_id=auth.uid() OR worker_id=auth.uid());
CREATE POLICY events_visible ON public.tobita_match_events FOR SELECT TO authenticated USING(recipient_id=auth.uid());
CREATE POLICY avail_contract ON public.tobita_match_availability AS RESTRICTIVE FOR SELECT TO authenticated USING(public.orxelia_partner_link_allowed(owner_id));
CREATE POLICY request_contract ON public.tobita_match_requests AS RESTRICTIVE FOR SELECT TO authenticated USING(public.orxelia_partner_link_allowed(owner_id));
CREATE POLICY events_contract ON public.tobita_match_events AS RESTRICTIVE FOR SELECT TO authenticated USING(public.orxelia_partner_link_allowed(owner_id));
CREATE POLICY invite_contract ON public.tobita_match_invites AS RESTRICTIVE FOR SELECT TO authenticated USING(public.orxelia_partner_link_allowed(owner_id));
