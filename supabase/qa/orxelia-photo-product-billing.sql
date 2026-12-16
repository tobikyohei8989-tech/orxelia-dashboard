create table public.orxelia_product_billing_qa (
 slug text primary key, proposal_id uuid not null unique references public.orxelia_proposals(id),
 approved_revision integer not null, offer jsonb not null, page_html text not null,
 enabled boolean not null default false
);
create table public.orxelia_product_subscriptions_qa (
 slug text not null references public.orxelia_product_billing_qa(slug),
 user_id uuid not null references auth.users(id),
 session_id text not null unique, subscription_id text unique,
 state text not null check(state in ('pending','active','cancels_at_period_end','canceled')),
 primary key(slug,user_id)
);
alter table public.orxelia_product_billing_qa enable row level security;
alter table public.orxelia_product_subscriptions_qa enable row level security;
revoke all on public.orxelia_product_billing_qa,public.orxelia_product_subscriptions_qa from anon,authenticated;
grant select on public.orxelia_product_billing_qa to service_role;
grant select,insert,update on public.orxelia_product_subscriptions_qa to service_role;
