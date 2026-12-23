import { describe, expect, it, vi } from "vitest";
import { createApp } from "@/worker/app";
import { createDetailedHealthResponse } from "@/worker/routes/detailed-health";

const url = "https://endless-codex.com/api/v1/health/detailed";
const env = { APP_ENV: "test", LOG_LEVEL: "info" };

function request(bindings: Record<string, unknown> = {}, method = "GET") {
  return createApp().request(url, { method }, { ...env, ...bindings } as never);
}

describe("Phase 2.8 public detailed health", () => {
  it("returns sanitized, public-safe health when no services are bound", async () => {
    const response = await request();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Request-Id")).toBeTruthy();
    const body = (await response.json()) as {
      status: string;
      checks: Record<string, { status: string; durationMs?: number }>;
    };
    expect(body.status).toBe("healthy");
    expect(body.checks).toEqual({
      runtime: { status: "ok" },
      database: { status: "not_configured" },
      kv: { status: "not_configured" },
      queues: { status: "not_configured" },
    });
    expect(Object.keys(body).sort()).toEqual([
      "checks",
      "service",
      "status",
      "timestamp",
      "version",
    ]);
  });

  it("reports the provider's actual version rather than a caller assertion", async () => {
    const id = "63cfac5d-3d06-4e78-b88e-6757bc5fa4ba";
    const response = await request({ RELEASE_VERSION: { id } });
    expect(response.headers.get("X-Endless-Codex-Worker-Version")).toBe(id);
    expect((await request()).headers.get("X-Endless-Codex-Worker-Version")).toBeNull();
    expect(
      (await request({ RELEASE_VERSION: { id: "invalid" } })).headers.get(
        "X-Endless-Codex-Worker-Version",
      ),
    ).toBeNull();
  });

  it("reports a working read-only D1 and existing KV marker", async () => {
    const first = vi.fn(async () => ({ ready: 1 }));
    const prepare = vi.fn(() => ({ first }));
    const get = vi.fn(async (_key: string) => "up");
    const response = await request({ DB: { prepare }, KV: { get } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      checks: Record<string, { status: string; durationMs?: number }>;
    };
    expect(body.status).toBe("healthy");
    expect(body.checks.database.status).toBe("ok");
    expect(body.checks.kv.status).toBe("ok");
    expect(body.checks.database.durationMs).toEqual(expect.any(Number));
    expect(body.checks.kv.durationMs).toEqual(expect.any(Number));
    expect(prepare).toHaveBeenCalledWith("SELECT 1 AS ready");
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("__endless_codex_health__");
  });

  it("marks a missing KV health marker as unknown, not healthy", async () => {
    const response = await request({ KV: { get: async () => null } });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; checks: { kv: { status: string } } };
    expect(body.status).toBe("degraded");
    expect(body.checks.kv.status).toBe("unknown");
  });

  it("marks a failed D1 probe unhealthy, never leaking failure details", async () => {
    const failure = "private-d1-database-id and credential";
    const response = await request({
      DB: {
        prepare: () => ({
          first: async () => {
            throw new Error(failure);
          },
        }),
      },
    });
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).toContain('"unhealthy"');
    expect(body).not.toContain(failure);
  });

  it.each([null, {}, { ready: 0 }, { ready: "1" }])(
    "rejects an invalid D1 readiness result: %j",
    async (result) => {
      const response = await request({
        DB: { prepare: () => ({ first: async () => result }) },
      });
      expect(response.status).toBe(503);
      const body = (await response.json()) as {
        status: string;
        checks: { database: { status: string } };
      };
      expect(body.status).toBe("unhealthy");
      expect(body.checks.database.status).toBe("unhealthy");
    },
  );

  it("does not write to KV or enqueue/consume messages", async () => {
    const put = vi.fn();
    const send = vi.fn();
    const ack = vi.fn();
    const response = await request({
      KV: { get: async () => "ok", put },
      QUEUE: { send, ack },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      checks: { queues: { status: string } };
    };
    expect(body.status).toBe("degraded");
    expect(body.checks.queues.status).toBe("unknown");
    expect(put).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(ack).not.toHaveBeenCalled();
  });

  it("bounds a hanging D1 probe and classifies it as unhealthy", async () => {
    const response = await request({
      DB: { prepare: () => ({ first: () => new Promise(() => {}) }) },
    });
    expect(response.status).toBe(503);
    const body = (await response.json()) as { checks: { database: { status: string } } };
    expect(body.checks.database.status).toBe("unhealthy");
  });

  it("starts KV before a pending D1 read completes", async () => {
    let releaseDatabase: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      releaseDatabase = resolve;
    });
    const first = vi.fn(async () => {
      await gate;
      return { ready: 1 };
    });
    const get = vi.fn(async () => {
      releaseDatabase?.();
      return "up";
    });

    const response = await request({
      DB: { prepare: () => ({ first }) },
      KV: { get },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      checks: { database: { status: string }; kv: { status: string } };
    };
    expect(body.status).toBe("healthy");
    expect(body.checks.database.status).toBe("ok");
    expect(body.checks.kv.status).toBe("ok");
    expect(first).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledOnce();
  });

  it("reports KV failure independently of a successful D1 read", async () => {
    const response = await request({
      DB: { prepare: () => ({ first: async () => ({ ready: 1 }) }) },
      KV: {
        get: async () => {
          throw new Error("private-kv-token");
        },
      },
    });
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).toContain('"database":{"status":"ok"');
    expect(body).toContain('"kv":{"status":"unhealthy"');
    expect(body).not.toContain("private-kv-token");
  });

  it("handles malformed configured dependency bindings as unhealthy", async () => {
    const response = await request({ DB: {}, KV: {} });
    expect(response.status).toBe(503);
    const body = (await response.json()) as {
      checks: { database: { status: string }; kv: { status: string } };
    };
    expect(body.checks.database.status).toBe("unhealthy");
    expect(body.checks.kv.status).toBe("unhealthy");
  });

  it("keeps the original liveness health independent of failing dependencies", async () => {
    const bindings = { ...env, DB: {}, KV: {}, QUEUE: {} } as never;
    const result = await createApp().request(
      "https://endless-codex.com/api/v1/health",
      {},
      bindings,
    );
    expect(result.status).toBe(200);
    expect(((await result.json()) as { status: string }).status).toBe("ok");
  });

  it("does not expose detailed health to unsupported HTTP methods", async () => {
    const response = await request({}, "PUT");
    expect(response.status).toBe(403);
    const withOrigin = await createApp().request(
      url,
      { method: "POST", headers: { Origin: "https://endless-codex.com" } },
      env as never,
    );
    expect(withOrigin.status).toBe(405);
  });

  it("treats queue binding presence as unknown, never consumer health", async () => {
    const send = vi.fn();
    for (const binding of ["QUEUE", "OTLP_QUEUE"]) {
      const result = await createDetailedHealthResponse({ [binding]: { send } });
      expect(result.status).toBe("degraded");
      expect(result.checks.queues.status).toBe("unknown");
    }
    expect(send).not.toHaveBeenCalled();
  });
});
