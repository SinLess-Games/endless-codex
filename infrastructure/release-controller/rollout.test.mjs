import { test } from "node:test";
import assert from "node:assert/strict";
import { executeApprovedRollout } from "./rollout.mjs";

const previous = "63cfac5d-3d06-4e78-b88e-6757bc5fa4ba";
const candidate = "3a64d42d-f525-4274-818d-c99a804bf86a";
function fixture() {
  let versions = [{ version_id: previous, percentage: 100 }];
  const records = [],
    traffic = [];
  const api = async (_path, method, body) => {
    if (method === "POST") {
      versions = body.versions;
      traffic.push(versions);
      return {};
    }
    return { deployments: [{ versions }] };
  };
  return {
    api,
    traffic,
    records,
    record: async (x) => records.push(x),
    upload: async () => candidate,
    probe: async () => ({ verified: true }),
    compatibility: { schema: true, assets: true },
    commit: "a".repeat(40),
  };
}
test("progresses through approved traffic stages and persists before changes", async () => {
  const f = fixture();
  await executeApprovedRollout(f);
  assert.deepEqual(
    f.traffic.map((x) => x.find((v) => v.version_id === candidate).percentage),
    [0, 10, 25, 50, 100],
  );
  assert.equal(f.records.at(-1).phase, "complete");
});
test("failed evidence rolls back and verifies previous version", async () => {
  const f = fixture();
  await assert.rejects(
    executeApprovedRollout({
      ...f,
      probe: async (version, percent) => ({ verified: version === previous || percent < 25 }),
    }),
    /prior version restored/,
  );
  assert.deepEqual(f.traffic.at(-1), [{ version_id: previous, percentage: 100 }]);
  assert.equal(f.records.at(-1).phase, "rolled_back");
});
test("refuses incompatible schema and assets before any traffic mutation", async () => {
  const f = fixture();
  await assert.rejects(
    executeApprovedRollout({ ...f, compatibility: { schema: false, assets: true } }),
    /compatibility/,
  );
  assert.equal(f.traffic.length, 0);
});

test("interrupted rollout rolls back only known versions and never overwrites external deployment", async () => {
  const { rollbackOwned } = await import("./rollout.mjs");
  const f = fixture();
  const args = { ...f, previous, candidate };
  await f.api("", "POST", {
    versions: [
      { version_id: previous, percentage: 50 },
      { version_id: candidate, percentage: 50 },
    ],
  });
  await rollbackOwned(args);
  assert.equal(f.records.at(-1).phase, "rolled_back");
  assert.deepEqual(f.traffic.at(-1), [{ version_id: previous, percentage: 100 }]);
  await f.api("", "POST", {
    versions: [{ version_id: "aaaaaaa1-aaaa-aaaa-aaaa-aaaaaaaaaaaa", percentage: 100 }],
  });
  const before = f.traffic.length;
  await assert.rejects(rollbackOwned(args), /manual recovery/);
  assert.equal(f.traffic.length, before);
});
