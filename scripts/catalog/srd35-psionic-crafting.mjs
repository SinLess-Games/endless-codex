import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitBlobHash, pin, sourceCommit } from "./srd35-spells.mjs";
import assert from "node:assert/strict";
export function psionicCraftRecords(dir) {
  assert.equal(
    gitBlobHash(readFileSync(join(dir, "PsionicItems.md"))),
    "3869d6ffc40eabf9a323eb2d6b8d82def3e2dd98",
  );
  const source = {
    key: "revised-srd-35-psionic-items",
    locator:
      "https://github.com/katekorsaro/dnd3.5e-srd/blob/" +
      sourceCommit +
      "/02.conversion/PsionicItems.md",
    license: "ogl-1.0a",
    attributionKey: "revised-srd-35-core",
  };
  const item = (id, name, cat, gp, recipe, max) => ({
    schemaVersion: 1,
    kind: "magic-item",
    id,
    revision: 1,
    ruleset: pin,
    name,
    metadata: { visibility: "catalog", tags: ["srd35", "psionic", "crafting"], source },
    data: {
      category: cat,
      price: { amount: gp, denomination: "gp" },
      ...(max ? { maximumCharges: max } : {}),
    },
    extension: { dnd35PsionicCraftRecipe: { category: cat, marketCopper: gp * 100, ...recipe } },
  });
  const records = [];
  for (let n = 1; n <= 17; n += 2)
    records.push(
      item(
        "srd35-cognizance-crystal-" + n,
        "Cognizance Crystal (" + n + " PP)",
        "cognizance-crystal",
        1000 * ((n + 1) / 2) ** 2,
        { capacity: n, minimumManifester: n, powers: [] },
      ),
    );
  for (const power of ["energy-ray", "mind-thrust", "vigor"]) {
    for (const ml of [1, 3, 5])
      records.push(
        item(
          "srd35-dorje-" + power + "-ml-" + ml,
          "Dorje of " + power.replaceAll("-", " ") + " (ML " + ml + ")",
          "dorje",
          750 * ml,
          {
            capacity: 50,
            minimumManifester: ml,
            powers: [{ id: "srd35-power-" + power, level: 1, points: ml }],
          },
          50,
        ),
      );
  }
  return records;
}
