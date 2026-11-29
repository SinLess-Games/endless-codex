# tRPC API v1 (Phase 2.6)

Endless Codex exposes a typed tRPC API under `/api/v1/trpc` through the existing Cloudflare Worker/Hono request lifecycle. This is not a separate server. The API major version (`v1`) is independent of the application version, following [ADR-001](../../decisions/ADR-001-api-versioning.md).

## Implemented procedures

| Procedure        | Transport | Input                        | Output                                                   |
| ---------------- | --------- | ---------------------------- | -------------------------------------------------------- |
| `system.ping`    | GET query | Optional strict empty object | `{message: "pong", timestamp: ISO datetime}`             |
| `system.version` | GET query | Optional strict empty object | `{apiVersion, applicationVersion, minimumClientVersion}` |

The Zod DTOs live in `src/shared/dto/system.dto.ts` and are used for runtime validation and inferred client types. Extra input properties are rejected; no authenticated procedures, domain mutations, database calls, or external I/O are exposed here.

The version handshake currently advertises `minimumClientVersion: "0.1.0"`. This is the initial supported desktop baseline, **not** the latest server application version. Keep the minimum pinned while the v1 contract remains compatible. Raise it only after a documented, reviewed compatibility decision with an upgrade path; use a new API major path for breaking contracts. No older released-client fixtures are available yet, so this is a baseline policy rather than a claim of verified historical compatibility.

## Web versus desktop clients

The React browser client uses same-origin `/api/v1/trpc`. Packaged Tauri clients use `https://endless-codex.com/api/v1/trpc` because `/api/v1/trpc` on a packaged WebView would point at local application assets.

Cross-origin access is limited to the trusted production website and exact built-in Tauri 2 origins `tauri://localhost` and `http://tauri.localhost`. The Tauri CSP also allows the HTTPS API origin. Desktop app dev mode loads `http://localhost:5173`; Vite development mode explicitly selects the same-origin API, including when Tauri is detected. Packaged builds target the fixed HTTPS production API. The current public client omits credentials; Phase 6 must design authenticated transport before enabling cookie or bearer sessions. Do not add wildcard CORS origins, accept `Origin: null` broadly, or treat CORS or the Tauri origin header as authentication. Non-browser requests can forge origins.

## Transport and request lifecycle

- tRPC uses the existing Hono request-scoped logger, request ID, cancellation signal and timeout budget.
- One HTTP request owns one `X-Request-Id`, even for a tRPC batch; request context never crosses requests.
- Up to 10 procedures may be sent per batch; the shared MAX_TRPC_BATCH_ITEMS constant configures both client batching and server enforcement. The client splits concurrent calls before dispatch; the native Cloudflare rate limiter is charged by decoded procedure count.
- The application-level request body limit is 1 MiB of actual bytes; ordinary requests are rate-limited before reading the body, and stalled reads are subject to the request deadline. Existing CORS, origin/CSRF, and rate-limit middleware applies to tRPC routes.
- Current cancellation is cooperative. The HTTP boundary rejects late responses but cannot roll back side effects from non-cooperative work. Procedures that perform writes or I/O must check/pass `ctx.signal` and check the deadline before irreversible effects.
- Client-safe errors must not reveal stack traces, raw validation payloads, secrets, request bodies, or private exception messages.

The browser cross-site origin guard is not sufficient for future cookie authentication; session-bound CSRF protection belongs with authentication. No production rate limiter or CORS bypass is implied by the local request test harness.

## Verification required before merge

Run on the feature branch:

```bash
pnpm install --frozen-lockfile
pnpm cf:typegen
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:foundation
pnpm build
pnpm exec wrangler deploy --dry-run
```

The starter React screen includes a manual Check API connection diagnostic using the actual TanStack/tRPC client. It batches ping/version, displays server/API/minimum-client versions, and supports retry without displaying raw exception details. It makes no API request until clicked.

After building, run `pnpm exec playwright install chromium --only-shell` (plus OS-specific browser dependencies) and `node scripts/trpc/verify-local.mjs`. This smoke test is in CI. It runs the built Worker and assets in local workerd, checks SPA navigation versus JSON API 404s, both approved desktop origins and preflights, version/error contracts and request correlation. Chromium tests the real UI, including a simulated Tauri origin using the production CSP and fixed hosted API URL intercepted into the local Worker. No real external requests occur. This is not a native packaged WebView test.

Test desktop packaged WebViews on Windows/Linux/macOS in a safe staging setup before shipping a desktop release. In particular, verify platform-specific origin behavior, CORS preflights and the app CSP. A Node Hono request harness cannot establish that an actual desktop WebView works on every OS. Tests in `tests/integration/api/trpc-*.test.ts` cover the shared API and mocked desktop-origin behavior, not a packaged release.

No merge, deployment, or production resource changes are part of Phase 2.6 verification.
