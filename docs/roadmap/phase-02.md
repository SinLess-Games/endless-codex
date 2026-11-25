# Phase 2: Backend foundation

## Scope

One Hono/tRPC Worker, API v1, React and Tauri clients. Existing dependencies and legacy GET /api/ behavior are preserved. All ten architecture decisions are accepted; see [ADRs](../decisions/README.md). Numerical defaults are adjustable and are not Cloudflare platform limits.

| Milestone | Deliverables                                                                      | Status in this branch                                                 |
| --------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 2.1       | Shared constants, strict contracts, environment parser, boundaries, focused tests | Implemented; runtime verification pending                             |
| 2.2       | Hono app, versioned HTTP routes, JSON 404, API-first asset routing                | Implemented; runtime verification pending                             |
| 2.3       | Request IDs, isolated context, error mapping, deadlines and cancellation          | Implemented; runtime verification pending                             |
| 2.4       | Structured logs and observability                                                 | Implemented; Grafana/Faro activation and runtime verification pending |
| 2.5       | CORS, security headers, body limits, native rate limiting                         | Pending                                                               |
| 2.6       | tRPC context, adapter, root router, system procedures and batch bounds            | Pending                                                               |
| 2.7       | Fail-closed auth and authorization interfaces                                     | Pending                                                               |
| 2.8       | Cache policies and request memoization                                            | Pending                                                               |
| 2.9       | Backend integration/security tests, coverage and quality gates                    | Pending                                                               |
| 2.10      | Documentation, build and review                                                   | Pending                                                               |

## Initial API contract

- GET /api/ retains its current response until the starter UI is replaced.
- GET /api/health is infrastructure liveness; GET /api/v1/health and GET /api/v1/version are versioned endpoints.
- GET/POST /api/v1/trpc/* serves system.health, system.version and system.ping initially; other domain routers do not expose fictional behavior.
- OPTIONS /api/* supports permitted preflight. Desktop production uses https://endless-codex.com/api/v1/trpc after frontend wiring and origin verification.
- Proposed 1 MiB JSON body, maximum 10 procedures per batch, 256-character ping message, 600-second preflight cache.
- Default private API responses no-store; health no-store. Public version caching may be enabled separately for non-personalized HTTP metadata.

## Phase 2.2 verification

The Node-based request harness covers HTTP route behavior and environment isolation. Actual Worker runtime, Cloudflare asset routing, generated type freshness and production build checks remain pending until executed. See [HTTP API v1](../api/v1/system.md) for local smoke checks. The version route remains no-store until public cache policy is implemented in 2.8.

## Phase 2.3 verification

See [request lifecycle](../architecture/request-lifecycle.md) and [error catalog](../api/error-codes.md). The Node harness adds deadline, cancellation, error mapping and lifecycle regression tests. Actual Worker disconnection behavior, type generation and full verification remain pending.

## Phase 2.4 verification

See [observability architecture](../architecture/observability.md) and [Grafana Cloud activation runbook](../operations/grafana-cloud.md). Structured request measurements and native span annotation are implemented. Dual retention is explicit, candidate Loki recording rules and the SDK-independent Faro privacy policy are implemented. A bounded direct Prometheus Remote Write transport and mock tests are added; durable aggregation, scheduling, secret binding and live ingestion remain pending. External export, recording-rule installation and Faro SDK/consent wiring are pending; the base Worker does not export to Grafana or enable native tracing. Full tests and runtime verification remain pending.

## Phase 2.4 remaining implementation checklist (2026-11-24)

This is a gap checklist, not a claim that Grafana ingestion or browser instrumentation is active. Preserve existing request logging and Cloudflare-native telemetry; avoid duplicate SDKs and Sentry.

- [ ] Verify OpenTelemetry-compatible naming, bounded attributes and consistent service/environment/release metadata across log, trace and metric signals.
- [ ] Confirm end-to-end correlation from consented Faro browser telemetry through API request IDs to native traces and Loki logs; never trust inbound trace context as authentication.
- [ ] Complete Faro SDK installation and consent-gated initialization, Core Web Vitals (LCP, INP, CLS), safe exception capture and browser trace propagation.
- [ ] Validate staging Loki logs, Tempo traces and Prometheus-compatible metrics against the documented signal flow; do not misrepresent log-derived measurements as native Prometheus metrics.
- [ ] Review Pyroscope support per runtime; do not introduce unsupported continuous profiling into Workers. Add profiling only for supported targets.
- [ ] Add k6 API performance baselines and regression thresholds without running load tests against production.
- [ ] Test allowlisted telemetry schemas, redaction, bounded metric cardinality, error versus cancellation classification and privacy/consent boundaries.
- [ ] Verify bounded exporter buffering, retries, flush/drop behavior where supported, non-blocking failure behavior and failure diagnostics without recursive telemetry.
- [ ] Validate optional configuration and ensure missing credentials disable only the affected exporter; keep secrets out of VITE_* and committed files.
- [ ] Add integration tests for signal correlation and transport failure, plus measured instrumentation overhead budgets with baseline comparison.
- [ ] Run full typecheck, lint, format, unit/integration tests, production build, Wrangler typegen if bindings change, and Worker dry run before marking complete.

## Phase 2.5 security implementation and verification

CORS allowlisting, cross-site origin screening, defensive API headers, a 1 MiB request-body limit and native rate-limiting middleware are committed. The Wrangler configuration now declares two native rate-limit bindings: `ANONYMOUS_RATE_LIMITER` (60 requests/60 seconds, namespace 1001) and `HEALTH_RATE_LIMITER` (120 requests/60 seconds, namespace 1002). Namespace IDs are account-scoped identifiers; confirm they do not collide with other applications before activation. Limits are approximate and location-local. IP-based quotas can affect users sharing an address; authenticated user quotas and per-procedure batch accounting belong to later milestones.

**Not verified:** After changing Wrangler bindings, run `pnpm cf:typegen` and review the generated `worker-configuration.d.ts`. Run `pnpm test:foundation`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, and a Wrangler dry run. Review the request pipeline against real Worker runtime behavior, including origin-less desktop requests, preflight, missing IP metadata, and rate-limit errors. Do not mark 2.5 complete without those results. No deployment or WAF provisioning is authorized.

## Phase 2 acceptance

- [ ] Versioned routes, tRPC adapter and validated system procedures work in the Worker.
- [ ] Unknown API routes return JSON; static SPA fallback does not intercept API requests.
- [ ] CORS, request limits, batch enforcement, auth denial and sanitized errors are tested.
- [ ] Request isolation, cancellation, deadlines, logging and cache policies are tested.
- [ ] Typecheck, lint, formatting, production build, unit and Worker integration tests pass.
- [ ] Initial coverage targets are satisfied; Wrangler dry run succeeds; PR reviewed.

No database, real authentication, AI gameplay, offline storage, frontend tRPC integration, production provisioning or deployment is part of Phase 2.4.

## References

- [Cloudflare environment variables](https://developers.cloudflare.com/workers/configuration/environment-variables/)
- [Cloudflare Node compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Zod schemas](https://zod.dev/api)
- [ESLint import restrictions](https://eslint.org/docs/latest/rules/no-restricted-imports)
