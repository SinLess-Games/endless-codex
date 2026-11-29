# Phase 2.11 cache operations

## Policy and rollout

All HTTP API responses remain no-store, including public version, health, tRPC, errors and mutations. The Worker does not opt into whole-response Workers Cache, because its hits can skip the middleware. Static assets use exact generated _headers rules for Vite fingerprinted files (one year, immutable); all other paths retain Cloudflare default revalidation. The build caps rules at 100 and leaves additional assets revalidatable. Do not put mutable files under fingerprinted names. Keep older hashed assets available as required for release version skew; one-year caching does not guarantee an older asset is still available at the origin.

Request memoization is created for every API request, bounded at 32 typed tokens, and never shared between requests. Call invalidate after authoritative mutation before repeating any memoized read; no current mutation uses this facility. Pending reads are deduplicated only within a request, and failed entries are removed. Callers remain responsible for request deadline/cancellation checks and for not mutating returned cached objects.

The named Cache API stores only the strict immutable version DTO with expiry, behind API middleware. Its fixed origin and schema/environment/build-version key are not derived from request input. Credentials, cookies, query variants, conditional/range headers, explicit cache-control/pragma and non-GET methods bypass. Entries have a 300-second TTL, 1 KiB read bound, and per-operation 100 ms wait budget. Cache body reads are cancelled on timeout; the platform match/put/delete operations themselves are not guaranteed cancellable and may complete later. Corrupt, expired, wrong-build or unavailable data falls back to the bundled version. Writes contain only that immutable DTO. No private data, raw headers or request identifiers are stored. No cache operation is part of liveness/readiness.

The Worker-side flag CACHE_PUBLIC_VERSION_ENABLED=true enables this optional adapter; unset/false is the default and rollback. Use a disposable local dev environment, not live secrets. Local measured p95 was 6.88 ms on hits and 4.51 ms bypassed (20 requests each, interleaved, workerd on the NixOS PC). It is an illustrative foundation, not a reason to cache a constant in production. No hosted activation is authorized. A local deletion invalidates only that cache location; TTL and changing schema/build version are logical invalidation boundaries. Deletion is not a globally consistent mutation barrier and a concurrent writer can repopulate an entry. There is no HTTP invalidation endpoint. Do not manually purge live cache or add a mutable shared cache without authorization.

## Checks

```sh
pnpm test:coverage
pnpm build
node scripts/cache/verify-local.mjs
pnpm test:worker
pnpm exec wrangler deploy --dry-run
```

The isolated runtime smoke uses real emulated named cache storage, checks the immutable header manifest and actual static responses, rate limiting, fresh IDs, CORS, bypass, local deletion and unchanged health. The internal synthetic cache key URL returns a JSON 404, never the stored envelope. No remote traffic occurs. Local coverage and performance are not hosted proof.

## Diagnostics

Optional native logs emit fixed event cache.public_version and outcome hit/miss/bypass/error/invalidation with service/environment and timestamp, never the cache key, payload, request identifier or raw failure. A miss followed by a write failure emits both miss and error, so the outcomes are observations, not mutually exclusive billing counters. Invalidation is exposed only as an internal operation with an injected diagnostic sink; there is no live invalidation endpoint. Candidate native JSON Loki recording rules are in config/observability/loki-cache-rules.example.yaml. Verify actual stream selector and JSON mapping in staging before installation; do not install without approval. Existing restricted OTLP producer does not forward this new event. Native export remains disabled, so no live Grafana cache series is claimed. No results means missing observations, not zero errors.

## Limits and future workloads

Reviewed official Cloudflare documentation November 28, 2026: [Workers Cache](https://developers.cloudflare.com/workers/cache/), [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/), [static headers](https://developers.cloudflare.com/workers/static-assets/headers/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [KV limits](https://developers.cloudflare.com/kv/platform/limits/). Cache API data is local to a data center and may be evicted; every optional cache operation has latency, quota and CPU implications. The existing KV binding remains reserved for the health marker; KV reads are eventually consistent and same-key writes are limited to one per second. D1 remains authoritative. Do not cache campaign, character, inventory, authentication, session or other account-scoped data in shared storage. Introduce KV or Durable Objects only when a real workload justifies their consistency, cost and lifecycle. Future mutable-data cache keys require revision/account isolation and invalidation after an authoritative transaction. No extra bindings, paid resources, remote purge or live settings are needed for this phase.
