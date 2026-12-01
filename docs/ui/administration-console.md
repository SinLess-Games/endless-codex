# Phase 3.12: Administration console

The professional surface is a loopback-only preview, separate from the public marketing and player interfaces. Start the existing preview server with `pnpm exec vite --config scripts/ui/preview.config.mts` and open `/?preview=admin`. The `admin-minimal` fixture enables console entry only; `admin-disabled` verifies that missing or disabled entry flags deny access. These are not production routes.

## Release gates and interfaces

The shared registry adds twelve default-disabled flags: `adminConsole` and independent module flags for user management, billing, AI operations, credits/cosmetics, licensed content, moderation, support, feedback, announcements, monitoring and configuration. Admin module flags do not enable the corresponding player capabilities or grant any permission. Overview, feature flag recovery and audit history remain core surfaces within the enabled console. The entry flag is supplied by the fixture; simulated edits to it do not lock the operator out during the current visit. Future live recovery and operator authorization require a reviewed server policy.

The preview includes fixed role references (no effective permissions), independent light/dark presentation, collapsible searchable navigation, focus restoration, capability tables with search/status filters, sorting and paging, and a release summary based solely on local simulated flag values. No operational metrics are invented. Privileged operations remain disabled even when a module flag is on. The exact fixed role matrix, step-up requirements and server-issued capabilities still require review in Phase 6.

Confirmed local flag changes require a reason and matching revision. They update the simulated registry and append a local audit entry together. Duplicate, stale and invalid changes are rejected, including when the bounded 100-entry preview ledger is full. Reversing a change creates another revision. State survives navigation but resets on reload. No actor identity is fabricated, no database or Worker endpoint is called, and no durable audit operation is claimed.

## Cache boundaries

Read-only, static capability checklists use the existing validated TanStack Query private-read policy in an isolated preview QueryClient. Keys include a simulated account, session, null campaign and module-specific resource. Responses are schema-validated, pending reads deduplicated, immediately stale and retained in inactive memory for five minutes. No persistence or shared cache. Disabling a module removes its exact query; clearing the preview cache cancels/removes private queries and rotates the simulated session. The isolated QueryClient is cleared on unmount. Live flag decisions, authentication, permissions, privileged mutations and secrets are not cached as authority.

Live admin reads need an authenticated scope and approved response/retention policies, with session and privilege-change cleanup and targeted invalidation after authoritative mutations. Sensitive audit, identity, billing and configuration data require separate review before caching. Existing Worker cache configuration and D1 schema are unchanged.

## Remaining integration

Real user/financial/AI/support records, Grafana metrics and operational charts, server authorization, protected flag read/write procedures, durable audit history, production migration, hosted CI and packaged device/assistive technology verification remain outstanding. Do not expose the isolated preview as an authenticated console.
