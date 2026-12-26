import { test } from "node:test";
import assert from "node:assert/strict";
import { parseMagic } from "./srd35-magic.mjs";
test("merges wondrous probability tiers without duplicate item or price mutation", () => {
  const rows = parseMagic(
    "MagicItemsV.md",
    `Table: Minor Wondrous Items
| d% | Item | Market Price |
|---|---|---|
| 01 | Original cloak | 2,000 gp |
Table: Major Wondrous Items
| d% | Item | Market Price |
|---|---|---|
| 01 | Original cloak | 2,000 gp |`,
  );
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].data.treasureTiers, ["minor", "major"]);
  assert.equal(rows[0].data.price.amount, 2000);
  assert.ok(rows[0].data.traits.includes("reference-only"));
  assert.throws(() =>
    parseMagic(
      "MagicItemsV.md",
      `Table: Minor Wondrous Items
| 01 | Original cloak | 2 gp |
Table: Major Wondrous Items
| 01 | Original cloak | 3 gp |`,
    ),
  );
});
test("artifact ranks and uniqueness are distinct from minor/major treasure tiers", () => {
  const rows = parseMagic(
    "MagicItemsVI.md",
    `### Minor Artifacts
**Original minor relic:** A fictional item.
MAJOR ARTIFACTS
**Original major relic:** Another fictional item.
**Mind flayer relic:** Excluded proper name.`,
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].data.artifactRank, "minor");
  assert.equal(rows[0].data.unique, false);
  assert.equal(rows[1].data.artifactRank, "major");
  assert.equal(rows[1].data.unique, true);
  assert.deepEqual(rows[1].data.treasureTiers, []);
  assert.equal(rows[1].data.price, undefined);
});
test("retains fractional gold prices and independent arcane/divine scroll rank", () => {
  const rows = parseMagic(
    "MagicItemsIV.md",
    `Table: Arcane Spell Scrolls
0-Level Arcane Spells
| 01 | Original spell | 12 gp 5 sp |
Table: Divine Spell Scrolls
1st-Level Divine Spells
| 01 | Original spell | 25 gp |`,
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].data.price, { amount: 125, denomination: "sp" });
  assert.notEqual(rows[0].id, rows[1].id);
  assert.equal(rows[0].kind, "consumable");
});
