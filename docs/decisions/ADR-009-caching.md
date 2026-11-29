# ADR-009: Multi-layer caching

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use CDN for public/static content, request-local memoization, TanStack Query private client cache, KV for eventual-consistency workloads and Durable Objects for coordinated state. IndexedDB/native persistence for offline saves. Invalidate by resource/revision after authoritative mutation; separate account data; protect unsynced changes. Default private responses no-store, health no-store, public version metadata proposed 300s, hashed assets immutable.

## Consequences

Cache is not authority. Never publicly cache private data; do not use KV for immediate consistency. Offline pending mutations survive cache eviction. Other TTLs remain workload-specific proposals.

## Implementation scope

Phase 2.8 has been reassigned to detailed health and dependency readiness. Backend cache headers beyond existing conservative defaults, request memoization and key/invalidation conventions are **scheduled for Phase 2.11**. Phase 3: client cache; Phase 5+: storage; Phase 9: offline synchronization. This ADR remains an accepted target architecture, not evidence of implementation. Phase 2.11 follows the initial quality gates and precedes Phase 2.12 final review. Keep the existing no-store behavior until the specific public/static policy is tested. Whole-response caching must not bypass API security middleware or reuse request-specific headers. See the Phase 2 roadmap for proposed deliverables and acceptance criteria.
