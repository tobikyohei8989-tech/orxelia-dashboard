create table public.rr_billing_accounts (
 facility_id uuid primary key references public.rr_facilities,
 manager_id uuid not null,
 stripe_customer_id text not null unique check(stripe_customer_id ~ '^cus_[a-zA-Z0-9]+$'),
 attempt_id uuid not null default gen_random_uuid(),
 foreign key (facility_id, manager_id) references public.rr_members(facility_id,user_id)
);
alter table public.rr_billing_accounts enable row level security;
revoke all on public.rr_billing_accounts from public,anon,authenticated;
grant select on public.rr_billing_accounts to service_role;
