import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
export const sourceCommit = "e5fcbdea40c970383c2824179fed3e289d571239";
export const sourceFiles = {
  "Legal.md": "ab0174c1ad12bb91413a24c5fd9f672fe31b8c85",
  "SpellsA-B.md": "efe463d25eda1fdc8964a2c2a8bffd6c70c6ad44",
  "SpellsC.md": "8e31ff8ebf9eacd061961517eb101990186f63a6",
  "SpellsD-E.md": "834a5a01ded4b3232665622947269afa848b267b",
  "SpellsF-G.md": "0158837729bfed0c82ff9014dde0f8cec5ce135a",
  "SpellsH-L.md": "44953692b131667aa1bbf30c11b0efff64c0058b",
  "SpellsM-O.md": "732268faf80ea656c908b557e4a052f7b61f4e93",
  "SpellsP-R.md": "2915c3335574a7ca258123d369b40dce9f357cd5",
  "SpellsS.md": "7ed7b6b4373e81ae1df13c1901a043c5b9f9ef60",
  "SpellsT-Z.md": "e08d678f99f8eadca83c5e0cb6054ccf41026d5a",
};
export const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
const classes = {
  Brd: ["bard"],
  Clr: ["cleric"],
  Drd: ["druid"],
  Rgr: ["ranger"],
  Pal: ["paladin"],
  "Sor/Wiz": ["sorcerer", "wizard"],
  Wiz: ["wizard"],
};
const domains = new Set(
  "Air Animal Chaos Death Destruction Earth Evil Fire Good Healing Knowledge Law Luck Magic Plant Protection Strength Sun Travel Trickery War Water".split(
    " ",
  ),
);
const schoolPattern =
  /^(Abjuration|Conjuration|Divination|Enchantment|Evocation|Illusion|Necromancy|Transmutation|Universal)(?: \(([^)]+)\))?(?: \\\[([^\]]+)\\\])?$/;
const protectedTerm =
  /\b(?:beholder|gauth|carrion crawler|tanar.ri|baatezu|displacer beast|githyanki|githzerai|mind flayer|illithid|umber hulk|yuan.ti|kuo.toa|slaad|faer.n|forgotten realms|red wizard|city of sigil|lady of pain|ysgard|pandemonium|carceri|gehenna|baator|acheron|mechanus|arcadia|celestia|bytopia|elysium|beastlands|arborea|outlands)\b/i;
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const clean = (s) =>
  s
    .replace(/\\([[\]'])/g, "$1")
    .replace(/\*/g, "")
    .trim();
const ref = (kind, id) => ({ kind, id, revision: 1, ruleset: pin });
export function gitBlobHash(bytes) {
  return createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex");
}
export function verifySource(dir) {
  const docs = {};
  for (const [file, hash] of Object.entries(sourceFiles)) {
    const bytes = readFileSync(join(dir, file));
    if (gitBlobHash(bytes) !== hash) throw new Error("Source hash mismatch: " + file);
    docs[file] = bytes.toString("utf8");
  }
  if (
    gitBlobHash(readFileSync(join(dir, "Legal.pinned.rtf"))) !==
    "6ea85c080bc59f7e8fca44cf5c1b09cd82739bcd"
  )
    throw Error("Legal RTF mismatch");
  if (
    !docs["Legal.md"].includes("All of the rest of the SRD is Open Game Content") ||
    !docs["Legal.md"].includes("System Reference Document Copyright 2000-2003")
  )
    throw Error("License declaration missing");
  return docs;
}
const componentMap = {
  V: "verbal",
  S: "somatic",
  M: "material",
  F: "focus",
  DF: "divine-focus",
  XP: "experience",
};
export function parseSpellFile(file, text) {
  if (!text.startsWith("This material is Open Game Content"))
    throw Error("Missing OGC declaration: " + file);
  const lines = text
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const heads = lines.flatMap((l, i) =>
    schoolPattern.test(l) && lines[i + 1]?.startsWith("**Level") ? [i] : [],
  );
  const rows = [];
  for (const [j, i] of heads.entries()) {
    const name = clean(lines[i - 1]),
      id = slug(name),
      [, school, subschool, descriptors] = schoolPattern.exec(lines[i]);
    if (!id || protectedTerm.test(name)) throw Error("Excluded or invalid spell name: " + name);
    const section = lines.slice(i + 1, heads[j + 1] === undefined ? undefined : heads[j + 1] - 1);
    const fields = {};
    let k = 0;
    for (; k < section.length; k++) {
      const m = /^\*\*([^:*]+):?\s*\*\*\s*(.*)$/.exec(section[k]);
      if (!m) break;
      fields[m[1].trim().replace(/:$/, "")] = clean(m[2]);
    }
    const lists = [];
    for (const part of fields.Level.split(",")) {
      const m = /^([A-Za-z/]+)\s+([0-9])$/.exec(part.trim());
      if (!m) throw Error("Unparsed class rank: " + name);
      const [, label, level] = m;
      for (const cl of classes[label] ?? []) {
        lists.push({ source: ref("class", cl), level: Number(level) });
      }
      if (!classes[label]) {
        if (!domains.has(label)) throw Error("Unknown spell list: " + label);
        lists.push({ source: ref("domain", slug(label)), level: Number(level) });
      }
    }
    const tradition = [
      ...new Set(
        lists.map((x) =>
          x.source.kind === "domain" ||
          ["cleric", "druid", "ranger", "paladin"].includes(x.source.id)
            ? "divine"
            : "arcane",
        ),
      ),
    ];
    const data = {
      level: Math.min(...lists.map((x) => x.level)),
      school: slug(school),
      ...(subschool ? { subschool: slug(subschool) } : {}),
      ...(descriptors ? { descriptors: descriptors.split(",").map(slug) } : {}),
      traditions: tradition,
      spellLists: lists,
    };
    const recorded = fields.Components ?? fields.Component;
    if (recorded) {
      data.components = recorded.split(",").map((x) => componentMap[x.trim()] ?? slug(x.trim()));
      // Material quantities, conditional alternatives and XP costs are not inferred.
      data.componentRequirements = recorded.split(",").map((x) => {
        const v = x.trim();
        return v === "V" || v === "S"
          ? { kind: componentMap[v] }
          : { kind: "special", requirement: "srd35-" + slug(v) };
      });
    }
    for (const [src, dst] of [
      ["Casting Time", "castingTime"],
      ["Range", "range"],
      ["Duration", "duration"],
    ]) {
      if (fields[src] && !protectedTerm.test(fields[src])) data[dst] = fields[src];
    }
    if (fields["Saving Throw"] && !protectedTerm.test(fields["Saving Throw"]))
      data.savingThrow = slug(fields["Saving Throw"]);
    const recordedFields = {};
    for (const [key, value] of Object.entries(fields)) {
      if (!protectedTerm.test(value)) recordedFields[slug(key)] = value;
    }
    const inheritance = section
      .slice(k)
      .join(" ")
      .match(/(?:functions? (?:similarly to|like)|works? like|as)\s+\*([^*]{1,100})\*/i);
    const inherited =
      inheritance && !protectedTerm.test(inheritance[1]) ? slug(inheritance[1]) : null;
    // Preserve factual stat-block fields, not unreviewed descriptive prose.
    // Unknown/inherited data is explicit rather than guessed.
    const missing = [
      "components",
      "casting-time",
      "range",
      "duration",
      "saving-throw",
      "spell-resistance",
    ].filter((x) => !(x in recordedFields));
    const summary = [
      school + " spell",
      lists.map((x) => x.source.id + " " + x.level).join(", "),
      recorded ? "Components: " + recorded : "Components: inherited or unspecified",
      fields["Effect"] && !protectedTerm.test(fields["Effect"])
        ? "Effect: " + fields["Effect"]
        : "",
    ]
      .filter(Boolean)
      .join(". ");
    rows.push({
      schemaVersion: 1,
      kind: "spell",
      id,
      revision: 1,
      ruleset: pin,
      name,
      summary,
      metadata: {
        visibility: "catalog",
        tags: [slug(school), "srd35", ...(subschool ? [slug(subschool)] : [])],
        source: {
          key: "revised-srd-35-core",
          locator:
            "https://github.com/katekorsaro/dnd3.5e-srd/blob/" +
            sourceCommit +
            "/02.conversion/" +
            file +
            "#" +
            id,
          license: "ogl-1.0a",
          attributionKey: "revised-srd-35-core",
        },
      },
      data,
      extension: {
        srd35Source: {
          file,
          sourceBlob: sourceFiles[file],
          entry: name,
          recordedFields,
          missing,
          inheritedFrom: inherited,
          mechanicsStatus: "reference-only",
        },
      },
    });
  }
  return rows;
}
export function importCoreSpells(dir) {
  const docs = verifySource(dir);
  const result = Object.entries(docs)
    .filter(([file]) => file.startsWith("Spells"))
    .flatMap(([file, text]) => parseSpellFile(file, text));
  if (result.length !== 605 || new Set(result.map((x) => x.id)).size !== result.length)
    throw Error("Unexpected spell inventory count or duplicate");
  return result;
}
