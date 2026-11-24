import type {
  RequestDimensions,
  RequestMeasurement,
  TraceIdentity,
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

function validHex(value: unknown, length: number): value is string {
  return typeof value === "string" &&
    value.length === length &&
    /^[0-9a-f]+$/.test(value) &&
    /[1-9a-f]/.test(value);
}

export function createRequestTrace(
  executionCtx: ExecutionContext | undefined,
  dimensions: RequestDimensions,
): RequestTrace {
  let span: NativeSpan | undefined;
  let identity: TraceIdentity | undefined;
  try {
    span = (executionCtx as NativeTracing | undefined)?.tracing?.getActiveSpan?.();
    const context = span?.spanContext?.();
    if (validHex(context?.traceId, 32) && validHex(context?.spanId, 16)) {
      identity = Object.freeze({ traceId: context.traceId, spanId: context.spanId });
    }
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
    finish({ status, errorCode }) {
      try {
        const attrs: Record<string, string | number> = {
          "http.response.status_code": status,
        };
        if (errorCode) attrs["endless.error_code"] = errorCode;
        if (status >= 500) attrs["error.type"] = String(status);
        span?.setAttributes?.(attrs);
        if (status >= 500) span?.setStatus?.({ code: "error" });
      } catch {
        // No recordException(error): raw exception messages and stacks may be private.
      }
    },
  };
}
