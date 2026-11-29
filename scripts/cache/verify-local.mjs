// Bundled Worker and static asset cache checks; isolated local runtime, no remote IO.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const root = new URL("../../", import.meta.url);
const config = JSON.parse(
  await readFile(new URL("dist/endless_codex/wrangler.json", root), "utf8"),
);
const manifest = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
const script = await readFile(new URL("dist/endless_codex/index.js", root), "utf8");
const directory = fileURLToPath(new URL("dist/client/", root));
const headers = await readFile(new URL("dist/client/_headers", root), "utf8");
const paths = headers.split("\n").filter((line) => line.startsWith("/"));
assert.ok(paths.length > 0);
const files = await readdir(new URL("dist/client/assets/", root));
assert.ok(paths.every((path) => files.includes(path.slice("/assets/".length))));
assert.ok(
  paths.every((path) => /^\/assets\/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/.test(path)),
);
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port: 0,
    cf: false,
    workers: [
      {
        name: "cache-local",
        modules: true,
        script,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        bindings: { APP_ENV: "test", LOG_LEVEL: "error", CACHE_PUBLIC_VERSION_ENABLED: "true" },
        ratelimits: {
          ANONYMOUS_RATE_LIMITER: { namespace_id: "cache-anon", simple: { limit: 3, period: 60 } },
          HEALTH_RATE_LIMITER: { namespace_id: "cache-health", simple: { limit: 60, period: 60 } },
        },
        assets: {
          directory,
          run_worker_first: config.assets.run_worker_first,
          routerConfig: {
            has_user_worker: true,
            static_routing: { user_worker: config.assets.run_worker_first },
          },
          assetConfig: { not_found_handling: config.assets.not_found_handling },
        },
        outboundService: () => {
          throw Error("Outbound network prohibited");
        },
      },
    ],
  }),
);
try {
  const origin = "https://endless-codex.com";
  const key = new Request(
    origin + "/api/v1/internal-cache/version/v1/test/" + encodeURIComponent(manifest.version),
  );
  const cache = await (await mf.getCaches()).open("endless-codex-public-data-v1");
  const req = (path, ip = "192.0.2.1", headers = {}) =>
    mf.dispatchFetch(origin + path, { headers: { "CF-Connecting-IP": ip, ...headers } });
  assert.equal(await cache.match(key), undefined);
  const first = await req("/api/v1/version");
  assert.equal(first.status, 200);
  const value = await first.json();
  const stored = await cache.match(key);
  assert.ok(stored, "real cache entry absent");
  const entry = await stored.json();
  assert.deepEqual(entry.value, value);
  assert.ok(entry.expiresAt > Date.now() && entry.expiresAt <= Date.now() + 300000);
  assert.equal(stored.headers.get("x-request-id"), null);
  assert.equal(stored.headers.get("access-control-allow-origin"), null);
  const second = await req("/api/v1/version", "192.0.2.1", { Origin: "http://tauri.localhost" });
  assert.equal(second.status, 200);
  assert.deepEqual(await second.json(), value);
  assert.equal(second.headers.get("access-control-allow-origin"), "http://tauri.localhost");
  assert.notEqual(first.headers.get("x-request-id"), second.headers.get("x-request-id"));
  for (const r of [first, second]) {
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  }
  assert.equal((await req("/api/v1/version")).status, 200);
  assert.equal((await req("/api/v1/version")).status, 429);
  assert.equal((await req("/api/v1/health")).status, 200);
  assert.equal((await (await cache.match(key)).json()).expiresAt, entry.expiresAt);
  assert.equal(await cache.delete(key), true);
  let bypassIp = 10;
  for (const [path, headers] of [
    ["/api/v1/version?fixture=1", {}],
    ["/api/v1/version", { Cookie: "fixture=1" }],
    ["/api/v1/version", { Authorization: "Bearer fixture" }],
    ["/api/v1/health", {}],
    ["/api/v1/health/detailed", {}],
  ]) {
    const r = await req(path, "192.0.2." + bypassIp++, headers);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(await cache.match(key), undefined);
  }
  const internal = await req(new URL(key.url).pathname, "192.0.2.8");
  assert.equal(internal.status, 404);
  assert.equal(internal.headers.get("cache-control"), "no-store");
  for (const path of paths) {
    const r = await req(path);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control") ?? "", /max-age=31536000, immutable/);
    await r.arrayBuffer();
  }
  for (const path of [
    "/",
    "/campaigns/cache-fixture",
    "/assets/missing-fixture.js",
    "/favicon.ico",
  ]) {
    const r = await req(path, "192.0.2.9", { "Sec-Fetch-Mode": "navigate" });
    assert.doesNotMatch(r.headers.get("cache-control") ?? "", /immutable/);
    await r.arrayBuffer();
  }
  // Local wall-time comparison only; the source DTO is already in the bundle.
  const warm = await req("/api/v1/version", "192.0.2.50");
  assert.equal(warm.status, 200);
  await warm.arrayBuffer();
  const timings = { hit: [], bypass: [] };
  for (let i = 0; i < 20; i++) {
    for (const mode of i % 2 ? ["hit", "bypass"] : ["bypass", "hit"]) {
      const start = performance.now();
      const response = await req(
        "/api/v1/version",
        "198.51.100." + (i + 1),
        mode === "bypass" ? { "Cache-Control": "no-cache" } : {},
      );
      assert.equal(response.status, 200);
      await response.arrayBuffer();
      timings[mode].push(performance.now() - start);
    }
  }
  for (const [mode, values] of Object.entries(timings)) {
    values.sort((a, b) => a - b);
    console.log("Local " + mode + " p95=" + values[18].toFixed(2) + "ms (20 requests)");
  }
  console.log(
    "PASS: named Cache API storage, local invalidation, bypass, fresh CORS/request IDs, rate limits, no-store health and exact immutable static asset headers",
  );
} finally {
  await mf.dispose();
}
