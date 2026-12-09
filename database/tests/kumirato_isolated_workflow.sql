\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000001',now()),('00000000-0000-4000-8000-000000000002',now()),('00000000-0000-4000-8000-000000000003',now()),('00000000-0000-4000-8000-000000000004',now());
INSERT INTO public.fixture_contract VALUES ('00000000-0000-4000-8000-000000000001',true),('00000000-0000-4000-8000-000000000002',true);
INSERT INTO public.tobita_match_members VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','admin','QA A'),('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','admin','QA B');
SET LOCAL ROLE authenticated;
DO $$
DECLARE
 a uuid := '00000000-0000-4000-8000-000000000001';
 b uuid := '00000000-0000-4000-8000-000000000002';
 w uuid := '00000000-0000-4000-8000-000000000003';
 outsider uuid := '00000000-0000-4000-8000-000000000004';
 token text; token2 text; req uuid; req2 uuid;
 d date := (now() at time zone 'Asia/Tokyo')::date+1;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 token:=public.tobita_match_create_invite();
 IF length(token)<>64 THEN RAISE EXCEPTION 'invalid token'; END IF;
 PERFORM set_config('request.jwt.claim.sub',w::text,true);
 PERFORM public.tobita_match_claim_invite(token,'QA worker');
 PERFORM public.tobita_match_set_capacity(ARRAY[d,d+1],'all',2);
 IF (SELECT count(*) FROM public.tobita_match_availability)<>4 THEN RAISE EXCEPTION 'availability failed'; END IF;
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 BEGIN
  PERFORM public.tobita_match_claim_invite(token,'QA reuse');
  RAISE EXCEPTION 'reuse accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%expired or already used%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 token2:=public.tobita_match_create_invite();
 PERFORM set_config('request.jwt.claim.sub',outsider::text,true);
 PERFORM public.tobita_match_claim_invite(token2,'QA other worker');
 PERFORM public.tobita_match_set_capacity(ARRAY[d],'all',1);
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 IF public.tobita_match_send_capacity(w,'QA job',ARRAY[d,d+1],'all','07:30','QA site',2)<>2 THEN RAISE EXCEPTION 'multi-day failed'; END IF;
 SELECT id INTO STRICT req FROM public.tobita_match_requests WHERE work_date=d;
 SELECT id INTO STRICT req2 FROM public.tobita_match_requests WHERE work_date=d+1;
 BEGIN
  PERFORM public.tobita_match_send_capacity(w,'QA overflow',ARRAY[d],'am','07:30','QA site',1);
  RAISE EXCEPTION 'overbooking accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%空き人数が不足%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.tobita_match_send_capacity(outsider,'QA cross',ARRAY[d],'all','07:30','QA site',1);
  RAISE EXCEPTION 'cross-company request accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%自社のパートナー%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 IF EXISTS(SELECT 1 FROM public.tobita_match_requests WHERE id=req) THEN RAISE EXCEPTION 'cross-tenant read'; END IF;
 PERFORM set_config('request.jwt.claim.sub',w::text,true);
 PERFORM public.tobita_match_respond(req,true);
 PERFORM public.tobita_match_respond(req2,false);
 IF (SELECT status FROM public.tobita_match_requests WHERE id=req)<>'confirmed' THEN RAISE EXCEPTION 'accept failed'; END IF;
 IF (SELECT status FROM public.tobita_match_requests WHERE id=req2)<>'declined' THEN RAISE EXCEPTION 'decline failed'; END IF;
 BEGIN
  PERFORM public.tobita_match_cancel(req);
  RAISE EXCEPTION 'worker cancellation accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%取消できる仕事がありません%' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.tobita_match_respond(req,true);
  RAISE EXCEPTION 'repeat response accepted';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%回答できる打診がありません%' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 PERFORM public.tobita_match_cancel(req);
 IF (SELECT status FROM public.tobita_match_requests WHERE id=req)<>'cancelled' THEN RAISE EXCEPTION 'cancel failed'; END IF;
 IF (SELECT count(*) FROM public.tobita_match_events WHERE event_type IN ('matched','declined'))<>2 THEN RAISE EXCEPTION 'response events missing'; END IF;
 RAISE NOTICE 'PASS invitation, replay rejection, availability, multi-day, capacity, tenant isolation, accept, decline, duplicate response, role cancellation, notifications';
END $$;
RESET ROLE;
UPDATE public.fixture_contract SET active=false WHERE owner_id='00000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
DO $$
BEGIN
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
 IF EXISTS(SELECT 1 FROM public.tobita_match_requests) THEN RAISE EXCEPTION 'stopped tenant can read'; END IF;
 BEGIN
  PERFORM public.tobita_match_create_invite();
  RAISE EXCEPTION 'stopped tenant can invite';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE '%契約が停止%' THEN RAISE; END IF; END;
 RAISE NOTICE 'PASS stopped subscription denies read and invite';
END $$;
RESET ROLE;
-- Verify deletion scope against populated synthetic tenants ONLY. Billing/identity and shared subscriptions are not deleted.
CREATE TEMP TABLE fixture_exit_scope AS SELECT id FROM public.tobita_match_requests WHERE owner_id='00000000-0000-4000-8000-000000000001';
DO $$
DECLARE a uuid := '00000000-0000-4000-8000-000000000001'; b uuid := '00000000-0000-4000-8000-000000000002';
BEGIN
 IF (SELECT count(*) FROM fixture_exit_scope)<>2 THEN RAISE EXCEPTION 'exit fixture missing'; END IF;
 DELETE FROM public.tobita_match_events WHERE owner_id=a;
 DELETE FROM public.tobita_match_requests WHERE owner_id=a;
 DELETE FROM public.tobita_match_availability WHERE owner_id=a;
 DELETE FROM public.tobita_match_invites WHERE owner_id=a;
 DELETE FROM public.tobita_match_members WHERE owner_id=a;
 IF EXISTS(SELECT 1 FROM public.tobita_match_requests WHERE owner_id=a) OR EXISTS(SELECT 1 FROM public.tobita_match_events WHERE owner_id=a) OR EXISTS(SELECT 1 FROM public.tobita_match_availability WHERE owner_id=a) OR EXISTS(SELECT 1 FROM public.tobita_match_invites WHERE owner_id=a) OR EXISTS(SELECT 1 FROM public.tobita_match_members WHERE owner_id=a) THEN RAISE EXCEPTION 'exit scope remains'; END IF;
 IF (SELECT count(*) FROM public.tobita_match_members WHERE owner_id=b)<>2 OR (SELECT count(*) FROM public.tobita_match_availability WHERE owner_id=b)<>2 OR (SELECT count(*) FROM public.tobita_match_invites WHERE owner_id=b)<>1 OR (SELECT count(*) FROM auth.users)<>4 OR (SELECT count(*) FROM public.fixture_contract)<>2 THEN RAISE EXCEPTION 'unrelated records affected'; END IF;
 RAISE NOTICE 'PASS synthetic tenant exit; other tenant, identities and billing fixture preserved';
END $$;
ROLLBACK;
