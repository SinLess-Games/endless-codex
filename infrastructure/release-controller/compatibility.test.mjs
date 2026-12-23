import { test } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { compatibilityManifest, compareCompatibility } from "./compatibility.mjs";
const migration = "a".repeat(64) + "  migrations/0001.sql";
const files = new Map([
  ["client/index.html", Buffer.from("homepage")],
  ["endless_codex/release-migrations.sha256", Buffer.from(migration)],
]);
test("accepts only unchanged assets and migration declarations", () => {
  const old = compatibilityManifest(files);
  assert.deepEqual(compareCompatibility(old, old), { schema: true, assets: true });
  const changed = new Map(files);
  changed.set("client/index.html", Buffer.from("different"));
  assert.deepEqual(compareCompatibility(old, compatibilityManifest(changed)), {
    schema: true,
    assets: false,
  });
  changed.set("endless_codex/release-migrations.sha256", Buffer.from(migration.replace(/^a/, "b")));
  assert.deepEqual(compareCompatibility(old, compatibilityManifest(changed)), {
    schema: false,
    assets: false,
  });
  assert.deepEqual(compareCompatibility(null, old), { schema: false, assets: false });
});
