// Build with synthetic public collector settings before running. Every outbound
// browser request is intercepted; no user data or credentials are exported.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve("dist/client");
const collector = "https://faro-collector-example.grafana.net/collect/local-smoke";
const server = createServer(async (req, res) => {
  const path = resolve(
    root,
    "." + new URL(req.url, "http://localhost").pathname.replace(/^\/(?:features)?$/, "/index.html"),
  );
  if (!path.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const types = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".svg": "image/svg+xml",
      ".woff2": "font/woff2",
    };
    res.writeHead(200, { "Content-Type": types[extname(path)] ?? "application/octet-stream" });
    res.end(await readFile(path));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.FARO_TEST_CHROMIUM ? { executablePath: process.env.FARO_TEST_CHROMIUM } : {}),
  });
  const context = await browser.newContext({ serviceWorkers: "block" });
  const requests = [];
  const unexpected = [];
  await context.route("**/*", async (route) => {
    const req = route.request();
    if (req.url().startsWith(origin + "/")) return route.continue();
    if (req.url() !== collector) {
      unexpected.push(req.url().split("/").slice(0, 3).join("/"));
      return route.abort();
    }
    if (req.method() === "OPTIONS")
      return route.fulfill({
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "content-type, x-faro-session-id",
        },
      });
    requests.push({ body: req.postDataJSON(), headers: req.headers() });
    return route.fulfill({ status: 202, headers: { "Access-Control-Allow-Origin": origin } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  const privacyDialog = page.getByRole("dialog", { name: "Endless Codex" });
  const openPrivacy = async () => {
    await page.getByRole("button", { name: "More & privacy" }).click();
    await privacyDialog.waitFor({ state: "visible" });
  };
  // A focused tooltip can consume Escape before the modal receives it.
  // Use the actual close control and wait for the modal to release the page.
  const closePrivacy = async () => {
    await privacyDialog.getByRole("button", { name: "Close dialog", exact: true }).click();
    await privacyDialog.waitFor({ state: "hidden" });
  };
  await openPrivacy();
  const allow = page.getByRole("button", { name: "Allow performance analytics" });
  await allow.waitFor();
  await page.waitForTimeout(600);
  assert.equal(requests.length, 0, "No sends before opt-in");
  await allow.click();
  const stop = page.getByRole("button", { name: "Stop sharing performance analytics" });
  await stop.waitFor();
  assert.match(await page.getByRole("status").textContent(), /Sharing is allowed/);
  // Buffered navigation/FCP timing is reported after consent. Wait for a
  // genuine SDK measurement, not a manual synthetic transport call.
  for (let i = 0; i < 50 && !requests.length; i++) await page.waitForTimeout(100);
  assert.ok(requests.length > 0, "SDK produced at least one real Web Vitals measurement");
  for (const { body, headers } of requests) {
    assert.deepEqual(Object.keys(body).sort(), ["measurements", "meta"]);
    assert.deepEqual(Object.keys(body.meta).sort(), ["app", "sdk"]);
    assert.equal(body.meta.app.environment, "test");
    assert.equal(body.meta.app.name, "endless-codex-web");
    assert.equal(body.meta.sdk.name, "faro");
    assert.match(body.meta.sdk.version, /^\d+\.\d+\.\d+/);
    assert.match(
      headers["x-faro-session-id"],
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    assert.equal(headers["x-faro-session-id"], requests[0].headers["x-faro-session-id"]);
    assert.ok(!headers.cookie && !headers.referer && !headers.authorization);
    for (const value of body.measurements) {
      assert.deepEqual(Object.keys(value).sort(), ["timestamp", "type", "values"]);
      assert.equal(value.type, "web-vitals");
      for (const [key, number] of Object.entries(value.values)) {
        assert.ok(["cls", "fcp", "inp", "lcp", "ttfb"].includes(key));
        assert.ok(Number.isFinite(number) && number >= 0);
      }
    }
  }
  await stop.click();
  assert.equal(await allow.isDisabled(), true);
  assert.match(await page.getByRole("status").textContent(), /Sharing stopped/);
  const count = requests.length;
  await closePrivacy();
  await openPrivacy();
  assert.equal(await allow.isDisabled(), true, "Withdrawal survives dialog remount");
  await closePrivacy();
  await page.getByRole("link", { name: "Explore Features" }).click();
  await page.getByRole("heading", { name: "Features", exact: true }).waitFor();
  await page.waitForTimeout(600);
  await page.goto(origin);
  await openPrivacy();
  await allow.waitFor();
  await page.reload();
  await openPrivacy();
  await allow.waitFor();
  await page.waitForTimeout(500);
  assert.equal(
    requests.length,
    count,
    "Withdrawal and reload send no further measurements without consent",
  );
  await allow.click();
  await stop.waitFor();
  for (let i = 0; i < 50 && requests.length === count; i++) await page.waitForTimeout(100);
  assert.ok(requests.length > count, "New page produces new measurements after opt-in");
  for (const request of requests.slice(count)) {
    assert.notEqual(request.headers["x-faro-session-id"], requests[0].headers["x-faro-session-id"]);
  }
  await stop.click();
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log(
    "PASS: no pre-consent sends; real SDK measurements sanitized; opt-out and reload prevent sends.",
  );
  console.log("Verified", count, "intercepted Faro request(s). No external delivery.");
  await context.close();
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
