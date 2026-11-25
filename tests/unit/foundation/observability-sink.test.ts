import { describe, expect, it, vi } from "vitest";
import { createRequestLogger, type LogRecord } from "@/worker/lib/observability/logger";

function makeLogger(sink: (record: LogRecord) => void | Promise<void>) {
  return createRequestLogger({
    requestId: "d7a82214-4a38-4e80-b4cc-56eacb8262b1",
    environment: "test",
    level: "info",
    dimensions: { method: "GET", routeGroup: "system", route: "/api/v1/health" },
    sink,
  });
}

describe("observability sink isolation", () => {
  it("does not change request telemetry flow when the sink throws", () => {
    const logger = makeLogger(() => {
      throw new Error("unavailable");
    });
    expect(() => logger.started()).not.toThrow();
    expect(() => logger.completed({ status: 200, durationMs: 12 })).not.toThrow();
  });

  it("handles rejected asynchronous deliveries without propagating errors", async () => {
    const sink = vi.fn(() => Promise.reject(new Error("collector unavailable")));
    const logger = makeLogger(sink);
    expect(() => logger.completed({ status: 500, durationMs: 20 })).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(sink).toHaveBeenCalledTimes(2);
  });

  it("still emits measurements with diagnostic logging disabled", () => {
    const sink = vi.fn();
    const logger = createRequestLogger({
      requestId: "d7a82214-4a38-4e80-b4cc-56eacb8262b1",
      environment: "production",
      level: "fatal",
      dimensions: { method: "GET", routeGroup: "system", route: "/api/v1/health" },
      sink,
    });
    logger.started();
    logger.completed({ status: 200, durationMs: 1 });
    expect(sink).toHaveBeenCalledTimes(1);
    expect(sink.mock.calls[0]?.[0]).toMatchObject({ event: "http.request.measurement" });
  });
});
