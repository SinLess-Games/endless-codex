# Phase 2: Backend foundation

## Scope

One Hono/tRPC Worker, API v1, React and Tauri clients. Existing dependencies and legacy GET /api/ behavior are preserved. Architecture decisions ADR-001 through ADR-017 are recorded; see [ADRs](../decisions/README.md). Numerical defaults are adjustable and are not Cloudflare platform limits.

| Milestone | Deliverables                                                              | Status in this branch                                         |
| --------- | ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 2.1       | Shared constants, strict contracts, environment parser, boundaries, tests | Implemented; CI Node tests passed; live Worker not verified   |
| 2.2       | Hono app, versioned HTTP routes, JSON 404, API-first assets               | Implemented; CI Node tests passed; live Worker not verified   |
| 2.3       | Request context, typed errors, deadlines, cooperative cancellation        | Implemented; CI Node tests passed; disconnect unverified live |
| 2.4       | Structured logging, native spans, Grafana/Faro foundations                | Implemented in part; external telemetry not activated         |
| 2.5       | CORS, security headers, body limits, native rate limiting                 | Implemented; CI Node tests passed; live Worker not verified   |
| 2.6       | tRPC context, adapter, system procedures, batch bounds, web client        | Implemented; CI Node tests passed; packaged Tauri unverified  |
| 2.7       | Cloudflare D1 setup, Drizzle schema/migrations and typed data access      | Local D1 binding/migration verified; adapter and CI pending   |
| 2.8       | Detailed health and dependency readiness endpoint                         | Initial endpoint/tests committed; CI/runtime checks pending   |
| 2.9       | OTLP/HTTP ingestion endpoints and Grafana Cloud forwarding                | Receiver boundary committed; admission and delivery pending   |
| 2.10      | Backend integration/security tests, coverage and quality gates            | Partly tested; coverage and Worker integration pending        |
| 2.11      | Documentation, build, security and release review                         | In progress                                                   |

## Initial API contract

- GET /api/ retains its current response until the starter UI is replaced.
- GET /api/health is infrastructure liveness; GET /api/v1/health and GET /api/v1/version are versioned endpoints.
- GET/POST /api/v1/trpc/* routes supported tRPC procedures; only `system.version` and `system.ping` are registered. Neither is a mutation; no domain routers are mounted.
- OPTIONS /api/* supports permitted preflight. Desktop production uses https://endless-codex.com/api/v1/trpc after frontend wiring and origin verification.
- Enforced 1 MiB API request body, maximum 10 procedures per tRPC batch and 600-second preflight cache. Current system procedures accept optional strict empty-object input.
- Default private API responses no-store; health no-store. Public version caching may be enabled separately for non-personalized HTTP metadata.

## Phase 2.2 verification

The Node-based request harness covers HTTP route behavior and environment isolation. The 2026-11-25 GitHub Actions run passed Cloudflare type generation/freshness, TypeScript, lint, formatting, tests and build. Actual deployed Worker behavior and Cloudflare asset routing remain unverified. See [HTTP API v1](../api/v1/system.md) for local smoke checks. The version route remains no-store; public caching changes are deferred beyond Phase 2.8.

## Phase 2.3 verification

See [request lifecycle](../architecture/request-lifecycle.md) and [error catalog](../api/error-codes.md). The Node harness adds deadline, cancellation, error mapping and lifecycle regression tests. CI covered type generation and full Node-harness checks. Actual Worker disconnection behavior and platform-specific cancellation remain unverified.

## Phase 2.4 verification

See [observability architecture](../architecture/observability.md) and [Grafana Cloud activation runbook](../operations/grafana-cloud.md). Structured request measurements and native span annotation are implemented. Dual retention is explicit, candidate Loki recording rules and the SDK-independent Faro privacy policy are implemented. A bounded direct Prometheus Remote Write transport and mock tests are added; durable aggregation, scheduling, secret binding and live ingestion remain pending. Faro SDK dependencies are declared in `package.json`, but SDK initialization, consent UI wiring, external export, and recording-rule installation remain pending. The base Worker does not export to Grafana or enable native tracing. CI passed the Node-harness tests; live telemetry and trace propagation are unverified.

## Phase 2.4 remaining implementation checklist (2026-11-24)

This is a gap checklist, not a claim that Grafana ingestion or browser instrumentation is active. Preserve existing request logging and Cloudflare-native telemetry; avoid duplicate SDKs and Sentry.

- [ ] Verify OpenTelemetry-compatible naming, bounded attributes and consistent service/environment/release metadata across log, trace and metric signals.
- [ ] Confirm end-to-end correlation from consented Faro browser telemetry through API request IDs to native traces and Loki logs; never trust inbound trace context as authentication.
- [ ] Wire the already-declared Faro SDK dependencies to explicit consent-gated initialization; verify Core Web Vitals (LCP, INP, CLS), privacy-safe telemetry, and separately reviewed trace propagation. Do not enable raw exception capture without a privacy review.
- [ ] Validate staging Loki logs, Tempo traces and Prometheus-compatible metrics against the documented signal flow; do not misrepresent log-derived measurements as native Prometheus metrics.
- [ ] Review Pyroscope support per runtime; do not introduce unsupported continuous profiling into Workers. Add profiling only for supported targets.
- [x] Add a local-only k6 API baseline and regression thresholds (`tests/performance/api-baseline.js`). The baseline has not been executed.
- [ ] Test allowlisted telemetry schemas, redaction, bounded metric cardinality, error versus cancellation classification and privacy/consent boundaries.
- [ ] Verify bounded exporter buffering, retries, flush/drop behavior where supported, non-blocking failure behavior and failure diagnostics without recursive telemetry.
- [ ] Validate optional configuration and ensure missing credentials disable only the affected exporter; keep secrets out of VITE_* and committed files.
- [ ] Add integration tests for signal correlation and transport failure, plus measured instrumentation overhead budgets with baseline comparison.
- [x] CI on commit `f8a6f6f` passed typecheck, lint, format, 184 unit/API harness tests, production build, Wrangler typegen, and dry run. Revalidate later documentation and code commits; this is not a live Worker or telemetry integration test.

## Phase 2.5 security implementation and verification

CORS allowlisting, cross-site origin screening, defensive API headers, a 1 MiB request-body limit and native rate-limiting middleware are committed. The Wrangler configuration now declares two native rate-limit bindings: `ANONYMOUS_RATE_LIMITER` (60 requests/60 seconds, namespace 1001) and `HEALTH_RATE_LIMITER` (120 requests/60 seconds, namespace 1002). Namespace IDs are account-scoped identifiers; confirm they do not collide with other applications before activation. Limits are approximate and location-local. IP-based quotas can affect users sharing an address; the middleware counts each procedure in a tRPC batch, while authenticated per-user quotas belong to later milestones.

**Verification:** The CI run on commit `f8a6f6f` passed generated binding type checks, 184 Node-harness tests, typecheck, lint, format, build and a Wrangler dry run. Still **not verified**: real Worker request behavior, desktop WebView origins, preflight, missing IP metadata, rate-limit errors and namespace collision checks. The configured numeric IDs are not separately provisioned namespaces (see ADR-013). No deployment or WAF provisioning is authorized.

## Phase 2.7: Database foundation (revised scope, 2026-11-25)

Phase 2.7 now covers database setup instead of authentication and authorization. **Cloudflare D1 is the selected database**, accessed through a Worker D1 binding; **Drizzle ORM with the D1 SQLite dialect and a separate domain/application layer is the selected architecture (ADR-016)**, building on the existing `drizzle-kit` dependency. Issue #5 has committed six Drizzle table declarations, repository ports/adapters, a D1 connection factory, and an initial manually authored SQL migration. These changes are **not** confirmed as a working Worker/D1 integration: there is no D1 binding or production database ID, Drizzle is not yet present in the pnpm lockfile, and package/Worker checks are pending. No remote D1 resource has been created.

### Proposed deliverables

- Document the chosen Cloudflare D1 binding and Drizzle ORM architecture, review D1 pricing, data location, per-database size/throughput limits, backups and restore strategy. D1 is SQLite-based, not PostgreSQL.
- Implement the **approved foundational table scope**: `users`, `campaigns`, `campaign_members`, `characters`, `items` (item definitions), and `character_inventory` (owned item instances/stacks). Establish user-to-campaign membership and character ownership with explicit foreign keys, indexes and constraints. **Each character belongs to exactly one campaign**: `characters.campaign_id` is a required foreign key to `campaigns.id`; do not create a character-to-campaign many-to-many table. A campaign may contain many characters, and a user may own multiple characters. These are persistence foundations, not complete game rules or authentication sessions.
- Review identifiers (portable string IDs), account/campaign ownership, character visibility, on-delete actions and inventory quantities before the first migration. Validate that a character's owner is eligible for the selected campaign in the application layer; membership policy remains to be defined. **Soft deletion is approved for campaigns and characters**: persist a nullable `deleted_at`, exclude deleted records from normal reads, and support later authorized recovery. A soft-deleted campaign must not expose its characters or inventory through normal application queries. Keep related records intact for recovery; forbid automatic destructive cascades. Permanent purge policy, retention period and who may restore are not yet approved. No automatic item transfer policy is assumed.
- Define typed repository ports for users, campaigns, characters and inventory. Keep domain entities, RPG rules and use cases independent of Drizzle/D1; implement explicit persistence in infrastructure adapters. Defer quests, spells, NPCs, classes and game-specific rule systems until their requirements are defined.
- **Migrations:** Generate reviewed, version-controlled SQL migrations from Drizzle schemas; apply with D1 Wrangler migration tooling using an explicit `--local` or `--remote` target. Configure `migrations_dir`/`migrations_pattern` for the actual output layout. Document backup, recovery, local verification and a separately approved production deployment procedure; never automatically apply remote migrations from routine CI or app startup.
- **Production seeds (deferred):** Record seed support as a future capability for reviewed, versioned canonical/reference data. **Do not create seed scripts, seed files, seed datasets, or production seed content in Phase 2.7.** Content, identifiers, provenance/licensing, version/update policy, and rollout procedure will be defined when actual seed requirements are approved. Never invent sample users, campaigns, characters, or inventories for production. Future seed execution must be explicit, idempotent, validated locally, and separately authorized for production; never run on startup or incidental CI/deployment.
- Use a D1 Worker binding rather than database credentials in `VITE_*` or frontend code. Record actual D1 database IDs only after authorized provisioning. **Use exactly two database environments: local D1 and production D1; no staging database.** Keep local data isolated from production, require an explicit target for every database command, and run `pnpm cf:typegen` after modifying Wrangler bindings.
- Add tests for schema constraints, migrations on an empty and upgraded D1 database, relational integrity, validation, query failures and test-data isolation; seed-specific validation is deferred until seeds are designed. Verify local D1 connectivity and behavior without accessing production; production connectivity and migration execution require separate explicit authorization.

### Issue #5 implementation caveats (2026-11-25)

- `drizzle.config.ts` points to the SQLite schema and `migrations/`. The initial `0001_foundation.sql` was authored manually, not generated by Drizzle Kit; the matching migration journal and schema snapshot do **not** exist yet. **Do not run `pnpm db:generate` against the existing migration directory until the baseline is reconciled**, otherwise a second initial migration could conflict with the first. Generate and review the first baseline in an isolated temporary output, compare with the committed SQL, then adopt one consistent Drizzle Kit journal/snapshot history before enabling further generation.
- Local SQLite smoke checks exercised six-table creation, foreign-key restrictions, positive inventory quantity, and campaign soft-delete visibility while retaining inventory. This is not a passing full CI suite or a local Wrangler D1 execution. The committed Vitest test suite needs to run using the pinned project Node/pnpm toolchain.
- The `drizzle-orm` runtime dependency is declared in `package.json` but not yet resolved in `pnpm-lock.yaml`. A frozen-lockfile install must not be claimed green; regenerate with the pinned pnpm version when npm registry access works.
- The owner-supplied D1 ID was verified against Cloudflare database metadata on November 28, 2026. The `DB` binding and generated types are configured; isolated local Wrangler migration application, table inventory, and foreign-key integrity checks passed. Actual Worker/Drizzle adapter integration and production migrations remain unverified; no remote SQL was executed.
- Production migrations and seeds are not authorized. No seed files or data should be added.

**Acceptance:** D1/Drizzle/domain-layer architecture recorded in ADR-016, a reviewed schema and migrations, a typed adapter with failure handling, passing isolated local D1 integration tests, reviewed production migration/recovery instructions, and explicit authorization before any production connectivity, provisioning, or migration. Provisioning, paid resources, and live changes require separate approval.

**Authentication remains the approved hybrid design (ADR-003):** HttpOnly web sessions with CSRF protection and short-lived Tauri bearer tokens with rotating refresh tokens in native secure storage. Authentication/authorization interfaces, deny-by-default enforcement and session-bound CSRF move to the Phase 6 authentication workstream (and related later desktop integration), not into database setup. Issue #4 remains open. No cookie authentication or protected domain endpoints may ship before those controls exist.

## Phase 2.8: Detailed health and dependency readiness (revised scope, 2026-11-25)

**Issue #6 status:** A public `GET /api/v1/health/detailed` handler, strict response schema, D1/KV read-only probes, Queues unknown-state handling, health-rate-limit integration, initial tests and API documentation have been committed on PR #2. Existing liveness endpoints are unchanged. D1/KV/Queues production bindings have not been added; actual platform integration and latest CI checks are not yet confirmed. Do not interpret a missing binding as a successful health check. The first tests use the Node Hono request harness and simulated bindings, not an actual D1/KV/Queue deployment. Independent D1 and KV probes now start concurrently, each with a 750 ms response timeout; regression tests cover parallel startup and isolated KV failure. These changes are committed but have not yet been confirmed by a new CI run or exercised with local Cloudflare bindings. Timing out the HTTP probe does not guarantee cancellation of an in-flight D1/KV operation.

Phase 2.8 replaces the previously planned caching milestone with a **detailed health endpoint** governed by [ADR-017](../decisions/ADR-017-detailed-health-readiness.md). Phase 2.2's existing lightweight `GET /api/health` and `GET /api/v1/health` stay as infrastructure liveness checks; they must not start failing when optional dependencies are unavailable. Existing response contracts and monitoring integrations remain backward-compatible.

### Planned endpoint and checks

**Public endpoint policy:** The detailed endpoint is **unauthenticated**. Return only a small allowlisted status payload and fixed dependency names; never expose resource identifiers, account identifiers, queue names, storage keys, addresses, credentials, raw upstream errors, message contents, or internal configuration.

**Dependency scope and readiness semantics:**

- **D1 database:** read-only bounded query against the configured D1 binding. A failed check when configured is unhealthy; when not configured, report `not_configured` and do not claim the database is working.
- **KV store:** when the KV namespace is configured, make a bounded, read-only `get()` against a dedicated, non-sensitive health marker. An absent marker is `unknown` until the marker is provisioned; never mislabel a missing key as a healthy end-to-end read. No `put()`, `delete()` or `list()` in a public health request. KV is eventually consistent, so do not use a freshness assertion as proof of immediate consistency.
- **Queues:** include a `queues` component, but **do not enqueue synthetic messages or pull/ack consumer messages from this public endpoint**. Producer binding presence alone is `unknown`, not proof that consumers process messages. Until an explicitly designed, bounded monitoring signal exists, report `unknown` when configured and `not_configured` when absent. Later, a separate trusted, monitored freshness/consumer-heartbeat signal or Cloudflare Queue metrics may support true processing-health status, without exposing account API tokens to the client.
- **Required versus optional:** D1, KV and Queues become required **only when intentionally configured as application dependencies**; an unconfigured service is represented explicitly, not treated as a failed required dependency. A configured component with an actual failed probe makes overall readiness unhealthy (HTTP `503`); unknown status should be degraded rather than an invented success. Keep `GET /api/health` and `GET /api/v1/health` independent and lightweight.

- Add `GET /api/v1/health/detailed` for **sanitized readiness** of the Worker and its required dependencies. Do not publish environment variables, database IDs, connection details, resource names, credentials, stack traces, raw exception messages, or personally identifiable data.
- Return a bounded, typed response including overall status (`healthy`, `degraded`, `unhealthy`), service/version, timestamp, and **allowlisted** checks with status and measured duration (for example `database`, `kv`, `queues`, `runtime`). Represent missing/unconfigured dependencies as `not_configured` or `unknown`, never claim them healthy.
- Once the local D1 binding from Issue #5 exists, perform a **read-only, bounded** D1 readiness probe with a strict deadline, cooperative cancellation where supported, and non-sensitive error classification. Distinguish liveness from readiness. No writes, migrations, provisioning, or production access for a health request.
- Give failures appropriate HTTP semantics (for example `503` when a required dependency makes the application unready); optional diagnostics may report `degraded` without breaking simple liveness.
- Preserve `Cache-Control: no-store`, current origin/CORS and rate-limit policy, request IDs, centralized error sanitization, and privacy-safe observability. Prevent detailed checks from amplifying load. Do not introduce authentication bypasses; restrict more sensitive internal diagnostics until Phase 6's authorization exists.
- Add contract, success, missing-binding, timeout, failed-probe, KV marker present/absent, Queue unknown/metrics-unavailable, no-enqueue/no-write, redaction, concurrency and liveness-isolation tests. Validate in local Worker/D1 where available; do not infer platform behavior from Node harness tests.

**Acceptance:** Document the public detailed health API contract with D1, KV and Queues, implement safe dependency probes and failure semantics, add focused tests and operational documentation, and verify without modifying production. Until a real D1 binding is configured, return a truthful unavailable/not-configured status rather than inventing successful readiness.

**Caching moved out of Phase 2.8:** ADR-009 remains accepted as a future caching strategy, but cache headers beyond current safe defaults, request memoization, and distributed caching will be scheduled separately after the health milestone. Do not treat those features as implemented.

## Phase 2.9: OTLP ingestion and Grafana Cloud forwarding (revised scope, 2026-11-25)

Add a versioned OpenTelemetry Protocol over HTTP ingestion surface to the existing Hono Worker. Metrics are the first priority; logs and traces share the same transport architecture. Keep Phase 2.4 native Cloudflare observability and Faro browser monitoring separate. The existing direct Prometheus remote-write transport is not an OTLP receiver; avoid double-exporting the same metric streams.

### Proposed contract

- `POST /api/v1/otlp/v1/metrics` — Grafana Cloud Metrics (Prometheus-compatible).
- `POST /api/v1/otlp/v1/logs` — Grafana Cloud Logs (Loki).
- `POST /api/v1/otlp/v1/traces` — Grafana Cloud Traces (Tempo).
- Use standard OTLP/HTTP binary Protobuf requests and responses, initially without compression; add gzip only after bounded decompression and validation are tested. An SDK's base OTLP endpoint would be `https://endless-codex.com/api/v1/otlp` once deployed.
- Define and review a narrowly scoped ingestion authorization model before mounting routes. Trusted server/collector credentials must not be embedded in React, VITE_* or distributed Tauri binaries. Browser monitoring continues via consent-gated Faro; direct client ingestion requires a separate short-lived or bounded public-ingestion policy. Do not bypass the global origin guard or reuse general application credentials without a reviewed decision.
- Decode and validate permitted OTLP resource attributes, metric names, labels, log fields and trace attributes before forwarding. Apply strict size, cardinality, rate, timestamp and privacy policies; reject credentials, user identifiers and arbitrary unreviewed telemetry. Never build an open proxy or let requests select the destination.
- Use Cloudflare Queues for durable asynchronous delivery, with a bounded request size below its 128 KB message limit including envelope overhead (proposed 64 KB decoded payload cap, subject to testing). Do not split arbitrary Protobuf bytes. Acknowledge with a protocol-compatible success response only after acceptance into the queue; delivery to Grafana is asynchronous, not guaranteed by that response.
- Consumer forwards validated signal payloads to the fixed Grafana Cloud OTLP gateway with server-side credentials. Handle retryable failures, throttling, Retry-After, bounded attempts and a dead-letter queue; document at-least-once delivery and duplicate risk. Parse upstream OTLP partial-success responses without blindly retrying rejected data. Avoid recursively exporting exporter failure diagnostics.
- Document proposed endpoint, instance ID, access token, per-signal enable flags, payload limits, retry settings and queue binding in example configuration; store credentials only in ignored local dev vars or Worker secrets. Missing configuration fails closed. Provisioning, actual Wrangler bindings, type generation and live export activation require separately reviewed configuration and authorization.
- Add contract, authorization, redaction, malformed/oversize request, rate-limit, queue failure, retry, partial-success, delivery and local Worker tests. Verify ingestion in Grafana before declaring this milestone complete.

References: [OTLP specification](https://opentelemetry.io/docs/specs/otlp/), [Grafana Cloud OTLP ingestion](https://grafana.com/docs/grafana-cloud/send-data/otlp/send-data-otlp/), [Cloudflare Queues limits](https://developers.cloudflare.com/queues/platform/limits/), [queue retries](https://developers.cloudflare.com/queues/configuration/batching-retries/).

Initial receiver boundary: the three POST paths are registered with a dedicated machine-only bearer token, existing rate limiting, no cookie/browser-origin requests, and an uncompressed 60 KiB streaming cap. The receiver fails closed with 503 until the opt-in signal flags, credentials and Queue binding are configured. Restricted binary validation, a Queue producer, a revalidating consumer and bounded Grafana OTLP delivery with retry/partial-success handling are implemented; see [OTLP validation profile](../api/v1/otlp.md). The Node request harness exercises the boundary; middleware-level errors may still use the normal API error format. Both Queue resources have been provisioned with 24-hour retention, and the local Wrangler bindings and generated types are updated. No hosted Worker or Grafana destination has been activated. local Worker Queue integration passed the isolated smoke script on November 28, 2026; hosted behavior and live Grafana delivery remain unverified. This is not an authorized production export. Review ADR-006 and the security decisions before implementation. The previous Phase 2.9 quality gates move to 2.10; the final release review moves to 2.11. Existing tests remain required throughout.

## Phase 2.6 remaining release-readiness checks

- Validate actual Worker behavior in an authorized non-production environment: versioned routes, SPA/API routing, rate-limit bindings and namespace uniqueness, preflight, 1 MiB body enforcement, error sanitization, correlation IDs, timeouts, and cancellation.
- Check a packaged desktop build on the intended Windows, Linux and macOS targets: hosted tRPC URL, WebView `Origin`, preflight headers, CORS, CSP `connect-src`, successful `system.version` handshake and error handling. The Node Hono harness cannot establish packaged WebView compatibility.
- Keep cookie authentication disabled pending Phase 6 session-bound CSRF and authorization. The current origin guard is interim protection, not an authentication boundary.
- Recheck GitHub Actions for the newest commit and complete security/manual review. CI does not cover packaged Tauri, live Cloudflare behavior, Playwright, Rust tests or ADR-010 coverage thresholds.

## Phase 2 acceptance

- [x] Versioned routes, tRPC adapter and validated system procedures pass the Node Hono harness; actual deployed Worker verification remains outstanding.
- [x] Unknown API routes return JSON in the request harness; Cloudflare asset-routing behavior remains unverified live.
- [x] CORS, request limits, batch enforcement and sanitized errors have Node-harness tests; auth denial awaits Phase 6.
- [x] Request isolation, cancellation, deadlines and logging have Node-harness tests; caching policy awaits Phase 2.8.
- [x] Typecheck, lint, formatting, production build and Node unit/API integration harness passed on `f8a6f6f`; real Worker integration remains outstanding.
- [ ] Wrangler dry run passed on `f8a6f6f`, but coverage targets, latest-head checks, packaged Tauri and security review remain outstanding.

No database, real authentication, AI gameplay, offline storage, frontend tRPC integration, production provisioning or deployment is part of Phase 2.4.

## References

- [Cloudflare environment variables](https://developers.cloudflare.com/workers/configuration/environment-variables/)
- [Cloudflare Node compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Zod schemas](https://zod.dev/api)
- [ESLint import restrictions](https://eslint.org/docs/latest/rules/no-restricted-imports)
