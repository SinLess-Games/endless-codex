import { TEST_WORKER_ENV } from "../../helpers/worker-env";
import { describe, expect, it } from "vitest";
import { createApp } from "@/worker/app";
import type { LogRecord } from "@/worker/lib/observability/logger";

function setup(timeout?: (path: string, method: string) => number) {
  const records: LogRecord[] = [];
  const app = createApp(timeout, (record) => records.push(record));
  return { records, app };
}

describe("HTTP observability", () => {
  it("correlates exactly one final measurement to the response", async () => {
    const { records, app } = setup();
    const response = await app.request("/api/v1/health", undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(200);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      event: "http.request.measurement",
      requestId: response.headers.get("X-Request-Id"),
      route: "/api/v1/health",
      status: 200,
    });
  });

  it("never records request path parameters, query, headers, body or binding values", async () => {
    const { records, app } = setup();
    await app.request(
      "/api/private-path?token=private-query",
      {
        method: "POST",
        headers: {
          // Pass the origin guard so this still asserts a 404, not a CSRF reject.
          Origin: "http://localhost",
          Authorization: "private-auth",
          Cookie: "private-cookie",
          "X-Request-Id": "private-id",
        },
        body: "private-body",
      },
      { APP_ENV: "test", SECRET: "private-binding" },
    );
    expect(JSON.stringify(records)).not.toContain("private-");
    expect(records.find((record) => record.event === "http.request.measurement")).toMatchObject({
      routeGroup: "unmatched",
      status: 404,
    });
  });

  it("logs sanitized handler errors once, without messages or stacks", async () => {
    const { records, app } = setup();
    app.get("/api/test-error", () => {
      throw new Error("private-exception");
    });
    const response = await app.request("/api/test-error", undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(500);
    expect(records.filter((record) => record.event === "http.request.measurement")).toHaveLength(1);
    expect(records.filter((record) => record.event === "http.request.failed")).toHaveLength(1);
    expect(records[1]).toMatchObject({ errorCode: "INTERNAL_SERVER_ERROR", level: "error" });
    expect(JSON.stringify(records)).not.toContain("private-exception");
  });

  it("measures initialization failures without leaking configuration", async () => {
    const { records, app } = setup();
    const response = await app.request("/api/v1/health", undefined, { APP_ENV: "private-env" });
    expect(response.status).toBe(500);
    expect(records[0]).toMatchObject({ status: 500, environment: "production" });
    expect(JSON.stringify(records)).not.toContain("private-env");
  });

  it("handles invalid deadline selection inside the error boundary", async () => {
    const { records, app } = setup(() => 0);
    const response = await app.request("/api/v1/health", undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(500);
    expect(records[0]).toMatchObject({ status: 500, errorCode: "INTERNAL_SERVER_ERROR" });
  });

  it("classifies an already-aborted request exactly once", async () => {
    const { records, app } = setup();
    const client = new AbortController();
    client.abort("private-reason");
    const response = await app.request(
      "/api/v1/health",
      { signal: client.signal },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(499);
    expect(records[0]).toMatchObject({ outcome: "cancelled", errorCode: "CLIENT_CANCELLED" });
    expect(records.filter((record) => record.event === "http.request.measurement")).toHaveLength(1);
    expect(JSON.stringify(records)).not.toContain("private-reason");
  });

  it("classifies a cooperative deadline failure once", async () => {
    const { records, app } = setup(() => 10);
    app.get("/api/test-timeout", async (c) => {
      const { signal } = c.get("requestContext");
      if (!signal.aborted) {
        await new Promise<void>((resolve) =>
          signal.addEventListener("abort", () => resolve(), { once: true }),
        );
      }
      return c.text("late");
    });
    const response = await app.request("/api/test-timeout", undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(504);
    expect(records[0]).toMatchObject({ outcome: "deadline", errorCode: "DEADLINE_EXCEEDED" });
    expect(records.filter((record) => record.event === "http.request.measurement")).toHaveLength(1);
  });

  it("isolates concurrent request logger identities and settings", async () => {
    const { records, app } = setup();
    const [dev, prod] = await Promise.all([
      app.request("/api/v1/health", undefined, { APP_ENV: "development" }),
      app.request("/api/v1/version", { headers: { "cf-connecting-ip": "192.0.2.2" } }, {
        APP_ENV: "production",
        ANONYMOUS_RATE_LIMITER: { limit: async () => ({ success: true }) },
      } as never),
    ]);
    const devId = dev.headers.get("X-Request-Id");
    const prodId = prod.headers.get("X-Request-Id");
    expect(devId).not.toBe(prodId);
    expect(
      records.filter((record) => record.requestId === devId).map((record) => record.event),
    ).toEqual(["http.request.started", "http.request.measurement", "http.request.completed"]);
    expect(records.filter((record) => record.requestId === prodId)).toHaveLength(1);
  });

  it("does not emit API measurements for unrelated routes", async () => {
    const { records, app } = setup();
    await app.request("/frontend/private-path", undefined, TEST_WORKER_ENV);
    expect(records).toHaveLength(0);
  });

  it("keeps the API functional if the telemetry sink fails", async () => {
    const app = createApp(undefined, () => {
      throw new Error("private");
    });
    const response = await app.request("/api/v1/health", undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(200);
  });
});
