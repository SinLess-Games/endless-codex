import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitBlobHash, pin, sourceCommit } from "./srd35-spells.mjs";
export const featFiles = {
  Feats: [
    "04.done",
    "0932c7acb6ded1372960514fb04d199ac22e83a5",
    "3f14f5ac56327c047d7bf15cf09b5a65e14d193e",
    "core",
  ],
  EpicFeats: [
    "02.conversion",
    "fd995983f5ed330accbda70cadd8946304e97808",
    "ee0440b8479d939d3dace1607e713a0acb7d94bc",
    "epic",
  ],
  MonsterFeats: [
    "02.conversion",
    "5930772d3cec946d4d33cd3f50b212ee9ea38da2",
    "84603192011e7c4a209768d61f9f1d39f722cdac",
    "monster",
  ],
  PsionicsFeats: [
    "02.conversion",
    "a239863e575a9fd0fbcdf96162dffc5b6a1ae06d",
    "7f69c165cf79b23a8168b4c45f899e5d8dc31d54",
    "psionic",
  ],
  DivineAbilitiesandFeats: [
    "02.conversion",
    "39897bf94a129a87e0b9d4eac73cd8fcdb56a83b",
    "eb12c581131cf02aeb25fdf7e393b6cfbb9db0ce",
    "divine",
  ],
};
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const clean = (s) =>
  s
    .replace(/\\([[\]])/g, "$1")
    .replace(/\*/g, "")
    .trim();
const protectedTerm =
  /\b(?:beholder|gauth|carrion crawler|tanar.ri|baatezu|displacer beast|githyanki|githzerai|mind flayer|illithid|umber hulk|yuan.ti|kuo.toa|slaad|faer.n|forgotten realms|red wizard|city of sigil|lady of pain)\b/i;
const kindPattern =
  /\b(?:general|epic|psionic|metamagic|metapsionic|item creation|divine|wild|fighter)\b/i;
function title(s) {
  return s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
export function parseFeats(file, text) {
  const [folder, hash, , domain] = featFiles[file];
  const lines = text.split(/\r?\n/);
  const heads = lines.flatMap((l, i) => {
    const v = clean(l).replace(/^#{1,6}\s+/, "");
    const m = /^([^[]+?)\s*((?:\[[^\]]+\]\s*)+)$/.exec(v);
    if (
      !m ||
      !kindPattern.test(m[2]) ||
      (!l.startsWith("### ") && m[1].toUpperCase() !== m[1]) ||
      /feat name/i.test(m[1])
    )
      return [];
    return [
      {
        i,
        name: file === "Feats" ? m[1].trim() : title(m[1].trim()),
        categories: [...m[2].matchAll(/\[([^\]]+)\]/g)].flatMap((x) => x[1].split(",").map(slug)),
      },
    ];
  });
  const rows = [];
  for (const [j, h] of heads.entries()) {
    if (protectedTerm.test(h.name)) continue;
    const section = lines
      .slice(h.i + 1, heads[j + 1]?.i ?? lines.length)
      .join("\n")
      .replace(/\n/g, " ");
    const fields = {};
    for (const m of section.matchAll(
      /\*\*(Prerequisites?|Benefit|Normal|Special):?\s*\*\*\s*(.*?)(?=\*\*(?:Prerequisites?|Benefit|Normal|Special):?\s*\*\*|$)/gi,
    )) {
      fields[slug(m[1])] = clean(m[2]).replace(/\s+/g, " ");
    }
    const req = fields.prerequisite ?? fields.prerequisites ?? "";
    const requirements = [];
    // Only numeric requirements with unambiguous syntax. The source locator
    // retains the full conditions for review; no automatic legality yet.
    for (const m of req.matchAll(/\b(Str|Dex|Con|Int|Wis|Cha)\s+(\d+)\b/g))
      requirements.push({ kind: "ability", ability: m[1].toLowerCase(), minimum: Number(m[2]) });
    for (const m of req.matchAll(/base attack bonus\s*\+?(\d+)/gi))
      requirements.push({ kind: "base-attack", minimum: Number(m[1]) });
    const categories = [...new Set([domain, ...h.categories])];
    rows.push({
      schemaVersion: 1,
      kind: "feat",
      id: "srd35-feat-" + slug(h.name),
      revision: 1,
      ruleset: pin,
      name: h.name,
      summary:
        categories.join(", ") +
        " feat. " +
        (requirements.length ? "Recorded numeric prerequisites; " : "") +
        "Full prerequisite and effect adjudication pending.",
      metadata: {
        visibility: "catalog",
        tags: categories,
        source: {
          key: "revised-srd-35-feats",
          locator:
            "https://github.com/katekorsaro/dnd3.5e-srd/blob/" +
            sourceCommit +
            "/" +
            folder +
            "/" +
            file +
            ".md#" +
            slug(h.name),
          license: "ogl-1.0a",
          attributionKey: "revised-srd-35-core",
        },
      },
      data: {
        categories,
        requirements,
        ...(/(?:gain|take|select) this feat multiple times|feat can be taken multiple times/i.test(
          fields.special ?? "",
        )
          ? { repeatable: true }
          : {}),
        ...(/fighter bonus feat/i.test(fields.special ?? "") || categories.includes("fighter")
          ? { fighterBonus: true }
          : {}),
      },
      extension: {
        srd35Source: {
          file: file + ".md",
          sourceBlob: hash,
          entry: h.name,
          mechanicsStatus: "reference-only",
          hasPrerequisites: !!req,
          hasBenefit: !!fields.benefit,
          fullPrerequisiteReview: !!req,
        },
      },
    });
  }
  return rows;
}
export function importFeats(dir) {
  if (
    gitBlobHash(readFileSync(join(dir, "Legal.pinned.rtf"))) !==
    "6ea85c080bc59f7e8fca44cf5c1b09cd82739bcd"
  )
    throw Error("Legal hash mismatch");
  const all = new Map();
  for (const [file, [, hash, original]] of Object.entries(featFiles)) {
    const bytes = readFileSync(join(dir, file + ".md")),
      rtf = readFileSync(join(dir, file + ".rtf"));
    if (
      gitBlobHash(bytes) !== hash ||
      gitBlobHash(rtf) !== original ||
      !rtf.toString("latin1").includes("Open Game Content")
    )
      throw Error("Source hash or declaration mismatch " + file);
    for (const r of parseFeats(file, bytes.toString("utf8"))) {
      if (all.has(r.id)) {
        // Preserve distinct source versions of same-named feats rather than
        // silently merging prerequisites across editions or sections.
        r.id += "-" + featFiles[file][3];
        if (all.has(r.id)) throw Error("Duplicate feat in source " + r.id);
      }
      all.set(r.id, r);
    }
  }
  return [...all.values()];
}
