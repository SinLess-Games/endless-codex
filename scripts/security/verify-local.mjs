// Run after pnpm build. Local bundled Worker security smoke; no live services.
import assert from "node:assert/strict";
import { withinRateLimitWindow } from "./rate-limit-window.mjs";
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
const origin = "https://endless-codex.com";
const health = "/api/v1/health";
const base = {
  modules: true,
  script,
  compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags,
  outboundService: () => {
    throw new Error("Outbound network prohibited");
  },
};
const rate = (id, limit) => ({ namespace_id: id, simple: { limit, period: 60 } });
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port: 0,
    cf: false,
    workers: [
      {
        ...base,
        name: "security-local",
        bindings: { APP_ENV: "production", LOG_LEVEL: "error" },
        ratelimits: {
          ANONYMOUS_RATE_LIMITER: rate("security-anon", 10),
          HEALTH_RATE_LIMITER: rate("security-health", 60),
        },
      },
      { ...base, name: "security-unbound", bindings: { APP_ENV: "production" } },
      { ...base, name: "security-invalid", bindings: { APP_ENV: "invalid-test-fixture" } },
      {
        ...base,
        name: "security-broken",
        bindings: { APP_ENV: "production", HEALTH_RATE_LIMITER: "not-a-limiter" },
      },
    ],
  }),
);
let ip = 1;
const request = (path = health, init = {}, fixedIp) =>
  mf.dispatchFetch(origin + path, {
    ...init,
    headers: { "CF-Connecting-IP": fixedIp ?? "192.0.2." + ip++, ...init.headers },
  });
async function check(response, status) {
  assert.equal(response.status, status, "unexpected status");
  for (const [name, value] of Object.entries({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
  }))
    assert.equal(response.headers.get(name), value);
  assert.ok(response.headers.get("x-request-id"));
  assert.equal(response.headers.get("access-control-allow-credentials"), null);
  assert.equal(response.headers.get("set-cookie"), null);
  const text = await response.text();
  assert.ok(!text.includes("invalid-test-fixture"));
  return text;
}
try {
  await check(await request(), 200);
  const get = await request(health, { headers: { Origin: "https://foreign.example" } });
  assert.equal(get.headers.get("access-control-allow-origin"), null);
  assert.match(get.headers.get("vary"), /Origin/i);
  await check(get, 200);
  for (const allowed of [origin, "http://tauri.localhost", "tauri://localhost"]) {
    const res = await request(health, {
      method: "OPTIONS",
      headers: {
        Origin: allowed,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,authorization",
      },
    });
    assert.equal(res.headers.get("access-control-allow-origin"), allowed);
    assert.match(res.headers.get("vary"), /Access-Control-Request-Headers/i);
    await check(res, 204);
    await check(
      await request(health, {
        method: "POST",
        headers: {
          Origin: allowed,
          "Sec-Fetch-Site": allowed === origin ? "same-origin" : "cross-site",
        },
        body: "{}",
      }),
      405,
    );
  }
  for (const headers of [
    {},
    { Origin: "null" },
    { Origin: "https://foreign.example" },
    { "Sec-Fetch-Site": "same-site" },
    { Referer: "https://foreign.example", "Sec-Fetch-Site": "same-origin" },
  ]) {
    await check(await request(health, { method: "POST", headers }), 403);
  }
  await check(
    await request(health, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "x-unapproved",
      },
    }),
    403,
  );
  await check(
    await request(health, {
      method: "OPTIONS",
      headers: { Origin: "http://127.0.0.1:5173", "Access-Control-Request-Method": "GET" },
    }),
    403,
  );
  // Actual body with a known length and a streamed body without length.
  const size = 1024 * 1024;
  await check(
    await request(health, { method: "POST", headers: { Origin: origin }, body: "x".repeat(size) }),
    405,
  );
  await check(
    await request(health, {
      method: "POST",
      headers: { Origin: origin },
      body: "x".repeat(size + 1),
    }),
    413,
  );
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(size));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
  });
  await check(
    await request(health, {
      method: "DELETE",
      headers: { Origin: origin },
      body: stream,
      duplex: "half",
    }),
    413,
  );
  const batch = "/api/v1/trpc/" + Array(11).fill("system.ping").join("%2C") + "?batch=1";
  await check(await request(batch), 400);
  const valid = "/api/v1/trpc/system.ping%2Csystem.version?batch=1&input=%7B%7D";
  const body = JSON.parse(await check(await request(valid), 200));
  assert.equal(body.length, 2);
  // Weighted limiter: two requests of five procedures use a quota of ten.
  const weighted =
    "/api/v1/trpc/" + Array(5).fill("system.ping").join("%2C") + "?batch=1&input=%7B%7D";
  const { quotaIp, first, second, denied } = await withinRateLimitWindow(async (attempt) => {
    const quotaIp = "192.0.2." + (220 + attempt);
    const first = await request(weighted, {}, quotaIp);
    const second = await request(weighted, {}, quotaIp);
    const denied = await request(
      "/api/v1/version",
      { headers: { "X-Forwarded-For": "198.51.100.9" } },
      quotaIp,
    );
    return { quotaIp, first, second, denied };
  });
  await check(first, 200);
  await check(second, 200);
  assert.equal(denied.headers.get("retry-after"), "60");
  await check(denied, 429);
  await check(await request(health, {}, quotaIp), 200);
  await check(await request("/api/v1/version"), 200);
  for (const [name, status] of [
    ["security-unbound", 503],
    ["security-invalid", 500],
    ["security-broken", 503],
  ]) {
    const worker = await mf.getWorker(name);
    await check(
      await worker.fetch(origin + health, { headers: { "CF-Connecting-IP": "192.0.2.1" } }),
      status,
    );
  }
  console.log(
    "PASS: bundled Worker security headers, CORS, origin guard, bounded bodies, encoded batch counts, weighted limiter and failure isolation",
  );
} finally {
  await mf.dispose();
}
