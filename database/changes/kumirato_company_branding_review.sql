-- Review only. Do not apply to production before isolated tests and approval.
begin;
create table public.kumirato_company_branding (
 owner_id uuid primary key references auth.users(id),
 company_line1 text not null default '',
 company_line2 text not null default '',
 logo_data text,
 updated_at timestamptz not null default now()
);
alter table public.kumirato_company_branding enable row level security;
revoke all on public.kumirato_company_branding from public, anon, authenticated;
grant select on public.kumirato_company_branding to authenticated;
grant update(company_line1,company_line2,logo_data) on public.kumirato_company_branding to authenticated;
create policy company_brand_read on public.kumirato_company_branding for select to authenticated
 using (exists(select 1 from public.tobita_match_members m where m.user_id=(select auth.uid()) and m.owner_id=kumirato_company_branding.owner_id));
create policy company_brand_update on public.kumirato_company_branding for update to authenticated
 using (owner_id=(select auth.uid()) and exists(select 1 from public.tobita_match_members m where m.user_id=(select auth.uid()) and m.owner_id=kumirato_company_branding.owner_id and m.role='admin'))
 with check (owner_id=(select auth.uid()) and exists(select 1 from public.tobita_match_members m where m.user_id=(select auth.uid()) and m.owner_id=kumirato_company_branding.owner_id and m.role='admin'));
-- Provision rows only through trusted server-side onboarding. No client INSERT.
-- Existing singleton branding table is deliberately untouched.
commit;
