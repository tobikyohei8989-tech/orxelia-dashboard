# KUMIRATO sandbox lifecycle QA — 2026-12-08

Development review only. No production deployment, live payment, or additional spend.

- Dedicated staging test company registration and sandbox customer association: PASS.
- Sandbox trial subscription (no payment method): PASS; database contract trialing and access trial.
- Actual test-mode webhook events: subscription.created (processed on second attempt), invoice.paid (first attempt), subscription.deleted (first attempt); all ultimately processed without remaining error.
- Synthetic subscription canceled immediately; staging contract canceled, review_required false, billing access stopped and application entitlement false: PASS.
- Browser sign-in and latest hosted Checkout end-to-end: NOT VERIFIED. Trial creation used Stripe API directly, not browser checkout. No claim of successful card payment or consent capture.
- Release gate remains closed until remaining browser, legal and production readiness checks and explicit release approval.

Reusable lifecycle checklist: isolate test tenant and sandbox; create trial; observe real webhook processing; verify entitlement; cancel test subscription; verify access denial; record retry behavior; never use real customer data or live charges.
