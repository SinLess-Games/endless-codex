# ADR-002: Hybrid rate limiting

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use Cloudflare WAF plus native Rate Limiting bindings and Hono policy enforcement. Introduce Durable Objects only for globally coordinated strict quotas. Anonymous 60/min/IP, authenticated 300/min/user, health 120/min/IP, auth attempts 10/min/IP and account, character/campaign mutations 60/min/user, AI 20/min/user are initial adjustable policies. Count individual batch operations; return 429 and Retry-After when defensible.

## Consequences

Native counters are location-local and eventually consistent; do not use them as authoritative billing counters. Avoid trusting unverified identity headers.

## Implementation scope

2.5: active anonymous and health policies; 2.6: batch enforcement. Later phases: identity, WAF provisioning and strict quotas. No production resources provisioned in 2.1.
