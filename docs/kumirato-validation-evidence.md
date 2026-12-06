# KUMIRATO release evidence — 2026-12-07 (JST)

Candidate commit: 14b9d570e8262c09321f4fb00d67874d97d47325. Production deployment and real payment remain prohibited.

- Local: 58 automated unit/mocked tests passed; existing business-flow static checks passed.
- GitHub Actions: [account and five viewport checks](https://github.com/tobikyohei8989-tech/orxelia-dashboard/actions/runs/47715375454), [integration smoke](https://github.com/tobikyohei8989-tech/orxelia-dashboard/actions/runs/47715375449), [Stripe catalog](https://github.com/tobikyohei8989-tech/orxelia-dashboard/actions/runs/47715375450) all successful.
- Desktop, iPhone, Android, iPad and Android tablet viewport tests verified LP, account and legal pages. Remote requests blocked; not physical device notification or real authentication tests.
- Test-environment access function checks: cross-tenant denial, own-tenant entitlement, non-admin customer overview denial passed. Test-environment existing Stripe subscriptions linked in DB agreed with direct Stripe retrieval. Existing history is not a fresh end-to-end purchase.
- Trademark preliminary search: J-PlatPat application/registration information, mark search full-width KUMIRATO and クミラト (OR) = 0; phonetic similarity クミラト = 0. https://www.j-platpat.inpit.go.jp/t0100 . This is not a legal clearance or guarantee.
- Read-only admin dashboard panel implemented, no local storage of customer data. Production administrator assignment and real login not performed.
- Remaining gates: confirmed seller identity and contact details, finalized terms and privacy/return conditions, latest-code end-to-end sandbox verification with authenticated test account, notification device verification, final approval and production deployment. Do not enable the draft terms or treat successful CI as approval.
