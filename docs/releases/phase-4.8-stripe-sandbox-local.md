# Stripe sandbox local verification (Phase 4.8)

**Status: not payment-ready.** Never use a live Stripe key or enable production checkout. The sandbox Checkout route is development/test-only, opt-in, and loopback-origin restricted.

## Local secrets (do not commit or paste into chat)

Use the ignored `.dev.vars` on the development PC or a secure secrets manager. Configure:

- `STRIPE_SANDBOX_SECRET_KEY`: **test-mode** `rk_test_...` (preferred) or `sk_test_...` key from the Endless Codex sandbox Stripe account, never a publishable or live key.
- `STRIPE_SANDBOX_WEBHOOK_SECRET`: test webhook endpoint signing secret `whsec_...`, not the API key.
- `STRIPE_SANDBOX_ACCOUNT_ID`: expected Endless Codex sandbox `acct_...` identifier. Verify this in Stripe's account settings.
- `STRIPE_SANDBOX_CHECKOUT_PREVIEW_ENABLED=true`: only while running isolated local checkout tests; default is disabled.
- `AUTH_OAUTH_PREVIEW_ORIGIN`: approved local loopback origin, consistent with existing auth-preview setup.

The local development PC has the restricted test key and sandbox account ID. No permanent Stripe webhook signing secret is configured. Do not copy credentials into source code, `VITE_*`, logs, or committed example files. Confirm `.dev.vars` is ignored before entering credentials.

## Verification sequence

1. Run `pnpm exec vitest run --config vitest.foundation.config.ts tests/integration/api/stripe-sandbox-local.test.ts` to verify the isolated Miniflare D1 migrations, duplicate event handling and immutable checkout ownership. This test never calls Stripe.
2. After the auth and D1 migrations are present locally, start the Worker in development mode. Request a CSRF proof using the authenticated checkout preview endpoint with `X-Checkout-Action: csrf` and the same-origin `Origin` header. The session must be verified and MFA-compliant.
3. Submit a server-approved kind and amount to the same endpoint with `X-CSRF-Token`. Verify that a `cs_test_` Checkout session is recorded in D1 **before** the hosted URL is returned. Use only Stripe test cards and test mode.
4. Deliver signed test events and inspect the immutable inbox. The webhook can acknowledge completed, paid one-time Checkout events only after Stripe account/session retrieval and idempotent D1 fulfillment. It still returns 503 for unsupported event types and failed verification; unsupported recurring cases and reversals remain gated. Do not treat 503 as success or activate production.
5. Verify the provider account, locally recorded owner, price and billing period before applying entitlements. Exercise initial payment, renewal, failure and recovery from actual Stripe subscription events before any release.

The mounted-route test verifies authenticated Checkout creation using isolated D1 and a simulated Stripe response, including refusal after session revocation. It does **not** verify a successful Stripe API call or an end-to-end sandbox payment. No migration should be applied to remote D1 without separate approval.

On December 4, an isolated local Worker opened an actual $5 AI credits
Checkout in the Endless Codex sandbox. Stripe marked the test-card payment
paid. Duplicate locally signed events were verified against Stripe. This
does not test direct webhook delivery from Stripe or enable any live flows.

A second isolated $5 sandbox purchase exercised an actual Stripe event via
the official Stripe CLI loopback relay. The Worker returned HTTP 200 to
both the forwarded event and an unchanged replay of its body and signature.
D1 recorded exactly one purchase of 5,000 AI credits for the original account.
The temporary sandbox relay key was expired and local secrets were removed.
The isolated Cloudflare webhook test is recorded below; hosted development and production remain untouched.

Signed-route tests now exercise first payment, routine renewal, payment failure,
and recovery of the same invoice within seven days. Invoice hydration is pinned
to Stripe API version 2024-06-20. The round trip requires sandbox invoice read
permission; the existing one-time Checkout key does not have it. Real Stripe sandbox subscription events now pass for monthly Premium using a
synthetic customer on a Stripe test clock and the official CLI loopback relay.
The first paid invoice retried after Checkout ownership was recorded. A paid
renewal advanced access once, a declined renewal began seven-day grace, and
payment on the same invoice after two simulated days restored missed daily
grants once. Repeating its signed failure event after recovery did not reopen
grace. The test clocks and subscriptions were removed; the temporary key was
expired. No live or hosted payment behavior was enabled. A separate $99.99 annual Premium sandbox Checkout also passed. A verified
Stripe invoice applied one calendar year of Premium to the original account,
and duplicate signed deliveries produced exactly one transition. The synthetic
subscription and temporary key were removed. The Stripe test clock subsequently verified a paid $99.99 annual renewal:
it extended Premium by one calendar year exactly once across signed replays.
Shared dev delivery and post-grace reactivation remain open.

## Direct hosted sandbox webhook

A temporary Cloudflare Worker and separate D1 database accepted Stripe's
direct `checkout.session.completed` delivery for a synthetic $5 sandbox
Checkout. Unsigned requests were rejected and app routes were not served.
Stripe's real resend exposed that its delivery envelope can vary, so the
inbox now fingerprints the authenticated event snapshot independently of
the pending-delivery count and JSON ordering. Signature verification still
uses the raw request bytes. After the fix, Cloudflare recorded HTTP 200 for
Stripe's direct resend, and D1 retained one purchase and exactly 5,000 AI
credits. The temporary destination, Worker, database, and test credential
were removed. Shared development, production, and Cloudflare Access were
not changed.

## Post-grace payment reactivation

A real sandbox payment after the grace window previously returned HTTP 503
without restoring access. Verified late payments now reactivate only the
unexpired remainder of the original paid period. The transition is recorded
atomically by invoice and does not grant missed credits or change existing
balances. A fully expired payment now enters the sandbox billing review queue instead of reactivating access. The signed
local integration test covers concurrent replays and a delayed failed-payment
event. Actual Stripe sandbox delivery also passed: payment on day eight restored access through the original end date exactly once, replaying the old failure left Premium active, and the existing wallet did not change. The synthetic subscription and temporary key were removed.

## Review an invoice for an expired period

After applying the sandbox migrations to an isolated local D1 database,
authorized operators can list the 100 oldest flagged payments. This query
is read-only and never targets a remote database:

    pnpm exec wrangler d1 execute DB --env dev --local --file scripts/database/stripe-expired-invoice-reviews.sql

The inbox records one immutable review item per independently verified paid
invoice and only acknowledges Stripe after the item is durable (or a
matching fulfillment is already recorded). Replays and a delayed failure
do not create another review. No Premium time, balance adjustment, refund,
or credit grant is triggered by recording the item. The internal `listExpiredSandboxInvoiceReviews` repository function now
provides a paginated read of review evidence, ordered by queue time and
invoice ID. It requires a currently assigned Owner or Finance role, a
post-assignment MFA session less than five minutes old, and enabled
`adminConsole` and `adminBilling` flags. It excludes the operator's own
invoice records. Authority and evidence are read together on the primary
database. Pages contain at most 100 items, and unauthorized requests return
no data. The local D1 integration test verifies pagination, self-review
exclusion, stale MFA, role revocation and flag changes, without creating
wallet records or modifying the review evidence.

### Evidence-only refund resolution (December 5)

Migration `0053_stripe_sandbox_expired_invoice_resolutions.sql` adds an immutable
audit record for a review that has been resolved by an independently verified,
already completed full sandbox refund. The internal
`resolveRefundedSandboxInvoiceReview` function checks current Owner/Finance
authority, fresh post-assignment MFA, billing flags and self-review exclusion
before and after provider I/O. It reads the configured sandbox account, refund
and associated charge through Stripe's GET endpoints, using the existing
2024-06-20 API version. Only a single successful USD refund for the exact
original charge, payment intent, invoice and amount is supported. Partial,
pending, disputed, live-mode or mismatched payments are not resolved. The
refund, charge and payment intent are unique across resolution records.

The record retains the actor, reason, provider evidence identifiers, amount
and timestamps. A guarded write inserts at most one record, and the unresolved
inbox and local diagnostic query exclude resolved items. Original review
evidence remains immutable and still prevents duplicate entitlement fulfillment.
There are no wallet, entitlement, grant or Stripe mutations. The reason is
private audit evidence, not telemetry; do not include secrets or personal data.

Local D1 integration tests with synthetic provider responses cover denied
authority, malformed input, provider mismatches, timestamp validation, flag
revocation during provider verification, concurrent submissions, immutable
audit records and unchanged wallet state. No real refund was issued or
retrieved for this test. The existing sandbox API version's actual refund
response must still be verified using a separately authorized synthetic
provider fixture.

This internal function has no HTTP endpoint or hosted operator UI. This is
reconciliation of a completed provider action, not refund-issuing authority.
Partial or multiple refunds, chargeback resolution, active subscription
reversals, provider webhook integration, reconciliation of subsequent
provider changes and the remaining approval and UI gates remain open.
Do not resolve a case by editing immutable review or resolution records.

Provider and database references reviewed December 5: [Stripe refund
retrieval](https://docs.stripe.com/api/refunds/retrieve), [charge
retrieval](https://docs.stripe.com/api/charges/retrieve), [D1 binding
API](https://developers.cloudflare.com/d1/worker-api/d1-database/) and
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/). The
guarded statements remain below D1's 100-bound-parameter limit and no
new bindings or remote database changes are introduced.

A Stripe test clock advanced beyond the entire renewal period before payment.
The actual signed sandbox payment and its replay both returned HTTP 200.
The database retained one review item, Premium stayed expired, and the
existing wallet and grant history were unchanged. The synthetic subscription
was removed and its temporary sandbox key was expired.

## Review queue alerting

A committed new review emits the fixed event
`billing.stripe.expired_invoice_review_queued`. The log has service,
environment, severity and timestamp only, with no request, user, invoice,
account, payment, amount or balance data. There is no signal for a replay,
failed database write or existing fulfillment. Telemetry failures do not
change the webhook result. The D1 review queue remains the source of truth.

The Worker queues this fixed warning in development and test when the existing
OTLP Queue and logs export are enabled. The external OTLP receiver cannot submit
this internal event, and production will not accept or emit it. Queue delivery is
best effort and may be retried independently of Stripe's acknowledgement.

The [candidate Loki alert](../../config/observability/loki-billing-review-alerts.example.yaml)
matches the exact queued OTLP body, excludes test and production, and labels
notifications **DEV** for the existing Endless Codex Discord destination.
It warns when new cases were observed in the last 15 minutes. Alert resolution
only means the log left that window; it does not resolve a review case.
If logs are missing, inspect D1 with the read-only query above. This candidate
does not install a Grafana rule or change permanent notification routing.

## One-time pack refund webhooks

The sandbox webhook now handles `refund.created`, `refund.updated`, and the legacy
`charge.refund.updated` event for a single successful full refund of an already
fulfilled AI credit or Astral Shard pack. Raw signatures and the immutable
event digest are checked before provider processing. Four read-only requests
to the configured sandbox account verify the account, refund, charge and
unique completed payment-mode Checkout session (filtered by PaymentIntent,
with a two-result limit). The verification uses the pinned Stripe API version
2024-06-20 and rejects redirects, non-USD amounts, live-mode charges, invoice
payments, disputes, partial refunds, ambiguous Checkout results and mismatched
amounts or identifiers. The original server-recorded Checkout intent and
fulfilled purchase must match on account owner, pack kind and price. Webhook
metadata is not authority for ownership or amounts.

The existing immutable purchase reversal ledger and atomic balance trigger
apply the compensating debit once using the original payment transaction and
provider refund ID. Duplicate events and concurrent delivery cannot debit
twice. A refund arriving before fulfillment receives a retryable 503 rather
than creating a wallet or acknowledging an unresolved action. Refunds that
are pending, failed, unsupported or unverifiable also fail closed; a durable
unsupported-case queue and follow-up reconciliation remain necessary.
Negative purchased-credit balances are repaid by future purchases in that
balance; unrelated balances remain untouched. No refund is initiated through
the application and no refund authority limit is implied.

Five local integration tests with synthetic Stripe responses cover signed
event replays and updates, concurrent shard reversals, spent-credit debt and
recovery, mismatched provider/ownership evidence, out-of-order delivery and
Lifetime exclusion. No new database migration or binding is required.
Real sandbox response and webhook delivery verification, partial/multiple
refunds, `charge.refunded`, disputes, subscription reversals, subsequent
provider status changes, operator visibility and daily reconciliation remain
open. Do not enable live payments based on this verification.

References reviewed December 5, 2026: [refund object](https://docs.stripe.com/api/refunds/object?api-version=2024-06-20),
[charge object](https://docs.stripe.com/api/charges/object?api-version=2024-06-20),
[Checkout session list](https://docs.stripe.com/api/checkout/sessions/list?api-version=2024-06-20),
[event types](https://docs.stripe.com/api/events/types),
[D1 database API](https://developers.cloudflare.com/d1/worker-api/d1-database/),
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

## Verified full-pack dispute reconciliation

Migration `0054_stripe_sandbox_pack_disputes.sql` records immutable
provider observations for full one-time credit or Astral Shard pack disputes.
The sandbox webhook accepts the supported `charge.dispute.created`,
`charge.dispute.updated`, `charge.dispute.closed`,
`charge.dispute.funds_withdrawn` and `charge.dispute.funds_reinstated` events.
The signed event's object ID is a lookup key only. The server retrieves the
configured sandbox account, current dispute, associated charge and unique
completed payment-mode Checkout session using Stripe API version 2024-06-20.
Original server-owned Checkout and fulfilled purchase evidence must match.
No account selection, amounts, provider status or metadata in the event body
are trusted for compensation.

The supported statuses are needs_response, under_review, won and lost.
An open or won dispute records evidence but does not debit a wallet. A lost
dispute for the full, previously unrefunded pack creates one compensating
chargeback entry using the existing reversal ledger. A confirmed fraudulent
open/lost dispute triggers an audited financial restriction when the wallet
is not already restricted. This deliberately narrow fraud rule is an initial
implementation of ADR-024, not a comprehensive fraud scoring policy.
Restriction and loss accounting happen atomically with new evidence in a
D1 trigger. A repeated observation cannot debit or restrict twice. Staff
review may lift the restriction through the existing fresh-MFA Owner/Finance
operation; a later observation of the same fraudulent dispute does not
automatically undo that review. A provider win does not automatically lift
restrictions. The provider observation and system audit record retain the
evidence of the decision, without introducing a synthetic staff account.

Conflicting terminal observations, different disputes for the same purchase,
changed evidence, partial disputes, invoices, Lifetime transactions,
previous refunds, warning/inquiry statuses and unfulfilled or unverifiable
purchases remain retryable reconciliation cases. They do not trigger a
second debit. A late delivery retrieves current status, not the stale
event status; a concurrent stale observation cannot overwrite a terminal
record. There is no submission of dispute evidence or provider mutation.

Local D1 tests use synthetic Stripe GET responses to exercise signed event
delivery, concurrent full losses, restriction and reviewed lift, won and
ordinary open disputes, stale/contradictory states, partial or wrong-provider
evidence, conflicting reversals and immutable audit records. Actual sandbox
dispute delivery, operator case management, partial disputes, terminal
reinstatement corrections and daily reconciliation remain separate release
gates.

Current references: [Stripe dispute object](https://docs.stripe.com/api/disputes/object?api-version=2024-06-20),
[dispute retrieval](https://docs.stripe.com/api/disputes/retrieve?api-version=2024-06-20),
[D1 database API](https://developers.cloudflare.com/d1/worker-api/d1-database/),
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/).
Four external verification requests and bounded prepared statements fit
within the reviewed limits. No new bindings or hosted resources are needed.
