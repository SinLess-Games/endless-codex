# ADR-013: Workers rate-limit bindings and account-unique namespaces

**Status:** Accepted configuration. The numeric namespace IDs are configuration-defined values that require an account-wide uniqueness check before activation.

## Context

ADR-002 selects native Cloudflare rate limiting bindings for anonymous traffic (60 per minute per IP) and health (120 per minute per IP), and it forbids trusting a client-supplied identity header. That ADR left implementation separate and recorded that Phase 2.1 provisioned no production resources. `wrangler.json` and `src/worker/middleware/rate-limit.ts` are the binding that now exists.

## Decision

Declare two [Workers rate limiting bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) in `wrangler.json`:

- `ANONYMOUS_RATE_LIMITER`, `namespace_id` `"1001"`, simple limit 60, period 60. The middleware uses it for API paths that are not health.
- `HEALTH_RATE_LIMITER`, `namespace_id` `"1002"`, simple limit 120, period 60. The middleware uses it for `/api/health`, `/api/v1/health`, and `/api/v1/health/detailed`.

The limiter key is the `cf-connecting-ip` header. The middleware does not read `X-Forwarded-For`. A tRPC batch adds one unit per decoded procedure name. More than 10 names, or an empty name, returns 400 before the binding is called. A rejected limit returns 429 and `Retry-After: 60`. If `c.env` is missing, the Node harness skips the binding. If the binding is missing, development and test continue, and production and staging return 503. A thrown binding error returns 503.

Cloudflare documents `namespace_id` as an integer identifier defined in the Wrangler rate-limit binding configuration, unique within the Cloudflare account. These are not separately provisioned namespaces like KV. The current values `1001` and `1002` were checked against the current settings of all four scripts returned by the connected account inventory on November 28, 2026. No collision was found; the auth Worker uses 1003. Recheck immediately before deployment, including any inactive versions or new resources not represented by this snapshot. Replace them with suitable account-unique numbers if necessary.

## Consequences

Counters stay location-local and approximate, as ADR-002 says. A namespace ID collision with another Worker can cause unintended shared counting, so confirm account-wide uniqueness. In production and staging, a missing or failing binding returns 503, but an arbitrary valid namespace number does not require a separate creation step. Authenticated per-user quotas are still later work.

## Implementation scope

The two configured bindings and middleware are on this branch. Current deployed script settings were checked for namespace collisions. Local workerd exercised native weighted counters, separate health quotas and denied requests; Node tests cover missing IP and binding failures. Hosted rate-limit behavior, WAF rules, and Durable Object quotas remain separate release or future gates. Cloudflare counters are approximate, and same-zone Worker subrequests can influence CF-Connecting-IP through x-real-ip; review trusted callers and edge controls before hosted activation.
