import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";
import { API_PATHS } from "@/shared/constants/api";
import { BILLING_REVIEW_QUEUED_EVENT, type OtlpSignal } from "@/shared/schemas/otlp";
import type { AppEnvironment } from "@/worker/config/environment";
import { createQueueOtlpAdmission } from "@/worker/lib/observability/otlp-queue";
import {
  requestOutcome,
  safeDimensions,
  safeMeasurement,
  safeTraceIdentity,
  type RequestDimensions,
  type RequestMeasurement,
  type TraceIdentity,
} from "@/worker/lib/observability/logger";
import { createDeadline } from "@/worker/lib/request/deadline";

const encoder = new TextEncoder();
const excluded = new Set<string>([API_PATHS.otlpLogs, API_PATHS.otlpMetrics, API_PATHS.otlpTraces]);
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
};
function varint(value: number): Uint8Array {
  const bytes: number[] = [];
  do {
    const low = value % 128;
    value = Math.floor(value / 128);
    bytes.push(low + (value ? 128 : 0));
  } while (value);
  return Uint8Array.from(bytes);
}
const message = (field: number, value: Uint8Array) =>
  concat(varint(field * 8 + 2), varint(value.length), value);
const text = (field: number, value: string) => message(field, encoder.encode(value));
const integer = (field: number, value: number) => concat(varint(field * 8), varint(value));
function fixed(field: number, value: bigint | number) {
  const bytes = new Uint8Array(8);
  const view = new DataView(bytes.buffer);
  if (typeof value === "bigint") view.setBigUint64(0, value, true);
  else view.setFloat64(0, value, true);
  return concat(varint(field * 8 + 1), bytes);
}
const attribute = (key: string, value: string | number) =>
  concat(text(1, key), message(2, typeof value === "number" ? integer(3, value) : text(1, value)));

/** Fixed operational record: no fields from the underlying invoice or request. */
export function encodeBillingReviewWarning(
  environment: "development" | "test",
  now = Date.now(),
): Uint8Array {
  const resource = concat(
    message(1, attribute("service.name", SERVICE_NAME)),
    message(1, attribute("service.version", APPLICATION_VERSION)),
    message(1, attribute("deployment.environment.name", environment)),
  );
  const record = concat(
    fixed(1, BigInt(now) * 1_000_000n),
    integer(2, 13),
    message(5, text(1, BILLING_REVIEW_QUEUED_EVENT)),
  );
  return message(
    1,
    concat(
      message(1, resource),
      message(2, concat(message(1, text(1, SERVICE_NAME)), message(2, record))),
    ),
  );
}

function fromHex(value: string) {
  return Uint8Array.from(value.match(/../g) ?? [], (part) => Number.parseInt(part, 16));
}

/** Emit only the already-reviewed OTLP profile, never raw request metadata. */
export function encodeRequestMeasurements(
  environment: AppEnvironment,
  dimensions: RequestDimensions,
  measurement: RequestMeasurement,
  trace?: TraceIdentity,
  now = Date.now(),
): Record<"logs" | "metrics", Uint8Array> {
  const d = safeDimensions(dimensions);
  const m = safeMeasurement(measurement);
  const identity = safeTraceIdentity(trace);
  const timestamp = BigInt(now) * 1_000_000n;
  const attrs = [
    attribute("http.request.method", d.method),
    attribute("endless.route_group", d.routeGroup),
    attribute("http.response.status_code", m.status),
    attribute("endless.request.outcome", requestOutcome(m.status, m.errorCode)),
    ...(d.route ? [attribute("http.route", d.route)] : []),
  ];
  const resource = concat(
    message(1, attribute("service.name", SERVICE_NAME)),
    message(1, attribute("service.version", APPLICATION_VERSION)),
    message(1, attribute("deployment.environment.name", environment)),
  );
  const batch = (record: Uint8Array) =>
    message(
      1,
      concat(
        message(1, resource),
        message(2, concat(message(1, text(1, SERVICE_NAME)), message(2, record))),
      ),
    );
  return {
    logs: batch(
      concat(
        fixed(1, timestamp),
        integer(2, 9),
        message(5, text(1, "http.request.measurement")),
        ...attrs.map((attr) => message(6, attr)),
        ...(identity
          ? [message(9, fromHex(identity.traceId)), message(10, fromHex(identity.spanId))]
          : []),
      ),
    ),
    metrics: batch(
      concat(
        text(1, "endless_codex.http.request.duration"),
        text(3, "s"),
        message(
          5,
          message(
            1,
            concat(
              fixed(3, timestamp),
              fixed(4, Math.min(86400, m.durationMs / 1000)),
              ...attrs.map((attr) => message(7, attr)),
            ),
          ),
        ),
      ),
    ),
  };
}

/**
 * Optional development/staging producer. One log and one scalar duration
 * sample at most per response. No globals, aggregation, or fabricated spans.
 * Production activation needs a separate volume/sampling/privacy decision.
 */
export function scheduleRequestMeasurementExport(
  env: unknown,
  ctx: Pick<ExecutionContext, "waitUntil"> | undefined,
  path: string,
  environment: AppEnvironment,
  dimensions: RequestDimensions,
  measurement: RequestMeasurement,
  trace?: TraceIdentity,
): void {
  if (
    !ctx ||
    typeof ctx.waitUntil !== "function" ||
    !env ||
    typeof env !== "object" ||
    (env as Record<string, unknown>).OTLP_REQUEST_MEASUREMENTS_ENABLED !== "true" ||
    !["development", "test", "staging"].includes(environment) ||
    excluded.has(path) ||
    path.startsWith("/api/v1/otlp/")
  )
    return;

  // Don't let telemetry failures affect the HTTP result or log private causes.
  const run = async () => {
    const payloads = encodeRequestMeasurements(environment, dimensions, measurement, trace);
    for (const signal of ["logs", "metrics"] as const satisfies readonly OtlpSignal[]) {
      const admission = createQueueOtlpAdmission(env, signal);
      if (!admission) continue;
      const deadline = createDeadline(2000);
      try {
        const result = await admission(signal, payloads[signal], deadline);
        if (result !== "accepted")
          console.warn({ event: "otlp.request_measurement", signal, outcome: result });
      } catch {
        console.warn({ event: "otlp.request_measurement", signal, outcome: "unavailable" });
      } finally {
        deadline.dispose();
      }
    }
  };
  try {
    ctx.waitUntil(run().catch(() => undefined));
  } catch {
    // The runtime can reject waitUntil after a disconnect; do not fail HTTP.
  }
}
