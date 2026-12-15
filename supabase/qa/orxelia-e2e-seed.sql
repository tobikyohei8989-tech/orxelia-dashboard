\set ON_ERROR_STOP on
begin;
select set_config('orxelia.fixture_owner', :'qa_owner', true);
do $$
begin
 if not exists (select 1 from auth.users where id=current_setting('orxelia.fixture_owner')::uuid) then
  raise exception 'Create and confirm the isolated test login before seeding';
 end if;
end $$;
with config as (
 select current_setting('orxelia.fixture_owner')::uuid owner_id,
 '{"price_yen":3980,"currency":"JPY","interval":"month","terms":"隔離E2E","public_url":"https://e2e.example.invalid/product"}'::jsonb offer,
 (select jsonb_object_agg(k,jsonb_build_object('status','passed','evidence','隔離テスト')) from unnest(array['mobile_core','access','terms','billing']) k) checks
), fixtures(id,title,status,metadata,review) as (
 select 'e2100000-0000-4000-8000-000000000001'::uuid,'[E2E] 開発承認待ち','awaiting_first_approval',
 '{"name_candidates":[{"name":"E2E名称","reading":"イーツーイー","status":"pending"}]}'::jsonb,'{}'::jsonb from config
 union all select 'e2100000-0000-4000-8000-000000000002','[E2E] 販売条件不足','awaiting_final_approval','{}',
 jsonb_build_object('recommendation','ready','launch_offer',offer-'terms','launch_checks',checks) from config
 union all select 'e2100000-0000-4000-8000-000000000003','[E2E] 販売承認可能','awaiting_final_approval','{}',
 jsonb_build_object('recommendation','ready','launch_offer',offer,'launch_checks',checks) from config
 union all select '9322fe5e-74a2-43dc-ae6e-b8615af4f455','[E2E] KUMIRATO 販売中表示','final_approved',
 '{"manual_implementation":{"kind":"partner_link"},"kumirato_release_review":{"production_release":"published_sales_open","sales_intake":"enabled_live_v1","production_commit":"fixture-only"}}','{}' from config
)
insert into public.orxelia_proposals(id,owner_id,title,status,design_status,brief,prototype_html,test_report,sales_review,approved_at,final_approved_at)
select f.id,c.owner_id,f.title,f.status,'ready',f.metadata||'{"fixture":true,"product_page_html":"<html lang=\"ja\"><p>隔離用ページ</p></html>"}'::jsonb,
 '<html lang="ja"><p>隔離用試作品</p></html>','{"passed":true,"preapproval_trial":{"passed":true,"design_revision":1}}',f.review,
 case when f.status<>'awaiting_first_approval' then now() end,case when f.status='final_approved' then now() end
from fixtures f cross join config c;
lock table public.orxelia_legal_reviews in share row exclusive mode;
insert into public.orxelia_legal_reviews(version,proposal_id,reviewer_id,design_revision,checks,risks,eligible)
select coalesce(max(version),0)+1,'e2100000-0000-4000-8000-000000000003',current_setting('orxelia.fixture_owner')::uuid,1,'{}','[]',true
from public.orxelia_legal_reviews;
commit;
