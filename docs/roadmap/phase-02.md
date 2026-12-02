# Phase 2: Backend foundation

## Scope

One Hono/tRPC Worker, API v1, React and Tauri clients. Existing dependencies and legacy GET /api/ behavior are preserved. Architecture decisions ADR-001 through ADR-017 are recorded; see [ADRs](../decisions/README.md). Numerical defaults are adjustable and are not Cloudflare platform limits.

| Milestone | Deliverables                                                              | Status in this branch                                            |
| --------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 2.1       | Shared constants, strict contracts, environment parser, boundaries, tests | Implemented; CI Node tests passed; live Worker not verified      |
| 2.2       | Hono app, versioned HTTP routes, JSON 404, API-first assets               | Implemented; CI Node tests passed; live Worker not verified      |
| 2.3       | Request context, typed errors, deadlines, cooperative cancellation        | Implemented; CI Node tests passed; disconnect unverified live    |
| 2.4       | Structured logging, native spans, Grafana/Faro foundations                | Development logs/metrics, Faro, k6 verified; hosted gates remain |
| 2.5       | CORS, security headers, body limits, native rate limiting                 | Local bundled Worker security verified; hosted gates remain      |
| 2.6       | tRPC context, adapter, system procedures, batch bounds, web client        | Local Worker/browser verified; packaged/hosted gates remain      |
| 2.7       | Cloudflare D1 setup, Drizzle schema/migrations and typed data access      | Local D1 migrations and adapters verified; CI pending            |
| 2.8       | Detailed health and dependency readiness endpoint                         | Local Worker readiness verified; hosted and CI pending           |
| 2.9       | OTLP/HTTP ingestion endpoints and Grafana Cloud forwarding                | Local Queue and live development Grafana delivery verified       |
| 2.10      | Backend integration/security tests, coverage and quality gates            | Local quality gates verified; latest CI and hosted gates remain  |
| 2.11      | Multi-layer caching foundation, invalidation and cache safety             | Local cache foundation verified; hosted gates remain             |
| 2.12      | Documentation, build, security and release review                         | Local review complete; owner-authorized merge; CI pending        |

## Initial API contract

- GET /api/ retains its legacy response for compatibility.
- GET /api/health is infrastructure liveness; GET /api/v1/health and GET /api/v1/version are versioned endpoints.
- GET/POST /api/v1/trpc/* routes supported tRPC procedures; only `system.version` and `system.ping` are registered. Neither is a mutation; no domain routers are mounted.
- OPTIONS /api/* supports permitted preflight. Packaged desktop selects https://endless-codex.com/api/v1/trpc; local browser simulation is verified, actual packaged connectivity remains pending.
- Enforced 1 MiB API request body, maximum 10 procedures per tRPC batch and 600-second preflight cache. Current system procedures accept optional strict empty-object input.
- All HTTP API responses remain no-store. Optional internal public-version data caching is off by default.

## Phase 2.2 verification

The Node-based request harness covers HTTP route behavior and environment isolation. The 2026-11-25 GitHub Actions run passed Cloudflare type generation/freshness, TypeScript, lint, formatting, tests and build. Actual deployed Worker behavior and Cloudflare asset routing remain unverified. See [HTTP API v1](../api/v1/system.md) for local smoke checks. The version HTTP response remains no-store; Phase 2.11 supplies opt-in internal data caching without bypassing middleware.

## Phase 2.3 verification

See [request lifecycle](../architecture/request-lifecycle.md) and [error catalog](../api/error-codes.md). The Node harness adds deadline, cancellation, error mapping and lifecycle regression tests. CI covered type generation and full Node-harness checks. Actual Worker disconnection behavior and platform-specific cancellation remain unverified.

## Phase 2.4 verification (2026-11-28)

Structured request measurements, bounded dimensions, native span annotation, privacy-safe correlation, optional Remote Write transport and restricted Faro integration are implemented. Phase 2.9 established validated Queue delivery to Mimir, Loki and Tempo. Phase 2.4 now adds an opt-in development/staging request producer that sends the same allowlisted measurement event and a scalar duration gauge through that Queue, without inventing spans or cumulative counters. Cloudflare-native request logs remain enabled. The producer is hard-disabled in production until a separate decision on sampling, quotas, cost, duplicate series and privacy. See [observability architecture](../architecture/observability.md) and [Grafana Cloud runbook](../operations/grafana-cloud.md).

### Development acceptance evidence

- [x] Verify bounded service/environment/version, HTTP dimensions, correlation, redaction and cancellation/deadline distinctions in unit and integration tests.
- [x] Verify actual automatic development request telemetry in Grafana: Loki event and Mimir duration sample for the detailed health route, plus native trace/span metadata on the Loki record; Phase 2.9 separately verified synthetic log-to-Tempo correlation.
- [x] Wire affirmative per-page Faro consent and numeric CLS/FCP/INP/LCP/TTFB allowlist; test actual SDK output, no pre-consent sends, withdrawal and rotation. Live development FCP/TTFB were previously independently verified; individual live LCP/INP/CLS values remain unverified.
- [x] Exercise queue/retry/DLQ, optional per-signal configuration, privacy, non-blocking failure and non-recursion. Run mocked request and OTLP integration checks after the Worker build in CI.
- [x] Review Pyroscope support. Native Workers profiling and browser DevTools are appropriate for their respective runtimes; Rust SDK or Alloy profiling needs a separately authorized supported operator/dev target. No unsupported Node profiler or desktop profiling token is shipped.
- [x] Execute k6 on an isolated workerd instance with exporter off/on, external IO mocked, 2 VUs for 20 seconds per run. Enforce existing absolute thresholds plus a proposed local 25 ms p95 overhead budget.
- [x] Validate queued measurement Loki selectors and document a distinct development recording-rule template. A missing failure/cancellation stream is not evidence of zero failures.

### Separate release gates

- [ ] Authorize and verify a hosted staging/production Worker, Cloudflare native log/trace destinations (including platform metadata redaction), queue attachment and sampling/retention/cost. Do not double-export the same measurement.
- [ ] Configure separate production Grafana credentials; install only the selected recording-rule family once hosted data shape and permissions are confirmed. Existing production alerts remain paused until telemetry is available.
- [ ] Hosted browser consent/CSP/CORS and individual Web Vitals verification; browser-to-API tracing remains intentionally disabled pending an explicit privacy review. Do not assume browser consent covers trace propagation.
- [ ] Latest GitHub CI on pinned Node 22; previous jobs blocked by billing. Full security and packaged desktop verification are tracked separately.

## Phase 2.5 security implementation and verification (2026-11-28)

CORS allowlisting, cross-site origin screening, defensive API headers, a 1 MiB actual-body limit and native rate limiting are implemented. Ordinary API requests pass origin checks and rate limiting before the body is read; body reads honor the request deadline. OTLP remains separately bounded and machine-authorized. API defensive headers wrap request initialization as well as successful/error responses. CORS preflights vary on origin, requested method and requested headers; no ambient credential support is advertised. tRPC batches are counted after URL decoding, and at most 10 procedure names are allowed.

- Native rate-limit configuration remains 60/min anonymous (namespace 1001), 120/min health (namespace 1002). On November 28 the Cloudflare account script inventory/settings lookup returned four existing Workers, with no matching rate-limit namespace in their current settings; the auth Worker used 1003. This is a current-settings snapshot, not a guarantee for future deployments, inactive versions or other infrastructure not visible through the inventory. No binding change or namespace provisioning is needed.
- The bundled Worker smoke test uses isolated local workerd with native rate-limit bindings and verifies CORS/preflight, allowed desktop-origin headers, forbidden origin combinations, API response headers, body sizes, weighted batch limits, separate health quota, forwarded-header non-use, missing/invalid configuration and binding failure. Node regression tests cover stalled-body deadlines, length validation and missing edge identity. The smoke test runs in CI after the build.
- Hono was updated to a patched pinned version and the lockfile reconciled using pnpm 10.34.9. Dependency audit and full verification evidence are recorded in the release review.

**Remaining release gates:** Hosted runtime and actual packaged WebView origin behavior, account namespace recheck before deployment, WAF and edge abuse controls, and latest CI. Session-bound CSRF tokens, secure cookies, trusted identities and per-user authorization remain in Phase 6; issue #4 stays open. No authentication or production security configuration was activated here.

## Phase 2.7: Database foundation (revised scope, 2026-11-25)

Phase 2.7 now covers database setup instead of authentication and authorization. **Cloudflare D1 is the selected database**, accessed through a Worker D1 binding; **Drizzle ORM with the D1 SQLite dialect and a separate domain/application layer is the selected architecture (ADR-016)**, building on the existing `drizzle-kit` dependency. Issue #5 implements six Drizzle tables, repository ports/adapters, the D1 connection factory and a single reconciled baseline migration. Local Wrangler migrations and actual Miniflare D1 repository integration pass. No production SQL has been executed.

### Proposed deliverables

- Document the chosen Cloudflare D1 binding and Drizzle ORM architecture, review D1 pricing, data location, per-database size/throughput limits, backups and restore strategy. D1 is SQLite-based, not PostgreSQL.
- Implement the **approved foundational table scope**: `users`, `campaigns`, `campaign_members`, `characters`, `items` (item definitions), and `character_inventory` (owned item instances/stacks). Establish user-to-campaign membership and character ownership with explicit foreign keys, indexes and constraints. **Each character belongs to exactly one campaign**: `characters.campaign_id` is a required foreign key to `campaigns.id`; do not create a character-to-campaign many-to-many table. A campaign may contain many characters, and a user may own multiple characters. These are persistence foundations, not complete game rules or authentication sessions.
- Review identifiers (portable string IDs), account/campaign ownership, character visibility, on-delete actions and inventory quantities before the first migration. Validate that a character's owner is eligible for the selected campaign in the application layer; membership policy remains to be defined. **Soft deletion is approved for campaigns and characters**: persist a nullable `deleted_at`, exclude deleted records from normal reads, and support later authorized recovery. A soft-deleted campaign must not expose its characters or inventory through normal application queries. Keep related records intact for recovery; forbid automatic destructive cascades. Permanent purge policy, retention period and who may restore are not yet approved. No automatic item transfer policy is assumed.
- Define typed repository ports for users, campaigns, characters and inventory. Keep domain entities, RPG rules and use cases independent of Drizzle/D1; implement explicit persistence in infrastructure adapters. Defer quests, spells, NPCs, classes and game-specific rule systems until their requirements are defined.
- **Migrations:** Generate reviewed, version-controlled SQL migrations from Drizzle schemas; apply with D1 Wrangler migration tooling using an explicit `--local` or `--remote` target. Configure `migrations_dir`/`migrations_pattern` for the actual output layout. Document backup, recovery, local verification and a separately approved production deployment procedure; never automatically apply remote migrations from routine CI or app startup.
- **Production seeds (deferred):** Record seed support as a future capability for reviewed, versioned canonical/reference data. **Do not create seed scripts, seed files, seed datasets, or production seed content in Phase 2.7.** Content, identifiers, provenance/licensing, version/update policy, and rollout procedure will be defined when actual seed requirements are approved. Never invent sample users, campaigns, characters, or inventories for production. Future seed execution must be explicit, idempotent, validated locally, and separately authorized for production; never run on startup or incidental CI/deployment.
- Use a D1 Worker binding rather than database credentials in `VITE_*` or frontend code. Record actual D1 database IDs only after authorized provisioning. **Use exactly two database environments: local D1 and production D1; no staging database.** Keep local data isolated from production, require an explicit target for every database command, and run `pnpm cf:typegen` after modifying Wrangler bindings.
- Add tests for schema constraints, migrations on an empty and upgraded D1 database, relational integrity, validation, query failures and test-data isolation; seed-specific validation is deferred until seeds are designed. Verify local D1 connectivity and behavior without accessing production; production connectivity and migration execution require separate explicit authorization.

### Issue #5 verification (2026-11-28)

- The generated Drizzle baseline matches the original SQL schema. The original `0001_foundation.sql` is preserved with matching journal and snapshot; `db:check` and `db:generate` pass with no duplicate migration.
- Local Wrangler migration application, repeat listing and foreign-key checks passed against isolated persistence. Four ephemeral Miniflare D1 integration tests exercise repository reads, constraints, failed-batch rollback, isolation, soft deletion, retained inventory and the Hono readiness probe. Local SQLite smoke verification also passed. An isolated synthetic second migration retained a pre-existing row; an intentionally failing third migration rolled back its insert and was absent from the applied journal. Neither synthetic migration was committed.
- The verified D1 ID is configured as `DB`; generated Worker types include the binding. No remote SQL, production migration, seed or deployment was performed.
- Hosted runtime checks, production backup/Time Travel restoration, and latest-head CI remain separate release gates. Authentication and membership eligibility enforcement remain later application-layer work.

**Acceptance:** D1/Drizzle/domain-layer architecture recorded in ADR-016, a reviewed schema and migrations, a typed adapter with failure handling, passing isolated local D1 integration tests, reviewed production migration/recovery instructions, and explicit authorization before any production connectivity, provisioning, or migration. Provisioning, paid resources, and live changes require separate approval.

**Authentication remains the approved hybrid design (ADR-003):** HttpOnly web sessions with CSRF protection and short-lived Tauri bearer tokens with rotating refresh tokens in native secure storage. Authentication/authorization interfaces, deny-by-default enforcement and session-bound CSRF move to the Phase 6 authentication workstream (and related later desktop integration), not into database setup. Issue #4 remains open. No cookie authentication or protected domain endpoints may ship before those controls exist.

## Phase 2.8: Detailed health and dependency readiness (revised scope, 2026-11-25)

**Issue #6 status (2026-11-28):** The public detailed endpoint, strict schema, bounded concurrent D1/KV reads, Queue unknown-state semantics and health rate limiting are implemented. The owner authorized provisioning the dedicated KV namespace; the health marker was written and read back via Cloudflare management API. Wrangler binds DB, KV and OTLP_QUEUE with generated types; local D1/KV access remains isolated. The existing OTLP queue and DLQ are reused. The bundled Worker passed local workerd checks for D1/KV, missing markers, missing/invalid bindings, liveness isolation, CORS, sanitized responses, and local rate limiting. Node tests cover rejected/hanging probes and no state changes. Hosted Worker behavior and queue consumer health remain unverified; no deployment or remote SQL was performed. Timing out the HTTP probe does not guarantee cancellation of in-flight D1/KV operations.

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

**Caching moved to Phase 2.11:** ADR-009 governs the cache foundation, including headers, request memoization and distributed-cache conventions. Do not treat those features as implemented until verified.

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

Initial receiver boundary: the three POST paths are registered with a dedicated machine-only bearer token, existing rate limiting, no cookie/browser-origin requests, and an uncompressed 60 KiB streaming cap. The receiver fails closed with 503 until the opt-in signal flags, credentials and Queue binding are configured. Restricted binary validation, a Queue producer, a revalidating consumer and bounded Grafana OTLP delivery with retry/partial-success handling are implemented; see [OTLP validation profile](../api/v1/otlp.md). The Node request harness exercises the boundary; middleware-level errors may still use the normal API error format. Both Queue resources have been provisioned with 24-hour retention, and the local Wrangler bindings and generated types are updated. No hosted Worker or native Grafana destination has been activated. Local Worker Queue integration and live development delivery through the actual local consumer to Mimir, Loki and Tempo passed on November 28, 2026. The restricted producer, local rate-limit check, Loki HTTP 204 handling and sanitized upstream diagnostics are verified; the mock Queue smoke runs in CI. Hosted behavior, broader SDK interoperability and separate production credentials/activation remain release gates. This is not an authorized production export. Review ADR-006 and the security decisions before implementation. The previous Phase 2.9 quality gates move to 2.10; the final release review moves to 2.12, following the caching foundation in 2.11. Existing tests remain required throughout.

## Phase 2.6 verification (2026-11-28)

- The root system router exposes only ping and version, using strict shared input/output DTOs and request-scoped context. No domain routes or authentication are introduced.
- The React client selects the same-origin API for web and Tauri development, the fixed HTTPS API for packaged clients, omits ambient credentials and splits batches at the shared ten-procedure limit. Tests verify 23 simultaneous calls split into 10/10/3.
- The manual React connection diagnostic uses the actual TanStack/tRPC transport, with loading, version handshake, sanitized error and retry states. No request is issued until the button is clicked.
- The built Worker and static assets were exercised in local workerd. SPA navigation returns the frontend; API navigation to unknown routes returns JSON 404. Both desktop origin strings, preflights, typed results and sanitized error/request IDs passed.
- Actual Chromium UI checks passed for same-origin web and simulated packaged Tauri origin/CSP, with the hosted URL intercepted into local workerd and no external network. The test is wired into CI. This is not native WebView or hosted verification.
- Node tests retain deadline, cancellation, batch and context isolation coverage. Linux cargo check --locked --offline passed with the installed WebKitGTK 2.54.0 / GTK 3.24.52 development libraries and local Rust 1.98.1 (the project pins 1.90). This is a compile/type check only, not a package build or launch. Native package/runtime, hosted deployment and latest CI remain separate release gates; see [tRPC API](../api/v1/trpc.md).

## Phase 2.10 quality gates (2026-11-28)

- The V8 coverage gate includes all Worker/shared TypeScript and frontend observability/tRPC transport modules. The initial ADR-010 thresholds (80% statements/functions/lines and 75% branches) are enforced by the PR workflow and release source checks. The latest local result: 270 tests in 30 files, 92.00% statements, 88.23% functions, 95.34% lines and 89.85% branches.
- Added typed error-catalog regression coverage and three Rust/Tauri configuration contract tests for application identity/assets, production CSP and least-privilege capabilities. The Linux tests passed using locked Cargo dependencies. Native installation and packaged WebView runtime are not covered by these tests.
- Automated local Worker smoke tests, real Chromium browser transport and Faro consent checks, coverage, native test compilation and existing security checks are wired into CI. No PR job packages installers or deploys infrastructure.
- The pinned TruffleHog 3.100.1 verified-secret history scan passed locally; no verified findings. The npm high/critical audit gate passed. Updated TypeScript ESLint to 8.74.0; two moderate tooling advisories remain (Drizzle Kit's legacy esbuild loader and shadcn's ts-morph/minimatch chain). No unsafe major overrides.
- See [quality gate runbook](../operations/quality-gates.md) for commands, exact scope and remaining limitations. Latest-head CI, pinned toolchain confirmation, actual hosted Worker/disconnect behavior, and native packages remain separate release gates.

## Phase 2.11: Multi-layer caching foundation

Implemented under [ADR-009](../decisions/ADR-009-caching.md) and locally verified November 28, 2026.

- Request-owned typed memoization supports up to 32 entries, deduplicates concurrent loads in one request, evicts rejected promises, and permits explicit invalidation without letting a stale rejection evict a replacement. The tRPC system version procedure uses it.
- The optional named Cloudflare Cache API stores only the validated public version DTO and its expiry. Keys contain the fixed service origin, schema revision, environment and application version; TTL is 300 seconds, read bound 1 KiB and operation wait budget 100 ms. No user-derived keys, request headers or identifiers are stored. All API responses remain no-store; ordinary middleware runs on every request.
- The cache is disabled by default. Local p95 for 20 interleaved warm-hit requests was 6.88 ms versus 4.51 ms for 20 bypass requests. Version data is already bundled, so enabling this illustrative shared cache is not currently a performance recommendation.
- Vite generates exact immutable header rules for content-fingerprinted assets (one year). HTML, unversioned assets and missing-asset/SPA fallback paths retain revalidation. The Cloudflare 100-rule limit is respected.
- Eight new cache tests cover memo capacity, concurrency, isolation, invalidation, rejection, expiry, schema/size validation, bypass, backend failure, stalled responses and cancellation. The bundled Worker smoke verifies real named cache storage, hits, local deletion, fresh request IDs/CORS, rate limits, no-store health, internal key path 404 and immutable asset headers. The smoke runs in CI.
- Bounded structured native cache events and a candidate Loki recording-rule template support hit/miss/bypass/error monitoring. Hosted native export and recording-rule installation remain separately authorized release gates.
- KV remains dedicated to the existing health marker; no new namespace, generic mutable-data adapter, distributed lock, cache health dependency or domain mutation was introduced without a concrete workload. Request-local and local Cache API invalidation are implemented. Future mutable data requires an authoritative revision/invalidation design; Cache API deletion is data-center-local and concurrent writes can repopulate it. Full account-scoped client caching remains Phase 3.

### Acceptance

- [x] Explicit cache policy, bounded keys/TTL and failure handling.
- [x] Request-local memoization and public/static cache behavior verified locally.
- [x] Typed shared Cache API contract and local invalidation tested for the approved immutable data.
- [x] Cache diagnostics, runtime security regressions, coverage and documentation verified locally.
- [x] No deployment, remote cache purge, paid provisioning or production activation.

See [cache operations](../operations/caching.md) for commands, cost and consistency boundaries, diagnostics and rollback. Hosted cache/asset behavior remains unverified.

## Phase 2.12: Documentation and final release review

Local review completed November 28, 2026. The feature branch was synchronized with master after a clean trial merge, and nine inherited legal Markdown documents were formatted without changing their substantive text. The dependency inventory was refreshed from the actual lockfiles; license clearance is not implied. See [Phase 2 release review](../operations/phase-2-release-review.md) for evidence, the merge gate and separate hosted/public release requirements.

## Phase 2 acceptance

- [x] Versioned API, strict shared DTOs, typed errors and system tRPC verified in Node and local bundled Worker; no authenticated domain procedures.
- [x] Local Worker asset routing, CORS, origin checks, actual body limits, weighted rate limiting, cache isolation and health behavior verified.
- [x] Local D1 migration and repository behavior, Queue retry/DLQ and live development Grafana delivery verified.
- [x] Automated coverage, browser transport/consent and Linux native contract tests implemented and locally verified.
- [x] Repository docs, ADRs, release controls and known gaps reconciled.
- [ ] Latest combined-revision GitHub Actions and pinned-toolchain checks pass. Billing remains a blocker; do not bypass required checks.
- [x] Owner-authorized squash merge completed; latest GitHub Actions still blocked by billing.
- [ ] Separately authorized hosted and packaged runtime verification, production credentials/activation, and legal/public distribution gates.

Phase 2 establishes infrastructure and a public system-only API. It does not implement authentication, gameplay, payments, agreement acceptance, privacy-rights workflows or production distribution. The owner subsequently authorized the PR #2 squash merge; no deployment is authorized by this review. See [Phase 3 UI roadmap](phase-03.md).

## References

- [Cloudflare environment variables](https://developers.cloudflare.com/workers/configuration/environment-variables/)
- [Cloudflare Node compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/)
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Zod schemas](https://zod.dev/api)
- [ESLint import restrictions](https://eslint.org/docs/latest/rules/no-restricted-imports)
