import { describe, expect, it, vi } from "vitest";
import {
  createRequestLogger,
  resolveDimensions,
  type LogRecord,
} from "@/worker/lib/observability/logger";
import { createRequestTrace } from "@/worker/lib/observability/tracing";

const traceId = "1234567890abcdef1234567890abcdef";
const spanId = "1234567890abcdef";

describe("native span and log correlation", () => {
  it("uses the active native span identity for request logs", () => {
    const attributes = vi.fn();
    const updateName = vi.fn();
    const setStatus = vi.fn();
    const executionCtx = {
      tracing: {
        getActiveSpan: () => ({
          spanContext: () => ({ traceId, spanId, traceFlags: 1 }),
          setAttributes: attributes,
          updateName,
          setStatus,
        }),
      },
    } as unknown as ExecutionContext;
    const dimensions = resolveDimensions("/api/v1/health", "GET");
    const trace = createRequestTrace(executionCtx, dimensions);
    const records: LogRecord[] = [];
    const logger = createRequestLogger({
      requestId: "b5a47d9a-47d3-4e39-a213-836ad28f1042",
      environment: "test",
      level: "info",
      dimensions,
      trace: trace.identity,
      sink: (record) => {
        records.push(record);
      },
    });
    logger.completed({ status: 503, durationMs: 10 });
    trace.finish({ status: 503, durationMs: 10 });
    expect(records[0]).toMatchObject({ traceId, spanId, outcome: "server_error" });
    expect(attributes).toHaveBeenCalledWith(
      expect.objectContaining({
        "http.response.status_code": 503,
        "endless.request.outcome": "server_error",
      }),
    );
    expect(updateName).toHaveBeenCalledWith("GET /api/v1/health");
    expect(setStatus).toHaveBeenCalledWith({ code: "error" });
  });

  it("ignores invalid native span identifiers without exposing them", () => {
    const executionCtx = {
      tracing: {
        getActiveSpan: () => ({
          spanContext: () => ({ traceId: "private", spanId: "private", traceFlags: 1 }),
        }),
      },
    } as unknown as ExecutionContext;
    const trace = createRequestTrace(executionCtx, resolveDimensions("/api/private", "GET"));
    expect(trace.identity).toBeUndefined();
    expect(() => trace.finish({ status: 200, durationMs: 1 })).not.toThrow();
  });

  it("does not fail requests when native span methods throw", () => {
    const executionCtx = {
      tracing: {
        getActiveSpan: () => {
          throw new Error("unavailable");
        },
      },
    } as unknown as ExecutionContext;
    const trace = createRequestTrace(executionCtx, resolveDimensions("/api/v1/health", "GET"));
    expect(trace.identity).toBeUndefined();
    expect(() => trace.finish({ status: 500, durationMs: 1 })).not.toThrow();
  });
});
