import { importMagic } from "./srd35-magic.mjs";
import { importCoreSpells, pin } from "./srd35-spells.mjs";
import { importEquipment } from "./srd35-equipment.mjs";
const copper = (v) => v && v.amount * ({ cp: 1, sp: 10, gp: 100, pp: 1000 }[v.denomination] ?? 0);
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const divine = new Set(["cleric", "druid", "paladin", "ranger"]);
const minCL = (id, rank) =>
  rank === 0
    ? 1
    : id === "sorcerer"
      ? rank === 1
        ? 1
        : rank * 2
      : id === "bard"
        ? [1, 2, 4, 7, 10, 13, 16][rank]
        : ["paladin", "ranger"].includes(id)
          ? [0, 2, 4, 5, 7][rank]
          : rank * 2 - 1;
const reviewed = {
  "srd35-armor-rhino-hide": {
    minimumCasterLevel: 9,
    basePriceCopper: 500000,
    mundaneCostCopper: 16500,
    spells: ["bull-s-strength"],
  },
  "srd35-shield-caster-s-shield": {
    minimumCasterLevel: 6,
    basePriceCopper: 300000,
    mundaneCostCopper: 15300,
    spells: [],
    extraFeats: ["scribe-scroll"],
  },
  "srd35-weapon-shatterspike": {
    minimumCasterLevel: 13,
    basePriceCopper: 400000,
    mundaneCostCopper: 31500,
    spells: ["shatter"],
    extraFeats: ["power-attack", "improved-sunder"],
    minimumStrength: 13,
  },
  "srd35-rod-rod-of-immovable": { minimumCasterLevel: 10, spells: ["levitate"] },
  "srd35-staff-staff-of-charming": {
    minimumCasterLevel: 8,
    spells: ["charm-person", "charm-monster"],
    charges: 50,
  },
};
for (let n = 1; n <= 5; n++) {
  reviewed["srd35-ring-ring-of-protection-plus-" + n] = {
    minimumCasterLevel: Math.max(3 * n, 5),
    spells: ["shield-of-faith"],
  };
  reviewed["srd35-wondrous-cloak-of-resistance-plus-" + n] = {
    minimumCasterLevel: Math.max(3 * n, 5),
    spells: ["resistance"],
  };
}
// Explicit reviewed component costs per use (copper and XP); the market
// price includes extra XP at five gp per XP, but the creator pays actual XP.
const costly = {
  identify: [10000, 0],
  "continual-flame": [5000, 0],
  "raise-dead": [500000, 0],
  restoration: [10000, 0],
  stoneskin: [25000, 0],
  "true-seeing": [25000, 0],
  "restoration-greater": [0, 500],
};
for (let n = 1; n <= 8; n++) {
  reviewed["srd35-wondrous-bracers-of-armor-plus-" + n] = {
    minimumCasterLevel: Math.max(7, 2 * n),
    spells: ["mage-armor"],
  };
  if (n <= 5)
    reviewed["srd35-wondrous-amulet-of-natural-armor-plus-" + n] = {
      minimumCasterLevel: Math.max(5, 3 * n),
      spells: ["barkskin"],
    };
}
const curing = ["light", "moderate", "serious", "critical"];
export function craftingRecords(dir) {
  const spells = new Map(importCoreSpells(dir).map((s) => [s.id, s]));
  const rank = (s, tradition, rankFilter, maxCaster) => {
    let entries = (s.data.spellLists ?? []).filter((e) => e.source.kind === "class");
    const artRank = Math.max(...entries.map((e) => e.level));
    entries = entries.filter(
      (e) =>
        (!tradition || (divine.has(e.source.id) ? "divine" : "arcane") === tradition) &&
        (rankFilter === undefined || rankFilter === e.level) &&
        (maxCaster === undefined || minCL(e.source.id, e.level) <= maxCaster),
    );
    const ranks = entries.map((e) => ({ sourceId: e.source.id, level: e.level }));
    if (
      ranks.length &&
      Number.isInteger(artRank) &&
      (rankFilter === undefined || artRank === rankFilter) &&
      tradition !== "divine"
    )
      ranks.push({ sourceId: "ec-artificer", level: artRank });
    return ranks;
  };
  const output = [];
  for (const r of importMagic(dir)) {
    const family = r.data.category,
      price = copper(r.data.price);
    if (
      !price ||
      ![
        "armor",
        "shield",
        "weapon",
        "ring",
        "rod",
        "staff",
        "scroll",
        "wondrous",
        "potion",
        "oil",
        "wand",
      ].includes(family)
    )
      continue;
    let recipe;
    const manual = reviewed[r.id];
    if (manual) {
      const prerequisites = manual.spells.map((id) => ({
        spellId: id,
        ranks: rank(spells.get(id)),
      }));
      if (prerequisites.some((p) => !p.ranks.length))
        throw Error("Invalid reviewed recipe " + r.id);
      const rest = { ...manual };
      delete rest.spells;
      recipe = { family, basePriceCopper: price, ...rest, prerequisites };
    } else if (["potion", "oil", "scroll", "wand"].includes(family)) {
      const raw = r.extension.srd35Source.originalName;
      const name = raw
        .replace(/\s*\((?:potion|oil)\)$/i, "")
        .replace(/\s*\(\d+(?:st|nd|rd|th)\)$/i, "")
        .trim();
      const key = slug(name);
      const reversed = key === "restoration-greater" ? "greater-restoration" : key;
      const s = spells.get(reversed);
      if (!s) continue;
      const healRank = curing.findIndex((k) => s.id === "cure-" + k + "-wounds") + 1;
      const heal =
        healRank > 0 &&
        ["potion", "wand"].includes(family) &&
        price === healRank * (2 * healRank - 1) * (family === "potion" ? 5000 : 75000);
      // For spell-storage items, do not infer monetary components or reusable
      // focuses from unstructured SRD markers. Ordinary divine focuses remain
      // DM-confirmed under the crafting workshop attestation.
      const supported = (s.data.components ?? []).every((c) =>
        ["verbal", "somatic", "divine-focus"].includes(c),
      );
      const component = costly[key];
      if (!supported && !heal && !component) continue;
      const multiplier = family === "wand" ? 50 : 1;
      const extraMaterialCopper = (component?.[0] ?? 0) * multiplier,
        extraExperience = (component?.[1] ?? 0) * multiplier;
      const basePriceCopper = price - extraMaterialCopper - 500 * extraExperience;
      if (basePriceCopper <= 0) continue;
      const tableRank = r.extension.srd35Source.level;
      const tradition =
        family === "scroll" ? (r.id.includes("arcane-scroll") ? "arcane" : "divine") : undefined;
      const factor = family === "scroll" ? 2500 : family === "wand" ? 75000 : 5000;
      const possible = [
        ...new Set(s.data.spellLists.filter((e) => e.source.kind === "class").map((e) => e.level)),
      ].filter((l) => tableRank === undefined || l === tableRank);
      const candidates = possible.flatMap((l) => {
        if (l > (family === "wand" ? 4 : ["potion", "oil"].includes(family) ? 3 : 9)) return [];
        const cl = basePriceCopper / (factor * (l || 0.5));
        if (!Number.isInteger(cl) || cl < 1 || cl > 20) return [];
        const ranks = rank(s, tradition, l, cl);
        return ranks.length ? [{ l, cl, ranks }] : [];
      });
      if (candidates.length !== 1) continue;
      const { cl, ranks } = candidates[0];
      recipe = {
        family,
        basePriceCopper,
        ...(component ? { extraMaterialCopper, extraExperience } : {}),
        minimumCasterLevel: cl,
        charges: family === "wand" ? 50 : 1,
        prerequisites: [{ spellId: s.id, ranks }],
        ...(tradition ? { tradition } : {}),
      };
      if (heal)
        recipe.healing = {
          kind: "heal-living",
          diceCount: healRank,
          casterLevel: 2 * healRank - 1,
          spellId: s.id,
        };
    }
    if (!recipe) continue;
    const { healing, ...craft } = recipe;
    output.push({
      ...r,
      revision: 3,
      data: { ...r.data, casterLevel: craft.minimumCasterLevel },
      extension: {
        ...r.extension,
        dnd35CraftRecipe: craft,
        ...(healing ? { dnd35Activation: healing } : {}),
      },
    });
  }
  // Standard plain enhanced weapons/armor/shields. The full masterwork base
  // item purchase price is included separately from magic supplies and XP.
  for (const base of importEquipment(dir)) {
    if (!["weapon", "armor"].includes(base.kind) || !base.data.price) continue;
    const original = copper(base.data.price);
    if (
      !original ||
      base.name.toLowerCase().includes("masterwork") ||
      base.name.toLowerCase().includes("composite") ||
      /ammunition|arrows|bolts|bullets|double|two-bladed|urgrosh|gauntlet|unarmed|net/i.test(
        base.name,
      )
    )
      continue;
    const family =
      base.kind === "weapon" ? "weapon" : /shield/i.test(base.name) ? "shield" : "armor";
    if (family === "weapon" && !base.data.damage?.length) continue;
    const masterworkPrice = original + (family === "weapon" ? 30000 : 15000);
    output.push({
      ...base,
      id: "srd35-masterwork-" + base.id.slice(6),
      revision: 1,
      name: "Masterwork " + base.name,
      summary:
        "Masterwork quality; the ordinary item and separately crafted quality component must both be completed.",
      metadata: { ...base.metadata, tags: [...base.metadata.tags, "masterwork"] },
      data: {
        ...base.data,
        price:
          masterworkPrice % 100 === 0
            ? { amount: masterworkPrice / 100, denomination: "gp" }
            : { amount: masterworkPrice, denomination: "cp" },
        traits: ["masterwork"],
      },
      extension: {
        ...base.extension,
        dnd35Masterwork: {
          basePriceCopper: original,
          componentPriceCopper: masterworkPrice - original,
        },
      },
    });
    for (let enhancement = 1; enhancement <= 5; enhancement++) {
      const basePriceCopper = (family === "weapon" ? 200000 : 100000) * enhancement ** 2;
      const mundaneCostCopper = original + (family === "weapon" ? 30000 : 15000);
      const price = basePriceCopper + mundaneCostCopper;
      output.push({
        schemaVersion: 1,
        kind: "magic-item",
        id: "srd35-enchanted-" + base.id.slice(6) + "-plus-" + enhancement,
        revision: 1,
        ruleset: pin,
        name: base.name + " +" + enhancement,
        summary:
          "Masterwork " +
          base.name +
          " with a +" +
          enhancement +
          " enhancement. Mechanical activation remains separately reviewed.",
        metadata: {
          ...base.metadata,
          tags: [family, "magic", "enhancement", "srd35"],
          source: { ...base.metadata.source, key: "revised-srd-35-core-magic" },
        },
        data: {
          category: family,
          baseItem: { kind: base.kind, id: base.id, revision: base.revision, ruleset: pin },
          price:
            price % 100 === 0
              ? { amount: price / 100, denomination: "gp" }
              : { amount: price, denomination: "cp" },
          casterLevel: 3 * enhancement,
          traits: ["masterwork", "enhancement", "reference-only"],
        },
        extension: {
          dnd35CraftRecipe: {
            family,
            basePriceCopper,
            mundaneCostCopper,
            minimumCasterLevel: 3 * enhancement,
            prerequisites: [],
          },
          enhancement,
        },
      });
    }
    const propertySet =
      family === "weapon"
        ? [
            { id: "flaming", spell: "fireball", cl: 10, bonus: 1 },
            { id: "frost", spell: "chill-metal", cl: 8, bonus: 1 },
            { id: "shock", spell: "lightning-bolt", cl: 8, bonus: 1 },
            { id: "keen", spell: "keen-edge", cl: 10, bonus: 1 },
          ]
        : family === "armor"
          ? [
              { id: "glamered", spell: "disguise-self", cl: 10, flat: 270000 },
              { id: "shadow", spell: "invisibility", cl: 5, flat: 375000 },
              { id: "silent-moves", spell: "silence", cl: 5, flat: 375000 },
            ]
          : [];
    // A small canonical catalog can be extended without changing server code.
    const chosen =
      family === "weapon"
        ? ["longsword", "dagger", "longbow", "battleaxe", "rapier"]
        : ["chain-shirt", "breastplate", "full-plate"];
    if (chosen.some((x) => base.id === "srd35-" + base.kind + "-" + x))
      for (const property of propertySet) {
        if (
          property.id === "keen" &&
          !base.data.damage?.some((x) => ["slashing", "piercing"].includes(x.damageType))
        )
          continue;
        const plain = output.find(
          (x) => x.id === "srd35-enchanted-" + base.id.slice(6) + "-plus-1",
        );
        if (!plain) continue;
        const basePriceCopper =
          (family === "weapon" ? 200000 : 100000) * (1 + (property.bonus ?? 0)) ** 2 +
          (property.flat ?? 0);
        const recipe = {
          ...plain.extension.dnd35CraftRecipe,
          basePriceCopper,
          minimumCasterLevel: property.cl,
          prerequisites: [{ spellId: property.spell, ranks: rank(spells.get(property.spell)) }],
        };
        output.push({
          ...plain,
          id: plain.id + "-" + property.id,
          name: plain.name + " " + property.id,
          summary:
            "Reviewed magical property recipe; combat or activation effects are a separate rules review.",
          data: {
            ...plain.data,
            casterLevel: property.cl,
            price: {
              amount: (basePriceCopper + recipe.mundaneCostCopper) / 100,
              denomination: "gp",
            },
          },
          extension: { ...plain.extension, dnd35CraftRecipe: recipe, properties: [property.id] },
        });
      }
  }
  return output;
}
