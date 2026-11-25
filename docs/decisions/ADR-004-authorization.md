# ADR-004: Hybrid authorization

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Combine global and resource-scoped roles, granular permissions and resource relationships. Support custom roles; enforce least privilege and deny by default. Audit privileged actions. Global and campaign roles are independent; client role claims are never authoritative.

## Consequences

Resource membership and ownership require trusted server-side state. Example roles (owner/admin/moderator/support/user; campaign owner/DM/co-DM/player/spectator) are not a finalized permission matrix.

## Implementation scope

Phase 2.7 has been reassigned to database foundation. Phase 6: authorization interfaces, deny-by-default tests, policy data, role definitions and enforcement; later domain-specific access checks. The accepted authorization model is unchanged.
