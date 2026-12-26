# Phase 4.8 production release checklist

Status: **NOT READY**. Audit baseline: December 4, 2026. This is an evidence-based first pass, not an exhaustive implementation or security review. No payment activation, migration application, deployment, or provider setup is authorized by this checklist.

Sources: `docs/roadmap/phase-04.md` section 4.8; `docs/decisions/ADR-024-entitlements-and-cosmetics.md`; `docs/decisions/ADR-004-authorization.md`; `AGENTS.md`.

## Gate 1: Requirements and implementation audit (IN PROGRESS)

- [x] Locate authoritative approved requirements and inspect the current repository and Git status.
- [x] Identify implemented billing primitives and test baseline.
- [x] Inventory the major requirement groups against their implementation and test surfaces; detailed per-case traceability and hosted evidence remain Gate 8 work.
- [ ] Resolve outstanding policy decisions and sign off acceptance criteria.

### Requirement traceability (source inspection, December 4)

| Approved requirement                                                  | Current evidence                                                                           | Assessment                                                                          |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Pricing and credit policy                                             | `src/shared/constants/billing-policy.ts`; accounting unit tests                            | Implemented constants; no live offers                                               |
| Subscription lifecycle and seven-day grace                            | `src/shared/billing/subscription-lifecycle.ts`; lifecycle unit tests; recovery primitive   | Sandbox monthly/annual lifecycle verified; upgrades and live transitions pending    |
| Authoritative billing ledger and migration schema                     | `migrations/0039`–`0046`, `src/worker/database/billing-*.ts`; billing integration tests    | Partial, locally tested; migrations not deployed                                    |
| Purchases and one-time Lifetime fulfillment                           | `billing-purchases.ts`                                                                     | Sandbox one-time credit fulfillment verified; Lifetime upgrade/cancellation pending |
| Daily/Premium grants and missed periods                               | `billing-grants.ts`, `billing-recovery.ts`                                                 | Partial; missed premium catch-up explicitly absent from grant refresh               |
| AI reserve/settle and 20% cap                                         | `billing-reservations.ts`, `billing-settlements.ts`                                        | Internal primitives; no AI dispatch integration                                     |
| Refunds, deficits and restrictions                                    | `billing-reversals.ts`, `billing-restrictions.ts`; migrations                              | Partial; no provider refund webhook integration                                     |
| Dual-admin adjustment and audit                                       | `billing-adjustments.ts`, `billing-approval-requests.ts`; integration tests                | Locally tested; operational UI/production review pending                            |
| Checkout, Stripe webhooks, reconciliation                             | Sandbox-only Checkout and signed webhook routes; isolated provider delivery tests passed   | Sandbox integration partial; reconciliation and live release pending                |
| Cosmetic marketplace, shard packs, ownership, founder/seasonal grants | `profile-cosmetics` preview route and shared schema; billing shard primitives              | Mostly missing live marketplace and reward integration                              |
| Financial reports, fraud/cost alerts and job scheduling               | Admin preview explicitly says unavailable; no billing endpoints found                      | Missing or not verified; broader integration review required                        |
| Cross-client billing UI and entitlement restore                       | `src/ui/admin/AdminConsolePreview.tsx` explicitly reports disconnected billing and credits | Missing live UI and restore verification                                            |
| Security, store compliance, release validation                        | ADR-004/ADR-024; Node test baseline                                                        | Partial; sandbox, Worker and legal gates outstanding                                |

### Initial evidence

- **Implemented locally, not production-verified:** `migrations/0039` through `0046` include billing wallet, grant, purchase, reversal, restriction and adjustment structures; `src/worker/database/billing-*.ts` contains grant refresh, purchase fulfillment, reservation, settlement, recovery, reversal, restriction and administrative adjustment primitives. These are partly uncommitted working-tree files.
- **Verified in Node harness:** `pnpm test:foundation` passed 486 tests in 67 files after a test-only Cloudflare module alias fix; typecheck, focused ESLint and Prettier checks passed. This is not a Cloudflare runtime or provider sandbox certification.
- **Not integrated:** `billing-purchases.ts` explicitly requires callers to verify payment independently and blocks recurring-to-Lifetime upgrades until cancellation/proration is implemented. `billing-reservations.ts` explicitly says no AI execution or HTTP route is wired. `billing-grants.ts` explicitly says missed premium-period catch-up is not implemented.
- **Initial audit superseded:** sandbox Checkout and webhook routes are now mounted, with verified local and isolated hosted sandbox delivery. See the sandbox runbook for exact supported event cases. Production payments and general billing API/UI remain disabled.
- **Not yet verified:** Stripe provider setup/webhooks, mobile/store compliance, actual AI metering, scheduled grant/reconciliation jobs, financial reporting and fraud alerts, cosmetic catalog purchases, cross-client restoration and release/rollback drills.
- **UI mismatch:** `src/ui/App.tsx` and `src/ui/public/PublicHighlights.tsx` still describe pack pricing and allowances as undecided, while ADR-024 approves defaults. Update public copy before launch.
- **Roadmap:** updated to reflect the local ledger and sandbox payment implementation; production release is still blocked.

## Gate 2: Payments and provider compliance (IN PROGRESS)

- [x] Confirm connected **Endless Codex sandbox** account (not live production).
- [x] Implement standalone Stripe raw-body webhook signature verifier with five-minute timestamp tolerance and tests (`src/worker/lib/billing/stripe-signature.ts`, `tests/unit/foundation/stripe-signature.test.ts`). This is not a live webhook endpoint.
- [x] Add sandbox-only webhook ingress with signature verification and fail-closed retry response (no event acknowledged or fulfilled).
- [x] Add an immutable D1 sandbox event inbox (`0047_stripe_sandbox_events.sql`) with event-ID conflict checks and exact payload digest; authenticated events remain unfulfilled and retryable.
- [x] Add strict sandbox account-field comparison and immutable server-issued checkout ownership record (`0048_stripe_sandbox_checkout_intents.sql`); no public checkout creation or fulfillment yet.
- [x] Verify account identity independently for supported direct-account sandbox events.
- [x] Verify the mounted sandbox Checkout route binds ownership to the signed-in account using isolated D1; Stripe transport is mocked.
- [x] Atomically link supported verified one-time credit purchases to the purchase ledger and acknowledge only committed fulfillment; additional payment cases remain open.
- [x] Implement test-key-only Stripe Checkout session request helper with approved server-side catalog amounts, hosted URLs and idempotency key (`src/worker/lib/billing/stripe-checkout.ts`); unit tested with mocked Stripe responses.
- [x] Wire the helper to the authenticated, CSRF-protected loopback route. Recheck the session in the ownership write and withhold the URL if the write fails or access was revoked.
- [x] Verify supported one-time credit purchase and monthly/annual subscription cases end-to-end in Stripe sandbox; full provider-event coverage remains incomplete.

- [ ] Stripe server-side checkout, authenticated webhooks and idempotent fulfillment.
- [ ] Refunds, chargebacks, subscription transitions and Lifetime upgrade proration.
- [ ] Replayed/out-of-order provider events and daily reconciliation.
- [ ] Google Pay, app-store rules, minors, tax and regional compliance reviewed.

## Gate 3: Entitlements (PARTIAL)

- [ ] Verify Free, monthly, annual and Lifetime access and lifecycle against real provider events.
- [ ] Restore entitlements across supported web/desktop/mobile clients.
- [ ] Enforce cancellation, grace, upgrade/downgrade and one-time grants.

## Gate 4: AI credit accounting (PARTIAL)

- [ ] Wire authenticated AI execution to reserve, settle, refund and provider cost meter.
- [ ] Verify 20% per-request cap, daily UTC grants and premium catch-up.
- [ ] Test retries, concurrency, deficits and cross-client balance consistency.

## Gate 5: Astral Shards and cosmetics (PARTIAL)

- [ ] Implement and verify shard purchases, recurring grants, catalog, bundles and permanent unlocks.
- [ ] Verify personal/campaign ownership, transfers, founder and seasonal exclusives.
- [ ] Test refund reversal, authorization and synchronization.

## Gate 6: Financial operations (NOT VERIFIED)

- [ ] Daily Stripe reconciliation, discrepancy alerts and auditable resolution.
- [ ] Owner/CFO reports, cost thresholds, fraud review and restriction workflows.
- [ ] Scheduled jobs, missed runs, retries, dead-letter recovery and idempotency.

## Gate 7: Security and legal release review (NOT VERIFIED)

- [ ] Complete role/MFA/dual approval, account isolation and concurrency review.
- [ ] Confirm secrets, privacy, retention, payment/store legal obligations and release flags.

## Gate 8: Full release validation (NOT COMPLETE)

- [x] Initial foundation Vitest baseline: 486/486 passing; 67/67 files.
- [x] Previous expanded foundation suite: 532/532 passing (79/79 files) with two workers. The previously timed-out privacy test also passed in a separate targeted run.
- [x] Final foundation coverage gate: 541/541 tests passing across 80 files with two workers. Statements 82.50% / 80%, branches 77.59% / 75%, functions 80.73% / 80%, lines 86.87% / 80%. Added nine isolated D1/R2 integration tests for authorization, account privacy, authentication and campaign operations; no thresholds changed. Full TypeScript, ESLint and formatting rerun passed.
- [x] Full TypeScript, ESLint and formatting checks passed after fixing two browser-test globals and generated JSON formatting. Production build and Wrangler dry run passed in the isolated checkout. Local Node 24 differs from the pinned CI Node 22; repeat full CI before release.
- [x] D1/Drizzle history through 0052 reconciled, generated table shapes checked against original SQL, history guard passed, no pending schema changes. No remote migration applied.
- [x] TypeScript and focused ESLint/Prettier checks for test-harness fix.
- [ ] Complete Worker/browser/native verification.
- [ ] Wrangler dry run, sandbox end-to-end tests, recovery and rollback verification.

## Gate 9: Production approval (BLOCKED)

- [ ] Review release evidence, approve exact target and rollout/monitoring plan.
- [ ] Explicit owner authorization before activating purchases or deploying.

## Next action

Complete the remaining verification gates and implement audited expired-invoice resolution and verified refund/dispute handling. The internal read-only operator inbox now enforces fresh Owner/Finance MFA and current billing flags, excludes self-review and paginates immutable sandbox evidence. Local D1 integration tests passed; there is no public operator route or payment mutation. Keep Stripe signing secrets out of source control and use the sandbox only. Do not turn on payments until all mandatory gates pass.

Local sandbox setup and isolated D1 test instructions: [phase-4.8-stripe-sandbox-local.md](phase-4.8-stripe-sandbox-local.md). An actual sandbox test-card payment passed through the local Checkout route. Stripe CLI forwarded the sandbox completion event to the local Worker. The original signed delivery and an unchanged replay both returned HTTP 200, and D1 recorded exactly one 5,000-credit purchase. Direct hosted delivery is verified on a temporary sandbox Worker and isolated D1. Actual Stripe sandbox monthly subscription events were forwarded to the local Worker and verified for activation, paid renewal, failed renewal, grace recovery and duplicate delivery. The $99.99 annual sandbox Checkout and signed invoice granted one calendar year of Premium exactly once. An actual Stripe sandbox annual renewal extended Premium by one calendar year exactly once. On the temporary hosted Worker, Stripe's actual resend returned HTTP 200 and did not grant credits twice. The temporary destination and infrastructure were removed. Shared dev remains unchanged and intentionally does not receive Stripe webhooks. A real Stripe sandbox payment one day after grace was marked paid by Stripe, but the signed event and its replay returned 503 and did not restore access. Post-grace reactivation now passes locally for the unexpired paid period without backfilling grants. The day-eight reactivation also passed with actual Stripe sandbox delivery and replay, without changing the wallet. Verified payments for fully expired periods now create one durable sandbox review item without restarting access or moving funds. An actual Stripe sandbox payment after the whole period ended returned HTTP 200 on its initial delivery and replay, with one review item and no access or wallet changes. A redacted sandbox signal and candidate Loki rule are implemented; operator resolution, hosted alert delivery and notification routing remain release gates.

### December 5: expired-invoice resolution

- [x] Implement evidence-only sandbox closure after an independently verified single successful full refund; retain immutable review and resolution records, current staff authorization, fresh MFA, release flags, self-review exclusion and unique provider identifiers.
- [x] Local D1 tests with mocked Stripe GET responses verify rejection of partial/pending/live/disputed/mismatched payments, revocation during I/O, concurrent resolution and no wallet changes. Migration 0053, generated snapshot and journal validated locally.
- [ ] Verify actual Stripe sandbox refund response and replay using an explicitly authorized fixture. Implement remaining provider refund/chargeback event processing, financial adjustments and reconciliation, staff UI and authorized release.
- [ ] Confirm refund-issuing authority and approval limits. The internal function never initiates a refund or authorizes a financial adjustment.

### December 5: full pack refund event reconciliation

- [x] Implement sandbox-only signed refund event processing for a single successful full refund of a previously fulfilled credit or shard pack, using independent provider retrieval and the immutable original Checkout and purchase records.
- [x] Verify local D1 compensation, replay/concurrency safety, negative purchased-credit recovery, unrelated balance preservation, denied provider/ownership mismatches, out-of-order delivery and Lifetime exclusion with five synthetic-response integration tests.
- [ ] Verify actual Stripe sandbox response and webhook replay, unsupported/partial refund and dispute queue, refund status changes, subscription reversals and daily reconciliation; keep production disabled.

### December 5: full-pack disputes

- [x] Implement immutable sandbox dispute observations, verified full-pack loss compensation and a once-per-dispute fraud restriction audit in migration 0054.
- [x] Local D1 integration tests verify open/won/lost status behavior, signed replay, simultaneous loss reconciliation, reviewed restriction lift, conflict rejection and immutable evidence. No external Stripe actions were performed.
- [ ] Verify actual Stripe sandbox dispute lifecycle and delivery, operator review visibility, partial/inquiry/subscription cases, provider status corrections, reconciliation and approved fraud thresholds.
- [ ] Complete remaining 4.8 integration and release gates; the sandbox implementation does not establish commercial payment readiness.

### Updated foundation coverage gate

- [x] All 565 foundation tests across 81 files passed in an isolated local checkout. Lines 92.54%, statements 89.00%, functions 89.68%, branches 85.35%; all four satisfy the new 85% ADR-010 floor. Schema validation now compares equivalent inline uniqueness and declared foreign keys with the actual migrated database. Additional tests cover privacy, native authentication, campaign sync, image handling and OTLP boundaries. No implementation exclusions.
- [x] TypeScript, lint, formatting, Drizzle history/schema validation, production build guard and Wrangler dry run passed. Local Node 24 differs from pinned CI Node 22.
- [ ] Repeat CI and complete browser/native/Worker release gates.
