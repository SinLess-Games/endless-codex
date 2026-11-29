// Run after pnpm build. Exercises the real bundled Worker in local workerd.
// All resources are ephemeral emulator bindings; no credentials or remote IO.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const root = new URL("../../", import.meta.url);
const config = JSON.parse(
  await readFile(new URL("dist/endless_codex/wrangler.json", root), "utf8"),
);
const script = await readFile(new URL("dist/endless_codex/index.js", root), "utf8");
const health = "/api/v1/health/detailed";
const origin = "https://endless-codex.com";
const key = "__endless_codex_health__";
const base = {
  modules: true,
  script,
  compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags,
  outboundService: () => {
    throw new Error("Outbound network prohibited");
  },
};
const limit = (id, count) => ({ namespace_id: id, simple: { limit: count, period: 60 } });
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port: 0,
    cf: false,
    workers: [
      {
        ...base,
        name: "health-local",
        bindings: { APP_ENV: "production", LOG_LEVEL: "error" },
        d1Databases: { DB: "health-local-d1" },
        kvNamespaces: { KV: "health-local-kv" },
        queueProducers: { OTLP_QUEUE: "health-local-queue" },
        ratelimits: {
          HEALTH_RATE_LIMITER: limit("health-local-limit", 3),
          ANONYMOUS_RATE_LIMITER: limit("health-local-anon", 60),
        },
      },
      {
        ...base,
        name: "health-unbound",
        bindings: { APP_ENV: "test", LOG_LEVEL: "error" },
      },
      {
        ...base,
        name: "health-failed",
        bindings: {
          APP_ENV: "test",
          LOG_LEVEL: "error",
          DB: "private-test-db",
          KV: "private-test-kv",
        },
      },
      {
        ...base,
        name: "health-no-limiter",
        bindings: { APP_ENV: "production", LOG_LEVEL: "error" },
      },
    ],
  }),
);
try {
  const kv = await mf.getKVNamespace("KV", "health-local");
  const db = await mf.getD1Database("DB", "health-local");
  const request = (path = health, ip = "192.0.2.1", options = {}) =>
    mf.dispatchFetch(origin + path, {
      ...options,
      headers: { "CF-Connecting-IP": ip, ...options.headers },
    });
  const check = async (response, expected, http = 200) => {
    assert.equal(response.status, http);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.ok(response.headers.get("X-Request-Id"));
    const body = await response.json();
    assert.deepEqual(Object.keys(body).sort(), [
      "checks",
      "service",
      "status",
      "timestamp",
      "version",
    ]);
    assert.deepEqual(Object.keys(body.checks).sort(), ["database", "kv", "queues", "runtime"]);
    for (const [name, status] of Object.entries(expected)) {
      if (name === "overall") assert.equal(body.status, status);
      else assert.equal(body.checks[name].status, status);
    }
    for (const component of Object.values(body.checks)) {
      assert.ok(Object.keys(component).every((name) => ["status", "durationMs"].includes(name)));
      if (component.durationMs !== undefined)
        assert.ok(
          Number.isInteger(component.durationMs) &&
            component.durationMs >= 0 &&
            component.durationMs <= 10000,
        );
    }
    const encoded = JSON.stringify(body);
    for (const forbidden of [key, "private-test-", "health-local-", "SELECT 1", "OTLP_QUEUE"])
      assert.ok(!encoded.includes(forbidden));
    return body;
  };
  assert.equal((await db.prepare("SELECT 1 AS ready").first()).ready, 1);
  await check(await request(), {
    overall: "degraded",
    runtime: "ok",
    database: "ok",
    kv: "unknown",
    queues: "unknown",
  });
  assert.equal(await kv.get(key), null);
  await kv.put(key, "ok");
  const present = await request(health, "192.0.2.2", { headers: { Origin: origin } });
  assert.equal(present.headers.get("Access-Control-Allow-Origin"), origin);
  await check(present, {
    overall: "degraded",
    runtime: "ok",
    database: "ok",
    kv: "ok",
    queues: "unknown",
  });
  assert.equal(await kv.get(key), "ok");
  const preflight = await request(health, "192.0.2.2", {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Method": "GET" },
  });
  assert.equal(preflight.status, 204);
  const forbidden = await request(health, "192.0.2.2", {
    method: "OPTIONS",
    headers: { Origin: "https://invalid.example", "Access-Control-Request-Method": "GET" },
  });
  assert.equal(forbidden.status, 403);
  const head = await request(health, "192.0.2.3", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const unsupported = await request(health, "192.0.2.4", {
    method: "POST",
    headers: { Origin: origin },
  });
  assert.equal(unsupported.status, 405);
  assert.equal((await request("/api/v1/health", "192.0.2.5")).status, 200);
  const unbound = await mf.getWorker("health-unbound");
  await check(await unbound.fetch(origin + health), {
    overall: "healthy",
    runtime: "ok",
    database: "not_configured",
    kv: "not_configured",
    queues: "not_configured",
  });
  const failed = await mf.getWorker("health-failed");
  await check(
    await failed.fetch(origin + health),
    {
      overall: "unhealthy",
      runtime: "ok",
      database: "unhealthy",
      kv: "unhealthy",
      queues: "not_configured",
    },
    503,
  );
  assert.equal((await failed.fetch(origin + "/api/v1/health")).status, 200);
  const noLimiter = await mf.getWorker("health-no-limiter");
  assert.equal((await noLimiter.fetch(origin + health)).status, 503);
  // Local limiter uses an intentionally small quota, not production settings.
  // Local rate limiting is approximate; test that the configured binding rejects.
  let limited = false;
  for (let i = 0; i < 20; i++) {
    const res = await request(health, "192.0.2.99");
    if (res.status === 429) {
      assert.equal(res.headers.get("Retry-After"), "60");
      limited = true;
      break;
    }
    assert.equal(res.status, 200);
  }
  assert.ok(limited, "Local health rate limiter did not reject");
  console.log(
    "PASS: real workerd health, D1/KV, queue unknown, absent/invalid bindings, liveness, CORS, headers, HEAD, method rejection and native local rate limiting",
  );
} finally {
  await mf.dispose();
}
