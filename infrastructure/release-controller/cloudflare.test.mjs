import { test } from "node:test";
import assert from "node:assert/strict";
import { currentStable, setTraffic } from "./cloudflare.mjs";

const stable = "63cfac5d-3d06-4e78-b88e-6757bc5fa4ba";
const candidate = "3a64d42d-f525-4274-818d-c99a804bf86a";
test("reads stable deployment and verifies every allocation after mutation", async () => {
  let active = [{ version_id: stable, percentage: 100 }];
  const api = async (_path, method, body) => {
    if (method === "POST") {
      active = body.versions;
      return {};
    }
    return { deployments: [{ versions: active }] };
  };
  assert.equal(await currentStable(api), stable);
  await setTraffic(api, [
    { version: stable, percent: 90 },
    { version: candidate, percent: 10 },
  ]);
  await assert.rejects(currentStable(api), /exactly one/);
  await setTraffic(api, [{ version: stable, percent: 100 }]);
  assert.equal(await currentStable(api), stable);
});
test("rejects invalid percentages and unconfirmed provider changes", async () => {
  const api = async () => ({
    deployments: [{ versions: [{ version_id: stable, percentage: 100 }] }],
  });
  await assert.rejects(setTraffic(api, [{ version: candidate, percent: 99 }]), /Invalid/);
  await assert.rejects(setTraffic(api, [{ version: candidate, percent: 100 }]), /readback/);
});
