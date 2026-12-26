# ADR-022: Managed AI routing, transparency and immersion

**Status:** Accepted direction, November 28, 2026; Initial isolated UI previews implemented; authoritative integration and remaining acceptance requirements pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

The owner rejected manual model selection and BYOK while approving campaign-specific AI behavior, media preferences, AI transparency and content boundaries.

## Decision

Route AI models internally; expose actual model/provider assignment, context categories/details subject to permissions, usage and applicable costs, not provider keys or internal instructions. Users control narrative preferences and custom instructions, global/campaign content boundaries, optional media and audio/voice. Text-only remains usable; safety, rules, age and permissions take precedence.

### Phase 4.14 AI service infrastructure (approved November 30, 2026)

- Use server-managed model routing and fallback providers. Preserve the existing decision against manual provider selection and bring-your-own API keys. Select provider/model capabilities, routing criteria, health checks, context limits and failover policy during implementation; no provider or paid service is selected by this decision.
- Account for actual provider-reported usage and applicable model costs on the server. Use authoritative credit accounting under ADR-024; preserve the approved daily and purchased credit balances and spending order. Missing or estimated usage must be identified as such. Design idempotent request settlement and reconciliation so retries, fallback and interrupted streams cannot duplicate player charges or silently lose provider costs.
- Monthly per-account spending monitoring is **alerts only**, not a hard monthly monetary cap. This does not remove existing AI credit availability, entitlement checks, rate limits, abuse protections, per-request cost authorization or provider operational limits. Exact alert thresholds, recipients, reporting windows and platform-wide budget policy remain open; review the latter in Phase 4.18.
- Preserve the Phase 4.7 SSE streaming direction, authoritative gameplay commits, permission-scoped context, content safeguards and independent release gates. Evaluate fallback privacy and provider terms before sending user data; avoid silently replaying gameplay writes on a provider error. Keep provider credentials server-only and environment-specific under ADR-025. Do not export prompts, responses or private campaign content into observability systems; use approved aggregate cost, usage and error signals under ADR-006.

Provider selection, model registry and routing design, pricing, context management, metering contracts, failover semantics, alert thresholds, security and integration testing remain implementation gates. No provider credentials, live AI requests, purchases, infrastructure changes or deployment are authorized by this documentation decision.

## Consequences

No client provider secrets, recording without consent, fake usage or bypass settings. Expensive actions must communicate estimated cost and authorization; enforce backend limits later. Separate training consent from Faro per-page consent.

## Implementation scope

3.9–3.11 and 3.13–3.15 for UI only. Provider choice, generation, moderation and usage enforcement remain later work; ADR-006 and legal register apply.

See [Phase 3 implementation and review](../ui/phase-03-final-review.md) for verified scope and outstanding requirements.
