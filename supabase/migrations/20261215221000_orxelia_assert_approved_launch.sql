create or replace function public.orxelia_assert_approved_launch(
 p_id uuid, p_page_html text, p_prototype_html text, p_offer jsonb, p_public_url text
) returns void language plpgsql security invoker set search_path = '' as $$
declare
 p public.orxelia_proposals;
 snapshot jsonb;
begin
 select * into p from public.orxelia_proposals where id=p_id for update;
 snapshot := p.brief->'approved_launch_snapshot';
 if not found or p.status is distinct from 'final_approved'
   or p.brief->>'dashboard_deleted_at' is not null
   or snapshot is null
   or snapshot->>'name' is distinct from coalesce(nullif(p.brief->>'approved_product_name',''),nullif(p.display_name,''),p.title)
   or snapshot->>'prototype_revision' is distinct from coalesce(p.prototype_revision_number,1)::text
   or snapshot->>'prototype_digest' is null
   or snapshot->>'prototype_digest' is distinct from pg_catalog.md5(p.prototype_html)
   or snapshot->>'prototype_digest' is distinct from pg_catalog.md5(p_prototype_html)
   or snapshot->>'product_page_digest' is null
   or snapshot->>'product_page_digest' is distinct from pg_catalog.md5(p.brief->>'product_page_html')
   or snapshot->>'product_page_digest' is distinct from pg_catalog.md5(p_page_html)
   or snapshot->'offer' is distinct from p.sales_review->'launch_offer'
   or snapshot->'offer' is distinct from p_offer
   or coalesce(p_public_url,'') !~ '^https://[^[:space:]]+$'
   or snapshot#>>'{offer,public_url}' is distinct from p_public_url
 then raise exception '承認済みの版・条件・公開先と一致しません。' using errcode='23514'; end if;
end;
$$;
revoke execute on function public.orxelia_assert_approved_launch(uuid,text,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.orxelia_assert_approved_launch(uuid,text,text,jsonb,text) to service_role;
