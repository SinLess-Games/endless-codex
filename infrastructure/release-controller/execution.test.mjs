import { test } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { executeIfCompatible } from "./execution.mjs";
import { compatibilityManifest } from "./compatibility.mjs";
const version = "63cfac5d-3d06-4e78-b88e-6757bc5fa4ba";
const files = new Map([
  ["client/index.html", Buffer.from("page")],
  [
    "endless_codex/release-migrations.sha256",
    Buffer.from("a".repeat(64) + "  migrations/0001.sql"),
  ],
]);
function fixture() {
  const calls = [];
  return {
    calls,
    files,
    baseline: { version, manifest: compatibilityManifest(files) },
    candidate: { status: "waiting_owner_approval", commit: "a".repeat(40) },
    api: async () => ({ deployments: [{ versions: [{ version_id: version, percentage: 100 }] }] }),
    probe: async () => ({ verified: true }),
    claimRelease: async () => calls.push("claimed"),
    record: async () => {},
    rollout: async () => {
      calls.push("rollout");
      return { candidate: "candidate", previous: version };
    },
  };
}
test("only executes after compatible live baseline and exclusive approval claim", async () => {
  const f = fixture();
  assert.equal((await executeIfCompatible(f)).status, "complete");
  assert.deepEqual(f.calls, ["claimed", "rollout"]);
});
test("blocks missing baseline, changed assets, incorrect active version, and unhealthy prior version", async () => {
  for (const change of [
    { baseline: null },
    { files: new Map([...files, ["client/index.html", Buffer.from("changed")]]) },
    {
      api: async () => ({
        deployments: [
          { versions: [{ version_id: "3a64d42d-f525-4274-818d-c99a804bf86a", percentage: 100 }] },
        ],
      }),
    },
    { probe: async () => ({ verified: false }) },
  ]) {
    const f = fixture();
    assert.notEqual((await executeIfCompatible({ ...f, ...change })).status, "complete");
    assert.deepEqual(f.calls, []);
  }
});
