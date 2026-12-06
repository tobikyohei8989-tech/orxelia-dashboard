-- Review-only SQL; not applied to production.
begin;
create schema if not exists orxelia_billing;
revoke all on schema orxelia_billing from public, anon, authenticated;
create table orxelia_billing.customers (
 mode text not null check(mode in ('test','live')),
 stripe_customer_id text not null,
 account_id text not null,
 primary key(mode,stripe_customer_id)
);
create table orxelia_billing.subscriptions (
 mode text not null,
 subscription_id text not null,
 stripe_customer_id text not null,
 status text not null,
 observed_at timestamptz not null default now(),
 primary key(mode,subscription_id),
 foreign key(mode,stripe_customer_id) references orxelia_billing.customers(mode,stripe_customer_id)
);
create table orxelia_billing.subscription_items (
 mode text not null,
 subscription_id text not null,
 item_id text not null,
 product_id text not null,
 price_id text not null,
 period_end timestamptz not null,
 primary key(mode,subscription_id,item_id),
 foreign key(mode,subscription_id) references orxelia_billing.subscriptions(mode,subscription_id)
);
create table orxelia_billing.processed_events (
 mode text not null check(mode in ('test','live')),
 event_id text not null,
 subscription_id text not null,
 processed_at timestamptz not null default now(),
 primary key(mode,event_id)
);
alter table orxelia_billing.customers enable row level security;
alter table orxelia_billing.subscriptions enable row level security;
alter table orxelia_billing.subscription_items enable row level security;
alter table orxelia_billing.processed_events enable row level security;
revoke all on all tables in schema orxelia_billing from public, anon, authenticated;
commit;
