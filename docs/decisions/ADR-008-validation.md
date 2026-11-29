# ADR-008: Strict shared validation

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use Zod strict objects and inferred TypeScript types for API input/output, bounded strings/collections/numbers, explicit defaults and no implicit coercion. Validate external and AI structured data. Shared runtime-independent contracts; server validation authoritative; DB constraints and semantic/business rules complement schema validation.

## Consequences

Avoid duplicate schemas and prohibit shared dependencies on runtime-specific code. Explicitly project environment fields before strict validation; unknown platform bindings are not configuration errors.

## Implementation scope

2.1: common/system/error contracts and dependency boundaries. 2.6: apply input/output contracts to procedures. Future phases: domain validation.
