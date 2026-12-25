import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitBlobHash, pin, sourceCommit } from "./srd35-spells.mjs";
const files = {
  "PsionicPowersA-C": "7c23278b53c7127ded6fc57860a61af520380d8e",
  "PsionicPowersD-F": "f818bbde5e9ce237af3a0a71cd8c6e864b91a3aa",
  "PsionicPowersG-P": "7c22a98317cb9645bc67e00aa4c841f20cb191c0",
  "PsionicPowersQ-W": "48c512cb67e92a72c1cbffcbfc43b39762dad2b3",
};
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const list = {
  seer: "clairsentience",
  shaper: "metacreativity",
  kineticist: "psychokinesis",
  egoist: "psychometabolism",
  nomad: "psychoportation",
  telepath: "telepathy",
};
const sources = (s) =>
  s.toLowerCase() === "psion/wilder" ? ["psion", "wilder"] : [list[s.toLowerCase()] ?? slug(s)];
export function psionicPowerRecords(dir) {
  const result = [];
  for (const [file, hash] of Object.entries(files)) {
    const bytes = readFileSync(join(dir, file + ".md")),
      text = bytes.toString();
    if (gitBlobHash(bytes) !== hash || !text.includes("Open Game Content"))
      throw Error("Power source mismatch");
    for (const body of text.split(/^# /m).slice(1)) {
      const lines = body.split("\n"),
        name = lines[0].trim(),
        field = (k) => new RegExp("^\\*\\*" + k + ":\\*\\* *(.+)$", "mi").exec(body)?.[1]?.trim();
      const school = slug(
        lines.find((x, i) => i > 0 && x.trim())?.split(/[ (\\[]/)[0] ?? "",
      ).replace(/^psychokinetic$/, "psychokinesis");
      const levels = field("Level"),
        points = field("Power Points");
      if (!levels || !points || !Object.values(list).includes(school))
        throw Error("Invalid power " + name + " " + school);
      const rows = levels.split(",").flatMap((x) => {
        const m = /^\s*([a-z/ ]+?)\s+(\d+)\s*$/i.exec(x);
        if (!m) throw Error("Invalid power list " + x);
        return sources(m[1]).map((id) => ({ id, level: Number(m[2]) }));
      });
      const id = "srd35-power-" + slug(name);
      const xp = /\bXP\b/i.test(points),
        variable = /see text/i.test(points) || !/^\d+$/.test(points);
      const reviewed = id === "srd35-power-body-adjustment";
      const powerPoints = Object.fromEntries(rows.map((r) => [r.id, 2 * r.level - 1]));
      result.push({
        schemaVersion: 1,
        kind: "power",
        id,
        revision: 1,
        ruleset: pin,
        name,
        summary:
          "Psionic power from the revised open SRD. " +
          (reviewed ? "Reviewed personal healing." : "Reference mechanics require review."),
        metadata: {
          visibility: "catalog",
          tags: ["psionic", school, "srd35"],
          source: {
            key: "revised-srd-35-psionic-powers",
            locator:
              "https://github.com/katekorsaro/dnd3.5e-srd/blob/" +
              sourceCommit +
              "/02.conversion/" +
              file +
              ".md",
            license: "ogl-1.0a",
            attributionKey: "revised-srd-35-core",
          },
        },
        data: {
          level: Math.min(...rows.map((r) => r.level)),
          traditions: ["psionic"],
          school,
          spellLists: rows.map((r) => ({
            source: {
              kind: Object.values(list).includes(r.id) ? "subclass" : "class",
              id: r.id,
              ruleset: pin,
              revision: 1,
            },
            level: r.level,
          })),
          castingTime: field("Manifesting Time"),
          range: field("Range"),
          duration: field("Duration"),
          ...(reviewed
            ? { targeting: { mode: "self" }, persistence: { mode: "instantaneous" } }
            : {}),
        },
        extension: {
          psionicSource: {
            sourceBlob: hash,
            pointCost: points,
            powerPoints,
            xp,
            variable,
            mechanicsStatus: reviewed ? "reviewed-personal-healing" : "reference-only",
          },
        },
      });
    }
  }
  if (result.length !== 286 || new Set(result.map((r) => r.id)).size !== result.length)
    throw Error("Incomplete power catalog " + result.length);
  return result;
}
export function psionicPowerAccess(dir) {
  return Object.fromEntries(
    psionicPowerRecords(dir).map((r) => [
      r.id,
      {
        school: r.data.school,
        lists: Object.fromEntries(r.data.spellLists.map((x) => [x.source.id, x.level])),
        xp: r.extension.psionicSource.xp,
        variable: r.extension.psionicSource.variable,
      },
    ]),
  );
}
