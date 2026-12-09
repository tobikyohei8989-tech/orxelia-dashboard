# KUMIRATO staging deployment evidence — 2026-12-09 JST

Existing nonproduction KUMIRATO staging only. Before migration: five managed members, all example-domain test users; no worker, request, invitation or availability records; one event. One nonmember Auth user untouched. No invalid member/event rows. Prior isolated PostgreSQL CI run 48246148370 passed.

Applied reviewed schema, constraints, commercial access and commercial RPC variant as one staging migration `kumirato_commercial_staging_review_20261209`. No data deletion or production change.

Post-check: 9/9 required RPCs installed, authenticated execute 9/9, anon execute 0/9. All previous record counts unchanged. Read-only SQL role simulation for existing paid sandbox QA member yielded own access true, unrelated owner false. Transactional invite generation returned 64-character token and brand returned data; rollback verified invite count 0. No token or personal identifiers retained here. All existing five members are admins; no worker available for hosted end-to-end test. Real browser Auth/worker invitation workflow still pending. Existing live billing/publication not enabled. No additional spend.
