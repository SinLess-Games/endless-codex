# ADR-024: Free tier, metered AI, credits and cosmetics

**Status:** Accepted direction, November 28, 2026; Initial isolated UI previews implemented; authoritative integration and remaining acceptance requirements pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

The owner approved a permanent free tier, daily/monthly AI limits, non-expiring purchased AI credits, both earnable and purchasable cosmetics, separate cosmetic currency/direct purchases, free seasonal events and no leaderboards.

## Decision

Keep server-authoritative independent daily/monthly allowances, non-expiring purchased AI credits and separate cosmetic currency; no pay-to-win. Purchased AI credits retained after subscription change. Earnable/purchasable cosmetic currency is the adopted recommendation; free seasonal rewards, no paid battle pass or competitive rankings. Base prices remain USD 9.99/mo and 99.99/yr. UI displays actual balances, limits/reset times, costs, and explicit purchases; no automatic charges.

### Phase 4.8 subscriptions, entitlements and credit accounting (approved November 30, 2026)

- **Payment channels:** Stripe and Google Pay are the owner-approved purchase channels across web, desktop and mobile for subscriptions, AI credits, Astral Shards and direct cosmetic purchases (updated December 4, 2026). Prefer Google Pay through Stripe where supported. This supersedes the earlier default of Apple/Google in-app billing. Do not bypass mandatory store rules; where the approved checkout is not permitted or supported, leave purchasing disabled pending a compliant distribution or payment decision by the owner. A unified server-side entitlement service reconciles verified provider transactions and subscription lifecycle events; clients never grant entitlements themselves. Actual store requirements, regional pricing, tax handling and provider compatibility must be reviewed before activation.
- **Subscription options:** Permanent free tier (USD 0), premium monthly (USD 9.99), and premium annual (USD 99.99). Monthly and annual premium share the same benefits; annual pricing is discounted. Core gameplay remains accessible to free players. Free includes full core campaigns, characters and basic AI Dungeon Master interactions within available credits. Premium (including Lifetime) adds higher-quality AI models, longer context, faster queues and cosmetic perks, without gameplay power or pay-to-win mechanics. Exact model eligibility, context and queue limits remain implementation decisions.
- **Free daily AI credits:** Refresh 200 credits for every tier at midnight UTC; unused free daily credits do not roll over. Show a countdown to the next refresh. Reset affects only that allowance, not accumulated or purchased balances.
- **Premium daily AI credits:** Monthly and annual Premium receive 300 additional credits at midnight UTC (500 total new daily credits including the base 200). Add the additional grant to the existing accumulated premium balance; unused premium credits accumulate without expiration and remain available after subscription lapse. Lifetime Premium receives only the base daily grant. This replaces any conflicting earlier allowance-reset direction for premium grants. Previously approved monthly usage limits remain subject to reconciliation; they must not silently expire accumulated credits.
- **Purchased AI credits:** Separate non-expiring balance, independent of daily allowances and subscription changes; purchased credits do not count toward the daily grant or refresh amount. Spend available free daily credits first, accumulated premium credits second and purchased credits last. Use the approved pack prices and grant quantities below.
- **Cosmetics:** Keep cosmetic currency separate from AI credits and gameplay currencies. Cosmetic currency is not spendable on gameplay and must not grant mechanical advantage. Preserve earned and purchased cosmetic options, free seasonal rewards and the existing no-pay-to-win policy.
- **Refunds and disputes:** Follow applicable payment platform rules and mandatory law; otherwise no discretionary refunds under the approved policy. Record verified refunds, reversals and disputes through the entitlement/accounting service. Apply the approved reversal and negative-balance policy below; detailed provider reconciliation and subscription revocation remain implementation gates. Do not claim this ADR overrides legal terms or store rules.

Implementation guardrails: maintain authoritative, auditable account-scoped ledgers with separate balance categories, idempotent grants and provider event handling, verified receipts/webhooks, atomic debits and reconciliation. Prevent double spending and duplicate fulfillment; verify concurrency, retries, subscription changes, refunds and cross-account isolation. Keep billing, AI credits and cosmetics independently release-gated, with defaults disabled until verified. Financial balances and entitlements must be checked against authoritative state, not cached values; invalidate affected account queries after confirmed changes. No campaign rollback may undo financial or entitlement records. Follow ADR-004, ADR-009 and ADR-016. Provider secrets remain server-only. These are implementation requirements, not proof of active payments or approved provider configurations.

### Lifetime Premium (approved December 3, 2026)

- **Price:** USD 399.99 as a one-time purchase, with no automatic renewal. The USD 9.99 monthly and USD 99.99 annual plans are unchanged.
- **Access:** A non-renewing Premium entitlement for the account under the eventual service terms; it does not grant staff or campaign permissions.
- **AI credits:** Grant 100,000 non-expiring AI credits once after a verified purchase, in addition to the standard 200 daily credits. Do not accrue the additional 300 daily Premium subscription credits for the lifetime entitlement. Lifetime members may buy optional credits separately. Fulfill the one-time grant idempotently.
- **Activation gates:** Define the lifetime offer and availability terms before sale. Review each store's one-time purchase and restoration requirements. Verify receipt ownership, grant-once fulfillment, retries, revocations and refunds before enabling checkout. No offer is live.

### AI credit pricing and subscription lifecycle (approved December 4, 2026)

- Retail purchasing power: 1,000 AI credits per USD 1 (USD 0.001 per credit). Price AI usage at twice the direct provider cost initially, with an administrator-configurable multiplier. Charge actual metered usage, not a fixed per-message fee; account for model rates, input/context and output tokens, and applicable image/audio or other AI usage. Non-AI campaign actions consume no AI credits. The multiplier implies a target 50% margin before fees and overhead, not verified profitability.
- Initial purchased packs: USD 5 for 5,000 credits, USD 10 for 10,000, USD 25 for 25,000, USD 50 for 50,000 and USD 100 for 100,000. No volume bonuses initially; purchased credits never expire.
- Monitor real beta usage, provider spend, credits per interaction and allowance exhaustion; the daily grant amounts are configurable without redeployment. At the initial multiplier, fully consumed daily grants represent USD 3 per free account or USD 7.50 per recurring Premium account per 30 days in direct AI costs, excluding other costs. The Lifetime grant represents USD 50 in direct AI cost at full use. These are modeled estimates, not validated costs.
- On ordinary cancellation or expiration, retain accumulated and purchased AI credits, shards and unlocked cosmetics. Stop future additional Premium grants and Premium-only feature access when paid access ends; continue the base 200 daily credits.
- Failed recurring payment: seven-day grace period with Premium features retained but additional AI and shard grants suspended. Restore eligible missed grants once payment succeeds during grace, without duplicates. If unresolved after seven days, return to Free while preserving legitimately acquired balances and cosmetics. A verified payment after grace reactivates Premium only for the unexpired remainder of the paid billing period, without catch-up grants. An invoice whose billing period has already ended needs reconciliation rather than automatic reactivation.
- Monthly-to-annual or Lifetime upgrades take effect immediately on verified payment, with unused paid subscription value credited toward the upgrade. Downgrades and cancellations take effect at the end of the paid billing period. Preserve existing acquired balances and cosmetics; do not duplicate grants. Block duplicate Lifetime purchases and automatically stop monthly or annual renewals upon verified Lifetime upgrade, applying prorated credit where allowed. Reconcile provider state and prevent overlapping recurring charges.
- Verified refunds or chargebacks reverse credits or shards tied to the affected purchase through compensating ledger entries. If spent, the affected balance may become negative; block spending from that balance until the deficit is recovered. Recover deficits only through future purchases or grants in the affected currency, without removing unrelated cosmetics or confiscating unrelated rewards. Protect unrelated purchases and earned rewards; suspicious chargebacks trigger administrative review, not automatic permanent bans. Mandatory legal and provider rules take precedence.
- Defer promotional discounts, codes, promotional credits and gifting until after beta; no promo codes at launch. Gate future promotional/gifting capabilities independently. Existing approved cosmetic bundle discounts remain part of the marketplace design.
- Monthly financial summaries include total revenue, direct AI costs, AI credits and shards granted and spent, outstanding balances, refunds and administrative adjustments. Restrict these reports to the Owner and CFO (authorized Finance capability); alert them automatically when costs exceed a configured percentage of revenue. Use direct AI cost relative to total net revenue: early warning at 40%, elevated warning at 50%, and critical alert at 70%. Notify the Owner and CFO; these alerts do not automatically shut down AI services. Validate thresholds during beta. Calculation period, zero-revenue handling, and exact permission identifiers remain implementation decisions. An individual authorized administrator may adjust up to 5,000 AI credits or 500 Astral Shards per adjustment; larger adjustments require approval from a second distinct authorized administrator. Every adjustment requires a recorded reason, step-up authentication and durable audit records. Do not split adjustments to circumvent approval; cumulative single-administrator limits are 10,000 AI credits or 1,000 Astral Shards per day and 25,000 AI credits or 2,500 Astral Shards per month. Any adjustment exceeding an applicable cumulative or per-adjustment limit requires dual approval. Refund authority limits, window boundaries and aggregate calculation details remain implementation decisions.
- AI request safeguards: display estimated credit cost before large requests, reserve credits before execution, settle against actual usage and release unused reserved credits, including on failure. Cap each request at 20% of the user’s current spendable AI-credit balance before reservation; enforce the cap server-side and prevent concurrent requests from overspending. If sufficient credits cannot be reserved, do not start the request. Exact rounding, low-balance behavior, failed-request settlement and estimation thresholds remain implementation decisions.
- Implementation gates: metering precision and rounding, request authorization and settlement, Lifetime grant ledger categorization, entitlement boundary and recovery handling, monthly AI usage limits if applicable, proration calculations, provider reconciliation, legal/store review and integration tests. No assumed flat message price or unverified profitability.

### Purchase security and reconciliation (approved December 4, 2026)

- Fulfill purchases and paid entitlements only after verified server-side Stripe payment confirmation, including Google Pay purchases processed through Stripe. Validate provider event authenticity and transaction/account ownership; never trust a client success screen or client-supplied receipt state.
- Use unique transaction identifiers, idempotent fulfillment and atomic balance updates to prevent duplicate grants and concurrent double spending across devices. Record purchases, grants, deductions, refunds and adjustments in append-only auditable ledgers.
- Monitor suspicious purchases, excessive payment attempts and anomalous transaction patterns. Temporarily restrict suspicious financial activity pending review rather than automatically banning the account or blocking ordinary gameplay. Preserve unrelated legitimate balances and rewards. Only the Owner or CFO may lift financial restrictions; require authorized, auditable review and applicable step-up authentication.
- Reconcile internal financial records against Stripe daily, alert authorized staff to discrepancies and retain auditable resolution records. Require step-up authentication and the adjustment approval rules above for administrative financial changes.
- Implementation gates include event replay and ordering, reconciliation failure handling, provider compatibility, fraud thresholds, privacy, per-request AI cost authorization and settlement, duplicate Lifetime purchase and overlapping recurring subscription protections, and integration tests. No live payment activation is authorized.

### Astral Shards and cosmetic marketplace (approved December 4, 2026)

#### Currency and grants

- Astral Shards are the cosmetic-only currency, separate from AI credits and campaign currencies. Use one account wallet for earned and purchased shards, with acquisition provenance retained in the ledger. Shards never expire, cannot be transferred, traded, sold, cashed out or converted into AI credits, and confer no gameplay advantage.
- All tiers can earn shards through achievements and seasonal events and purchase packs. Free accounts receive no recurring shard allowance. Monthly, annual and Lifetime Premium receive 100 shards per month, accumulating indefinitely. This is separate from the Lifetime Premium AI-credit policy above. The allowance is administrator-configurable. Grant at midnight UTC on the first day of each calendar month; grant the first monthly allowance immediately upon verified Premium purchase if not already granted for that month. Enforce one grant per account per calendar month across all Premium tiers and subscription changes. Apply the failed-payment grace and missed-grant rules above.
- The baseline purchase rate is 100 shards per USD 1, with no redemption value. Initial USD packs (configurable):

| Price (USD) | Astral Shards | Bonus |
| ----------: | ------------: | ----: |
|        1.00 |           100 |    0% |
|        5.00 |           550 |   10% |
|       10.00 |         1,150 |   15% |
|       25.00 |         3,000 |   20% |
|       50.00 |         6,500 |   30% |
|      100.00 |        14,000 |   40% |

#### Catalog and pricing

- Direct, explicit purchases only; no loot boxes, randomized paid rewards, gambling mechanics or pay-to-win. Support individual items, discounted bundles and complete themed collections. Automatically reduce bundle prices for items already owned within the applicable ownership scope.
- Maintain permanent catalog items and limited-time seasonal offers. Some items are Premium-exclusive at acquisition; unlocked cosmetics remain usable after subscription lapse. Rarity affects pricing, availability and visual complexity only.
- Initial rarity prices are configurable defaults; individual item prices may be overridden:

| Rarity    | Astral Shards |
| --------- | ------------: |
| Common    |           100 |
| Uncommon  |           250 |
| Rare      |           500 |
| Epic      |         1,000 |
| Legendary |         2,000 |
| Mythic    |         5,000 |

- Provide free previews (including animated effects, themes, frames and backgrounds), named saved appearance presets and free switching. Support independent account profile, application theme, character and campaign appearances.

#### Ownership and synchronization

- Personal cosmetics remain with their purchasing account. Campaign-owned cosmetics remain with their campaign, including upon Dungeon Master departure or ownership transfer. Campaign members can enjoy shared applied cosmetics without acquiring personal ownership or rights to use them in unrelated campaigns.
- Dungeon Masters and Assistant Dungeon Masters may manage shared campaign appearance subject to authoritative campaign permissions. Players control their own characters and private interface. A personally owned cosmetic does not become campaign-owned merely by being applied; loss of the supplying account's applicable access must be reconciled.
- Server-authoritative ownership, balances, transactions and presets synchronize across web, desktop and future mobile clients without repurchase. Enforce ownership and scope on the server; client state and campaign restore cannot grant ownership or alter financial records.

#### Earn-only and commemorative rewards

- Achievements and seasonal events can directly award exclusive cosmetics as well as shards. Earn-only cosmetics cannot be purchased with shards or real money. Achievement exclusives remain earnable indefinitely; seasonal event-exclusive rewards are permanently retired after their original event, never reissued or sold. Existing owners retain access. Display the original event name and year for seasonal exclusives.
- Founder status is available to all accounts registering within the first 30 days of the official launch, regardless of tier. Grant a permanent founder badge, exclusive profile frame, Founder theme and one-time 500-shard bonus, once per verified account, with automated-account abuse protection. Founder exclusives cannot be sold, traded or reissued.
- Lifetime Premium receives an exclusive permanent, account-bound Eternal Collection: unique badge, animated profile frame, exclusive application theme and distinctive profile background. No gameplay benefits arise from these cosmetics.

#### Administration and integrity

- Authorized administrators configure shard packs, prices, discounts, seasonal availability, achievement rewards and the monthly Premium allowance without redeployment. Apply ADR-004 role boundaries, step-up and audit requirements; do not grant financial authority merely because a user has an administrative role.
- Maintain a permanent append-only transaction ledger (subject to mandatory legal and privacy retention obligations) for earned, purchased, spent, refunded and manually adjusted shards. Users can view their own history. Administrative adjustments require a reason and durable audit record. Correct errors with compensating entries, not edits to history.
- Implementation must prevent duplicate grants and fulfillment, concurrent double spending and cross-account/campaign disclosure. Make monthly grants and founder rewards idempotent; verify receipts and reconcile refunds and disputes. Do not activate payment channels before provider/store, regional pricing, minors, tax and legal review.
- Open implementation decisions: grant reconciliation and boundary edge cases, exact permission identifiers, cumulative limit enforcement details and refund authority, bundle discount calculation and rounding, founder launch timestamp and verification grace policy, entitlement revocation and refund/negative-balance reconciliation details, ledger retention reconciliation, catalog/reward content, accessibility and integration tests. Preserve independent release gates. These approvals do not authorize migrations, provisioning, live payments or deployment.

## Consequences

AI-credit units, daily grants, pack prices, reset schedule and core subscription lifecycle policies are approved above. The core Premium feature split, per-adjustment approval thresholds, purchase security and reporting requirements are also approved. Remaining implementation details, exact model and queue limits, legal/store policies, reward balance, ledger implementation and fraud-control tuning remain open. Astral Shard defaults and cosmetic rules are approved above. No client-authoritative accounting or billing integration in Phase 3. Paid randomized loot boxes are prohibited; protect minors and review commerce before release.

## Implementation scope

3.11 and 3.12 UI surfaces; later billing, AI metering, progression and commerce phases. Not binding legal terms; see legal-release-decisions.md.

See [Phase 3 implementation and review](../ui/phase-03-final-review.md) for verified scope and outstanding requirements.
