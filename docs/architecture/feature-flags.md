# Feature flags

Status: foundation and isolated admin UI preview; not a live administrative service.

## Scope and evaluation

Use a bounded, code-defined registry of global Boolean release flags. All 54 registered flags default to disabled. The existing eleven cover registration, campaigns, characters, AI Game Master, multiplayer, billing, AI credits, cosmetics, public profiles, the theme editor and scripted demo. Phase 3 adds independent switches for the player shell, docking, dashboard, onboarding, contextual hints, narrative gameplay, inventory, combat, dice, 3D dice, history/journals, audio, narration, voice input, generated media, AI transparency, advanced preferences, notifications and celebrations. Phase 3.12 adds a console-entry flag and eleven independently releasable administrative module flags (users, billing, AI operations, credits/cosmetics, licensed content, moderation, support, feedback, announcements, monitoring and configuration). Phase 3.13 adds six optional support controls (tickets, bug reports, feature requests, diagnostic attachments, AI support and human escalation) and six optional scripted demo controls (preset characters, inventory, dice, encounters, appearance and layouts). The existing scripted-demo entry switch remains separate. Public help is always available. Inside an enabled console, release controls and audit history remain core surfaces; the preview keeps its externally supplied entry gate fixed while simulating registry changes, to prevent locking itself out. The public marketing/legal/status surface and core accessibility, navigation within an enabled shell, safety and privacy controls are not optional release features. Docking off retains a fixed gameplay panel layout; 3D dice off retains instant dice if dice rolling is enabled. Preview-only switches do not activate production services or request audio permissions. The existing text-key ledger does not require a schema change. The application must separately implement and authorize the feature before evaluating its flag. A flag is not an entitlement, permission, moderation override, privacy consent or proof that a service exists. Never allow a client-supplied flag value to grant access.

The registry and strict change input live in `src/shared/schemas/feature-flags.ts`. The server-only D1 adapter in `src/worker/database/feature-flags.ts` is deliberately not mounted on Hono or tRPC. The production admin route remains unavailable.

## Storage and audit

Reuse the existing per-environment D1 binding and Drizzle adapter (ADR-016). The generated `0002_feature_flags.sql` migration creates an append-only-by-repository change ledger. Each flag's latest revision is authoritative; absent rows represent disabled revision zero. A change includes an expected revision, requested Boolean value and bounded reason. Persist the new value, revision, server-supplied actor ID and timestamp together in one insert. The composite primary key prevents two concurrent updates from silently overwriting each other. Stale revisions and unchanged values return no change. Rollback is a new audited change, not deletion of history.

The actor foreign key establishes existence only, never permission. Phase 6 must supply an independently authenticated and authorized actor, distinct admin read/write permissions, request deadline checks, step-up and CSRF protection where applicable, sanitized errors, audit-access policy and retention review before mounting procedures. Do not send reasons, actor IDs or internal flag history to telemetry or unauthenticated clients. The ledger is not tamper-proof against direct database administration. Review user deletion and audit retention before production adoption.

Read current values from the existing database when a future protected feature needs a gate; database unavailability must prevent that feature from proceeding. No caching, rollout percentages, per-user overrides, environment overrides or new paid services in this foundation. Review query volume before enabling high-frequency reads.

Cloudflare references reviewed: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), and [D1 API](https://developers.cloudflare.com/d1/worker-api/d1-database/). Each write requires a bounded read and insert; no additional binding or infrastructure provisioning. Apply migrations explicitly only in the authorized environment.

## Local preview

Run `pnpm exec vite --config scripts/ui/preview.config.mts` and visit `http://127.0.0.1:5174/?preview=feature-flags`. The preview uses the professional design surface, searchable flag list, switches, confirmation and required reason. Its state is simulated in memory and resets on reload; it does not call the Worker or write D1. It is not imported by the production app.

## Verification

Foundation tests validate strict input, disabled defaults and capability gating. Local workerd D1 integration verifies persistence, audit history, stale and concurrent writes, and actor referential integrity using the reviewed migration. The isolated browser gate exercises preview interactions and reset. No remote SQL, deployment or production flag changes.
