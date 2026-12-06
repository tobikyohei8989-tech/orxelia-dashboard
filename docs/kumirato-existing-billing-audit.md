# KUMIRATO existing billing audit
- Reuse deployed partner-link-billing-session v2, partner-link-stripe-webhook v3, partner-link-billing-worker v3; retain internal app_id partner-link.
- Session handler requires confirmed email, customer and tenant mapping; checkout flag must be enabled only after approval.
- Checkout uses existing monthly JPY 3980 inclusive price, 30-day first trial, server-side price validation and idempotency.
- Missing repository return destination products/partner-link/account.html: implement authenticated account page and checkout/portal actions.
- Verify existing onboarding RPCs before adding any new tables. Preserve existing billing contracts and customer records.
- Check mode, price, product-specific reconciliation, webhook delivery, existing grace policy, cancellation and tenant access in isolated test environment.
- Existing restrictive SELECT policies are present. Audit write RPCs separately; unmapped owner bypass requires explicit legacy exception.
- No production changes or live payment requests during audit.
