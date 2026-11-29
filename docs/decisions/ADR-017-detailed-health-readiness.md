# ADR-017: Public detailed health and dependency readiness

**Status:** Accepted architecture; Phase 2.8 implementation and local Worker verification complete. Hosted verification remains separately gated.

## Context

Endless Codex already exposes lightweight infrastructure liveness at `GET /api/health` and `GET /api/v1/health`. Phase 2.8 has been reassigned from caching to detailed health and dependency readiness. It must support Cloudflare D1, Workers KV, and Queues without disclosing sensitive details or making expensive/unsafe requests. D1, KV and the OTLP queue now have verified resource identities and Wrangler bindings; the production Worker is not deployed.

## Decision

Provide **unauthenticated** `GET /api/v1/health/detailed` with a strictly typed, small, non-cacheable response:

- Overall status `healthy`, `degraded`, or `unhealthy`; service/version and timestamp.
- Allowlisted component labels `runtime`, `database`, `kv`, and `queues`; each reports `ok`, `degraded`, `unhealthy`, `unknown`, or `not_configured` with bounded elapsed time only when actually measured.
- Never expose environment variables, binding names, Cloudflare IDs, queue or namespace names, KV keys or values, credentials, URLs, exception messages, internal hosts, stack traces, personally identifiable data, or private telemetry.
- **D1:** if intentionally configured, probe using a low-cost, read-only query subject to an application deadline. If absent report `not_configured`; actual failure is unhealthy.
- **KV:** if intentionally configured, read a designated non-sensitive health marker with bounded latency; marker absent is `unknown`, not false success. Do not write or list keys. Account for KV eventual consistency.
- **Queues:** do not send messages, consume messages, or acknowledge messages during HTTP health checks. Binding existence is insufficient to assert consumer health. If absent report `not_configured`; if configured but without separately validated queue-processing metrics or a consumer heartbeat report `unknown`. Adopt trusted Cloudflare Queue backlog/consumer metrics or a bounded, reviewed heartbeat mechanism in a later implementation step; do not put Cloudflare management credentials into public-facing responses.
- **Readiness:** a configured required dependency with a confirmed failure makes overall `unhealthy` and returns HTTP `503`; an unknown configured dependency yields `degraded` rather than false `healthy`. Unconfigured dependencies remain explicitly `not_configured` and do not fail unrelated liveness checks.
- Existing public liveness routes retain current JSON contracts and do not invoke these probes. The detailed endpoint retains `Cache-Control: no-store`, request IDs, current CORS/origin/rate-limit controls, and small strict deadlines. No health requests mutate persistent state.
- Configured status should derive from controlled runtime bindings/explicit deployment policy, not from user-controlled request arguments. Include negative tests for timeouts, unavailable bindings, marker absence, false queue success, accidental writes, concurrency and sensitive-data leaks.

## Consequences

Public responses trade detailed internal diagnostics for a conservative status signal. Queue consumer health may remain `unknown` even when a producer binding is present. Configured but unverified dependencies should not be silently described as healthy. Bounded probes may incur service reads and must respect KV/Queues platform limits and cost considerations. Health status never acts as authentication or an authorization bypass.

## Implementation scope

Phase 2.8 covers implementation, contracts, tests and documentation for the detailed endpoint. Do not provision resources merely to implement health status. On November 28, 2026, the owner explicitly authorized provisioning the missing KV namespace for this phase. The dedicated namespace and non-sensitive health marker were created and verified via the Cloudflare management API; existing D1 and OTLP queues are reused. Local workerd smoke tests passed for the bundled Worker. No production Worker deployment or remote D1 migration was performed. Authentication and internal diagnostic access remain Phase 6 concerns. Backend caching is assigned to Phase 2.11 under ADR-009; existing non-cacheable health contracts remain unchanged.

## References

- [Cloudflare Workers KV limits](https://developers.cloudflare.com/kv/platform/limits/)
- [Cloudflare Queues limits](https://developers.cloudflare.com/queues/platform/limits/)
- [Cloudflare Queues metrics](https://developers.cloudflare.com/queues/observability/metrics/)
- [Cloudflare Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
