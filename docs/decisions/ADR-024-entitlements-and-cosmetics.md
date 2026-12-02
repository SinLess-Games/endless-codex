# ADR-024: Free tier, metered AI, credits and cosmetics

**Status:** Accepted direction, November 28, 2026; Initial isolated UI previews implemented; authoritative integration and remaining acceptance requirements pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

The owner approved a permanent free tier, daily/monthly AI limits, non-expiring purchased AI credits, both earnable and purchasable cosmetics, separate cosmetic currency/direct purchases, free seasonal events and no leaderboards.

## Decision

Keep server-authoritative independent daily/monthly allowances, non-expiring purchased AI credits and separate cosmetic currency; no pay-to-win. Purchased AI credits retained after subscription change. Earnable/purchasable cosmetic currency is the adopted recommendation; free seasonal rewards, no paid battle pass or competitive rankings. Base prices remain USD 9.99/mo and 99.99/yr. UI displays actual balances, limits/reset times, costs, and explicit purchases; no automatic charges.

## Consequences

Credit names/units, limits, entitlements, packs, prices, legal/store policies, reward balance, ledger and fraud controls remain open. No client-authoritative accounting or billing integration in Phase 3. No paid randomized loot boxes proposed; protect minors and review commerce before release.

## Implementation scope

3.11 and 3.12 UI surfaces; later billing, AI metering, progression and commerce phases. Not binding legal terms; see legal-release-decisions.md.

See [Phase 3 implementation and review](../ui/phase-03-final-review.md) for verified scope and outstanding requirements.
