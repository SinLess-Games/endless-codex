# OTLP ingestion: initial validation profile

> **Retired:** The owner removed application observability and monitoring from the project on December 24, 2026. This file is historical only. Do not enable its integrations or restore old resources. Deployment readiness checks and security/business audit records remain.

**Phase 2.9, development only.** This is a deliberately restricted subset of OTLP/HTTP binary Protobuf, not a general-purpose OpenTelemetry Collector. The hosted exporter remains disabled; all three signals are verified end-to-end through the local Worker and Queue consumer into Grafana Cloud. The producer and consumer are implemented, Queue resources provisioned and Wrangler bindings generated; hosted delivery is not verified. No hosted native destination is activated.

## Transport

- POST `/api/v1/otlp/v1/metrics`, `/api/v1/otlp/v1/logs`, or `/api/v1/otlp/v1/traces`.
- Dedicated machine-only bearer credential. Do not distribute the credential in a browser or desktop binary.
- `application/x-protobuf`, no compression, at most 60 KiB per request.
- Whole-batch validation: unknown fields, malformed wire encodings, duplicate singular fields or attribute keys, invalid UTF-8, unsupported variants and unapproved content cause rejection. No partial queue acceptance.
- Successful admission requires the configured Queue send operation to complete. The empty protobuf success response does not guarantee Grafana delivery. Invalid payloads return 400; unavailable admission returns 503. Existing middleware can return normal API errors before the OTLP boundary.

## Initial permitted data

| Location              | Accepted profile                                                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Resource              | Exact application service name and version, plus an environment matching the receiving Worker.                                                               |
| Instrumentation scope | Exact application service name; optional current application version.                                                                                        |
| Attributes            | Known HTTP methods, static application API routes, integer HTTP status 100–599, fixed route groups and request outcomes.                                     |
| Metrics               | `endless_codex.http.requests` (delta monotonic sum, unit 1) and `endless_codex.http.request.duration` (nonnegative scalar gauge, seconds).                   |
| Logs                  | Four code-defined HTTP request events only, numeric severity and optional standard severity text; optional paired trace/span identifiers.                    |
| Spans                 | Allowlisted method/route or route-group names, nonzero trace and span IDs, optional parent ID, bounded times, kind and status codes without status messages. |

Metric names and units above are initial application-specific choices, not a claim that a producer emits them or that the gauge is a standard HTTP duration histogram. Do not double-export existing Cloudflare-derived measurements. All attribute values are validated against the shared schema; IDs are not accepted as metric labels.

Timestamps must be nonzero, no more than 24 hours old and no more than 5 minutes ahead of receiver time. Start times must not exceed end times. The parser bounds fields (4,096), repeated field occurrences (64 per field), records/data points (128 total), and strings (128 bytes). Counters are nonnegative safe integers at most 1 billion per point; scalar duration is finite and at most 86,400 seconds.

Unsupported examples include cumulative sums, histograms, exemplars, metric descriptions/metadata, arbitrary log bodies, nested attribute values, arbitrary resource/scope metadata, schema URLs, span events, links, trace state and raw error messages. These are rejected, not silently stripped. Ordinary SDK exports may therefore need a trusted upstream collector that projects to this profile; verify actual SDK/collector interoperability before activation. The allowlist is not protection against a malicious trusted collector encoding secrets into otherwise valid numbers or correlation IDs. Keep credentials restricted, and review the producer and retention before external export.

## Remaining rollout gates

- The Queue/DLQ resources, Wrangler bindings and local consumer are verified. The hosted consumer attachment, retention and concurrency still need verification after an authorized deployment.
- Review trusted producer mapping, real SDK/collector interoperability, cardinality and Worker CPU budgets before broader activation. The tested producer uses the restricted protobuf profile, not a general SDK.
- Production requires a separate write-scoped Grafana credential and explicit deployment/activation authorization. Development ingestion is not production evidence.

References: [OTLP specification](https://opentelemetry.io/docs/specs/otlp/), [protobuf definitions v1.5.0](https://github.com/open-telemetry/opentelemetry-proto/tree/v1.5.0/opentelemetry/proto), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Queues limits](https://developers.cloudflare.com/queues/platform/limits/).

## Queue delivery

The configured `OTLP_QUEUE` binding points to `endless-codex-otlp`. The same Worker handles the HTTP and Queue events. See [the example Wrangler fragment](../../../config/observability/otlp-queues.example.json); the same settings are now declared in the real Wrangler configuration, pending deployment. The JSON envelope contains version 1, signal, acceptance time and canonical base64 payload. A 60 KiB payload becomes 81,920 base64 bytes, leaving ample room under the current 128,000-byte Queue message cap. No credentials or destination are in the envelope.

The producer requires the global and per-signal flags, valid destination settings, a dedicated collector token and a queue binding. It awaits `send` before acknowledging. Queue send does not expose per-call cancellation; a disconnect or deadline after the side effect can cause an uncertain acknowledgment and duplicates. The consumer revalidates the entire envelope and payload against the current profile, timestamp window and Worker environment before delivery. Old, malformed or unsupported records are discarded with fixed diagnostics. In particular, drain the queue before incompatible service version/profile updates.

The consumer sends one message at a time to the operator-configured HTTPS Grafana Cloud gateway (restricted to the `otlp-gateway-*.grafana.net/otlp` form), appending the signal path. Redirects are not followed. Requests time out after five seconds; successful response bodies are bounded to 4 KiB. Retry only connection failures and HTTP 429, 502, 503 and 504. Backoff starts at 15 seconds and doubles, honoring Retry-After within a one-hour ceiling. The proposed native consumer config uses four retries and a dead-letter queue; exhaustion is managed by Cloudflare, not an in-memory counter. Standard OTLP success uses HTTP 200 and a protobuf response; the Grafana Cloud Loki gateway also returned HTTP 204 for logs independently verified in Loki. This gateway-specific empty-response success is accepted only for logs. Non-success diagnostics contain only the fixed outcome, validated signal and upstream HTTP status when known. Permanent failures, partial success and ambiguous successful responses are acknowledged and diagnosed without resending; no automatic replay from the DLQ. Invalid/expired payloads are dropped, not copied to the DLQ.

Queue delivery is at least once; duplicates and out-of-order metrics are possible. This is not a billing or audit pipeline. Review duplicate impact, sampling, retention (including DLQ), region, cost, and producer/consumer throughput before activating. Keep the fixed `otlp.delivery` diagnostic event out of any collector that feeds this receiver to avoid recursive export. Do not enable overlapping native or remote-write exports for the same measurements.

Configure `OTLP_INGEST_TOKEN` and `GRAFANA_OTLP_TOKEN` securely in ignored local variables or Worker secrets. The instance ID and base endpoint come from the Grafana stack. All four enable flags default to false. See [.dev.vars.example](../../../.dev.vars.example). Never put these credentials in Vite or Tauri. Queue creation, Wrangler configuration and generated types are complete locally. Real collector fixtures and authorized hosted Worker/Grafana verification remain release gates.

## Local runtime verification

Run the following from the repository root with the installed project toolchain:

```sh
pnpm build
node scripts/observability/verify-otlp-local.mjs
```

The smoke script loads the actual built Worker into Wrangler's installed Miniflare emulator, uses isolated ephemeral Queues, and intercepts all outbound requests with a local mock. It uses synthetic credentials and no real Grafana account or deployed resources. The emulator compatibility adapter is version-specific to the installed Wrangler/Miniflare; revisit it on toolchain upgrades.

Verified November 28, 2026: the legacy HTTP endpoint, sanitized readiness, invalid token/payload/size rejection, actual local producer-to-consumer delivery for metrics/logs/traces, delayed retry, dead-letter forwarding after retry exhaustion, partial-success acknowledgement without retry, and rejection of a malformed queued envelope. The smoke test shortens batch wait to one second and sets one retry instead of the proposed production four; it also exercises native local rate limiting (429), browser-origin rejection and unsupported compression. It does not verify hosted concurrency, collector SDK compatibility or production quotas. This mocked smoke test is now included in CI.

## Live development verification

On November 28, 2026 (November 29 UTC), the local Wrangler Worker with isolated local Queue persistence delivered synthetic telemetry to the actual Grafana Cloud stack using the development-only configuration. Independently queried data confirmed:

- Mimir: `endless_codex_http_request_duration_seconds` = 0.25 with development service and route labels; sample timestamp 2026-11-29T01:16:48.437Z matched the producer.
- Loki: `http.request.completed` with the same timestamp, trace ID `2503165f025e4c247a836264bf8ca0a7` and span ID `53af94bd74c466fc`.
- Tempo: that exact trace and span, `GET /api/v1/health`, 100 ms, resource environment development. A second independent run also yielded matching logs and traces. Tempo became queryable after a delay; do not treat immediate lookup failure as rejection.

The observed Loki HTTP 204 was initially falsely diagnosed as rejected despite successful storage. The regression test covers correct classification and acknowledgement. No production data or remote Cloudflare Queue was used.

To reproduce deliberately (sends three synthetic development records to Grafana; may incur ingestion usage), build the Worker and run the following in separate terminals:

```sh
pnpm exec wrangler dev --local --ip 127.0.0.1 --port 18789 --persist-to .wrangler/otlp-development-check --config dist/endless_codex/wrangler.json
node --env-file=.dev.vars scripts/observability/verify-otlp-development.mjs
```

The producer only targets loopback, requires development configuration, and prints only acceptance status and synthetic correlation metadata. Use a dedicated local persistence directory and stop the server after the check. Query the three data sources for the printed timestamp/IDs before declaring delivery successful. Never run this as a routine CI step or with production credentials.

## Development credentials

Use the stack OTLP connection page to obtain the actual base URL and numeric OTLP instance ID. Create separate stack-scoped development and production Cloud Access Policy tokens with only required signal write scopes. On the developer PC, run `python3 scripts/observability/configure-grafana-dev.py` interactively to configure the ignored local file without displaying the token. This does not verify token validity or deploy the Worker. Production secrets must be configured separately. Never use the public Faro collector key as a server OTLP credential.

For production preparation and activation gates see [the production runbook](../../operations/production-observability.md).
