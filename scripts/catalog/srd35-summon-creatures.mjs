import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitBlobHash, pin, sourceCommit } from "./srd35-spells.mjs";
const manifest = JSON.parse(
  readFileSync(new URL("./srd35-monster-source.json", import.meta.url), "utf8"),
);
const clean = (s) =>
  s
    .replace(/\{\.underline\}/g, "")
    .replace(/\*\*/g, "")
    .replace(/\\([[\]])/g, "$1")
    .replace(/^\[|\]$/g, "")
    .trim();
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
function emitCreature(result, name, fields) {
  if (!name || !fields["Hit Dice"] || !fields["Armor Class"] || !fields.Abilities) return;
  const hd = /^(\d+)(?:\/(\d+))?\s*d\d+/.exec(fields["Hit Dice"]),
    hp = /\((\d+) hp\)/.exec(fields["Hit Dice"]),
    ac = /^(\d+)/.exec(fields["Armor Class"]);
  const abilities = Object.fromEntries(
    [...fields.Abilities.matchAll(/\b(Str|Dex|Con|Int|Wis|Cha)\s+(\d+)\b/g)].map((m) => [
      m[1].toLowerCase(),
      { score: Number(m[2]) },
    ]),
  );
  const attack = /^([A-Za-z -]+?)\s+([+-]?\d+)\s+melee\s+\((\d+d\d+(?:[+-]\d+)?)\)/i.exec(
    (fields.Attack ?? "").replace(/--/g, "-"),
  );
  const type =
    /^(Fine|Diminutive|Tiny|Small|Medium|Large|Huge|Gargantuan|Colossal)\s+([A-Za-z ]+)/i.exec(
      fields.type ?? "",
    );
  if (!hd || !hp || !ac || !type || Object.keys(abilities).length < 3) return;
  const hitDice = [
    ...fields["Hit Dice"].split("(")[0].matchAll(/(\d+)(?:\/(\d+))?\s*d\d+/g),
  ].reduce((n, m) => n + Number(m[1]) / Number(m[2] ?? 1), 0);
  const key = slug(name);
  if (!result.has(key))
    result.set(key, {
      name,
      level: Math.ceil(hitDice),
      hitDice,
      hitPoints: Number(hp[1]),
      armorClass: Number(ac[1]),
      size: slug(type[1]),
      type: slug(type[2]),
      abilities,
      attackText: fields.Attack ?? "",
      ...(attack
        ? { attack: { label: attack[1].trim(), bonus: Number(attack[2]), damage: attack[3] } }
        : {}),
    });
}
export function parseCreatureTables(text) {
  const result = new Map();
  let heading,
    fields = {},
    name;
  const emit = () => emitCreature(result, name, fields);
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (!t) continue;
    const h = clean(t);
    if (!raw.startsWith(" ") && /^[A-Z][A-Z ,'()-]{1,80}$/.test(h) && !h.startsWith("MONSTERS")) {
      emit();
      heading = h;
      name = h;
      fields = {};
      continue;
    }
    if (!heading || !raw.startsWith(" ")) continue;
    const f = /^\*\*\[([^\]]+):?\]\{\.underline\}\*\*\s+(.+)$/.exec(t);
    if (f) {
      // Multiple-column tables require manual variant selection; don't guess.
      const val = f[2].split(/\s{3,}/);
      if (val.length !== 1) {
        fields = {};
        name = undefined;
        continue;
      }
      fields[f[1].replace(/:$/, "")] = clean(val[0]);
      continue;
    }
    if (
      !fields.type &&
      /^\[(Fine|Diminutive|Tiny|Small|Medium|Large|Huge|Gargantuan|Colossal)\s/i.test(t) &&
      !/\s{3,}/.test(t)
    )
      fields.type = clean(t);
  }
  emit();
  return result;
}
// Table headers and values align by column; never mix stats from different variants.
export function parseMultiCreatureTables(text) {
  const result = new Map();
  let columns = [];
  let heading;
  const flush = () => {
    for (const c of columns) emitCreature(result, c.name, c.fields);
    columns = [];
  };
  const parts = (line) => line.trim().split(/\s{3,}/);
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (!t) continue;
    if (t.startsWith("+")) continue;
    if (t.startsWith("|")) {
      const cells = t
        .split("|")
        .slice(1, -1)
        .map((v) => v.trim());
      const label = clean(cells[0] ?? "")
        .replace(/:\s*$/, "")
        .trim();
      const values = cells.slice(1);
      if (
        !label &&
        values.length &&
        values.every(
          (v) =>
            v &&
            /(?:\{\.underline\}|^\*\*)/.test(v) &&
            !/^(?:\[)?(?:Fine|Diminutive|Tiny|Small|Medium|Large|Huge|Gargantuan|Colossal)\s/i.test(
              v,
            ),
        )
      ) {
        flush();
        columns = values.map((v) => ({ name: clean(v.replace(/^#+\s*/, "")), fields: {} }));
      } else if (
        !label &&
        values.every((v) =>
          /^(?:\[)?(?:Fine|Diminutive|Tiny|Small|Medium|Large|Huge|Gargantuan|Colossal)\s/i.test(v),
        )
      ) {
        if (!columns.length && heading && values.length === 1)
          columns = [{ name: heading, fields: {} }];
        if (values.length === columns.length)
          columns.forEach((c, i) => (c.fields.type = clean(values[i])));
      } else if (label && values.length === columns.length) {
        columns.forEach((c, i) => (c.fields[label] = clean(values[i])));
      }
      continue;
    }
    if (!/^\s/.test(raw)) {
      flush();
      if (!t.startsWith("-") && !t.startsWith("|") && t.length <= 100)
        heading = clean(t.replace(/^#+\s*/, ""));
      continue;
    }
    const row = parts(t);
    if (
      row.every(
        (v) =>
          /^(?:\*\*)?\[[^\]:]+\]\{\.underline\}(?:\*\*)?$/.test(v) &&
          !/^\[(Fine|Diminutive|Tiny|Small|Medium|Large|Huge|Gargantuan|Colossal)\s/i.test(v),
      )
    ) {
      flush();
      columns = row.map((v) => ({ name: clean(v), fields: {} }));
      continue;
    }
    const label = /^(?:\*\*)?\[([^\]]+:)\]\{\.underline\}(?:\*\*)?\s+(.+)$/.exec(t);
    if (label && columns.length) {
      const vals = parts(label[2]);
      if (vals.length === columns.length)
        columns.forEach(
          (c, i) => (c.fields[label[1].replace(/:\s*$/, "").trim()] = clean(vals[i])),
        );
      continue;
    }
    if (/^\[?(Fine|Diminutive|Tiny|Small|Medium|Large|Huge|Gargantuan|Colossal)\s/i.test(t)) {
      if (!columns.length && heading) columns = [{ name: heading, fields: {} }];
      if (row.length === columns.length) columns.forEach((c, i) => (c.fields.type = clean(row[i])));
    }
  }
  flush();
  return result;
}
export function importCreatureTables(dir) {
  const rows = new Map();
  for (const [path, sha] of Object.entries(manifest)) {
    const bytes = readFileSync(join(dir, path.split("/").pop()));
    if (gitBlobHash(bytes) !== sha) throw Error("Creature source hash mismatch");
    if (!bytes.toString("latin1").includes("Open Game Content"))
      throw Error("Creature source license missing");
    if (!path.endsWith(".md")) continue;
    for (const [id, r] of [
      ...parseCreatureTables(bytes.toString("utf8")),
      ...parseMultiCreatureTables(bytes.toString("utf8")),
    ])
      rows.set(id, { ...r, path, sha });
  }
  return rows;
}
export function summonCreatureRecord(option, table) {
  const name = option.name.toLowerCase();
  const variants = name.replace(/^(celestial|fiendish) /, "");
  const templated = variants !== name;
  const alias = {
    "riding-dog": "dog-riding",
    "black-bear": "bear-black",
    "brown-bear": "bear-brown",
    "polar-bear": "bear-polar",
    "giant-eagle": "eagle-giant",
    "giant-owl": "owl-giant",
    "giant-crocodile": "crocodile-giant",
    "giant-octopus": "octopus-giant",
    "giant-squid": "squid-giant",
    "snake-constrictor": "constrictor-snake",
    "snake-giant-constrictor": "constrictor-snake-giant",
    "devil-bearded": "bearded-devil-barbazu",
    "devil-chain": "chain-devil-kyton",
    "devil-bone": "bone-devil-osyluth",
    "devil-barbed": "barbed-devil-hamatula",
    hellcat: "hellcat-bezekira",
    "hell-hound": "hellhound",
    "whale-orca": "orca",
    "orca-whale": "orca",
    "unicorn-celestial-charger": "celestial-charger-7th-level-cleric",
  };
  const key = slug(variants);
  const elemental = /^elemental-([a-z]+)-([a-z]+)$/.exec(key);
  const reversed = variants.includes(",")
    ? slug(
        variants
          .split(",")
          .reverse()
          .map((x) => x.trim())
          .join(" "),
      )
    : key.replace(/^mephit-(.+)$/, "$1-mephit");
  const base =
    table.get(alias[key] ?? key) ??
    table.get(reversed) ??
    (elemental ? table.get(elemental[2] + "-elemental-" + elemental[1]) : undefined);
  if (!base) return null;
  const abilities = { ...base.abilities };
  const type = templated && ["animal", "vermin"].includes(base.type) ? "magical-beast" : base.type;
  if (templated && (abilities.int?.score ?? 0) < 3) abilities.int = { score: 3 };
  const hd = base.hitDice;
  const template = templated
    ? {
        kind: name.startsWith("celestial") ? "celestial" : "fiendish",
        spellResistance: Math.min(Math.floor(hd) + 5, 25),
        energyResistance: hd < 8 ? 5 : 10,
        energies: name.startsWith("celestial") ? ["acid", "cold", "electricity"] : ["cold", "fire"],
        damageReduction: hd < 4 ? 0 : hd < 12 ? 5 : 10,
        bypass: "magic",
        smiteDamage: Math.min(Math.floor(hd), 20),
        darkvisionFeet: 60,
      }
    : undefined;
  return {
    schemaVersion: 1,
    kind: "creature",
    id: option.id,
    revision: 2,
    ruleset: pin,
    name: option.name,
    summary:
      "SRD creature core stats; only reviewed simple attacks execute. Special abilities and incomplete source fields require adjudication.",
    metadata: {
      visibility: "catalog",
      tags: ["summon", type],
      source: {
        key: "revised-srd-35-creatures",
        locator:
          "https://github.com/katekorsaro/dnd3.5e-srd/blob/" + sourceCommit + "/" + base.path,
        license: "ogl-1.0a",
        attributionKey: "revised-srd-35-core",
      },
    },
    data: {
      level: base.level,
      hitPoints: base.hitPoints,
      armorClass: base.armorClass,
      size: base.size,
      type,
      abilities,
    },
    extension: {
      srd35Source: {
        sourceBlob: base.sha,
        mechanicsStatus: "summon-basic-statblock",
        hitDice: hd,
        ...(base.attackText ? { attackText: base.attackText.slice(0, 1000) } : {}),
        ...(template ? { template } : {}),
        ...(base.attack ? { attack: base.attack } : {}),
      },
    },
  };
}
