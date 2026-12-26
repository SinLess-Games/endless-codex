import { test } from "node:test";
import assert from "node:assert/strict";
import { variantFeats } from "./srd35-variant-feats.mjs";
test("variant manifest contains distinct pinned reference-only feats", () => {
  const rows = variantFeats();
  assert.equal(rows.length, 34);
  assert.equal(new Set(rows.map((r) => r.id)).size, 34);
  assert.equal(rows.filter((r) => r.data.categories.includes("spelltouched")).length, 17);
  assert.equal(rows.filter((r) => r.data.categories.includes("weapon-group")).length, 17);
  assert.ok(
    rows.every(
      (r) =>
        r.extension.srd35Source.mechanicsStatus === "reference-only" &&
        r.extension.srd35Source.manifestDigest.length === 64 &&
        r.metadata.source.attributionKey === "hypertext-d20-srd-nine-entry",
    ),
  );
  assert.deepEqual(rows.find((r) => r.name === "Weapon Group (Exotic Weapons)").data.requirements, [
    { kind: "base-attack", minimum: 1 },
  ]);
  assert.deepEqual(variantFeats(), rows);
});
