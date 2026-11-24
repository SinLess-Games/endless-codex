# ADR-001: URL-based API versioning

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Keep API major versions independent of application releases; use /api/v1/trpc, /api/v1/health and /api/v1/version. Retain /api/ temporarily and /api/health as infrastructure liveness. Non-breaking changes stay in v1; breaking changes require a new major URL and documented retirement period.

## Consequences

Independent desktop release cycles require predictable contracts. Versioned routes may coexist.

## Implementation scope

2.1: path constants and contracts. 2.2/2.6: route and adapter wiring.
