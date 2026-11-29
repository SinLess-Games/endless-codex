import { describe, expect, it, vi } from "vitest";
import {
  encodeRequestMeasurements,
  scheduleRequestMeasurementExport,
} from "@/worker/lib/observability/request-measurements";
import { resolveDimensions } from "@/worker/lib/observability/logger";
import { validateOtlpPayload } from "@/worker/lib/observability/otlp-validation";

const dimensions = resolveDimensions("/api/v1/health/detailed", "GET");
const measurement = { status: 503, durationMs: 12 };
const trace = { traceId: "1".repeat(32), spanId: "2".repeat(16) };

function setup() {
  const tasks: Promise<unknown>[] = [];
  const send = vi.fn(async () => undefined);
  const env = {
    APP_ENV: "test",
    OTLP_REQUEST_MEASUREMENTS_ENABLED: "true",
    OTLP_QUEUE_ENABLED: "true",
    OTLP_METRICS_ENABLED: "true",
    OTLP_LOGS_ENABLED: "true",
    OTLP_TRACES_ENABLED: "true",
    GRAFANA_OTLP_ENDPOINT: "https://otlp-gateway-test.grafana.net/otlp",
    GRAFANA_OTLP_INSTANCE_ID: "123",
    GRAFANA_OTLP_TOKEN: "fake-local-test",
    OTLP_QUEUE: { send },
  };
  const ctx = {
    waitUntil: (task: Promise<unknown>) => {
      tasks.push(task);
    },
  };
  return { tasks, send, env, ctx };
}

describe("automatic request measurement exporter", () => {
  it("encodes valid bounded profile with no untrusted route or request ID", () => {
    const now = Date.now();
    const unsafe = { method: "SECRET", route: "/api/private-token", routeGroup: "system" } as const;
    const payloads = encodeRequestMeasurements(
      "test",
      unsafe,
      { ...measurement, errorCode: "DEADLINE_EXCEEDED" },
      trace,
      now,
    );
    for (const signal of ["logs", "metrics"] as const) {
      expect(validateOtlpPayload(signal, payloads[signal], now, undefined, "test")).toBe(true);
      const printable = new TextDecoder().decode(payloads[signal]);
      expect(printable).not.toContain("private-token");
      expect(printable).not.toContain("SECRET");
      expect(printable).toContain("deadline");
      expect(printable).not.toContain("requestId");
    }
  });

  it("enqueues exactly one validated log and gauge, with no synthetic trace", async () => {
    const { tasks, send, env, ctx } = setup();
    scheduleRequestMeasurementExport(
      env,
      ctx,
      "/api/v1/health/detailed",
      "test",
      dimensions,
      measurement,
      trace,
    );
    await Promise.all(tasks);
    expect(send).toHaveBeenCalledTimes(2);
    for (const [envelope] of send.mock.calls as unknown as [
      { signal: "logs" | "metrics"; payload: string },
    ][]) {
      expect(
        validateOtlpPayload(
          envelope.signal,
          Uint8Array.from(atob(envelope.payload), (c) => c.charCodeAt(0)),
          Date.now(),
          undefined,
          "test",
        ),
      ).toBe(true);
    }
  });

  it("defaults off and excludes production, collector routes and missing execution context", async () => {
    const { tasks, send, env, ctx } = setup();
    for (const [bindings, context, path, environment] of [
      [{ ...env, OTLP_REQUEST_MEASUREMENTS_ENABLED: undefined }, ctx, "/api/v1/health", "test"],
      [env, ctx, "/api/v1/health", "production"],
      [env, ctx, "/api/v1/otlp/v1/logs", "test"],
      [env, undefined, "/api/v1/health", "test"],
    ] as const)
      scheduleRequestMeasurementExport(
        bindings,
        context,
        path,
        environment,
        dimensions,
        measurement,
      );
    await Promise.all(tasks);
    expect(tasks).toHaveLength(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("isolates a rejected queue send and honors disabled signals", async () => {
    const { tasks, send, env, ctx } = setup();
    send.mockRejectedValue(new Error("private cause"));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      scheduleRequestMeasurementExport(
        { ...env, OTLP_METRICS_ENABLED: "false" },
        ctx,
        "/api/v1/health",
        "test",
        dimensions,
        measurement,
      );
      await Promise.all(tasks);
      expect(send).toHaveBeenCalledTimes(1);
      expect(warning).toHaveBeenCalledWith({
        event: "otlp.request_measurement",
        signal: "logs",
        outcome: "unavailable",
      });
      expect(JSON.stringify(warning.mock.calls)).not.toContain("private cause");
    } finally {
      warning.mockRestore();
    }
  });
});
