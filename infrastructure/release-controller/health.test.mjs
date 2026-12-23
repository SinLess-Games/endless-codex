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
