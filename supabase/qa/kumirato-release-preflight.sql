\set ON_ERROR_STOP on
begin read only;
select id,status, final_approved_at,
 brief->'approved_launch_snapshot' is not null as has_new_approval,
 brief->'approved_launch_snapshot'->>'product_page_digest' as approved_page_hash,
 md5(brief->>'product_page_html') as current_draft_hash,
 brief->'approved_launch_snapshot'->'offer' as approved_offer,
 sales_review->'launch_offer' as candidate_offer
from public.orxelia_proposals where id='9322fe5e-74a2-43dc-ae6e-b8615af4f455';
commit;
