# ADR-023: Identity providers, public profiles and fixed admin roles

**Status:** Accepted direction, November 28, 2026; Initial isolated UI previews implemented; authoritative integration and remaining acceptance requirements pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

The owner selected native email/password, Discord, Google and GitHub; public profiles; predefined administrative roles with no custom role editor.

## Decision

Extend ADR-003 provider direction without changing cookie/CSRF or native token boundaries. Public profiles expose only permitted public fields; private account, billing, AI, security and campaign content must not leak. Keep fixed centrally maintained admin roles and server-enforced granular capabilities; no user-created admin roles or permission editing. Campaign role policy is not changed by the admin decision. Separate professional console.

### Phase 4.5 user profiles and persistent preferences (approved November 30, 2026)

- **Profile customization:** Unique username, customizable display name, avatar, banner, biography, optional pronouns, achievements, badges, cosmetic showcases, selected characters and campaigns, gameplay statistics, milestones, themes, colors and backgrounds. Basic customization is free; additional cosmetic options may be earned or purchased subject to ADR-024. Sharing campaign or character information requires the applicable resource permissions under ADR-004; a profile must never reveal private campaign membership or content.
- **Privacy:** Profiles default to private. Allow per-field visibility controls and blocking other users. Sensitive account, security, billing and other private information is never public. Enforce visibility and blocking at the server, including direct resource access, and preserve the independent public-profile release flag.
- **Persistent preferences:** Synchronize UI, accessibility and gameplay preferences across web, desktop and mobile with account isolation. Allow native offline fallback for safe local preferences only; no offline gameplay, campaign state, private profile cache or replay of gameplay mutations. Cloud state is authoritative; merge edits to different preference fields, and resolve competing edits to the same field by server acceptance order (not device timestamps). Exact schema versioning remains an implementation decision. Honor validated theme data and accessibility overrides under ADR-019.
- **Localization and accessibility:** Account-level language, regional formats, text size, contrast, reduced motion and input-method preferences synchronize across supported clients. Device-specific capabilities and accessibility fallbacks remain usable regardless of connectivity or optional cosmetic flags.
- **Data rights:** Provide full export of the user's own data and an account deletion flow with clear warnings and confirmation. Require authenticated authorization and step-up for deletion under ADR-003. Export must exclude other users' private information and secrets. Define retention, statutory exceptions, shared campaign ownership, backup handling and deletion verification before activation.

**Phase 4.5 decisions confirmed December 4, 2026**

- **Profile media:** Launch with built-in and unlocked avatars and banners. Defer user uploads until validation, moderation and abuse reporting are ready.
- **Account deletion:** Use the existing 30-day recovery window subject to the deadlines in Phase 4.17 below. Require owners to transfer shared campaigns before normal self-service deletion completes. Provide a supported resolution path if transfer is impossible; shared ownership must not hold an eligible deletion request indefinitely or extend its deadline. Preserve other players' campaign history by anonymizing the departing player's contributions where retention is appropriate instead of deleting shared history wholesale.
- **Data export:** Require fresh authentication before requesting and downloading an export. Bind downloads to the requesting account and expire access 24 hours after the export is ready. Exclude other users' private data and authentication secrets.

Use the existing release registry for optional independently releasable profile capabilities, not for mandatory privacy, accessibility or data-rights safeguards. Follow ADR-009: private responses default to no-store, account-scoped client data stays memory-only, confirmed mutations invalidate affected queries, and identity or permission changes remove stale private data. Do not use cached visibility or blocking decisions as authority. Exact storage, upload validation, feature keys and synchronization contracts remain implementation tasks. No live data or production activation is authorized by this decision.

### Phase 4.17 data lifecycle and privacy requirements

- The owner approved automated retention enforcement, secure personal data exports and account deletion, followed by permanent purging after a 30-day grace period. This is a product recovery window, not a statutory deadline or blanket retention period. Preserve the existing eligible account-data deletion commitment of within 30 days of an eligible request and any earlier applicable deadline. Design the grace-period boundary, cancellation and purge scheduling to satisfy both requirements without extending the existing commitment; obtain review of any necessary exceptions before release.
- Provide authenticated, verified request and confirmation flows; retain the planned in-app and web request paths and clear warnings about irreversible deletion and separate subscription cancellation. Make pending-deletion accounts inaccessible to ordinary gameplay and revoke ordinary sessions; any cancellation or recovery requires a dedicated verified flow before the applicable purge deadline. Provide secure exports of the user's eligible data in a portable format with authorization, minimization and bounded delivery access; do not expose other users' private data or secrets.
- Reconcile account data, campaign membership and shared ownership, characters, media, AI history, derived data, caches, backups and external processors. Retain only narrowly justified records where legally required; restrict access and document the basis and expiry. Do not infer that billing records, third-party copies or backups are immediately physically erased. Maintain a category-specific retention inventory and verify processor-side deletion and restoration safeguards.
- Preserve optional analytics and separate model-training consent boundaries. Data-rights requests, mandatory privacy protections and lawful cleanup are not optional release capabilities. See ADR-004, ADR-016 and the internal legal decision register.

Exact export formats, request verification, cancellation mechanics, shared-campaign exception handling and anonymization rules, category retention, jurisdiction-specific obligations and legal review remain open. These requirements are not proof of compliance or implementation.

## Consequences

Account linking, MFA, recovery, age/visibility controls, moderation, store requirements and exact role matrix require review and server enforcement. No real admin UI or public personal data before authorization and privacy gates.

## Implementation scope

3.11–3.12 and 3.15 UI states; Phase 6 identity/authorization and later account/profile operations. Clarifies ADR-003/004; see legal register.

See [Phase 3 implementation and review](../ui/phase-03-final-review.md) for verified scope and outstanding requirements.
