# ADR-005: Centralized error handling

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use stable machine-readable codes, typed application errors, categories, safe messages, request IDs, timestamps, retryability and bounded safe details. Preserve native tRPC envelopes. Never expose stacks; redact server logs. Retry transient, retry-safe work only with exponential backoff and jitter; require idempotency for retryable mutations.

## Consequences

HTTP and tRPC need distinct transport adapters for the same taxonomy. Validation details must not echo sensitive inputs; unknown errors become generic internal errors.

## Implementation scope

2.1: shared error schema. 2.3/2.6: typed errors and transport mapping. Persistent mutation idempotency later.
