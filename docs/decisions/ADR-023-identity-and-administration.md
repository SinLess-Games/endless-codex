# ADR-023: Identity providers, public profiles and fixed admin roles

**Status:** Accepted direction, November 28, 2026; Initial isolated UI previews implemented; authoritative integration and remaining acceptance requirements pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

The owner selected native email/password, Discord, Google and GitHub; public profiles; predefined administrative roles with no custom role editor.

## Decision

Extend ADR-003 provider direction without changing cookie/CSRF or native token boundaries. Public profiles expose only permitted public fields; private account, billing, AI, security and campaign content must not leak. Keep fixed centrally maintained admin roles and server-enforced granular capabilities; no user-created admin roles or permission editing. Campaign role policy is not changed by the admin decision. Separate professional console.

## Consequences

Account linking, MFA, recovery, age/visibility controls, moderation, store requirements and exact role matrix require review and server enforcement. No real admin UI or public personal data before authorization and privacy gates.

## Implementation scope

3.11–3.12 and 3.15 UI states; Phase 6 identity/authorization and later account/profile operations. Clarifies ADR-003/004; see legal register.

See [Phase 3 implementation and review](../ui/phase-03-final-review.md) for verified scope and outstanding requirements.
