# ADR-006: Structured observability

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use Cloudflare-native logs, metrics and trace support initially; provider-independent OpenTelemetry-compatible conventions allow Grafana/OTLP. User-approved extension (Phase 2.4): Grafana Cloud is the external observability destination; Loki for logs, Tempo for traces, Prometheus-compatible metrics in Grafana Cloud Metrics, and Faro for browser real-user monitoring. Default INFO production and DEBUG development. Structured HTTP/procedure logs with correlation IDs, timing and redaction. Separate durable audit records, never sampled.

## Consequences

Never log credentials, full bodies or secrets. Minimize raw IP retention; use low-cardinality metrics. Retention and production sampling remain subject to review. Native platform metadata may contain URLs independently of application redaction; external export and tracing activation require staging privacy verification.

## Implementation scope

2.1: log configuration. 2.4: diagnostic logger. 2.4: native log emission, measurement events, optional native span adapter, dual persistence, Grafana activation configuration, Loki recording-rule template and Faro consent/measurement policy. Faro SDK and per-page runtime consent integration are implemented and locally verified using intercepted browser requests; development live browser ingestion is verified after owner approval of a random, memory-only per-page session header and SDK metadata. Phase 2.9 verified the restricted Queue pipeline to all three Grafana stores. Phase 2.4 adds an optional non-production producer of the already-approved measurement event and duration gauge, validated by that same pipeline. No fabricated spans or client trace propagation; default off and production hard-disabled. It is an alternative to native export for these measurements, not a second counting path. Hosted activation, native trace export and durable audit persistence remain pending. See the activation runbook for the restricted Web Vitals profile and deployment gates. tRPC procedure telemetry follows in 2.6.
