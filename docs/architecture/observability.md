# Observability

Phase 2.4 implements structured, provider-independent request telemetry. The original foundation did not activate external exports; the subsequent Phase 2.9 work provisioned Queue resources and verified synthetic development OTLP ingestion. Production deployment remains pending. See [Grafana setup](../operations/grafana-cloud.md).

## Signal flow

- API: request-local logger -> Cloudflare Workers Logs -> native OTLP log destination -> Grafana Cloud Loki.
- API tracing: optional Cloudflare active-span adapter -> native OTLP trace destination -> Grafana Cloud Tempo. Disabled in base configuration until a privacy review and destination setup.
- Request metrics: one http.request.measurement event per completed API request; includes status, duration in milliseconds and seconds, outcome and bounded dimensions. This is a log measurement, not a native OTLP metric. Use the reviewed Loki recording-rule template or Tempo span metrics -> Grafana Cloud Metrics (Prometheus-compatible, Mimir) after activation. Platform-native Worker infrastructure metrics remain in Cloudflare; configure a separate exporter if required.
- Frontend: Grafana Faro Web SDK -> Grafana Cloud Frontend Observability (Faro SDK initializes after explicit per-page opt-in; beforeSend and a restricted abortable transport allow only numeric Web Vitals). Browser tracing is disabled; never copy a browser trace header into a trusted server identity.

## Application data policy

Only code-defined event names and reviewed attributes are emitted. Known static routes are allowed; unmatched paths and tRPC paths are grouped, never copied. Unknown methods become _OTHER. No free-form messages, raw URLs, queries, headers, credentials, cookies, bodies, user IDs, IPs, exception messages, stacks or causes. IDs are for log lookup, never metric/index labels. Error codes come from the catalog. Diagnostics use LOG_LEVEL; measurements are emitted independently of the threshold so reducing diagnostics does not intentionally reduce measurement counts. Sink failures are non-fatal. Application measurements are not billing or audit records; platform sampling, cancellation, runtime termination and ingestion failures can drop records. Duration ends when the handler completes, not when a streaming response is consumed. Cloudflare clocks advance at I/O boundaries, so duration is not CPU time.

Events: http.request.started (DEBUG), http.request.completed (DEBUG), http.request.failed (WARN for 4xx/cancel, ERROR for server/deadline), http.request.measurement (INFO channel, independent of diagnostic threshold). The native span adapter sets bounded method/route/status attributes and marks 5xx as errors; it does not record raw exceptions or manufacture trace IDs. The native trace identity can be present even without a stored sampled span. No audit store or custom tRPC instrumentation yet. Configured future Grafana export signals explicitly retain a Cloudflare copy. The Faro policy reconstructs only Web Vitals measurements from a numeric allowlist and discards all incoming metadata except trusted build-defined app metadata. The final transport adds SDK identity/version and the required random per-consent-page header; no incoming session ID, persistent identifier or account identity is retained. The page-scoped SDK initializes only after opt-in; withdrawal closes the transport and pauses the SDK for the remainder of the page load.

Cloudflare-generated logs and spans can contain additional metadata outside our logger; invocation logs are disabled, but platform-managed context may still include raw URL fields. Never place secrets in URLs. Before enabling external destinations or traces, inspect representative staging payloads and configure appropriate platform/collector redaction. Do not confuse app-level allowlisting with end-to-end telemetry privacy.

## Conventions

Service name endless-codex, release version from package.json, deployment.environment.name, http.request.method, http.route only for recognized static routes, http.response.status_code, error.type for 5xx, traceId/spanId when returned by native runtime. Metrics query grouping: service, environment, route group, method, status/outcome. No correlation IDs, arbitrary paths, exception text or user IDs in labels. Future procedure instrumentation should use reviewed router names and preserve native tRPC envelopes.

See [ADR-006](../decisions/ADR-006-observability.md) and [OpenTelemetry HTTP conventions](https://opentelemetry.io/docs/specs/semconv/http/).

Operator credential ownership and an optional external Alloy/Cloudflare exporter template are documented in the [activation runbook](../operations/grafana-cloud.md). The Worker never handles Grafana credentials for native export. The Faro build adapter validates public Vite configuration independently of the SDK; the consent UI and restricted runtime transport additionally enforce affirmative permission. No desktop collection or persisted consent is implemented.
