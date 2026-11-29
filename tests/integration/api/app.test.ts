import { TEST_WORKER_ENV } from "../../helpers/worker-env";
import { describe, expect, it } from "vitest";
import { API_PATHS } from "@/shared/constants/api";
import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";
import { requestIdSchema } from "@/shared/schemas/common";
import { httpErrorResponseSchema } from "@/shared/schemas/errors";
import { healthResponseSchema, versionResponseSchema } from "@/shared/schemas/system";
import { createApp } from "@/worker/app";
import worker from "@/worker/index";

describe("Hono HTTP foundation (Node request harness)", () => {
  it("preserves the Worker entry point and legacy API response", async () => {
    const response = await worker.fetch(
      new Request(`https://endless-codex.com${API_PATHS.legacy}`),
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: "Cloudflare" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([API_PATHS.infrastructureHealth, API_PATHS.health])(
    "validates liveness response at %s",
    async (path) => {
      const response = await createApp().request(path, undefined, TEST_WORKER_ENV);
      expect(response.status).toBe(200);
      const body = healthResponseSchema.parse(await response.json());
      expect(body.service).toBe(SERVICE_NAME);
      expect(body.version).toBe(APPLICATION_VERSION);
      expect(Number.isFinite(Date.parse(body.timestamp))).toBe(true);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(requestIdSchema.safeParse(response.headers.get("X-Request-Id")).success).toBe(true);
    },
  );

  it("returns validated application and API version metadata", async () => {
    const response = await createApp().request(API_PATHS.version, undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(200);
    expect(versionResponseSchema.parse(await response.json())).toEqual({
      service: SERVICE_NAME,
      version: APPLICATION_VERSION,
      apiVersion: "v1",
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each(["/api", "/api/v1/missing", "/api/v2/health"])(
    "returns a correlated JSON 404 at %s",
    async (path) => {
      const response = await createApp().request(path, undefined, TEST_WORKER_ENV);
      expect(response.status).toBe(404);
      expect(response.headers.get("Content-Type")).toContain("application/json");
      const body = httpErrorResponseSchema.parse(await response.json());
      expect(body.error.code).toBe("NOT_FOUND");
      expect(body.error.requestId).toBe(response.headers.get("X-Request-Id"));
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    },
  );

  it("rejects unsupported HTTP methods on known routes", async () => {
    const response = await createApp().request(
      API_PATHS.health,
      {
        method: "POST",
        // Method handling sits behind the origin guard. This harness request
        // has no browser Origin, so present the test loopback origin.
        headers: { Origin: "http://localhost" },
      },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, HEAD");
    expect(httpErrorResponseSchema.parse(await response.json()).error.code).toBe(
      "METHOD_NOT_SUPPORTED",
    );
  });

  it("supports HEAD without sending a response body", async () => {
    const response = await createApp().request(
      API_PATHS.health,
      { method: "HEAD" },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
  });

  it("uses a plain non-API fallback rather than the API error contract", async () => {
    const response = await createApp().request("/missing", undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Not Found");
    expect(response.headers.has("X-Request-Id")).toBe(false);
  });

  it("rejects invalid environment configuration without disclosing its values", async () => {
    const response = await createApp().request(API_PATHS.health, undefined, {
      APP_ENV: "private-invalid-value",
    });
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain("private-invalid-value");
    expect(text).not.toContain("APP_ENV");
    const body = httpErrorResponseSchema.parse(JSON.parse(text));
    expect(body.error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(body.error.requestId).toBe(response.headers.get("X-Request-Id"));
  });

  it("keeps configuration and correlation IDs isolated between concurrent requests", async () => {
    const app = createApp();
    // Test-only route registered on an isolated instance, never the exported Worker.
    app.get("/api/test-config", (c) => c.json(c.get("config")));
    const [dev, prod] = await Promise.all([
      app.request(
        "/api/test-config",
        { headers: { "X-Request-Id": "untrusted" } },
        { APP_ENV: "development", SECRET: "private" },
      ),
      app.request("/api/test-config", { headers: { "cf-connecting-ip": "192.0.2.2" } }, {
        APP_ENV: "production",
        ANONYMOUS_RATE_LIMITER: { limit: async () => ({ success: true }) },
      } as never),
    ]);
    expect(await dev.json()).toEqual({ environment: "development", logLevel: "debug" });
    expect(await prod.json()).toEqual({ environment: "production", logLevel: "info" });
    expect(dev.headers.get("X-Request-Id")).not.toBe("untrusted");
    expect(dev.headers.get("X-Request-Id")).not.toBe(prod.headers.get("X-Request-Id"));
  });

  it("sanitizes unexpected handler failures", async () => {
    const app = createApp();
    app.get("/api/test-failure", () => {
      throw new Error("private-exception-content");
    });
    const response = await app.request("/api/test-failure", undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain("private-exception-content");
    expect(httpErrorResponseSchema.parse(JSON.parse(text)).error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
  });
});

describe("tRPC HTTP integration", () => {
  it("serves a typed ping procedure through Hono", async () => {
    const response = await createApp().request(
      "/api/v1/trpc/system.ping",
      undefined,
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      result: { data: { message: string; timestamp: string } };
    };
    expect(body.result.data.message).toBe("pong");
    expect(Number.isFinite(Date.parse(body.result.data.timestamp))).toBe(true);
    expect(response.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("serves version metadata", async () => {
    const response = await createApp().request(
      "/api/v1/trpc/system.version",
      undefined,
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { result: { data: { apiVersion: string } } };
    expect(body.result.data.apiVersion).toBe("v1");
  });
});
