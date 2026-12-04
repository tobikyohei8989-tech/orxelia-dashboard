begin;
create or replace function public.orxelia_check_sales_launch_readiness()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  checks jsonb;
  item jsonb;
  idx integer;
begin
  if new.brief #>> '{sales_launch,stage}' is distinct from 'started' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.brief -> 'sales_launch' is not distinct from new.brief -> 'sales_launch' then
      return new;
    end if;
  end if;
  if new.status is distinct from 'final_approved'
    or new.final_approved_at is null
    or upper(regexp_replace(btrim(new.title), '[[:space:]]+', '', 'g')) in ('GENBAARC', '現場アーク') then
    raise exception '販売開始には対象案件の第2承認が必要です。';
  end if;
  checks := new.brief #> '{sales_readiness,checks}';
  if jsonb_typeof(checks) is distinct from 'array' then
    raise exception '販売準備の16項目を確認してください。';
  end if;
  if jsonb_array_length(checks) <> 16 then
    raise exception '販売準備の16項目を確認してください。';
  end if;
  for idx in 0..15 loop
    item := checks -> idx;
    if item -> 'passed' is distinct from 'true'::jsonb
       or jsonb_typeof(item -> 'evidence') is distinct from 'string'
       or coalesce(item ->> 'evidence', '') !~ '[^[:space:]]' then
      raise exception '販売準備の項目%に確認結果と証跡が必要です。', idx + 1;
    end if;
  end loop;
  return new;
end
$$;
drop trigger if exists orxelia_check_sales_launch_readiness on public.orxelia_proposals;
create trigger orxelia_check_sales_launch_readiness
before insert or update of brief on public.orxelia_proposals
for each row execute function public.orxelia_check_sales_launch_readiness();
commit;
