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
export function parseCreatureTables(text) {
  const result = new Map();
  let heading,
    fields = {},
    name;
  const emit = () => {
    if (!name || !fields["Hit Dice"] || !fields["Armor Class"] || !fields.Abilities) return;
    const hd = /^(\d+)d\d+/.exec(fields["Hit Dice"]),
      hp = /\((\d+) hp\)/.exec(fields["Hit Dice"]),
      ac = /^(\d+)/.exec(fields["Armor Class"]);
    const abilities = Object.fromEntries(
      [...fields.Abilities.matchAll(/\b(Str|Dex|Con|Int|Wis|Cha)\s+(\d+)\b/g)].map((m) => [
        m[1].toLowerCase(),
        { score: Number(m[2]) },
      ]),
    );
    const attack = /^([A-Za-z -]+?)\s+\+?(\d+)\s+melee\s+\((\d+d\d+(?:[+-]\d+)?)\)/i.exec(
      fields.Attack ?? "",
    );
    const type =
      /^(Fine|Diminutive|Tiny|Small|Medium|Large|Huge|Gargantuan|Colossal)\s+([A-Za-z ]+)/i.exec(
        fields.type ?? "",
      );
    if (!hd || !hp || !ac || !type || Object.keys(abilities).length !== 6) return;
    const key = slug(name);
    if (!result.has(key))
      result.set(key, {
        name,
        level: Number(hd[1]),
        hitPoints: Number(hp[1]),
        armorClass: Number(ac[1]),
        size: slug(type[1]),
        type: slug(type[2]),
        abilities,
        ...(attack
          ? { attack: { label: attack[1].trim(), bonus: Number(attack[2]), damage: attack[3] } }
          : {}),
      });
  };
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
export function importCreatureTables(dir) {
  const rows = new Map();
  for (const [path, sha] of Object.entries(manifest)) {
    const bytes = readFileSync(join(dir, path.split("/").pop()));
    if (gitBlobHash(bytes) !== sha) throw Error("Creature source hash mismatch");
    if (!bytes.toString("latin1").includes("Open Game Content"))
      throw Error("Creature source license missing");
    if (!path.endsWith(".md")) continue;
    for (const [id, r] of parseCreatureTables(bytes.toString("utf8")))
      if (!rows.has(id)) rows.set(id, { ...r, path, sha });
  }
  return rows;
}
export function summonCreatureRecord(option, table) {
  const name = option.name.toLowerCase();
  const variants = name.replace(/^(celestial|fiendish) /, "");
  // Do not execute template mechanics until independently reviewed.
  const templated = variants !== name;
  const reversed = name.includes(",")
    ? name
        .split(",")
        .reverse()
        .map((x) => x.trim())
        .join(" ")
    : name;
  const base = table.get(slug(name)) ?? table.get(slug(reversed));
  if (!base || templated || option.qualifier || option.element) return null;
  return {
    schemaVersion: 1,
    kind: "creature",
    id: option.id,
    revision: 1,
    ruleset: pin,
    name: option.name,
    summary: "Reviewed SRD creature stat block; simple attack effects only.",
    metadata: {
      visibility: "catalog",
      tags: ["summon", base.type],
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
      type: base.type,
      abilities: base.abilities,
    },
    extension: {
      srd35Source: {
        sourceBlob: base.sha,
        mechanicsStatus: "summon-basic-statblock",
        ...(base.attack ? { attack: base.attack } : {}),
      },
    },
  };
}
