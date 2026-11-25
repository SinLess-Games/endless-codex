# ADR-013: Workers rate-limit bindings with placeholder namespaces

**Status:** Accepted configuration. The namespace IDs are placeholders, not provisioned production resources.

## Context

ADR-002 selects native Cloudflare rate limiting bindings for anonymous traffic (60 per minute per IP) and health (120 per minute per IP), and it forbids trusting a client-supplied identity header. That ADR left implementation separate and recorded that Phase 2.1 provisioned no production resources. `wrangler.json` and `src/worker/middleware/rate-limit.ts` are the binding that now exists.

## Decision

Declare two [Workers rate limiting bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) in `wrangler.json`:

- `ANONYMOUS_RATE_LIMITER`, `namespace_id` `"1001"`, simple limit 60, period 60. The middleware uses it for API paths that are not health.
- `HEALTH_RATE_LIMITER`, `namespace_id` `"1002"`, simple limit 120, period 60. The middleware uses it for `/api/health` and `/api/v1/health`.

The limiter key is the `cf-connecting-ip` header. The middleware does not read `X-Forwarded-For`. A tRPC batch adds one unit per procedure name. More than 10 names, or an empty name, returns 400 before the binding is called. A rejected limit returns 429 and `Retry-After: 60`. If `c.env` is missing, the Node harness skips the binding. If the binding is missing, development and test continue, and production and staging return 503. A thrown binding error returns 503.

`1001` and `1002` are placeholder namespace IDs. Tim must create the Cloudflare rate limiting namespaces and replace both values before these bindings enforce real quotas.

## Consequences

Counters stay location-local and approximate, as ADR-002 says. A deploy that leaves the placeholders in place does not create those namespaces. If the IDs are not real namespaces for the account, production and staging fail closed with 503 when the binding cannot limit. If those IDs already belong to another application in the account, counts would land in the wrong namespace, so Tim has to confirm the replacements. Authenticated per-user quotas are still later work.

## Implementation scope

The two bindings and the middleware are on this branch. WAF rules, Durable Object quotas, and real namespace IDs are not.
