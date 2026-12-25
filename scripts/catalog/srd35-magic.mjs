import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitBlobHash, pin, sourceCommit } from "./srd35-spells.mjs";
export const magicFiles = {
  "MagicItemsII.md": "fc4718de3f500c3178b1b335318ba76a6d4b2320",
  "MagicItemsIII.md": "854e2aa6909e72edd1b3bd43a0c1aab28caf5ef8",
  "MagicItemsIV.md": "514256f8f8014ae7b765abd3f8d93f40fef8f36f",
  "MagicItemsV.md": "6519894035e4867c4e11e66527dd670b0d6646f5",
  "MagicItemsVI.md": "80b3132c16c17a1381e22d6091ac14f41d5178e7",
};
const originalMagicFiles = {
  "MagicItemsII.rtf": "c9afbc7d371d410f4d4d1a933d13319d41ea07a3",
  "MagicItemsIII.rtf": "6c5b58ccca4af7043ecc1e379eab1590f3feb705",
  "MagicItemsIV.rtf": "edab6de3f8c35d7eb1778381d150b58d29227fa7",
  "MagicItemsV.rtf": "df8745541a6eb759717ddadd959bcb41bcda2659",
  "MagicItemsVI.rtf": "3a56fe44af43e5f1e0ffd728d842ad7bd421c0fd",
};
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/\+/g, "plus-")
    .replace(/^-([0-9])/, "minus-$1")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const clean = (s) =>
  s
    .replace(/\^\d+\^/g, "")
    .replace(/\\-/g, "-")
    .replace(/\*/g, "")
    .trim();
const protectedTerm =
  /\b(?:beholder|gauth|carrion crawler|tanar.ri|baatezu|displacer beast|githyanki|githzerai|mind flayer|illithid|umber hulk|yuan.ti|kuo.toa|slaad|faer.n|forgotten realms|red wizard|city of sigil|lady of pain|ysgard|pandemonium|carceri|gehenna|baator|acheron|mechanus|arcadia|celestia|bytopia|elysium|beastlands|arborea|outlands)\b/i;
const price = (s) => {
  const value = clean(s);
  if (!/^(?:\d[\d,]*\s+(?:cp|sp|gp|pp)(?:\s+|$))+$/.test(value)) return undefined;
  const units = { cp: 1, sp: 10, gp: 100, pp: 1000 };
  let cp = 0;
  for (const m of value.matchAll(/([\d,]+)\s+(cp|sp|gp|pp)/g))
    cp += Number(m[1].replaceAll(",", "")) * units[m[2]];
  // Preserve display denomination where it is a whole gold amount.
  return cp % 100 === 0
    ? { amount: cp / 100, denomination: "gp" }
    : cp % 10 === 0
      ? { amount: cp / 10, denomination: "sp" }
      : { amount: cp, denomination: "cp" };
};
const tableConfig = {
  "Armor and Shields": { category: "enhancement", columns: 3, prefix: "Armor enhancement" },
  Weapons: { category: "enhancement", columns: 3, prefix: "Weapon enhancement" },
  "Armor Special Abilities": { category: "enhancement", columns: 3, prefix: "Armor property" },
  "Shield Special Abilities": { category: "enhancement", columns: 3, prefix: "Shield property" },
  "Melee Weapon Special Abilities": {
    category: "enhancement",
    columns: 3,
    prefix: "Melee weapon property",
  },
  "Ranged Weapon Special Abilities": {
    category: "enhancement",
    columns: 3,
    prefix: "Ranged weapon property",
  },
  "Specific Armors": { category: "armor", columns: 3 },
  "Specific Shields": { category: "shield", columns: 3 },
  "Specific Weapons": { category: "weapon", columns: 3 },
  "Potions and Oils": { category: "potion", columns: 3 },
  Rings: { category: "ring", columns: 3, prefix: "Ring of" },
  Rods: { category: "rod", columns: 2, prefix: "Rod of" },
  Staffs: { category: "staff", columns: 2, prefix: "Staff of" },
  Wands: { category: "wand", columns: 3, prefix: "Wand of" },
  "Arcane Spell Scrolls": { category: "scroll", columns: 1, prefix: "Arcane scroll of" },
  "Divine Spell Scrolls": { category: "scroll", columns: 1, prefix: "Divine scroll of" },
  "Minor Wondrous Items": { category: "wondrous", columns: 1, tier: "minor" },
  "Medium Wondrous Items": { category: "wondrous", columns: 1, tier: "medium" },
  "Major Wondrous Items": { category: "wondrous", columns: 1, tier: "major" },
  "Specific Cursed Items": { category: "cursed", columns: 1 },
};
const nonmagical = new Set([
  "mithral shirt",
  "dragonhide plate",
  "elven chain",
  "adamantine breastplate",
  "dwarven plate",
  "silver dagger, masterwork",
  "cold iron longsword, masterwork",
  "adamantine dagger",
  "adamantine battleaxe",
  "darkwood buckler",
  "darkwood shield",
  "mithral heavy shield",
]);
const tiersFor = (cells, config, level) => {
  if (config.tier) return [config.tier];
  if (config.category === "scroll")
    return level === undefined
      ? []
      : level < 2
        ? ["minor"]
        : level < 4
          ? ["minor", "medium"]
          : level < 6
            ? ["medium", "major"]
            : ["major"];
  if (config.category === "cursed") return [];
  const tiers = config.columns === 2 ? ["medium", "major"] : ["minor", "medium", "major"];
  return tiers.filter((_, i) => /^\d+(?:-\d+)?$/.test(clean(cells[i])));
};
function entity(file, category, name, tiers, cost, details, artifactRank) {
  const kind = ["potion", "oil", "scroll"].includes(category) ? "consumable" : "magic-item";
  const tags = [
    category,
    "magic",
    "srd35",
    ...tiers,
    ...(artifactRank ? [artifactRank + "-artifact"] : []),
  ];
  return {
    schemaVersion: 1,
    kind,
    id:
      "srd35-" +
      category +
      "-" +
      slug(name) +
      (details.level !== undefined ? "-level-" + details.level : ""),
    revision: 1,
    ruleset: pin,
    name,
    summary: [
      category,
      ...tiers,
      artifactRank ? artifactRank + " artifact" : "",
      cost && clean(cost) !== "-" ? "Listed price " + clean(cost) : "",
    ]
      .filter(Boolean)
      .join(". "),
    metadata: {
      visibility: "catalog",
      tags,
      source: {
        key: "revised-srd-35-core-magic",
        locator:
          "https://github.com/katekorsaro/dnd3.5e-srd/blob/" + sourceCommit + "/04.done/" + file,
        license: "ogl-1.0a",
        attributionKey: "revised-srd-35-core",
      },
    },
    data: {
      category,
      treasureTiers: tiers,
      ...(artifactRank ? { artifactRank, unique: artifactRank === "major" } : {}),
      ...(price(cost ?? "") ? { price: price(cost) } : {}),
      ...(["staff", "wand"].includes(category)
        ? { maximumCharges: 50, activation: "spell-trigger" }
        : {}),
      ...(category === "scroll" ? { activation: "spell-completion" } : {}),
      ...(category === "potion" ? { activation: "drink" } : {}),
      ...(category === "oil" ? { activation: "apply" } : {}),
      traits: ["reference-only", ...tags],
    },
    extension: {
      srd35Source: {
        file,
        sourceBlob: magicFiles[file],
        mechanicsStatus: "reference-only",
        ...details,
      },
    },
  };
}
export function parseMagic(file, text) {
  const out = new Map();
  const add = (r) => {
    const prior = out.get(r.id);
    if (!prior) {
      out.set(r.id, r);
      return;
    }
    if (JSON.stringify(prior.data.price) !== JSON.stringify(r.data.price))
      throw Error("Magic item price conflict " + r.id);
    prior.data.treasureTiers = [...new Set([...prior.data.treasureTiers, ...r.data.treasureTiers])];
    prior.metadata.tags = [...new Set([...prior.metadata.tags, ...r.metadata.tags])];
    prior.data.traits = [...new Set([...prior.data.traits, ...r.data.traits])];
    prior.extension.srd35Source.tables = [
      ...new Set([
        ...(prior.extension.srd35Source.tables ?? [prior.extension.srd35Source.table]),
        r.extension.srd35Source.table,
      ]),
    ];
  };
  let config,
    table = "",
    level,
    artifactRank;
  for (const l of text.split(/\r?\n/)) {
    if (l.startsWith("Table: ")) {
      table = l.slice(7).trim();
      config = tableConfig[table];
      level = undefined;
      continue;
    }
    if (/^#{1,5} /.test(l)) {
      config = undefined;
      if (l === "### Minor Artifacts") artifactRank = "minor";
      continue;
    }
    if (l.trim() === "MAJOR ARTIFACTS") {
      artifactRank = "major";
      config = undefined;
      continue;
    }
    if (file === "MagicItemsVI.md" && artifactRank) {
      const m = /^\*\*([^*]+):\*\*/.exec(l);
      if (m && !protectedTerm.test(m[1]))
        add(
          entity(
            file,
            "artifact",
            clean(m[1]),
            [],
            undefined,
            { table: artifactRank + " artifacts" },
            artifactRank,
          ),
        );
      continue;
    }
    if (!config) continue;
    const sl = /^\|?\s*([0-9])(?:st|nd|rd|th)?-Level (?:Arcane|Divine) Spells/.exec(l);
    if (sl) {
      level = Number(sl[1]);
      continue;
    }
    if (!l.startsWith("|")) continue;
    const cells = l
      .split("|")
      .slice(1, -1)
      .map((x) => x.trim());
    if (
      cells.length < config.columns + 2 ||
      (!/^\d+(?:-\d+)?$/.test(clean(cells[0])) &&
        !cells.slice(0, config.columns).some((v) => /^\d+(?:-\d+)?$/.test(clean(v))))
    )
      continue;
    const name = clean(cells[config.columns]),
      cost = cells[config.columns + 1];
    if (
      !name ||
      /^(roll |special ability and roll|specific (armor|shield|weapon)$)/i.test(name) ||
      protectedTerm.test(name) ||
      nonmagical.has(name.toLowerCase())
    )
      continue;
    if (config.category === "enhancement" && ["Weapons", "Armor and Shields"].includes(table)) {
      const b = /^\+(\d+)/.exec(name);
      if (!b || Number(b[1]) > 5) continue;
    }
    const category =
      config.category === "potion" && /\(oil\)$/.test(name) ? "oil" : config.category;
    if (config.category === "scroll" && level === undefined) continue;
    const tiers = tiersFor(cells, config, level);
    const display = config.prefix ? config.prefix + " " + name : name;
    const details = {
      table,
      originalName: name,
      listedPrice: clean(cost),
      ...(level !== undefined ? { level } : {}),
      percentile: cells.slice(0, config.columns).map(clean),
    };
    add(entity(file, category, display, tiers, cost, details));
  }
  return [...out.values()];
}
export function importMagic(dir) {
  if (
    gitBlobHash(readFileSync(join(dir, "Legal.pinned.rtf"))) !==
    "6ea85c080bc59f7e8fca44cf5c1b09cd82739bcd"
  )
    throw Error("Legal hash mismatch");
  for (const [file, hash] of Object.entries(originalMagicFiles)) {
    const bytes = readFileSync(join(dir, file));
    if (gitBlobHash(bytes) !== hash || !bytes.toString("latin1").includes("Open Game Content"))
      throw Error("Original source verification failed: " + file);
  }
  const rows = Object.entries(magicFiles).flatMap(([file, hash]) => {
    const bytes = readFileSync(join(dir, file));
    if (gitBlobHash(bytes) !== hash) throw Error("Source hash mismatch: " + file);
    return parseMagic(file, bytes.toString("utf8"));
  });
  if (new Set(rows.map((r) => r.id)).size !== rows.length)
    throw Error("Duplicate magic definition");
  return rows;
}
