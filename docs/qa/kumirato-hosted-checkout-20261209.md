# KUMIRATO — Hosted Checkout QA (2026-12-09 JST)

Sandbox only; no production deploy, real charge or additional spend. No credentials or customer IDs in this record.

- Windows Edge loopback account page and real Supabase Auth: passed.
- Unsubscribed test account: no access; checkout available.
- Initial checkout HTTP 503 traced to Stripe GET /v1/account 403 more_permissions_required; restricted sandbox key Accounts Read only added by operator. Retry passed without weakening account guard.
- Hosted Stripe Checkout: JPY 3980 monthly, sandbox banner, KUMIRATO by ORXELIA, required terms consent and cancellation conditions visible. Test card only.
- Stripe API: session complete, payment_status paid, livemode false, amount_total 3980, consent accepted, version qa-only-2026-12-08.
- Supabase contract matched Stripe subscription, active, 3980 JPY payment recorded, no review flag. Browser showed access enabled and no duplicate subscribe button.
- Customer Portal opened, next charge date and cancellation confirmed; scheduled period end 2027-01-09 12:47:34 JST. Supabase contract remained active with cancel_at equal to paid_until, no review flag.
- Portal return to Windows Edge loopback: access remains enabled after cancellation reservation (observed 12:53 JST). Regression tests from commit 5ffab80: 14/14 pass, including expired, canceled, overdue, cross-customer/product and wrong-environment denial.
- Pending: actual period-end expiration in test environment, new-user trial flow, commercial workflow hosting/real Auth, device coverage, legal URLs for production, production release approval. Do not treat sandbox money as sales.
- Reuse: account identity check requires Accounts Read on restricted test key; maintain test/live isolation, required consent, webhook and period-end access controls. Never enable legacy token API to bypass this error.
