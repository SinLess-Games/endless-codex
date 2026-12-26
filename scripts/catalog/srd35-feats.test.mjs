import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFeats } from "./srd35-feats.mjs";
test("typed feat prerequisites retained, original prose omitted, protected names rejected", () => {
  const rows = parseFeats(
    "Feats",
    `### Original Feat [General]
**Prerequisites:** Str 13, base attack bonus +2, another condition.
**Benefit:** Original fixture prose.
**Special:** A fighter may select this as a fighter bonus feat.
### Mind Flayer Secret [General]
**Benefit:** Excluded.
`,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "srd35-feat-original-feat");
  assert.deepEqual(rows[0].data.requirements, [
    { kind: "ability", ability: "str", minimum: 13 },
    { kind: "base-attack", minimum: 2 },
  ]);
  assert.ok(rows[0].data.fighterBonus);
  assert.ok(!JSON.stringify(rows).includes("Original fixture prose"));
});
test("multiple epic classifications and repeatability are preserved", () => {
  const rows = parseFeats(
    "EpicFeats",
    `ORIGINAL FEAT \\[DIVINE\\]\\[EPIC\\]
**Benefit:** Fixture.
**Special:** You can gain this feat multiple times.`,
  );
  assert.deepEqual(rows[0].data.categories, ["epic", "divine"]);
  assert.equal(rows[0].data.repeatable, true);
});
