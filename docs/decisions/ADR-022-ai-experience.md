# ADR-022: Managed AI routing, transparency and immersion

**Status:** Accepted direction, November 28, 2026; Initial isolated UI previews implemented; authoritative integration and remaining acceptance requirements pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

The owner rejected manual model selection and BYOK while approving campaign-specific AI behavior, media preferences, AI transparency and content boundaries.

## Decision

Route AI models internally; expose actual model/provider assignment, context categories/details subject to permissions, usage and applicable costs, not provider keys or internal instructions. Users control narrative preferences and custom instructions, global/campaign content boundaries, optional media and audio/voice. Text-only remains usable; safety, rules, age and permissions take precedence.

## Consequences

No client provider secrets, recording without consent, fake usage or bypass settings. Expensive actions must communicate estimated cost and authorization; enforce backend limits later. Separate training consent from Faro per-page consent.

## Implementation scope

3.9–3.11 and 3.13–3.15 for UI only. Provider choice, generation, moderation and usage enforcement remain later work; ADR-006 and legal register apply.

See [Phase 3 implementation and review](../ui/phase-03-final-review.md) for verified scope and outstanding requirements.
