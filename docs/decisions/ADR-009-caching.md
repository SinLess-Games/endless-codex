# ADR-009: Multi-layer caching

**Status:** Accepted architecture; Phase 2.11 foundation implemented and verified locally. Hosted behavior and future mutable/account-scoped caches remain pending.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use CDN for public/static content, request-local memoization, TanStack Query private client cache, KV for eventual-consistency workloads and Durable Objects for coordinated state. The earlier offline-save direction is superseded by the owner's online-only gameplay decision. Local device preferences are not campaign saves; server-confirmed state is authoritative. Invalidate by resource/revision after authoritative mutation; separate account data; protect pending requests and accurately report last confirmed state. Default private responses no-store, health no-store, public version metadata proposed 300s, hashed assets immutable.

### Phase 4.7 cache isolation and synchronization (approved November 30, 2026)

- Scope client cache keys by environment, account, campaign and character as applicable, with session lifecycle isolation. Public reference data may use longer freshness windows; active gameplay refreshes from authorized realtime events with authoritative reads on gaps or reconnect. Exact TTLs and event contracts remain workload-specific implementation decisions.
- Keep private client query data memory-only, with the existing inactive retention policy; preserve no-store private HTTP responses. Verify balances, permissions, session validity and security decisions against authoritative server state. Cached flags, permissions and financial data cannot authorize operations.
- After confirmed mutations, invalidate only affected resource keys and revisions. Cancel pending private requests and remove private data on sign-out, account switch or permission loss; prevent late responses from repopulating a previous session's cache. Realtime messages cannot expose private data across scopes.
- Server state wins. Merge non-conflicting preference updates through validated server-side rules; conflicting gameplay actions must return a clear resolution message without creating competing states. No offline gameplay replay or silent last-write-wins for gameplay. See ADR-011 and ADR-016.

Verify cache isolation, event loss/reconnect, revision conflicts, mutation retries, sign-out and permission revocation before activation. No new cache infrastructure or production changes are authorized by this decision.

## Consequences

Cache is not authority. Never publicly cache private data; do not use KV for immediate consistency. Do not persist or replay offline gameplay mutations. Other TTLs remain workload-specific proposals.

## Implementation scope

Phase 2.11 implements request-owned memoization, named data-only Cache API for the immutable public version DTO, and generated exact immutable headers for fingerprinted assets. The HTTP version response remains no-store to preserve rate limits, CORS and per-request IDs. The internal cache uses a five-minute TTL but remains opt-in; the measured local hit path was slower than directly returning bundled metadata. No whole-response Workers Cache or KV data cache is activated. Cache API deletion is local to a data center; key revision/version changes isolate old entries. Future mutable-data invalidation needs a consistency review and an authoritative revision. The existing KV health marker is unaffected. Phase 3: design account-scoped client cache lifecycle only; activation requires real authentication and isolation tests. Later phases: authoritative server storage. Offline gameplay/synchronization is out of scope; see ADR-021. Phase 2.12 performs final review. See [cache operations](../operations/caching.md).
