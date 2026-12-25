import { readFileSync } from "node:fs";
import { join } from "node:path";
import { verifySource, pin, importCoreSpells, sourceCommit } from "./srd35-spells.mjs";
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const romans = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix"];
export function parseSummonOptions(text) {
  const result = { monster: [], nature: [] };
  let family,
    rank = 0;
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (t === "**Summon Monster**") {
      family = "monster";
      rank = 0;
      continue;
    }
    if (t === "**Summon Nature's Ally**") {
      family = "nature";
      rank = 0;
      continue;
    }
    if (!family) continue;
    if (/^[- ]{10,}$/.test(t) && rank === 9) {
      family = undefined;
      continue;
    }
    const m = /^\*\*(\d)(?:st|nd|rd|th) Level\*\*$/.exec(t);
    if (m) {
      rank = Number(m[1]);
      continue;
    }
    if (!rank || !t || t.startsWith("1 May") || t.startsWith("\\*Can") || /^[- ]+$/.test(t))
      continue;
    const aquatic = t.includes("^1^"),
      alignment =
        family === "monster" ? /\s{2,}(LG|NG|CG|LN|N|CN|LE|NE|CE)$/.exec(t)?.[1] : undefined;
    if (family === "monster" && !alignment) continue;
    let name = t
      .replace(/\s{2,}(LG|NG|CG|LN|N|CN|LE|NE|CE)$/, "")
      .replace(/\*\*\^1\^\s*\*\*/g, "")
      .replace(/\\\*/g, "")
      .replace(/\\([[\]])/g, "$1")
      .trim();
    const qualifier = /\[([^\]]+)\]/.exec(name)?.[1];
    // Keep variant identity and aquatic restriction, not copied rule prose.
    name = name
      .replace(/\s*\[[^\]]+\]/g, "")
      .replace(/\s*\((animal|dinosaur|sprite|genie|demon|devil|guardinal|eladrin)\)/gi, "")
      .trim();
    if (!name) continue;
    const variants =
      name === "Mephit (any)"
        ? ["air", "dust", "earth", "fire", "ice", "magma", "ooze", "salt", "steam", "water"]
        : /Elemental,.*(?:\(any\)|elder)/i.test(name)
          ? ["air", "earth", "fire", "water"]
          : [null];
    for (const variant of variants) {
      const label = variant ? name.replace(/\s*\(any\)/, "") + " " + variant : name;
      result[family].push({
        rank,
        name: label,
        id: "srd35-summon-option-" + slug(label + (qualifier ? " " + qualifier : "")),
        aquatic,
        ...(alignment ? { alignment } : {}),
        ...(qualifier ? { qualifier } : {}),
        ...(variant ? { element: variant } : {}),
      });
    }
  }
  return result;
}
export function importSummonOptions(dir) {
  verifySource(dir);
  const raw = readFileSync(join(dir, "SpellsS.md"), "utf8");
  const options = parseSummonOptions(raw);
  for (const family of ["monster", "nature"])
    for (let rank = 1; rank <= 9; rank++) {
      if (!options[family].some((x) => x.rank === rank))
        throw Error("Missing summon rank " + family + rank);
    }
  const spells = importCoreSpells(dir);
  return {
    options,
    spells: spells.filter((r) => /^(summon-monster|summon-nature-s-ally|planar-ally)/.test(r.id)),
    pin,
    sourceCommit,
    romans,
  };
}
