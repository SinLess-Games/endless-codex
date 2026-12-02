import assert from "node:assert/strict";
import { test } from "node:test";
import { releaseTarget } from "./release-target.mjs";

const input = (tag, packageVersion = "0.2.0", protectedRef = true) => ({
  ref: "refs/tags/" + tag,
  packageVersion,
  protectedRef,
});

test("stable tags select only production and require approval", () => {
  assert.deepEqual(releaseTarget(input("v0.2.0")), {
    tag: "v0.2.0",
    version: "0.2.0",
    environment: "production",
    terraformTarget: "prod",
    workerName: "endless-codex",
    hostname: "endless-codex.com",
    requiresProductionApproval: true,
  });
});
test("development tags select only development", () => {
  assert.deepEqual(releaseTarget(input("v0.2.0-dev.7")), {
    tag: "v0.2.0-dev.7",
    version: "0.2.0",
    environment: "development",
    terraformTarget: "dev",
    workerName: "endless-codex-dev",
    hostname: "dev.endless-codex.com",
    requiresProductionApproval: false,
  });
  assert.equal(releaseTarget(input("v0.2.0-dev.7", "0.2.0-dev.7")).environment, "development");
});
test("rejects ambiguous, malformed, or unsupported tags", () => {
  for (const tag of [
    "0.2.0",
    "v0.02.0",
    "v0.2.0-rc.1",
    "v0.2.0-dev.0",
    "v0.2.0-dev.01",
    "v0.2.0+build",
    "v0.2.0\n",
    "v0.2.0-dev.1;echo",
  ]) {
    assert.throws(() => releaseTarget(input(tag)));
  }
});
test("rejects branches, unprotected refs and mismatched source versions", () => {
  assert.throws(() => releaseTarget({ ...input("v0.2.0"), ref: "refs/heads/master" }));
  assert.throws(() => releaseTarget(input("v0.2.0", "0.2.0", false)));
  assert.throws(() => releaseTarget(input("v0.2.0", "0.1.0")));
  assert.throws(() => releaseTarget(input("v0.2.0", "0.2.0-dev.1")));
  assert.throws(() => releaseTarget(input("v0.2.0-dev.1", "0.2.0-dev.2")));
});
