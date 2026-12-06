-- Staging only; apply after schema review.
BEGIN;
ALTER TABLE public.tobita_match_availability ADD CONSTRAINT tobita_match_availability_capacity_check CHECK (((capacity >= 1) AND (capacity <= 99)));
ALTER TABLE public.tobita_match_availability ADD CONSTRAINT tobita_match_availability_slot_check CHECK ((slot = ANY (ARRAY['am'::text, 'pm'::text])));
ALTER TABLE public.tobita_match_availability ADD CONSTRAINT tobita_match_availability_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.tobita_match_members(user_id);
ALTER TABLE public.tobita_match_availability ADD CONSTRAINT tobita_match_availability_worker_id_work_date_slot_key UNIQUE (worker_id, work_date, slot);
ALTER TABLE public.tobita_match_invites ADD CONSTRAINT tobita_match_invites_claimed_by_fkey FOREIGN KEY (claimed_by) REFERENCES auth.users(id);
ALTER TABLE public.tobita_match_invites ADD CONSTRAINT tobita_match_invites_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.tobita_match_invites ADD CONSTRAINT tobita_match_invites_token_hash_key UNIQUE (token_hash);
ALTER TABLE public.tobita_match_members ADD CONSTRAINT admin_self CHECK (((role <> 'admin'::text) OR (user_id = owner_id)));
ALTER TABLE public.tobita_match_members ADD CONSTRAINT tobita_match_members_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'worker'::text])));
ALTER TABLE public.tobita_match_requests ADD CONSTRAINT tobita_match_requests_headcount_check CHECK (((headcount >= 1) AND (headcount <= 99)));
ALTER TABLE public.tobita_match_requests ADD CONSTRAINT tobita_match_requests_slot_check CHECK ((slot = ANY (ARRAY['am'::text, 'pm'::text, 'all'::text])));
ALTER TABLE public.tobita_match_requests ADD CONSTRAINT tobita_match_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'declined'::text, 'cancelled'::text])));
ALTER TABLE public.tobita_match_requests ADD CONSTRAINT tobita_match_requests_worker_id_fkey FOREIGN KEY (worker_id) REFERENCES public.tobita_match_members(user_id);
COMMIT;
