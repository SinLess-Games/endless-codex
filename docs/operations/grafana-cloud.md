# Grafana Cloud activation runbook

No live configuration or deployment is authorized by this PR. Use a non-production stack/environment first and verify data exposure, cost and retention before approval.

## 1. Loki and Tempo

In Grafana Cloud, open Connections > OpenTelemetry (OTLP) and obtain the stack-specific OTLP base URL and authorization header. Create a least-privilege write token for logs/traces; use the exact header supplied by your stack. In Cloudflare Observability > Destinations create separate destinations named grafana-logs and grafana-traces. Append /v1/logs and /v1/traces to the Grafana OTLP base URL. Store the authorization header only in the destination configuration, never in Git, VITE_*, or browser code. No Worker-level token is needed.

Review [the example observability block](../../config/observability/grafana-worker.example.json). Merge only its observability block into wrangler.json once both destinations exist and staging privacy checks are approved. The example uses full log sampling and 5% trace sampling as proposed starting points, not approved production settings. Base configuration keeps traces disabled and omits destination names. Do not deploy with nonexistent destination names. Native metadata may contain full URLs; inspect and redact or use a controlled collector if necessary. Set retention/persist policy explicitly before launch to manage duplicate storage costs.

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

## 3. Faro (pending SDK integration)

Create a Grafana Frontend Observability application and obtain its public collector URL. Do not use the server OTLP authorization token. Install @grafana/faro-web-sdk and @grafana/faro-web-tracing with pnpm, verifying SDK versions and committing the generated lockfile together. Integrate before React initialization (once, not inside a StrictMode component), only in a browser with explicit telemetry permission. Start disabled. Review and restrict instrumentations, sanitize URLs, disable console capture, omit user data, redact error messages/stacks, and drop any events that cannot be sanitized before transmission. Prefer an allowlist of performance measurements. Verify the SDK's version-specific privacy hooks and session settings; do not ship a raw SDK default configuration.

Public configuration names reserved for later implementation: VITE_FARO_URL and VITE_FARO_ENABLED (default false); these do not activate anything today. Restrict the collector origin via CSP only after it is known. Validate Tauri webview support separately; no packaged desktop telemetry by default. Configure trace propagation only to intended API origins; extend CORS with approved W3C headers in 2.5 if needed. Cloudflare native propagation has limitations, so prove browser-to-Worker trace continuity in staging instead of claiming it works automatically. Do not load an unpinned remote CDN script as a workaround.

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
