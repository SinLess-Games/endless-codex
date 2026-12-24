# Grafana Cloud activation runbook

> **Retired:** The owner removed application observability and monitoring from the project on December 24, 2026. This file is historical only. Do not enable its integrations or restore old resources. Deployment readiness checks and security/business audit records remain.

No live configuration or deployment is authorized by this PR. Use a non-production stack/environment first and verify data exposure, cost and retention before approval.

## Configuration ownership

| Location                                         | Purpose                                                                           |
| ------------------------------------------------ | --------------------------------------------------------------------------------- |
| .env.example                                     | Public Faro enabled flag, collector URL and optional environment                  |
| .dev.vars.example                                | Local Worker settings and optional disabled Phase 2.9 queued-export configuration |
| config/observability/grafana.env.example         | Optional external operator/collector configuration; ignored real copy             |
| Cloudflare Observability > Destinations          | Native OTLP endpoint and secret Authorization header                              |
| config/observability/grafana-worker.example.json | Dual persistence/export configuration, activated after staging review             |

The standard OTLP base endpoint and headers are supplied by Grafana Cloud. Do not add server tokens to Worker bindings for native exports, and do not source operator credentials into Vite. The operator template documents optional direct Loki/Tempo API credentials for separate tooling only; those fields are not read by the application.

## 1. Loki and Tempo

In Grafana Cloud, open Connections > OpenTelemetry (OTLP) and obtain the stack-specific OTLP base URL and authorization header. Create a least-privilege write token for logs/traces; use the exact header supplied by your stack. In Cloudflare Observability > Destinations create separate destinations named grafana-logs and grafana-traces. Append /v1/logs and /v1/traces to the Grafana OTLP base URL. Store the authorization header only in the destination configuration, never in Git, VITE_*, or browser code. No Worker-level token is needed.

Review [the example observability block](../../config/observability/grafana-worker.example.json). Merge only its observability block into wrangler.json once both destinations exist and staging privacy checks are approved. The example uses full log sampling and 5% trace sampling as proposed starting points, not approved production settings. Base configuration keeps traces disabled and omits destination names. Do not deploy with nonexistent destination names. Native metadata may contain full URLs; inspect and redact or use a controlled collector if necessary. Both signals explicitly set persist: true, so Cloudflare retains its copy even after export is enabled. Review retention and duplicate ingestion/storage cost before launch.

Install the Grafana Cloudflare Workers integration dashboard. After an explicitly authorized staging deployment, generate benign test traffic; check Loki for structured request events and Tempo for native spans. Find the actual ingested label/attribute mapping before saving dashboard queries. Never add IDs or raw URLs as indexed labels.

## 2. Prometheus-compatible metrics

Cloudflare's Worker OTLP exporter only supports logs and traces, not infrastructure/custom metrics. Grafana Cloud Metrics is Prometheus-compatible (managed Mimir). Do not create in-memory counters or a scrape endpoint on a stateless Worker.

Enable Grafana Application Observability or Tempo span metrics generation to create request-rate/error/duration metrics from native traces. Only one span-metrics generation path should be enabled to avoid double counting. Sampled traces are not exact request counts. For coverage of application request measurements, use Loki LogQL metric queries on the http.request.measurement event; use recording rules/remote write as supported by your stack when persistent Prometheus series are required. Confirm labels and JSON body shape on ingested logs first. For exact platform request totals and CPU usage, use Cloudflare's built-in metrics or an independently configured Cloudflare analytics exporter; this PR does not provision one.

Example LogQL (adapt service selector and JSON parsing to the actual OTLP mapping):

```logql
sum(rate({service_name="endless-codex"} | json | event="http.request.measurement" [5m]))
```

```logql
sum(rate({service_name="endless-codex"} | json | event="http.request.measurement" | outcome="server_error" [5m]))
```

```logql
quantile_over_time(0.95, {service_name="endless-codex"} | json | event="http.request.measurement" | unwrap durationMs | __error__="" [5m])
```

Use separate cancelled/deadline outcome queries. Logs are subject to loss/sampling and must not drive billing.

### Recording-rule template

Review [Loki recording rules](../../config/observability/loki-recording-rules.example.yaml). These are candidate low-cardinality rules for observed request rate, server error rate (including deadlines), cancellations and p95 duration in milliseconds. Validate the stream selector, JSON body shape and queries in Explore before installing them via the Loki ruler with remote write to Grafana Cloud Metrics. The template extracts only the needed fields and groups recorded series by ec_env (the parsed environment), avoiding per-request IDs and other high-cardinality labels. Verify environment mapping and isolation before recording in a shared stack. Do not install a second rule set with the same series labels.

Once recorded, query the series using PromQL, e.g. `endless_codex:http_requests_per_second:rate5m{ec_env="production"}` or `endless_codex:http_request_duration_ms:p95_5m{ec_env="production"}`. Missing series indicate missing observations, not zero requests. Do not combine these counts with Tempo-derived counts. Cloudflare metrics remain the platform source of truth.

### Direct Remote Write transport (Phase 2.4)

The Worker-only module `src/worker/lib/observability/prometheus-remote-write.ts` accepts pre-aggregated, timestamp-ordered series and sends bounded Prometheus Remote Write 1.0 protobuf/Snappy batches via HTTPS Basic authentication. It has no runtime wiring, global counters, scrape endpoint, or live credentials. The transport reports retryable failures (network, timeout, HTTP 429 and 5xx) or rejected responses without logging secrets. It uses literal-only raw Snappy blocks, not an optimized compressor.

Reserve PROMETHEUS_REMOTE_WRITE_URL, PROMETHEUS_USERNAME and PROMETHEUS_PASSWORD for the future producer; copy the ingestion URL and instance ID from Grafana Cloud and create a narrowly scoped metrics:write access policy token. Use ignored local .dev.vars and Cloudflare secrets for the enabled producer. Never use VITE_* or commit credentials. Native logs/traces still use Cloudflare Destinations and need no Worker token.

Before wiring the transport, choose a durable aggregation and delivery strategy with a single ordered writer per series, bounded retry/backoff and queue retention, exporter health metrics, privacy-reviewed metric names/values, and cost controls. Do not transmit per-request counter increments as cumulative Prometheus samples or buffer state in Worker globals. The existing Loki rules remain the request measurement path until direct metrics are verified; do not duplicate the same series across pipelines. The module tests use mock transport only. No binding, cron, queue, deployment, or live ingestion is enabled by this change.

References: [Remote Write specification](https://prometheus.io/docs/specs/prw/remote_write_spec/) and [Grafana Cloud metrics integration](https://grafana.com/docs/grafana-cloud/send-data/metrics/metrics-prometheus/prometheus-config-examples/integration-guide/).

### Optional platform metrics via external Alloy

For Cloudflare account/zone/Worker analytics beyond observed application events, the official Grafana Cloudflare integration documents a separate Cloudflare Prometheus exporter and an Alloy scrape/remote-write pipeline. Its current prerequisites include a Cloudflare Business or Enterprise subscription for the Account Analytics: Read permission. Confirm eligibility and scope before creating a token. See the [integration guide](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-infrastructure/integrations/integration-reference/integration-cloudflare/).

Review [the Alloy template](../../config/observability/cloudflare-metrics.example.alloy). Run Alloy outside the Worker, on an operator-managed host or cluster. Supply the four required exporter address/remote-write variables via that host's secret manager; provision the exporter separately and use its supported authentication configuration. Keep its scrape endpoint private. Do not run both a duplicate exporter/rule pipeline and the same dashboards without checking series ownership. The template has not been run or deployed.

## 3. Faro (consent-gated browser SDK)

The Endless Codex Development and Production Frontend Observability applications exist in the SinLess Industries stack. Keep separate public collector URLs in ignored development and production Vite configuration. Never use a server OTLP token as a Faro application key. The development app allows localhost and 127.0.0.1 on port 5173; production allows the Endless Codex HTTPS origin. The operator must configure the deployment build independently of local files.

The React application now presents an accessible, optional performance analytics control when a valid public build configuration enables it. Consent is affirmative, off on every page load, and not persisted. No SDK instance is started until the user opts in. The consent controller is page-scoped, not created inside a StrictMode effect. Packaged Tauri is excluded. The user can withdraw at any time; optional monitoring is not required for the application.

Faro 2.15 initializes only WebVitalsInstrumentation with default metadata and session tracking disabled. Logs, exceptions, browser traces, navigation instrumentation, incoming page/user/session IDs, URLs, console capture and attribution are not exported. The beforeSend hook and the final custom transport both reconstruct the same bounded numeric allowlist (CLS, FCP, INP, LCP, TTFB and trusted app identity). The final transport adds the installed Faro SDK name/version and an owner-approved random UUID in the required X-Faro-Session-Id header only. It is generated after opt-in, kept only in memory, never linked to an account, and discarded on withdrawal or reload. It permits within-page correlation, not persistent tracking. No automatic retries, persistent storage, batching, unload beacons or cookies are used for delivery. The transport omits referrers, forbids redirects, allows at most ten requests per opted-in page and two in flight, and aborts pending requests on withdrawal or after five seconds. Already transmitted records cannot be recalled. Browser requests still disclose network metadata such as IP and user agent to Grafana.

The SDK's Web Vitals observers do not expose teardown. Withdrawal permanently pauses that page's SDK instance and closes its transport; the user must reload to opt in again. This prevents reuse of the withdrawn interval. Browser performance APIs may include timings from page load before opt-in; these are only transmitted after affirmative consent. Do not silently broaden this initial conservative profile into full RUM. Session/page dashboards and trace correlation may be incomplete by design.

Public variables: `VITE_FARO_ENABLED` (default false), `VITE_FARO_URL`, and `VITE_FARO_ENVIRONMENT` (defaults to Vite MODE). Build-time enablement is only feature availability, not consent. Production stays disabled until the collector payload, CORS, privacy, retention, sampling/cost and any hosted CSP are reviewed. The initial cap is not a probabilistic sampling policy. Native Tauri CSP remains unchanged.

Local browser verification (no external delivery):

```sh
VITE_FARO_ENABLED=true \
  VITE_FARO_URL=https://faro-collector-example.grafana.net/collect/local-smoke \
  VITE_FARO_ENVIRONMENT=test pnpm build
node scripts/observability/verify-faro-browser.mjs
pnpm build
```

The script serves the built frontend on loopback, intercepts every non-loopback request, and verifies actual SDK measurement shape and consent withdrawal. An installed Playwright Chromium is required; `FARO_TEST_CHROMIUM` optionally selects an existing compatible binary. The last build restores normal environment settings after the synthetic build. Local browser verification passed November 28, 2026; development live ingestion is verified below; hosted CORS and production ingestion remain separate release checks.

### Live collector compatibility (November 28, 2026)

A synthetic opt-in browser session produced approved FCP and TTFB measurements, but the actual development collector rejected both with HTTP 400. Consent, withdrawal and the payload allowlist worked. Controlled synthetic requests isolated two collector requirements: the `X-Faro-Session-Id` header and `meta.sdk` with Faro name/version. A random synthetic session header and SDK metadata, without session metadata in the JSON body, returned HTTP 202; the Grafana Frontend Observability Web Vitals query confirmed the synthetic FCP of 124 ms.

The owner approved this narrowly scoped identifier on November 28, 2026. The corrected application passed the intercepted browser consent and identifier-rotation checks and the live development collector test. Both real SDK measurements returned HTTP 202; Loki confirmed FCP 104 ms and TTFB approximately 11.6 ms at 23:47:41 UTC. Grafana adds its own processing metadata (including a default page ID and browser classification); the browser payload remains restricted. Already accepted measurements cannot be recalled. Production stays disabled pending hosted configuration, privacy/cost review and deployment approval. Do not enable Faro's default session instrumentation as a workaround.

## Verification checklist

- Run pnpm cf:typegen, pnpm typecheck, pnpm lint, pnpm format:check, pnpm test:foundation and pnpm check (dry run only).
- Inspect Local Explorer and local console for one measurement per response, correct error/cancel status and no secrets in app records.
- Review native metadata, destination credentials, scope, sampling and retention before enabling external export.
- Verify all three Grafana data sources, query labels and dashboards using approved staging traffic.
- Confirm production Faro ingestion, payload privacy, hosted CORS/CSP and cost before production build enablement. Browser trace propagation is intentionally disabled.

## Official references

- https://developers.cloudflare.com/workers/observability/opentelemetry-export/
- https://developers.cloudflare.com/observability/export/opentelemetry/grafana-cloud/
- https://developers.cloudflare.com/workers/observability/traces/custom-spans/
- https://developers.cloudflare.com/workers/observability/traces/spans-and-attributes/
- https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-infrastructure/integrations/integration-reference/integration-cloudflare-workers/
- https://grafana.com/docs/tempo/latest/metrics-from-traces/span-metrics/
- https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/frontend-observability/settings-and-policies/
- https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/frontend-observability/instrument/

## Phase 2.9 queued OTLP receiver (separate from native export)

See [OTLP validation and delivery](../api/v1/otlp.md) for the restricted collector contract, producer, consumer, retry policy and example Queue configuration. Unlike native Cloudflare destinations, this optional pipeline uses Worker-side Grafana write credentials, stored as secrets. The Queue resources and local Wrangler binding are configured; live development metrics, logs and traces were independently retrieved from Mimir, Loki and Tempo on November 28, 2026 after local Worker/Queue delivery. See the OTLP API runbook for exact synthetic evidence and reproduction. The exporter remains disabled by default and hosted deployment is pending. Review least-privilege token scopes for each enabled signal, duplicate exports, queue operations and retention costs, data location and DLQ access before approving provisioning or activation. Do not send raw browser telemetry or application secrets to this endpoint. Never auto-replay DLQ messages without checking the current validation profile and duplicate risk.

See [production observability preparation](production-observability.md) for the separate credential preflight, first deployment, activation and rollback sequence.

## Phase 2.4 application request measurements (development verified)

The optional producer reuses the existing validated Phase 2.9 Queue. Set `OTLP_REQUEST_MEASUREMENTS_ENABLED=true` only for a deliberate local development or authorized staging run, together with the existing queue and relevant per-signal flags and credentials. The default is false; the code rejects production even if the flag is true. Keep native export of the same observations disabled when using this path. It emits at most one log and one duration gauge per completed API request; excludes OTLP collector routes, uses request-independent bounded admission deadlines and waitUntil, and never sends raw error text, input, request IDs or a synthetic span. Queue send has no per-call cancellation. Retry, retention, duplication and loss considerations are unchanged. Review sampling and volume before a production design change.

Live evidence: on November 29, 2026 at 01:26:12.332 UTC (November 28 local), a genuine local GET /api/v1/health/detailed produced a Loki measurement with service/environment/version, route, method, status 200, success outcome and native trace/span metadata. Mimir returned the same route's duration gauge (0.714 seconds). The Grafana gateway was reached by the actual local Queue consumer, not by a direct test upload. Native span export itself and browser correlation remain unverified. For this path, the log body is the event name and attributes are structured metadata, not JSON: use [the development queued recording-rule template](../../config/observability/loki-queued-development-rules.example.yaml). The exact recording-rule rate expression returned 1/300 observed requests per second for the five-minute window; the server-error and cancellation expressions executed but returned no series, not proof of zero errors. Keep the original native JSON rule template separate; never install both for the same events. No live recording rules were installed by this check.

### Local performance verification

```sh
pnpm build
node scripts/observability/verify-request-measurements-local.mjs
K6_BIN="$(command -v k6)" node scripts/observability/verify-request-measurements-local.mjs
```

The smoke test executes the built Worker with ephemeral queues and an outbound mock, not the operator's dev credentials. The optional k6 comparison uses an empty isolated configuration, no cloud output or inherited credentials, loopback only and no redirects or usage reporting. k6 2.2.0 on the NixOS development PC measured p95 of 3.4 ms disabled and 4.2 ms enabled in the first completed comparison (80 requests and 160 checks in each run; all passed). The final automated-budget comparison measured p95 of 3.61 ms disabled and 5.92 ms enabled (+2.31 ms), again with 80 requests and 160 checks per run, zero failures and all thresholds passing. This is a low-rate wall-time smoke baseline, not a throughput benchmark or Worker CPU measurement. The local regression budget is 25 ms added p95 and the existing 500 ms absolute p95 threshold, below 1% request failures and above 99% checks. Rebaseline on material hardware/runtime changes; do not compare these numbers to hosted network latency.

The browser smoke was repeated successfully using the Playwright-matched Chromium headless shell on NixOS with an isolated launcher supplying compatible native libraries. All browser network requests were intercepted. No new browser instrumentation, session tracking or trace propagation was enabled; the earlier real development FCP/TTFB ingestion evidence remains applicable.

### Profiling and cost review

- Cloudflare Workers: use [local CPU profiling](https://developers.cloudflare.com/workers/observability/dev-tools/cpu-usage/) and, once deployed and authorized, [native production CPU/allocation profiling](https://developers.cloudflare.com/workers/observability/profiling-in-production/). Node compatibility is not a full OS process and does not establish Pyroscope Node SDK support.
- React/WebView: use DevTools locally and the existing consent-gated Faro Web Vitals. Do not ship continuous profiling or server credentials to browsers.
- Tauri Rust: [Pyroscope Rust SDK](https://grafana.com/docs/pyroscope/latest/configure-client/language-sdks/rust/) or operator-owned Linux Alloy/eBPF may be appropriate for supported development hosts. The [supported platforms](https://grafana.com/docs/pyroscope/latest/configure-client/supported-platforms/) exclude Windows for the Rust SDK; review consent, symbol privacy, credentials and platform support before adding a feature-gated agent. No profiling code or secrets were embedded in the desktop application.
- Reassess Cloudflare Observability pricing before enabling destinations: [the current docs](https://developers.cloudflare.com/workers/observability/opentelemetry-export/) state persisted observability data contributes to ingestion/storage usage beginning December 1, 2026. Automatic Queue export adds up to two small messages per observed request and Grafana ingestion; review account allowances and sampling first. No paid capacity, live native destinations or production flags were changed.
