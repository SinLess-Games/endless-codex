import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitBlobHash, pin, sourceCommit } from "./srd35-spells.mjs";
const blob = "b27f4a071f5df43e660565ef56c66fb7422c398b",
  rtf = "abc6289f50f9dbc758995850355c091b7bc55b9e";
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const clean = (s) =>
  s
    .replace(/\^\d+\^/g, "")
    .replace(/\\-/g, "-")
    .trim();
const price = (s) => {
  const m = /^\+?([\d,]+)\s+(cp|sp|gp|pp)$/.exec(clean(s));
  return m ? { amount: Number(m[1].replaceAll(",", "")), denomination: m[2] } : undefined;
};
const weight = (s) => {
  const m = /^\+?(?:(\d+)-)?(\d+)(?:\/(\d+))?\s+lb\.$/.exec(clean(s));
  return m
    ? { amount: Number(m[1] ?? 0) + Number(m[2]) / Number(m[3] ?? 1), unit: "lb" }
    : undefined;
};
const number = (s) => (/^[+-]?\d+$/.test(clean(s)) ? Number(clean(s)) : undefined);
const dice = (s) => {
  const m = /^(\d+)d(\d+)$/.exec(clean(s));
  return m ? { count: Number(m[1]), sides: Number(m[2]) } : undefined;
};
const critical = (s) => {
  const m = /^(?:(\d+)-20\/)?x(\d+)$/.exec(clean(s));
  return m ? { threatMinimum: Number(m[1] ?? 20), multiplier: Number(m[2]) } : undefined;
};
const record = (kind, name, category, data, fields) => ({
  schemaVersion: 1,
  kind,
  id: "srd35-" + kind + "-" + slug(name),
  revision: 1,
  ruleset: pin,
  name,
  summary: [
    category,
    fields.cost ? "Price: " + fields.cost : "",
    fields.weight ? "Weight: " + fields.weight : "",
  ]
    .filter(Boolean)
    .join(". "),
  metadata: {
    visibility: "catalog",
    tags: [slug(category), "mundane", "srd35"],
    source: {
      key: "revised-srd-35-core-equipment",
      locator:
        "https://github.com/katekorsaro/dnd3.5e-srd/blob/" + sourceCommit + "/04.done/Equipment.md",
      license: "ogl-1.0a",
      attributionKey: "revised-srd-35-core",
    },
  },
  data,
  extension: {
    srd35Source: {
      file: "Equipment.md",
      sourceBlob: blob,
      table: category,
      recordedFields: fields,
      mechanicsStatus: "reference-only",
    },
  },
});
const attrs = (cost, w) => ({
  ...(price(cost) ? { price: price(cost) } : {}),
  ...(weight(w) ? { weight: weight(w) } : {}),
});
export function parseEquipment(text) {
  const out = new Map(),
    add = (r) => {
      const prior = out.get(r.id);
      if (prior) {
        if (JSON.stringify(prior.data) !== JSON.stringify(r.data))
          throw Error("Duplicate conflicting item " + r.id);
        return;
      }
      out.set(r.id, r);
    };
  const lines = text.split(/\r?\n/);
  let section = "",
    category = "",
    group = "",
    parent = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === "Table: Trade Goods") {
      section = "trade";
      continue;
    }
    if (line === "Table: Weapons") {
      section = "weapons";
      continue;
    }
    if (line === "Table: Armor and Shields") {
      section = "armor";
      continue;
    }
    if (line === "Table: Goods and Services") {
      section = "goods";
      continue;
    }
    if (line.startsWith("#")) {
      section = "";
      continue;
    }
    if (!line.startsWith("|") || !section) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((x) => x.trim());
    if (cells.every((x) => /^[-:]+$/.test(x))) continue;
    const [raw, cost, ...rest] = cells;
    let name = clean(raw);
    if (!name) continue;
    if (section === "trade") {
      if (name === "Cost") continue;
      if (!price(name)) throw Error("Unparsed trade cost: " + name);
      const trade = clean(cost);
      const variants = trade.split(/,? or /).map((part, j, all) => {
        if (j === 0 || /^(one|a|an) /i.test(part)) return part;
        return all[0].replace(/[^ ]+$/, "") + part;
      });
      for (const variant of variants)
        add(
          record(
            "equipment",
            variant,
            "trade-good",
            {
              price: price(name),
              traits: [
                "trade-good",
                ...(/^(one (chicken|goat|sheep|pig|cow|ox))$/i.test(variant)
                  ? ["reference-only"]
                  : []),
              ],
            },
            { cost: name, unit: variant },
          ),
        );
      continue;
    }
    if (section === "weapons") {
      if (/^(Simple|Martial|Exotic) Weapons$/.test(name)) {
        category = slug(name);
        continue;
      }
      if (
        [
          "Unarmed Attacks",
          "Light Melee Weapons",
          "One-Handed Melee Weapons",
          "Two-Handed Melee Weapons",
          "Ranged Weapons",
        ].includes(name)
      ) {
        group = slug(name);
        continue;
      }
      if (!cost) continue;
      if (name.endsWith(",")) {
        const next = lines[i + 1]
          ?.split("|")
          .slice(1, -1)
          .map((x) => x.trim());
        if (next && next.slice(1).every((x) => !x)) {
          name += " " + clean(next[0]);
          i++;
        }
      }
      const [small, medium, crit, range, w, type] = rest;
      if (name === "Unarmed strike") continue; // not an owned item
      const fields = {
        cost,
        smallDamage: small,
        mediumDamage: medium,
        critical: crit,
        range,
        weight: w,
        damageType: type,
        proficiency: category,
        handling: group,
      };
      if (!medium || clean(medium) === "-") {
        // Ammunition and net have no normal damage dice; keep reference data, not invented dice.
        if (name === "Net") {
          add(
            record(
              "equipment",
              name,
              "special-combat-gear",
              { ...attrs(cost, "6 lb."), traits: ["net", "non-damaging"] },
              { ...fields, range: "10 ft.", weight: "6 lb." },
            ),
          );
          continue;
        }
        if (name === "Bolts (10)") name = "Bolts, crossbow (10)";
        const actualWeight = weight(w) ? w : weight(range) ? range : w;
        add(
          record(
            "equipment",
            name,
            "ammunition",
            { ...attrs(cost, actualWeight), stackable: true, traits: ["ammunition"] },
            { cost, weight: actualWeight },
          ),
        );
        continue;
      }
      const damageDice = dice(medium);
      const damageType = clean(type).toLowerCase();
      // Complex damage alternatives, double weapons and nonlethal remain traceable,
      // never represented as multiple simultaneous hits.
      const complex =
        !damageDice ||
        !["piercing", "slashing", "bludgeoning"].includes(damageType) ||
        raw.includes("^3^") ||
        medium.includes("^3^");
      const common = {
        ...attrs(cost, w ?? ""),
        traits: [
          category,
          group,
          ...(complex ? ["special-resolution"] : []),
          ...(/special/i.test(cost) ? ["add-on"] : []),
          ...(raw.includes("^4^") ? ["reach"] : []),
          ...(raw.includes("^5^") ? ["double-weapon"] : []),
        ],
      };
      const r = /^(\d+) ft\.$/.exec(clean(range ?? ""));
      // Weapon schema requires a damage die. Preserve complex records as weapons
      // with explicitly reference-only representative die, or gear if no die.
      const representative = damageDice ?? dice(medium.split("/")[0]);
      if (!representative) throw Error("Unparsed weapon damage " + name);
      const data = {
        ...common,
        category,
        damage: [{ dice: representative, damageType: complex ? "special" : damageType }],
        ...(critical(crit) ? { critical: critical(crit) } : {}),
        ...(r ? { range: Number(r[1]) } : {}),
      };
      add(record("weapon", name, category, data, fields));
      continue;
    }
    if (section === "armor") {
      if (name === "Armor") continue;
      if (["Light armor", "Medium armor", "Heavy armor", "Shields", "Extras"].includes(name)) {
        category = slug(name);
        continue;
      }
      if (!cost) continue;
      const [bonus, dex, penalty, failure, speed30, speed20, w] = rest,
        fields = { cost, weight: w, bonus, dex, penalty, failure, speed30, speed20 };
      const data = {
        ...attrs(cost, w ?? ""),
        ...(category === "extras" ? {} : { category }),
        traits: [category, ...(category === "extras" ? ["add-on"] : [])],
        ...(number(bonus) !== undefined ? { armorBonus: number(bonus) } : {}),
        ...(number(dex) !== undefined ? { maximumDexterity: number(dex) } : {}),
        ...(number(penalty) !== undefined ? { checkPenalty: number(penalty) } : {}),
        ...(/^\d+%$/.test(clean(failure))
          ? { arcaneSpellFailurePercent: Number(clean(failure).slice(0, -1)) }
          : {}),
        ...(number(clean(speed30).replace(" ft.", "")) !== undefined
          ? { speed30Feet: number(clean(speed30).replace(" ft.", "")) }
          : {}),
        ...(number(clean(speed20).replace(" ft.", "")) !== undefined
          ? { speed20Feet: number(clean(speed20).replace(" ft.", "")) }
          : {}),
      };
      add(record(category === "extras" ? "equipment" : "armor", name, category, data, fields));
      continue;
    }
    if (section === "goods") {
      if (
        [
          "Adventuring Gear",
          "Special Substances and Items",
          "Tools and Skill Kits",
          "Clothing",
          "Food, Drink, and Lodging",
          "Mounts and Related Gear",
          "Transport",
          "Spellcasting and Services",
        ].includes(name)
      ) {
        category = slug(name);
        parent = "";
        continue;
      }
      if (["Item", "Service"].includes(name)) continue;
      if (!cost) {
        parent = name;
        continue;
      }
      if (category === "spellcasting-and-services" && name.startsWith("Spell,")) continue;
      if (["Everburning torch", "Holy water (flask)"].includes(name)) continue; // magic creation
      if (
        parent &&
        [
          "Very simple",
          "Average",
          "Good",
          "Amazing",
          "Gallon",
          "Mug",
          "Common",
          "Poor",
          "Common (pitcher)",
          "Fine (bottle)",
          "Medium creature",
          "Large creature",
          "Military",
          "Pack",
          "Riding",
        ].includes(name)
      )
        name = parent + ", " + name;
      const w = rest[0] ?? "";
      const referenceOnly =
        category === "spellcasting-and-services" ||
        /^(Inn stay|Meals|Banquet|Stabling|Barding)/i.test(name) ||
        /^(Dog,|Donkey or mule|Horse,|Pony$|Warhorse,|Warpony$)/i.test(name);
      const data = {
        ...attrs(cost, w),
        traits: [category, ...(referenceOnly ? ["reference-only"] : [])],
      };
      add(record("equipment", name, category, data, { cost, weight: w }));
    }
  }
  return JSON.parse(JSON.stringify([...out.values()]));
}
export function importEquipment(dir) {
  const md = readFileSync(join(dir, "Equipment.md")),
    original = readFileSync(join(dir, "Equipment.rtf")),
    legal = readFileSync(join(dir, "Legal.pinned.rtf"));
  if (
    gitBlobHash(md) !== blob ||
    gitBlobHash(original) !== rtf ||
    gitBlobHash(legal) !== "6ea85c080bc59f7e8fca44cf5c1b09cd82739bcd"
  )
    throw Error("Pinned source or legal notice mismatch");
  if (!original.toString("latin1").includes("Open Game Content"))
    throw Error("Missing source declaration");
  return parseEquipment(md.toString("utf8"));
}
