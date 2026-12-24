# ADR-006: Structured observability

> **Retired:** The owner removed application observability and monitoring from the project on December 24, 2026. This file is historical only. Do not enable its integrations or restore old resources. Deployment readiness checks and security/business audit records remain.

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use Cloudflare-native logs, metrics and trace support initially; provider-independent OpenTelemetry-compatible conventions allow Grafana/OTLP. User-approved extension (Phase 2.4): Grafana Cloud is the external observability destination; Loki for logs, Tempo for traces, Prometheus-compatible metrics in Grafana Cloud Metrics, and Faro for browser real-user monitoring. Default INFO production and DEBUG development. Structured HTTP/procedure logs with correlation IDs, timing and redaction. Separate durable audit records, never sampled.

### Phase 4.10 operational monitoring (approved November 30, 2026)

Extend the existing Grafana Cloud observability architecture to authentication, billing and entitlements, AI usage and cost, database performance, background jobs, and application health. Preserve separate development and production telemetry, the consent-gated frontend policy, and the existing Cloudflare/Grafana delivery boundaries. This direction does not activate new exporters or collectors.

- Use structured, allowlisted events, redaction before export, and bounded metric dimensions. Correlate requests and related operations using opaque, non-personal correlation identifiers in approved log/trace fields only; never use unique identifiers as metric or index labels. Do not export credentials, tokens, personal data, raw payment identifiers, private campaign content, AI prompts/responses or unrestricted exception details. Preserve the restricted telemetry contract until any extension is reviewed.
- Add operational signals for authentication failures and lockouts, payment failures and reconciliation, credit-grant/debit anomalies, AI request latency/usage/cost, database latency/errors, cache performance, queue backlog/age/retries/dead letters and application/dependency health. Distinguish missing telemetry from zero activity. Financial ledgers and durable security audit records remain authoritative and separate from sampled or lossy telemetry.
- Alert on failed payments, job backlogs, credit anomalies and spikes in authentication failures. Start with conservative, workload-appropriate thresholds, aggregation windows and noise controls. Exact numerical thresholds, notification routing, escalation, retention, sampling and cost budgets remain implementation decisions. Alert payloads must obey the same privacy rules as telemetry.
- Keep optional exports and independently releasable monitoring capabilities gated, without disabling mandatory security/audit records or treating telemetry as permission enforcement. Monitoring access and configuration changes are governed by ADR-004. No client credentials or new persistent tracking identifiers are introduced.

Before production activation, validate actual payload privacy (including platform-generated metadata), environment separation, alert behavior with synthetic events, signal delivery, duplicate counting, failure isolation, dashboards and cost. Existing development verification does not demonstrate production readiness. No live configuration, provisioning or deployment is authorized by this decision.

### Phase 4.18 infrastructure cost monitoring

The owner approved per-service budgets, spending alerts and Grafana cost dashboards, with Discord as the sole delivery channel for infrastructure spending alerts. Budgets are advisory, not automatic monetary shutoffs, except where a hard cap is legally required. Preserve existing operational limits, AI credit enforcement, per-request authorization, security and abuse protections. This decision does not change player account/billing emails, mandatory notices or unrelated operational alert routes.

- Track infrastructure usage and attributable cost by bounded service and environment dimensions. Distinguish provider-billed amounts, estimates, forecasts, missing data, credits and shared/unallocated charges; reconcile with authoritative provider billing records without double counting. Grafana telemetry is not the financial ledger.
- Display budget consumption, actual and estimated costs, trends and data freshness. Evaluate threshold and anomaly alerts, grouping, deduplication, recovery notifications and delivery failure monitoring. Exact budget amounts, billing windows, thresholds, cost sources, dashboard layouts and refresh intervals remain open.
- Deliver sanitized infrastructure spending alerts to a restricted Discord operations channel only. Keep webhook credentials server-side, verify destination permissions and test routing with synthetic cost data before activation. Do not send private player information, raw invoices, secrets or unrestricted diagnostics. Preserve environment separation and the existing observability privacy policy.

No live Grafana configuration, billing API access, spending or notification delivery is authorized by this documentation decision.

## Consequences

Never log credentials, full bodies or secrets. Minimize raw IP retention; use low-cardinality metrics. Retention and production sampling remain subject to review. Native platform metadata may contain URLs independently of application redaction; external export and tracing activation require staging privacy verification.

## Implementation scope

2.1: log configuration. 2.4: diagnostic logger. 2.4: native log emission, measurement events, optional native span adapter, dual persistence, Grafana activation configuration, Loki recording-rule template and Faro consent/measurement policy. Faro SDK and per-page runtime consent integration are implemented and locally verified using intercepted browser requests; development live browser ingestion is verified after owner approval of a random, memory-only per-page session header and SDK metadata. Phase 2.9 verified the restricted Queue pipeline to all three Grafana stores. Phase 2.4 adds an optional non-production producer of the already-approved measurement event and duration gauge, validated by that same pipeline. No fabricated spans or client trace propagation; default off and production hard-disabled. It is an alternative to native export for these measurements, not a second counting path. Hosted activation, native trace export and durable audit persistence remain pending. See the activation runbook for the restricted Web Vitals profile and deployment gates. tRPC procedure telemetry follows in 2.6.
