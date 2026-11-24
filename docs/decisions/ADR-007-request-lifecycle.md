# ADR-007: Standard request lifecycle

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Isolate context per request; correlate requests, enforce security, authenticate and authorize using trusted data, validate input, execute cooperatively, validate output, observe results. Resource authorization follows identifier validation. Deadlines (adjustable): health 5s, query/auth 15s, mutation/external 30s, DB 10s, AI/files 120s. Propagate cancellation; durable background jobs and idempotency for operations needing survival or retries.

## Consequences

A deadline is not a guarantee of stopping side effects; cancellation must be cooperative. Do not confuse application deadlines with Worker CPU limits. No mutable global request state.

## Implementation scope

2.3: lifecycle and deadlines. Future storage/jobs: durable execution and mutation receipts.
