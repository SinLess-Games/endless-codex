# ADR-024: Free tier, metered AI, credits and cosmetics

**Status:** Accepted direction, November 28, 2026; Initial isolated UI previews implemented; authoritative integration and remaining acceptance requirements pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

The owner approved a permanent free tier, daily/monthly AI limits, non-expiring purchased AI credits, both earnable and purchasable cosmetics, separate cosmetic currency/direct purchases, free seasonal events and no leaderboards.

## Decision

Keep server-authoritative independent daily/monthly allowances, non-expiring purchased AI credits and separate cosmetic currency; no pay-to-win. Purchased AI credits retained after subscription change. Earnable/purchasable cosmetic currency is the adopted recommendation; free seasonal rewards, no paid battle pass or competitive rankings. Base prices remain USD 9.99/mo and 99.99/yr. UI displays actual balances, limits/reset times, costs, and explicit purchases; no automatic charges.

### Phase 4.8 subscriptions, entitlements and credit accounting (approved November 30, 2026)

- **Payment channels:** Stripe for web and Apple/Google in-app purchases for their respective mobile stores. A unified server-side entitlement service reconciles verified provider transactions and subscription lifecycle events; clients never grant entitlements themselves. Actual store requirements, regional pricing, tax handling and provider compatibility must be reviewed before activation.
- **Subscription options:** Permanent free tier (USD 0), premium monthly (USD 9.99), and premium annual (USD 99.99). Monthly and annual premium share the same benefits; annual pricing is discounted. Core gameplay remains accessible to free players. Exact premium benefits and usage limits are not yet finalized.
- **Free daily AI credits:** Refresh a fixed daily allowance; unused free daily credits do not roll over. Reset affects only that allowance, not accumulated or purchased balances.
- **Premium daily AI credits:** Add each daily grant to the existing accumulated premium balance; unused premium credits accumulate without expiration. This replaces any conflicting earlier allowance-reset direction for premium grants. Exact grant amounts, reset timezone, eligibility at the daily boundary and treatment of accumulated premium credits after subscription lapse require clarification. Previously approved monthly usage limits remain subject to reconciliation; they must not silently expire accumulated credits.
- **Purchased AI credits:** Separate non-expiring balance, independent of daily allowances and subscription changes; purchased credits do not count toward the daily grant or refresh amount. Spend available free daily credits first, accumulated premium credits second and purchased credits last. Do not assume any specific grant quantity or pack price.
- **Cosmetics:** Keep cosmetic currency separate from AI credits and gameplay currencies. Cosmetic currency is not spendable on gameplay and must not grant mechanical advantage. Preserve earned and purchased cosmetic options, free seasonal rewards and the existing no-pay-to-win policy.
- **Refunds and disputes:** Follow applicable payment platform rules and mandatory law; otherwise no discretionary refunds under the approved policy. Record verified refunds, reversals and disputes through the entitlement/accounting service. Exact treatment of spent credits, chargebacks, subscriptions and negative balances requires a reviewed policy. Do not claim this ADR overrides legal terms or store rules.

Implementation guardrails: maintain authoritative, auditable account-scoped ledgers with separate balance categories, idempotent grants and provider event handling, verified receipts/webhooks, atomic debits and reconciliation. Prevent double spending and duplicate fulfillment; verify concurrency, retries, subscription changes, refunds and cross-account isolation. Keep billing, AI credits and cosmetics independently release-gated, with defaults disabled until verified. Financial balances and entitlements must be checked against authoritative state, not cached values; invalidate affected account queries after confirmed changes. No campaign rollback may undo financial or entitlement records. Follow ADR-004, ADR-009 and ADR-016. Provider secrets remain server-only. These are implementation requirements, not proof of active payments or approved provider configurations.

### Lifetime Premium (approved December 3, 2026)

- **Price:** USD 399.99 as a one-time purchase, with no automatic renewal. The USD 9.99 monthly and USD 99.99 annual plans are unchanged.
- **Access:** A non-renewing Premium entitlement for the account under the eventual service terms; it does not grant staff or campaign permissions.
- **AI credits:** Include a single AI-credit grant after a verified purchase. Do not accrue daily Premium subscription credits for the lifetime entitlement. Lifetime members may buy optional credits separately. The one-time grant size is not yet set.
- **Activation gates:** Define the lifetime offer and availability terms before sale. Review each store's one-time purchase and restoration requirements. Verify receipt ownership, grant-once fulfillment, retries, revocations and refunds before enabling checkout. No offer is live.

## Consequences

Credit names/units, limits, entitlements, packs, prices, legal/store policies, reward balance, ledger and fraud controls remain open. No client-authoritative accounting or billing integration in Phase 3. No paid randomized loot boxes proposed; protect minors and review commerce before release.

## Implementation scope

3.11 and 3.12 UI surfaces; later billing, AI metering, progression and commerce phases. Not binding legal terms; see legal-release-decisions.md.

See [Phase 3 implementation and review](../ui/phase-03-final-review.md) for verified scope and outstanding requirements.
