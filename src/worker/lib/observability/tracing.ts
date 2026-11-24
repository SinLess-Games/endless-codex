import {
  requestOutcome,
  safeDimensions,
  safeMeasurement,
  safeTraceIdentity,
  type RequestDimensions,
  type RequestMeasurement,
  type TraceIdentity,
} from "@/worker/lib/observability/logger";

// Narrow adapter for the native Cloudflare tracing API. The current generated
// declarations may predate spanContext; feature detection also supports Node tests.
interface NativeSpan {
  spanContext?(): { traceId: string; spanId: string; traceFlags: number };
  setAttributes?(attributes: Record<string, string | number | boolean>): unknown;
  updateName?(name: string): unknown;
  setStatus?(status: { code: "error" }): unknown;
}

interface NativeTracing {
  tracing?: { getActiveSpan?(): NativeSpan | undefined };
}

export interface RequestTrace {
  readonly identity?: TraceIdentity;
  finish(measurement: RequestMeasurement): void;
}

export function createRequestTrace(
  executionCtx: ExecutionContext | undefined,
  input: RequestDimensions,
): RequestTrace {
  const dimensions = safeDimensions(input);
  let span: NativeSpan | undefined;
  let identity: TraceIdentity | undefined;
  try {
    span = (executionCtx as NativeTracing | undefined)?.tracing?.getActiveSpan?.();
    const context = span?.spanContext?.();
    identity = safeTraceIdentity(context);
    const attrs: Record<string, string> = {
      "http.request.method": dimensions.method,
      "endless.route_group": dimensions.routeGroup,
    };
    if (dimensions.route) attrs["http.route"] = dimensions.route;
    span?.setAttributes?.(attrs);
    span?.updateName?.(`${dimensions.method} ${dimensions.route ?? dimensions.routeGroup}`);
  } catch {
    // Native telemetry is optional; do not synthesize a trace or fail a request.
  }

  return {
    identity,
    finish(measurement) {
      const { status, errorCode } = safeMeasurement(measurement);
      try {
        const attrs: Record<string, string | number> = {
          "http.response.status_code": status,
          "endless.request.outcome": requestOutcome(status, errorCode),
        };
        if (errorCode) attrs["endless.error_code"] = errorCode;
        if (status >= 500 || status === 499) attrs["error.type"] = String(status);
        span?.setAttributes?.(attrs);
        if (status >= 500 || status === 499) span?.setStatus?.({ code: "error" });
      } catch {
        // No recordException(error): raw exception messages and stacks may be private.
      }
    },
  };
}
