// Built browser and desktop-origin simulation against the actual local Worker.
// All browser requests are intercepted; no production network or secrets.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const root = new URL("../../", import.meta.url);
const config = JSON.parse(
  await readFile(new URL("dist/endless_codex/wrangler.json", root), "utf8"),
);
const script = await readFile(new URL("dist/endless_codex/index.js", root), "utf8");
const tauri = JSON.parse(await readFile(new URL("src-tauri/tauri.conf.json", root), "utf8"));
const csp = Object.entries(tauri.app.security.csp)
  .map(([key, value]) => key + " " + value)
  .join("; ");
const production = "https://endless-codex.com";
const desktop = "http://tauri.localhost";
const api = "/api/v1/trpc";
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port: 0,
    cf: false,
    workers: [
      {
        name: "trpc-local",
        modules: true,
        script,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        bindings: { APP_ENV: "test", LOG_LEVEL: "error" },
        ratelimits: {
          ANONYMOUS_RATE_LIMITER: { namespace_id: "trpc-anon", simple: { limit: 60, period: 60 } },
          HEALTH_RATE_LIMITER: { namespace_id: "trpc-health", simple: { limit: 120, period: 60 } },
        },
        assets: {
          directory: fileURLToPath(new URL("dist/client/", root)),
          run_worker_first: config.assets.run_worker_first,
          routerConfig: {
            has_user_worker: true,
            static_routing: { user_worker: config.assets.run_worker_first },
          },
          assetConfig: { not_found_handling: config.assets.not_found_handling },
        },
        outboundService: () => {
          throw new Error("Outbound network prohibited");
        },
      },
    ],
  }),
);
let browser;
try {
  const local = (await mf.ready).origin;
  const headers = { "CF-Connecting-IP": "192.0.2.1" };
  const dispatch = (path, init = {}) =>
    mf.dispatchFetch(local + path, { ...init, headers: { ...headers, ...init.headers } });
  const navigation = { headers: { "Sec-Fetch-Mode": "navigate", Accept: "text/html" } };
  const spa = await dispatch("/campaigns/local-fixture", navigation);
  assert.equal(spa.status, 200);
  assert.match(await spa.text(), /id="root"/);
  for (const path of ["/api/unknown", "/api/v1/missing"]) {
    const res = await dispatch(path, navigation);
    assert.equal(res.status, 404);
    assert.match(res.headers.get("content-type"), /application\/json/);
    assert.doesNotMatch(await res.text(), /<html/i);
  }
  const ids = [];
  for (const path of [api + "/system.ping", api + "/system.version"]) {
    const res = await dispatch(path);
    assert.equal(res.status, 200);
    ids.push(res.headers.get("x-request-id"));
    assert.ok((await res.json()).result.data);
  }
  assert.ok(ids.every(Boolean) && ids[0] !== ids[1]);
  for (const origin of ["tauri://localhost", desktop]) {
    const res = await dispatch(api + "/system.version", { headers: { Origin: origin } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), origin);
    const preflight = await dispatch(api + "/system.version", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  }
  const bad = await dispatch(
    api +
      "/system.ping?input=" +
      encodeURIComponent(JSON.stringify({ unexpected: "private-fixture" })),
  );
  assert.equal(bad.status, 400);
  const error = await bad.json();
  assert.equal(error.error.data.code, "BAD_REQUEST");
  assert.equal(error.error.data.requestId, bad.headers.get("x-request-id"));
  assert.ok(!JSON.stringify(error).includes("private-fixture"));
  assert.ok(!("stack" in error.error.data));
  console.log(
    "PASS: actual workerd SPA/API routing, version contract, CORS/preflight and sanitized correlation",
  );
  browser = await chromium.launch({
    headless: true,
    ...(process.env.TRPC_TEST_CHROMIUM ? { executablePath: process.env.TRPC_TEST_CHROMIUM } : {}),
  });
  for (const packaged of [false, true]) {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const pageOrigin = packaged ? desktop : local;
    const apiOrigin = packaged ? production : local;
    if (packaged)
      await context.addInitScript(() => {
        globalThis.isTauri = true;
      });
    const calls = [];
    const unexpected = [];
    let fail = false;
    await context.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const isApi = url.pathname.startsWith("/api/");
      if ((isApi && url.origin !== apiOrigin) || (!isApi && url.origin !== pageOrigin)) {
        unexpected.push(url.origin);
        return route.abort();
      }
      if (isApi) {
        calls.push({ method: req.method(), path: url.pathname, origin: req.headers().origin });
        if (fail) return route.abort();
      }
      const response = await dispatch(url.pathname + url.search, {
        method: req.method(),
        headers: await req.allHeaders(),
      });
      const resultHeaders = Object.fromEntries(response.headers);
      delete resultHeaders["content-encoding"];
      delete resultHeaders["content-length"];
      if (packaged && !isApi && req.isNavigationRequest())
        resultHeaders["content-security-policy"] = csp;
      return route.fulfill({
        status: response.status,
        headers: resultHeaders,
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto(pageOrigin);
    const button = page.getByRole("button", { name: "Check API connection" });
    await button.waitFor();
    assert.equal(calls.length, 0);
    await button.click();
    await page
      .getByTestId("api-connection")
      .getByText(/Connected: v1, server/)
      .waitFor();
    const get = calls.filter((call) => call.method === "GET");
    assert.equal(get.length, 1);
    assert.match(decodeURIComponent(get[0].path), /system\.(ping|version),system\.(ping|version)/);
    if (packaged) assert.equal(get[0].origin, desktop);
    fail = true;
    await button.click();
    await page.getByText("API unavailable. Try again.", { exact: true }).waitFor();
    fail = false;
    await button.click();
    await page.getByText(/Connected: v1, server/).waitFor();
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      "PASS: " +
        (packaged ? "simulated Tauri Chromium origin/CSP" : "same-origin browser") +
        " typed batched diagnostic, failure and recovery",
    );
  }
} finally {
  await browser?.close();
  await mf.dispose();
}
