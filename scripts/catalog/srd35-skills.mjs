import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitBlobHash, pin, sourceCommit } from "./srd35-spells.mjs";
const psionicFiles = {
  PsionicSkills: [
    "493e1be05fad60bd6c36e719041a764a5af160fe",
    "d75dff9ea6c8df7a212d84777c31656f671810cf",
  ],
  PsionicClasses: [
    "6d93d3265d0ee8aa02c960c837252d04aa37ba9f",
    "750bff8275cf25f9800764ab8f481d244378ccad",
  ],
};
const files = {
  SkillsI: ["317e1e8fbba0d2d05f36f14e6f9e64b635d74748", "8a6fce6c470a674a2f626b10888efcfb4bc48668"],
  SkillsII: [
    "2ba4d66cc22b1be6f2d914c39d0903a807579033",
    "0f6d44c962aaeeb98e687b6a3301fe677a1348df",
  ],
  ClassesI: [
    "2c903b5f2d2370952173c1b0401a6097f21376af",
    "b8471fde871e1b35631f08c5c2f8c24d0b094f66",
  ],
  ClassesII: [
    "e60cb67a56f12712155c0306c3ac6b7720d32955",
    "e96f0681886437d3e6926595e19b0d59934cb988",
  ],
};
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const knowledge = [
  "arcana",
  "architecture-and-engineering",
  "dungeoneering",
  "geography",
  "history",
  "local",
  "nature",
  "nobility-and-royalty",
  "religion",
  "the-planes",
];
export function skillReferenceData(dir) {
  const skills = {},
    classes = {};
  for (const [stem, [md, rtf]] of Object.entries(files)) {
    const data = readFileSync(join(dir, stem + ".md")),
      original = readFileSync(join(dir, stem + ".rtf"));
    if (
      gitBlobHash(data) !== md ||
      gitBlobHash(original) !== rtf ||
      !data.toString().includes("Open Game Content")
    )
      throw Error("Skill source hash or license mismatch");
    const text = data.toString();
    if (stem.startsWith("Skills")) {
      for (const m of text.matchAll(
        /^(?:## )?([A-Za-z][A-Za-z ]+?) \((Str|Dex|Con|Int|Wis|Cha|None)((?:; [^)]*)?)\)\s*$/gim,
      )) {
        const id = slug(m[1]);
        if (skills[id]) throw Error("Duplicate skill " + id);
        skills[id] = {
          ability: m[2].toLowerCase() === "none" ? null : m[2].toLowerCase(),
          trained: /trained only/i.test(m[3]),
          armor: /armor check penalty/i.test(m[3]) ? (id === "swim" ? 2 : 1) : 0,
          source: stem,
        };
      }
    } else {
      const blocks = text.split(/^## /m).slice(1);
      for (const block of blocks) {
        const name = slug(block.split("\n")[0]);
        if (
          !/^(barbarian|bard|cleric|druid|fighter|monk|paladin|ranger|rogue|sorcerer|wizard)$/.test(
            name,
          )
        )
          continue;
        const body = block.split("### Class Skills")[1]?.split("**")[0];
        const points = /Skill Points at Each Additional Level:\*\*\s*(\d+)/i.exec(block);
        if (!body || !points) throw Error("Missing class skill list " + name);
        const list = body.replace(/\s+/g, " ").split(/\bare\s+/)[1];
        const result = [];
        for (const m of list.matchAll(
          /([A-Za-z][A-Za-z ]*?)(?:\s*\(([^()]*)\))?\s*\((Str|Dex|Con|Int|Wis|Cha|n\/a)\)/gi,
        )) {
          const id = slug(m[1].replace(/^and /i, ""));
          if (m[2] && id === "knowledge" && m[2].startsWith("all skills")) result.push("knowledge");
          else if (m[2] && id === "knowledge") result.push("knowledge-" + slug(m[2]));
          else result.push(id);
        }
        classes[name] = { points: Number(points[1]), skills: result };
      }
    }
  }
  if (Object.keys(skills).length !== 36 || Object.keys(classes).length !== 11)
    throw Error(
      "Incomplete core skill tables " +
        Object.keys(skills).length +
        "/" +
        Object.keys(classes).length,
    );
  for (const k of knowledge) skills["knowledge-" + k] = { ...skills.knowledge };
  for (const [stem, [md, rtf]] of Object.entries(psionicFiles)) {
    const data = readFileSync(join(dir, stem + ".md"));
    if (
      gitBlobHash(data) !== md ||
      gitBlobHash(readFileSync(join(dir, stem + ".rtf"))) !== rtf ||
      !data.toString().includes("Open Game Content")
    )
      throw Error("Psionic skill source hash or license mismatch");
  }
  const psionic = readFileSync(join(dir, "PsionicSkills.md"), "utf8");
  for (const name of ["Autohypnosis", "Psicraft", "Use Psionic Device"]) {
    const m = new RegExp("^" + name + " \\((Wis|Int|Cha); Trained Only\\)$", "im").exec(psionic);
    if (!m) throw Error("Missing psionic skill: " + name);
    skills[slug(name)] = {
      ability: m[1].toLowerCase(),
      trained: true,
      armor: 0,
      source: "PsionicSkills",
    };
  }
  skills["knowledge-psionics"] = { ...skills.knowledge, source: "PsionicSkills" };
  // Reviewed base class lists from the pinned PsionicClasses source.
  classes.psion = {
    points: 2,
    skills: ["concentration", "craft", "knowledge", "profession", "psicraft"],
  };
  classes["psychic-warrior"] = {
    points: 2,
    skills: [
      "autohypnosis",
      "climb",
      "concentration",
      "craft",
      "jump",
      "knowledge-psionics",
      "profession",
      "ride",
      "search",
      "swim",
    ],
  };
  classes.soulknife = {
    points: 4,
    skills: [
      "autohypnosis",
      "climb",
      "concentration",
      "craft",
      "hide",
      "jump",
      "knowledge-psionics",
      "listen",
      "move-silently",
      "profession",
      "spot",
      "tumble",
    ],
  };
  classes.wilder = {
    points: 4,
    skills: [
      "autohypnosis",
      "balance",
      "bluff",
      "climb",
      "concentration",
      "craft",
      "escape-artist",
      "intimidate",
      "jump",
      "knowledge-psionics",
      "listen",
      "profession",
      "psicraft",
      "sense-motive",
      "spot",
      "swim",
      "tumble",
    ],
  };
  return { skills, classes };
}
export function skillRecords(dir) {
  const data = skillReferenceData(dir);
  return Object.entries(data.skills).map(([id, s]) => ({
    schemaVersion: 1,
    kind: "skill",
    id: "srd35-skill-" + id,
    revision: 1,
    ruleset: pin,
    name: id
      .split("-")
      .map((x) => x[0].toUpperCase() + x.slice(1))
      .join(" "),
    summary:
      (s.source === "PsionicSkills"
        ? "Psionic d20 skill reference. "
        : "Core d20 skill reference. ") +
      (s.trained ? "Training normally required. " : "") +
      (s.armor ? "Armor check penalty applies. " : ""),
    metadata: {
      visibility: "catalog",
      tags: ["skill", "srd35"],
      source: {
        key:
          s.source === "PsionicSkills" ? "revised-srd-35-psionic-skills" : "revised-srd-35-skills",
        locator:
          "https://github.com/katekorsaro/dnd3.5e-srd/blob/" +
          sourceCommit +
          (s.source === "PsionicSkills" ? "/02.conversion/" : "/04.done/") +
          s.source +
          ".md",
        license: "ogl-1.0a",
        attributionKey: "revised-srd-35-core",
      },
    },
    data: { ...(s.ability ? { keyAbility: s.ability } : {}), trainedOnly: s.trained },
    extension: {
      srd35Source: {
        sourceBlob: (files[s.source] ?? psionicFiles[s.source])[0],
        armorCheckMultiplier: s.armor,
        mechanicsStatus: "core-skill-check",
      },
    },
  }));
}
