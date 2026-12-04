begin;
create or replace function public.orxelia_save_sales_readiness(p_id uuid, p_previous jsonb, p_checks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  proposal public.orxelia_proposals;
  item jsonb;
  readiness jsonb;
begin
  select * into proposal from public.orxelia_proposals
  where id=p_id and owner_id=auth.uid() and brief->>'dashboard_deleted_at' is null
    and status <> 'on_hold' and upper(regexp_replace(btrim(title), '[[:space:]]+', '', 'g')) not in ('GENBAARC','現場アーク')
  for update;
  if not found then raise exception '編集できる案件が見つかりません。'; end if;
  if (proposal.brief #>> '{sales_launch,stage}') = 'started' then
    raise exception '販売開始済みの証跡は編集できません。';
  end if;
  if (proposal.brief -> 'sales_readiness') is distinct from p_previous then
    raise exception '別の端末で更新されました。再読み込みしてください。';
  end if;
  if jsonb_typeof(p_checks) is distinct from 'array' then raise exception '確認項目が不正です。'; end if;
  if jsonb_array_length(p_checks) <> 16 then raise exception '確認項目が不正です。'; end if;
  for item in select value from jsonb_array_elements(p_checks) loop
    if jsonb_typeof(item->'passed') is distinct from 'boolean'
      or jsonb_typeof(item->'evidence') is distinct from 'string'
      or length(item->>'evidence') > 1000
      or (item->'passed' = 'true'::jsonb and (item->>'evidence') !~ '[^[:space:]]') then
      raise exception '確認済みにするには証跡を入力してください。';
    end if;
  end loop;
  readiness := jsonb_build_object('checks',p_checks,'updated_at',now());
  update public.orxelia_proposals set brief=jsonb_set(coalesce(brief,'{}'::jsonb),'{sales_readiness}',readiness),updated_at=now()
  where id=p_id;
  return readiness;
end
$$;
revoke all on function public.orxelia_save_sales_readiness(uuid,jsonb,jsonb) from public, anon;
grant execute on function public.orxelia_save_sales_readiness(uuid,jsonb,jsonb) to authenticated;
commit;
