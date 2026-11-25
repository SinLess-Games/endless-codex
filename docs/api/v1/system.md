# HTTP system API (v1)

Implemented in Phase 2.2; runtime verification is pending. The API is versioned independently of the application release.

| Method    | Path            | Contract                                                      |
| --------- | --------------- | ------------------------------------------------------------- |
| GET, HEAD | /api/           | Legacy starter response (GET returns `{"name":"Cloudflare"}`) |
| GET, HEAD | /api/health     | Infrastructure liveness                                       |
| GET, HEAD | /api/v1/health  | Versioned liveness                                            |
| GET, HEAD | /api/v1/version | Service, application version, API version                     |

GET health returns status "ok", service "endless-codex", application version and an ISO timestamp. This is not database or external service readiness. GET version returns service, version and apiVersion "v1". Both validate responses using the shared Zod contracts.

API responses have server-generated X-Request-Id and Cache-Control: no-store. Client-supplied correlation IDs are not trusted. Unknown API routes (including unsupported major versions) return 404; unsupported methods on implemented routes return 405 with Allow: GET, HEAD. Errors follow the shared HTTP envelope and never include exception details. Configuration failures return a sanitized 500. Phase 2.5 supplies CORS and request-security middleware, and Phase 2.6 mounts tRPC at `/api/v1/trpc`. See [tRPC API v1](trpc.md) for current procedures and desktop transport requirements. See [HTTP error codes](../error-codes.md) for Phase 2.3 mappings and [request lifecycle](../../architecture/request-lifecycle.md) for deadlines and cooperative cancellation.

## Local smoke checks

Start `pnpm dev` in one terminal, then run:

```bash
curl -i http://localhost:5173/api/
curl -i http://localhost:5173/api/health
curl -i http://localhost:5173/api/v1/health
curl -i http://localhost:5173/api/v1/version
curl -i -H 'Sec-Fetch-Mode: navigate' http://localhost:5173/api/v1/missing
curl -i -X POST http://localhost:5173/api/v1/health
curl -I http://localhost:5173/api/v1/health
curl -i -H 'Sec-Fetch-Mode: navigate' http://localhost:5173/some/frontend/path
```

Expected: successful JSON responses for the first four GETs, JSON 404 for the unknown API path, JSON 405 for POST, successful HEAD with no body, and HTML SPA fallback for the frontend navigation. Also check a built static asset. The Node test suite cannot validate Cloudflare's asset routing, so these smoke checks and `pnpm check` are required before merge. No deployment is needed.

## References

- [Cloudflare SPA routing](https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/)
- [Cloudflare Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Hono app API](https://hono.dev/docs/api/hono)
- [Hono testing](https://hono.dev/docs/guides/testing)
