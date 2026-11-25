# Grafana Cloud activation runbook

No live configuration or deployment is authorized by this PR. Use a non-production stack/environment first and verify data exposure, cost and retention before approval.

## Configuration ownership

| Location                                         | Purpose                                                               |
| ------------------------------------------------ | --------------------------------------------------------------------- |
| .env.example                                     | Public Faro enabled flag, collector URL and optional environment      |
| .dev.vars.example                                | Local Worker APP_ENV and LOG_LEVEL; no Grafana credentials            |
| config/observability/grafana.env.example         | Optional external operator/collector configuration; ignored real copy |
| Cloudflare Observability > Destinations          | Native OTLP endpoint and secret Authorization header                  |
| config/observability/grafana-worker.example.json | Dual persistence/export configuration, activated after staging review |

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

## 3. Faro (SDK dependencies installed; runtime integration pending)

Create a Grafana Frontend Observability application and obtain its public collector URL. Do not use the server OTLP authorization token. `@grafana/faro-web-sdk` and `@grafana/faro-web-tracing` are already declared in `package.json` with their resolved dependencies in `pnpm-lock.yaml`. This is dependency installation, **not** active telemetry. When instrumentation is authorized, integrate before React initialization (once, not inside a StrictMode component), only in a browser with explicit telemetry permission. Start disabled. Review and restrict instrumentations, sanitize URLs, disable console capture, omit user data, redact error messages/stacks, and drop any events that cannot be sanitized before transmission. Prefer an allowlist of performance measurements. Verify the SDK's version-specific privacy hooks and session settings; do not ship a raw SDK default configuration.

The checked-in `src/lib/observability/faro-policy.ts` rejects non-Grafana HTTPS collectors, requires explicit consent and web platform, and reconstructs only bounded Web Vitals measurements and trusted app metadata. It deliberately discards logs, exceptions, spans, events, user/session identifiers, URLs and attribution. This is a conservative first profile, not full RUM. It is unit-testable but is not an installed Faro SDK or connected telemetry source.

The SDK dependencies are already installed in the lockfile. Do not reinstall merely to enable Faro, and do not activate tracing just because the tracing package is present. Review the installed SDK API and consent hooks before adding any initialization. Commit any future dependency and lockfile changes together. The following is an integration example to adapt to the installed SDK types and the future consent service; do not copy an always-true consent callback:

```ts
import { initializeFaro, WebVitalsInstrumentation } from "@grafana/faro-web-sdk";
import { resolveFaroPolicy, sanitizeFaroMeasurement } from "@/lib/observability/faro-policy";

// Call once on explicit opt-in, not inside a StrictMode effect.
// options must be built from trusted build config and real consent/platform state.
const policy = resolveFaroPolicy(options);
if (policy) {
  initializeFaro({
    url: policy.url,
    app: policy.app,
    instrumentations: [new WebVitalsInstrumentation()],
    beforeSend: (item) => {
      const safe = sanitizeFaroMeasurement(item, policy, hasTelemetryConsent());
      return safe ? { type: item.type, payload: safe.payload, meta: safe.meta } : null;
    },
  });
}
```

Wire revocation to SDK transport pause, clear any buffered data using the reviewed SDK API, and verify no sends after revocation; an already transmitted record cannot be recalled by this hook. Inspect actual network payloads, request metadata and Grafana-side processing, as browser requests still reveal transport IP/user-agent to the receiver. Never send a server secret. SDK-generated browser/session metadata is intentionally stripped by the policy, so built-in session or page dashboards may be incomplete. Review collector requirements in staging rather than weakening the policy silently.

The SDK-independent resolveFaroBuildPolicy adapter accepts these fields and Vite MODE, and fails closed on invalid environments or absent consent. Public configuration names are documented in .env.example: VITE_FARO_URL, VITE_FARO_ENABLED (default false), and optional VITE_FARO_ENVIRONMENT; these do not activate anything today. Restrict the collector origin via CSP only after it is known. Validate Tauri webview support separately; no packaged desktop telemetry by default. Configure trace propagation only to intended API origins; extend CORS with approved W3C headers in 2.5 if needed. Cloudflare native propagation has limitations, so prove browser-to-Worker trace continuity in staging instead of claiming it works automatically. Do not load an unpinned remote CDN script as a workaround.

## Verification checklist

- Run pnpm cf:typegen, pnpm typecheck, pnpm lint, pnpm format:check, pnpm test:foundation and pnpm check (dry run only).
- Inspect Local Explorer and local console for one measurement per response, correct error/cancel status and no secrets in app records.
- Review native metadata, destination credentials, scope, sampling and retention before enabling external export.
- Verify all three Grafana data sources, query labels and dashboards using approved staging traffic.
- Confirm Faro consent, payload sanitization, CSP, and trace propagation before enabling client collection.

## Official references

- https://developers.cloudflare.com/workers/observability/opentelemetry-export/
- https://developers.cloudflare.com/observability/export/opentelemetry/grafana-cloud/
- https://developers.cloudflare.com/workers/observability/traces/custom-spans/
- https://developers.cloudflare.com/workers/observability/traces/spans-and-attributes/
- https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-infrastructure/integrations/integration-reference/integration-cloudflare-workers/
- https://grafana.com/docs/tempo/latest/metrics-from-traces/span-metrics/
- https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/frontend-observability/settings-and-policies/
- https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-applications/frontend-observability/instrument/
