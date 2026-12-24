import { test } from "node:test";
import assert from "node:assert/strict";
import { probeVersion } from "./health.mjs";
const version = "63cfac5d-3d06-4e78-b88e-6757bc5fa4ba";
const healthy = {
  service: "endless-codex",
  checks: {
    runtime: { status: "ok" },
    database: { status: "ok" },
    kv: { status: "ok" },
    queues: { status: "unknown" },
  },
};
const response = (id = version, body = healthy, status = 200) =>
  new globalThis.Response(JSON.stringify(body), {
    status,
    headers: { "X-Endless-Codex-Worker-Version": id },
  });
test("requires actual provider identity, not just an override request", async () => {
  const result = await probeVersion(version, async (url, options) => {
    assert.equal(url, "https://endless-codex.com/api/v1/health/detailed");
    assert.equal(
      options.headers["Cloudflare-Workers-Version-Overrides"],
      'endless-codex="' + version + '"',
    );
    return response();
  });
  assert.equal(result.verified, true);
  assert.equal((await probeVersion(version, async () => response("different"))).verified, false);
});
test("rejects unhealthy dependencies, failed status and network errors", async () => {
  const bad = { ...healthy, checks: { ...healthy.checks, database: { status: "unknown" } } };
  for (const mock of [
    async () => response(version, bad),
    async () => response(version, healthy, 503),
    async () => {
      throw Error("network");
    },
  ])
    assert.equal((await probeVersion(version, mock)).verified, false);
});

test("rejects SPA fallbacks, wrong version, and nonmatching asset bytes", async () => {
  const { probeRelease } = await import("./health.mjs");
  const { sha256 } = await import("./artifact.mjs");
  const manifest = {
    assets: {
      "client/index.html": sha256("homepage"),
      "client/assets/chunk.js": sha256("export default 1"),
    },
  };
  const mock = async (url) => {
    if (url.endsWith("/detailed")) return response();
    if (url.endsWith("/chunk.js"))
      return new globalThis.Response("export default 1", {
        headers: { "Content-Type": "application/javascript" },
      });
    return new globalThis.Response("homepage");
  };
  assert.equal((await probeRelease(version, manifest, mock)).verified, true);
  for (const bad of [
    async (url) =>
      url.endsWith("/chunk.js")
        ? new globalThis.Response("homepage", { headers: { "Content-Type": "text/html" } })
        : mock(url),
    async (url) =>
      url.endsWith("/chunk.js")
        ? new globalThis.Response("export default 2", {
            headers: { "Content-Type": "application/javascript" },
          })
        : mock(url),
    async (url) => (url.endsWith("/detailed") ? response("wrong") : mock(url)),
  ])
    assert.equal((await probeRelease(version, manifest, bad)).verified, false);
});
