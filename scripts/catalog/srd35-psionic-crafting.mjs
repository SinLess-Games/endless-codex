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
    extension: {
      dnd35PsionicCraftRecipe: {
        category:
          cat === "psionic-arms-and-armor"
            ? "arms-and-armor"
            : cat === "psionic-construct"
              ? "construct"
              : cat,
        marketCopper: gp * 100,
        ...recipe,
      },
    },
  });
  const records = [
    item("srd35-crystal-mask-of-detection", "Crystal Mask of Detection", "universal", 10000, {
      minimumManifester: 7,
      powers: [],
      skillPrerequisites: [{ skillId: "search", ranks: 10 }],
    }),
  ];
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
  // Licensed fixed-price crown and reviewed enhancement/construct recipes.
  records.push(
    item("srd35-psicrown-astral-legion", "Psicrown of Astral Legion", "psicrown", 47250, {
      minimumManifester: 18,
      capacity: 900,
      powers: [{ id: "srd35-power-astral-construct", level: 1, points: 17 }],
    }),
  );
  for (const [base, amount] of [
    ["weapon-longsword", 315],
    ["armor-chain-shirt", 250],
  ]) {
    for (let n = 1; n <= 5; n++) {
      const fee = (base.startsWith("weapon") ? 2000 : 1000) * n * n;
      const rec = item(
        "srd35-psionic-" + base + "-plus-" + n,
        "Psionic " + base.slice(base.indexOf("-") + 1) + " +" + n,
        "psionic-arms-and-armor",
        amount + fee,
        {
          minimumManifester: Math.max(5, 3 * n),
          basePriceCopper: fee * 100,
          baseItemId: "srd35-masterwork-" + base,
          powers: [],
        },
      );
      rec.revision = 2;
      rec.extension.enhancement = n;
      rec.data.baseItem = {
        kind: base.startsWith("weapon") ? "weapon" : "armor",
        id: "srd35-" + base,
        revision: 1,
        ruleset: pin,
      };
      rec.data.casterLevel = Math.max(5, 3 * n);
      records.push(rec);
    }
  }
  assert.equal(
    gitBlobHash(readFileSync(join(dir, "PsionicMonsters.md"))),
    "0b057e6a1ddcd387082fe9d15451a0fb44254a71",
  );
  const killer = item("srd35-crafted-psion-killer", "Psion-Killer", "psionic-construct", 150000, {
    minimumManifester: 16,
    basePriceCopper: 14200000,
    extraMaterialCopper: 800000,
    constructHp: 112,
    powers: [
      { id: "srd35-power-bend-reality", level: 8, points: 15 },
      { id: "srd35-power-dispel-psionics", level: 3, points: 5 },
      { id: "srd35-power-fabricate-psionic", level: 4, points: 7 },
      { id: "srd35-power-mind-seed", level: 8, points: 15 },
    ],
  });
  killer.metadata.source = {
    ...source,
    locator: source.locator.replace("PsionicItems.md", "PsionicMonsters.md"),
  };
  records.push(killer);
  assert.equal(
    gitBlobHash(readFileSync(join(dir, "MonstersG.md"))),
    "e0f63ec12c49d16dcf1cf9463f9666e33414bf4c",
  );
  records.push({
    schemaVersion: 1,
    kind: "magic-item",
    id: "srd35-crafted-clay-golem",
    revision: 1,
    ruleset: pin,
    name: "Clay Golem",
    metadata: {
      visibility: "catalog",
      tags: ["srd35", "construct", "crafting"],
      source: { ...source, locator: source.locator.replace("PsionicItems.md", "MonstersG.md") },
    },
    data: { category: "construct", price: { amount: 40000, denomination: "gp" } },
    extension: {
      dnd35CraftRecipe: {
        family: "construct",
        basePriceCopper: 4000000,
        minimumCasterLevel: 11,
        constructHp: 90,
        constructMaterialCopper: 2150000,
        constructExperience: 1540,
        prerequisites: [
          {
            spellId: "srd35-spell-animate-objects",
            ranks: [
              { sourceId: "cleric", level: 6 },
              { sourceId: "bard", level: 6 },
            ],
          },
          { spellId: "srd35-spell-commune", ranks: [{ sourceId: "cleric", level: 5 }] },
          { spellId: "srd35-spell-resurrection", ranks: [{ sourceId: "cleric", level: 7 }] },
        ],
      },
    },
  });
  // Original epic items, following the 3.5 epic feat limits and price
  // conventions, deliberately labeled as original recipes rather than SRD items.
  for (const [family, id, name, gp, ml] of [
    ["weapon", "epic-longsword-plus-six", "Epic Longsword +6", 720315, 18],
    ["armor", "epic-chain-shirt-plus-six", "Epic Chain Shirt +6", 360250, 18],
    ["rod", "epic-warding-rod", "Epic Warding Rod", 300000, 21],
    ["staff", "epic-warding-staff", "Epic Warding Staff", 300000, 21],
    ["wondrous", "epic-resistance-cloak-plus-six", "Epic Resistance Cloak +6", 360000, 18],
  ]) {
    const mundaneCostCopper = family === "weapon" ? 31500 : family === "armor" ? 25000 : 0;
    const basePriceCopper = gp * 100 - mundaneCostCopper;
    const recipes = {
      rod: [{ spellId: "srd35-spell-shield-of-faith", ranks: [{ sourceId: "cleric", level: 1 }] }],
      staff: [
        { spellId: "srd35-spell-shield-of-faith", ranks: [{ sourceId: "cleric", level: 1 }] },
      ],
      wondrous: [
        {
          spellId: "srd35-spell-resistance",
          ranks: [
            { sourceId: "wizard", level: 0 },
            { sourceId: "cleric", level: 0 },
          ],
        },
      ],
    };
    records.push({
      schemaVersion: 1,
      kind: "magic-item",
      id: "ec-" + id,
      revision: ["weapon", "armor"].includes(family) ? 2 : 1,
      ruleset: pin,
      name,
      metadata: {
        visibility: "catalog",
        tags: ["epic", "crafting", "original"],
        source: {
          key: "endless-codex-original",
          locator: "Endless Codex reviewed epic recipes",
          license: "original",
          attributionKey: "endless-codex-original",
        },
      },
      data: {
        category: family,
        ...(["weapon", "armor"].includes(family)
          ? {
              baseItem: {
                kind: family,
                id: family === "weapon" ? "srd35-weapon-longsword" : "srd35-armor-chain-shirt",
                revision: 1,
                ruleset: pin,
              },
            }
          : {}),
        price: { amount: gp, denomination: "gp" },
        ...(family === "staff" ? { maximumCharges: 50 } : {}),
      },
      extension: {
        dnd35EpicRecipe: true,
        dnd35CraftRecipe: {
          family,
          basePriceCopper,
          mundaneCostCopper,
          minimumCasterLevel: ml,
          charges: family === "staff" ? 50 : 1,
          prerequisites: recipes[family] ?? [],
        },
        ...(["weapon", "armor", "wondrous"].includes(family) ? { enhancement: 6 } : {}),
      },
    });
  }
  return records;
}
