# ADR-006: Structured observability

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use Cloudflare-native logs, metrics and trace support initially; provider-independent OpenTelemetry-compatible conventions allow later Grafana/OTLP. Default INFO production and DEBUG development. Structured HTTP/procedure logs with correlation IDs, timing and redaction. Separate durable audit records, never sampled.

## Consequences

Never log credentials, full bodies or secrets. Minimize raw IP retention; use low-cardinality metrics. Retention, sampling rates and external exporters remain undecided.

## Implementation scope

2.1: log configuration. 2.4: diagnostic logger. Durable audit persistence, exporters and alerts later.
