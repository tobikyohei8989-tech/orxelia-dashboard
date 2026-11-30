begin;
create or replace function public.orxelia_register_external_proposal(p_title text,p_target text,p_problem text,p_solution text)
returns public.orxelia_proposals language plpgsql security definer set search_path='' as $$
declare
  owner uuid:=auth.uid();
  normalized text:=lower(regexp_replace(btrim(p_title),'[[:space:]　]+','','g'));
  proposal public.orxelia_proposals;
begin
  if owner is null then raise exception 'ログインが必要です。'; end if;
  if coalesce(length(normalized),0) not between 2 and 120
    or coalesce(length(btrim(p_target)),0) not between 1 and 200
    or coalesce(length(btrim(p_problem)),0) not between 1 and 1000
    or coalesce(length(btrim(p_solution)),0) not between 1 and 6000 then
    raise exception '事業名、想定顧客、課題、事業案を確認してください。';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(owner::text,0));
  if exists(select 1 from public.orxelia_proposals where owner_id=owner
    and lower(regexp_replace(btrim(title),'[[:space:]　]+','','g'))=normalized) then
    raise exception '同名の案件が登録されています。';
  end if;
  insert into public.orxelia_proposals(owner_id,title,brief)
    values(owner,btrim(p_title),jsonb_build_object('source','external_ai_proposal',
      'target',btrim(p_target),'problem',btrim(p_problem),'solution',btrim(p_solution)))
    returning * into proposal;
  return proposal;
end
$$;
revoke all on function public.orxelia_register_external_proposal(text,text,text,text) from public,anon;
grant execute on function public.orxelia_register_external_proposal(text,text,text,text) to authenticated;

create or replace function public.orxelia_save_product_details(p_id uuid,p_previous jsonb,p_preview text,p_price integer,p_terms text,p_scope text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  proposal public.orxelia_proposals;
  details jsonb;
begin
  select * into proposal from public.orxelia_proposals where id=p_id and owner_id=auth.uid()
    and brief->>'dashboard_deleted_at' is null for update;
  if not found then raise exception '編集できる案件が見つかりません。'; end if;
  if proposal.brief->'product_details' is distinct from p_previous then
    raise exception '別の端末で更新されました。再読み込みしてください。';
  end if;
  if p_scope is null or p_scope not in ('internal','limited','public') or p_price<0
    or length(coalesce(p_terms,''))>3000 or length(coalesce(p_preview,''))>2000
    or (nullif(p_preview,'') is not null and p_preview !~ '^https://[^/[:space:]?#]+[^[:space:]]*$') then
    raise exception '商品プレビューURL、料金、公開範囲を確認してください。';
  end if;
  details:=jsonb_build_object('preview_url',nullif(p_preview,''),'price_yen',p_price,
    'terms',coalesce(p_terms,''),'planned_scope',p_scope);
  update public.orxelia_proposals set brief=jsonb_set(brief,'{product_details}',details),updated_at=now() where id=p_id;
  return details;
end
$$;
revoke all on function public.orxelia_save_product_details(uuid,jsonb,text,integer,text,text) from public,anon;
grant execute on function public.orxelia_save_product_details(uuid,jsonb,text,integer,text,text) to authenticated;
commit;
