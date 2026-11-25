import { describe, expect, it, vi } from "vitest";
import {
  createRequestLogger,
  resolveDimensions,
  type LogRecord,
} from "@/worker/lib/observability/logger";
import { createRequestTrace } from "@/worker/lib/observability/tracing";

function setup(level: "debug" | "info" | "error" = "info") {
  const records: LogRecord[] = [];
  const logger = createRequestLogger({
    requestId: "b5a47d9a-47d3-4e39-a213-836ad28f1042",
    environment: "production",
    level,
    dimensions: resolveDimensions("/api/v1/health", "GET"),
    sink: (record) => records.push(record),
  });
  return { records, logger };
}

describe("structured request telemetry", () => {
  it("uses bounded route and method dimensions", () => {
    expect(resolveDimensions("/api/v1/health", "GET")).toEqual({
      method: "GET",
      route: "/api/v1/health",
      routeGroup: "system",
    });
    expect(resolveDimensions("/api/v1/trpc/private-character-id", "SECRET")).toEqual({
      method: "_OTHER",
      route: undefined,
      routeGroup: "trpc",
    });
    expect(resolveDimensions("/api/private-token", "GET").routeGroup).toBe("unmatched");
  });

  it("filters debug diagnostics at INFO while measuring every completion", () => {
    const { records, logger } = setup();
    logger.started();
    logger.completed({ status: 200, durationMs: 25 });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      event: "http.request.measurement",
      level: "info",
      status: 200,
      outcome: "success",
      "http.server.request.duration": 0.025,
    });
  });

  it("records debug start and completion when enabled", () => {
    const { records, logger } = setup("debug");
    logger.started();
    logger.completed({ status: 200, durationMs: 0 });
    expect(records.map((record) => record.event)).toEqual([
      "http.request.started",
      "http.request.measurement",
      "http.request.completed",
    ]);
  });

  it("measures even at ERROR threshold and filters warning diagnostics", () => {
    const { records, logger } = setup("error");
    logger.completed({ status: 404, durationMs: 1, errorCode: "NOT_FOUND" });
    expect(records).toHaveLength(1);
    expect(records[0]?.outcome).toBe("client_error");
  });

  it("emits distinct cancellation and deadline outcomes", () => {
    const { records, logger } = setup();
    logger.completed({ status: 499, durationMs: 5, errorCode: "CLIENT_CANCELLED" });
    logger.completed({ status: 504, durationMs: 5, errorCode: "DEADLINE_EXCEEDED" });
    expect(records.map((record) => [record.event, record.outcome, record.level])).toEqual([
      ["http.request.measurement", "cancelled", "info"],
      ["http.request.failed", "cancelled", "warn"],
      ["http.request.measurement", "deadline", "info"],
      ["http.request.failed", "deadline", "error"],
    ]);
  });

  it("does not copy arbitrary measurement properties or unknown error codes", () => {
    const { records, logger } = setup();
    const unsafe = { status: 500, durationMs: -5, secret: "private", errorCode: "private" };
    logger.completed(unsafe as unknown as Parameters<typeof logger.completed>[0]);
    expect(JSON.stringify(records)).not.toContain("private");
    expect(records[0]?.durationMs).toBe(0);
    expect(records[0]?.errorCode).toBeUndefined();
  });

  it("revalidates dimensions and trace IDs at the sink boundary", () => {
    const records: LogRecord[] = [];
    const logger = createRequestLogger({
      requestId: "id",
      environment: "production",
      level: "info",
      dimensions: { route: "/api/private", method: "private", routeGroup: "system" },
      trace: { traceId: "private", spanId: "private" },
      sink: (entry) => records.push(entry),
    });
    logger.completed({ status: 200, durationMs: 5 });
    expect(records[0]).toMatchObject({ method: "_OTHER", routeGroup: "unmatched" });
    expect(records[0]?.route).toBeUndefined();
    expect(records[0]?.traceId).toBeUndefined();
    expect(JSON.stringify(records)).not.toContain("private");
  });

  it("omits invalid correlation IDs and normalizes unexpected environment and level values", () => {
    const records: LogRecord[] = [];
    const logger = createRequestLogger({
      requestId: "private-token",
      environment: "private-env" as unknown as "production",
      level: "private-level" as unknown as "info",
      dimensions: resolveDimensions("/api/", "GET"),
      sink: (entry) => records.push(entry),
    });
    logger.started();
    logger.completed({ status: 200, durationMs: 1 });
    expect(records).toHaveLength(1);
    expect(records[0]?.requestId).toBeUndefined();
    expect(records[0]?.environment).toBe("production");
    expect(JSON.stringify(records)).not.toContain("private");
  });

  it("does not propagate sink failures", () => {
    const logger = createRequestLogger({
      requestId: "id",
      environment: "production",
      level: "debug",
      dimensions: resolveDimensions("/api/", "GET"),
      sink: () => {
        throw new Error("private");
      },
    });
    expect(() => logger.started()).not.toThrow();
    expect(() => logger.completed({ status: 500, durationMs: 5 })).not.toThrow();
  });

  it("omits unavailable and all-zero native trace identities", () => {
    const dimensions = resolveDimensions("/api/", "GET");
    expect(createRequestTrace(undefined, dimensions).identity).toBeUndefined();
    const ctx = {
      tracing: {
        getActiveSpan: () => ({
          spanContext: () => ({ traceId: "0".repeat(32), spanId: "0".repeat(16), traceFlags: 0 }),
        }),
      },
    };
    expect(
      createRequestTrace(ctx as unknown as ExecutionContext, dimensions).identity,
    ).toBeUndefined();
  });

  it("annotates a real runtime-supplied span without raw input", () => {
    const span = {
      spanContext: () => ({ traceId: "a".repeat(32), spanId: "b".repeat(16), traceFlags: 1 }),
      setAttributes: vi.fn(),
      updateName: vi.fn(),
      setStatus: vi.fn(),
    };
    const ctx = { tracing: { getActiveSpan: () => span } };
    const trace = createRequestTrace(
      ctx as unknown as ExecutionContext,
      resolveDimensions("/api/private-token", "SECRET"),
    );
    expect(trace.identity).toEqual({ traceId: "a".repeat(32), spanId: "b".repeat(16) });
    trace.finish({ status: 500, durationMs: 5, errorCode: "INTERNAL_SERVER_ERROR" });
    expect(span.setStatus).toHaveBeenCalledWith({ code: "error" });
    expect(span.updateName).toHaveBeenCalledWith("_OTHER unmatched");
    expect(JSON.stringify(span.setAttributes.mock.calls)).not.toContain("private-token");
  });

  it("validates span attributes and marks cancellation explicitly", () => {
    const span = { setAttributes: vi.fn(), updateName: vi.fn(), setStatus: vi.fn() };
    const ctx = { tracing: { getActiveSpan: () => span } };
    const trace = createRequestTrace(ctx as unknown as ExecutionContext, {
      route: "/api/private",
      method: "private",
      routeGroup: "system",
    });
    trace.finish({
      status: 499,
      durationMs: 0,
      errorCode: "private" as unknown as Parameters<typeof trace.finish>[0]["errorCode"],
    });
    expect(span.setStatus).toHaveBeenCalledWith({ code: "error" });
    expect(span.setAttributes).toHaveBeenLastCalledWith({
      "http.response.status_code": 499,
      "endless.request.outcome": "cancelled",
      "error.type": "499",
    });
    expect(JSON.stringify(span.setAttributes.mock.calls)).not.toContain("private");
  });

  it("does not throw when a runtime tracing adapter fails", () => {
    const ctx = {
      tracing: {
        getActiveSpan: () => {
          throw new Error("private");
        },
      },
    };
    const trace = createRequestTrace(
      ctx as unknown as ExecutionContext,
      resolveDimensions("/api/", "GET"),
    );
    expect(trace.identity).toBeUndefined();
    expect(() => trace.finish({ status: 200, durationMs: 0 })).not.toThrow();
  });
});
