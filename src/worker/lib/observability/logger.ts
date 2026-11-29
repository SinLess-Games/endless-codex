import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";
import { API_PATHS } from "@/shared/constants/api";
import { requestIdSchema } from "@/shared/schemas/common";
import type { AppEnvironment, LogLevel } from "@/worker/config/environment";
import { ERROR_CATALOG, type ErrorCode } from "@/worker/lib/errors/catalog";

const severity = { trace: 1, debug: 5, info: 9, warn: 13, error: 17, fatal: 21 } as const;
const methods = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "CONNECT",
  "TRACE",
]);
const routes = new Set<string>([
  API_PATHS.legacy,
  API_PATHS.infrastructureHealth,
  API_PATHS.health,
  API_PATHS.detailedHealth,
  API_PATHS.version,
]);

export type RouteGroup = "system" | "trpc" | "unmatched";
export type RequestOutcome = "success" | "client_error" | "server_error" | "cancelled" | "deadline";
export type LogRecord = Readonly<Record<string, string | number | boolean>>;
export type LogSink = (record: LogRecord) => void | Promise<void>;

export interface TraceIdentity {
  readonly traceId: string;
  readonly spanId: string;
}

export interface RequestDimensions {
  readonly method: string;
  readonly route?: string;
  readonly routeGroup: RouteGroup;
}

export interface RequestMeasurement {
  readonly status: number;
  readonly durationMs: number;
  readonly errorCode?: ErrorCode;
}

export interface RequestLogger {
  started(): void;
  completed(measurement: RequestMeasurement): void;
}

export function resolveDimensions(path: string, method: string): RequestDimensions {
  return {
    method: methods.has(method) ? method : "_OTHER",
    route: routes.has(path) ? path : undefined,
    routeGroup: routes.has(path)
      ? "system"
      : path === API_PATHS.trpc || path.startsWith(`${API_PATHS.trpc}/`)
        ? "trpc"
        : "unmatched",
  };
}

// Revalidate at the emission boundary, even if a caller bypasses resolveDimensions.
export function safeDimensions(dimensions: RequestDimensions): RequestDimensions {
  const method = methods.has(dimensions.method) ? dimensions.method : "_OTHER";
  if (dimensions.route && routes.has(dimensions.route)) {
    return { method, route: dimensions.route, routeGroup: "system" };
  }
  return {
    method,
    routeGroup: dimensions.routeGroup === "trpc" ? "trpc" : "unmatched",
  };
}

export function safeMeasurement(measurement: RequestMeasurement): RequestMeasurement {
  const { status, durationMs, errorCode } = measurement;
  return {
    status: Number.isInteger(status) && status >= 100 && status <= 599 ? status : 500,
    durationMs: Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0,
    errorCode: errorCode && Object.hasOwn(ERROR_CATALOG, errorCode) ? errorCode : undefined,
  };
}

export function safeTraceIdentity(trace?: TraceIdentity): TraceIdentity | undefined {
  const valid = (value: unknown, length: number): value is string =>
    typeof value === "string" &&
    value.length === length &&
    /^[0-9a-f]+$/.test(value) &&
    /[1-9a-f]/.test(value);
  return trace && valid(trace.traceId, 32) && valid(trace.spanId, 16)
    ? Object.freeze({ traceId: trace.traceId, spanId: trace.spanId })
    : undefined;
}

export function requestOutcome(status: number, errorCode?: ErrorCode): RequestOutcome {
  if (errorCode === "CLIENT_CANCELLED" || status === 499) return "cancelled";
  if (errorCode === "DEADLINE_EXCEEDED" || status === 504) return "deadline";
  if (status >= 500) return "server_error";
  if (status >= 400) return "client_error";
  return "success";
}

export const consoleSink: LogSink = (record) => {
  switch (record.level) {
    case "fatal":
    case "error":
      console.error(record);
      break;
    case "warn":
      console.warn(record);
      break;
    case "debug":
    case "trace":
      console.debug(record);
      break;
    default:
      console.log(record);
  }
};

/**
 * Privacy by construction: no free-form message, metadata, request, error,
 * URL, header, user identity, or arbitrary attribute is accepted by this API.
 */
export function createRequestLogger(options: {
  requestId: string;
  environment: AppEnvironment;
  level: LogLevel;
  dimensions: RequestDimensions;
  trace?: TraceIdentity;
  sink?: LogSink;
}): RequestLogger {
  const { requestId, environment, level, sink = consoleSink } = options;
  const safeEnvironment = ["development", "test", "staging", "production"].includes(environment)
    ? environment
    : "production";
  const safeLevel = Object.hasOwn(severity, level) ? level : "info";
  const dimensions = safeDimensions(options.dimensions);
  const trace = safeTraceIdentity(options.trace);
  const common: Record<string, string | number | boolean> = {
    service: SERVICE_NAME,
    version: APPLICATION_VERSION,
    environment: safeEnvironment,
    "service.name": SERVICE_NAME,
    "service.version": APPLICATION_VERSION,
    "deployment.environment.name": safeEnvironment,
    method: dimensions.method,
    routeGroup: dimensions.routeGroup,
    "http.request.method": dimensions.method,
  };
  if (requestIdSchema.safeParse(requestId).success) common.requestId = requestId;
  if (dimensions.route) {
    common.route = dimensions.route;
    common["http.route"] = dimensions.route;
  }
  if (trace) {
    common.traceId = trace.traceId;
    common.spanId = trace.spanId;
  }

  function emit(event: string, eventLevel: LogLevel, fields: LogRecord = {}, measurement = false) {
    if (!measurement && severity[eventLevel] < severity[safeLevel]) return;
    try {
      const delivery = sink(
        Object.freeze({
          ...common,
          ...fields,
          timestamp: new Date().toISOString(),
          event,
          level: eventLevel,
          severityNumber: severity[eventLevel],
        }),
      );
      // An injected async sink must never cause an unhandled rejection.
      // This does not guarantee delivery after the request ends: production
      // export uses Cloudflare's native destination pipeline instead.
      if (delivery && typeof delivery.then === "function") {
        void Promise.resolve(delivery).then(undefined, () => undefined);
      }
    } catch {
      // Telemetry failure must not break or alter the application response.
    }
  }

  return Object.freeze({
    started() {
      emit("http.request.started", "debug");
    },
    completed({ status, durationMs, errorCode }: RequestMeasurement) {
      const {
        status: safeStatus,
        durationMs: safeDuration,
        errorCode: safeCode,
      } = safeMeasurement({ status, durationMs, errorCode });
      const outcome = requestOutcome(safeStatus, safeCode);
      const fields: Record<string, string | number> = {
        status: safeStatus,
        durationMs: safeDuration,
        outcome,
        "http.response.status_code": safeStatus,
        // Log measurement, not an OTLP histogram instrument.
        "http.server.request.duration": safeDuration / 1000,
      };
      if (safeCode) fields.errorCode = safeCode;
      if (safeStatus >= 500) fields["error.type"] = String(safeStatus);

      // One measurement for each completed API invocation, independent of LOG_LEVEL.
      // Platform sampling, termination and export loss can still reduce completeness.
      emit("http.request.measurement", "info", fields, true);
      if (outcome !== "success") {
        const diagnosticLevel =
          outcome === "server_error" || outcome === "deadline" ? "error" : "warn";
        emit("http.request.failed", diagnosticLevel, fields);
      } else {
        emit("http.request.completed", "debug", fields);
      }
    },
  });
}
