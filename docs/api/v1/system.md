# HTTP system API (v1)

Implemented in Phase 2.2; runtime verification is pending. The API is versioned independently of the application release.

| Method    | Path                    | Contract                                                      |
| --------- | ----------------------- | ------------------------------------------------------------- |
| GET, HEAD | /api/                   | Legacy starter response (GET returns `{"name":"Cloudflare"}`) |
| GET, HEAD | /api/health             | Infrastructure liveness                                       |
| GET, HEAD | /api/v1/health          | Versioned liveness                                            |
| GET, HEAD | /api/v1/version         | Service, application version, API version                     |
| GET, HEAD | /api/v1/health/detailed | Public, sanitized readiness of runtime/D1/KV/Queues           |

GET health returns status "ok", service "endless-codex", application version and an ISO timestamp. This is not database or external service readiness. GET version returns service, version and apiVersion "v1". Both validate responses using the shared Zod contracts.

API responses have server-generated X-Request-Id and Cache-Control: no-store. Client-supplied correlation IDs are not trusted. Unknown API routes (including unsupported major versions) return 404; unsupported methods on implemented routes return 405 with Allow: GET, HEAD. Errors follow the shared HTTP envelope and never include exception details. Configuration failures return a sanitized 500. Phase 2.5 supplies CORS and request-security middleware, and Phase 2.6 mounts tRPC at `/api/v1/trpc`. See [tRPC API v1](trpc.md) for current procedures and desktop transport requirements. See [HTTP error codes](../error-codes.md) for Phase 2.3 mappings and [request lifecycle](../../architecture/request-lifecycle.md) for deadlines and cooperative cancellation.

## Phase 2.8: Public detailed readiness

`GET /api/v1/health/detailed` is intentionally **unauthenticated** and exposes only allowlisted status, service/version and timestamp, and four named checks: `runtime`, `database` (Cloudflare D1), `kv` (Workers KV), and `queues` (Cloudflare Queues). A check reports `ok`, `degraded`, `unhealthy`, `unknown`, or `not_configured`. A measured check also includes `durationMs`. Overall status is `healthy`, `degraded`, or `unhealthy`. The service returns HTTP `503` when any configured dependency has a confirmed failed probe; otherwise it returns HTTP `200` and reports any uncertainty as degraded.

D1 uses a read-only `SELECT 1` when the Worker has a `DB` binding. KV looks up only a fixed non-sensitive health marker on the `KV` binding and reports `unknown` if that marker is absent. The `QUEUE` producer binding never sends messages during a health request, and its presence reports `unknown` until reliable consumer processing metrics are integrated. Missing bindings report `not_configured`. Binding names are implementation-only and **are not sent** in the public response. Neither queue existence nor missing dependencies are presented as successful probes.

The endpoint preserves no-store caching, request ID, CORS/security middleware, health-specific rate limits, and a short deadline. It returns no raw exception text, credentials, resource identifiers, or storage values. It does not implement internal admin diagnostics or authentication.

Existing `/api/health` and `/api/v1/health` remain simple, unchanged liveness checks. D1/KV/Queues are **not configured in the production Wrangler config in this branch**, so the default detailed endpoint reports those dependencies as `not_configured`. This is not evidence that the deployed systems are healthy.

## Local smoke checks

Start `pnpm dev` in one terminal, then run:

```bash
curl -i http://localhost:5173/api/
curl -i http://localhost:5173/api/health
curl -i http://localhost:5173/api/v1/health
curl -i http://localhost:5173/api/v1/health/detailed
curl -i http://localhost:5173/api/v1/version
curl -i -H 'Sec-Fetch-Mode: navigate' http://localhost:5173/api/v1/missing
curl -i -X POST http://localhost:5173/api/v1/health
curl -I http://localhost:5173/api/v1/health
curl -i -H 'Sec-Fetch-Mode: navigate' http://localhost:5173/some/frontend/path
```

Expected: successful JSON responses for the liveness, detailed-health, and version GETs, JSON 404 for the unknown API path, JSON 405 for POST, successful HEAD with no body, and HTML SPA fallback for the frontend navigation. Also check a built static asset. The Node test suite cannot validate Cloudflare's asset routing, so these smoke checks and `pnpm check` are required before merge. No deployment is needed.

## References

- [Cloudflare SPA routing](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/)
- [Cloudflare Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Hono app API](https://hono.dev/docs/api/hono)
- [Hono testing](https://hono.dev/docs/guides/testing)
