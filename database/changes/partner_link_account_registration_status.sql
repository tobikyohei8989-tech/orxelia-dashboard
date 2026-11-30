begin;
CREATE OR REPLACE FUNCTION public.orxelia_partner_link_billing_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare member public.tobita_match_members;
begin
  if auth.uid() is null then raise exception 'ログインが必要です。'; end if;
  select * into member from public.tobita_match_members where user_id=auth.uid();
  if not found then return jsonb_build_object('registered',false,'company_registered',
    exists(select 1 from public.orxelia_billing_customers where registered_by=auth.uid())); end if;
  return jsonb_build_object('registered',true,'managed',
    exists(select 1 from public.orxelia_partner_link_tenants where owner_id=member.owner_id),
    'has_open_contract',exists(select 1 from public.orxelia_billing_contracts c
      join public.orxelia_partner_link_tenants t on t.customer_id=c.customer_id
      where t.owner_id=member.owner_id and c.app_id='partner-link' and c.status not in ('canceled','incomplete_expired')),
    'allowed',public.orxelia_partner_link_allowed(member.owner_id),'admin',member.role='admin');
end $function$
;
commit;
