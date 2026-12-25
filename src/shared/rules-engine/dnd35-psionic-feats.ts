import type { CampaignSystem, CharacterSheet } from "@/shared/schemas/campaign-persistence";

type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Ability = keyof Classic["abilityScores"];
type Rule = {
  category: "psionic" | "general" | "metapsionic" | "item-creation";
  requirements?: string[];
  nonPsionic?: true;
  repeatable?: true;
};
const group = (category: Rule["category"], entries: Record<string, string[]>) =>
  Object.fromEntries(
    Object.entries(entries).map(([k, requirements]) => [k, { category, requirements }]),
  ) as Record<string, Rule>;
export const metapsionicCosts: Readonly<Record<string, number>> = {
  "burrowing-power": 2,
  "chain-power": 6,
  "delay-power": 2,
  "empower-power": 2,
  "enlarge-power": 0,
  "extend-power": 2,
  "maximize-power": 4,
  "opportunity-power": 6,
  "quicken-power": 6,
  "split-psionic-ray": 2,
  "twin-power": 6,
  "unconditional-power": 8,
  "widen-power": 4,
};
const rules: Record<string, Rule> = {
  ...group("psionic", {
    "aligned-attack": ["bab:6", "alignment-choice"],
    "body-fuel": [],
    "boost-construct": [],
    "combat-manifestation": [],
    "deep-impact": ["str:13", "feat:psionic-weapon", "bab:5"],
    "expanded-knowledge": ["manifester:3"],
    "fell-shot": ["dex:13", "feat:point-blank-shot", "feat:psionic-shot", "bab:5"],
    "focused-sunder": ["str:13", "feat:power-attack", "feat:improved-sunder"],
    "ghost-attack": ["bab:3"],
    "greater-power-penetration": ["feat:power-penetration"],
    "greater-power-specialization": ["feat:power-specialization", "ray-focus", "manifester:12"],
    "greater-psionic-endowment": ["feat:psionic-endowment"],
    "greater-psionic-fist": ["str:13", "feat:psionic-fist", "bab:5"],
    "greater-psionic-shot": ["feat:point-blank-shot", "feat:psionic-shot", "bab:5"],
    "greater-psionic-weapon": ["str:13", "feat:psionic-weapon", "bab:5"],
    "improved-psicrystal": ["feat:psicrystal-affinity"],
    inquisitor: ["wis:13"],
    "mental-leap": ["str:13", "skill:jump:5"],
    "metamorphic-transfer": ["wis:13", "manifester:5"],
    "narrow-mind": ["wis:13"],
    overchannel: [],
    "power-penetration": [],
    "power-specialization": ["ray-focus", "manifester:4"],
    "psicrystal-affinity": ["manifester:1"],
    "psicrystal-containment": ["feat:psicrystal-affinity", "manifester:3"],
    "psionic-body": [],
    "psionic-charge": ["dex:13", "feat:speed-of-thought"],
    "psionic-dodge": ["dex:13", "feat:dodge"],
    "psionic-endowment": [],
    "psionic-fist": ["str:13"],
    "psionic-meditation": ["wis:13", "skill:concentration:7"],
    "psionic-shot": ["feat:point-blank-shot"],
    "psionic-talent": ["reserve"],
    "psionic-weapon": ["str:13"],
    "return-shot": ["feat:point-blank-shot", "feat:psionic-shot", "feat:fell-shot", "bab:3"],
    "sidestep-charge": ["dex:13", "feat:dodge"],
    "speed-of-thought": ["wis:13"],
    talented: ["feat:overchannel"],
    "unavoidable-strike": ["str:13", "feat:psionic-fist", "bab:5"],
    "up-the-walls": ["wis:13"],
    "wounding-attack": ["bab:8"],
  }),
  ...group("general", {
    "antipsionic-magic": ["skill:spellcraft:5"],
    autonomous: [],
    "chaotic-mind": ["cha:15", "chaotic"],
    "cloak-dance": ["skill:hide:10", "skill:perform-dance:2"],
    "closed-mind": [],
    "deadly-precision": ["dex:15", "bab:5"],
    "force-of-will": ["feat:iron-will"],
    "greater-manyshot": [
      "dex:17",
      "feat:manyshot",
      "feat:point-blank-shot",
      "feat:rapid-shot",
      "bab:6",
    ],
    "hostile-mind": ["cha:15"],
    "mental-resistance": ["will:2"],
    "mind-over-body": ["con:13"],
    "open-minded": [],
    "psionic-affinity": [],
    "psionic-hole": ["con:15"],
    "rapid-metabolism": ["con:13"],
    "reckless-offense": ["bab:1"],
    "stand-still": ["str:13"],
    "wild-talent": [],
  }),
  ...group("item-creation", {
    "craft-cognizance-crystal": ["manifester:3"],
    "craft-dorje": ["manifester:5"],
    "craft-psicrown": ["manifester:12"],
    "craft-psionic-arms-and-armor": ["manifester:5"],
    "craft-psionic-construct": ["feat:craft-psionic-arms-and-armor", "feat:craft-universal-item"],
    "craft-universal-item": ["manifester:3"],
    "imprint-stone": ["manifester:1"],
    "scribe-tattoo": ["manifester:3"],
  }),
  ...group(
    "metapsionic",
    Object.fromEntries(
      Object.keys(metapsionicCosts).map((x) => [
        x,
        x === "split-psionic-ray" ? ["other-metapsionic"] : [],
      ]),
    ),
  ),
};
for (const id of [
  "antipsionic-magic",
  "chaotic-mind",
  "closed-mind",
  "force-of-will",
  "hostile-mind",
  "mental-resistance",
  "psionic-hole",
])
  rules[id].nonPsionic = true;
for (const id of [
  "expanded-knowledge",
  "improved-psicrystal",
  "metamorphic-transfer",
  "open-minded",
  "psionic-talent",
])
  rules[id].repeatable = true;
export const psionicFeatIds = Object.keys(rules).sort();
export const psionicFeatRule = (raw: string) =>
  Object.prototype.hasOwnProperty.call(rules, raw.replace(/^srd35-feat-/, ""))
    ? rules[raw.replace(/^srd35-feat-/, "")]
    : undefined;
export function hasPsionicFeat(s: Classic, id: string, choice?: string) {
  return !!s.details?.feats?.some(
    (x) => x.featId.replace(/^srd35-feat-/, "") === id && (!choice || x.choice === choice),
  );
}
export function psionicFeatEligibility(s: Classic, raw: string, choice?: string) {
  const id = raw.replace(/^srd35-feat-/, ""),
    r = psionicFeatRule(id);
  if (!r) return { status: "unknown" as const, missing: [] as string[] };
  const d = s.details,
    psi = d?.psionics,
    missing: string[] = [];
  const psionic =
    (psi?.maximumPowerPoints ?? 0) > 0 ||
    (psi?.manifesterLevel ?? 0) > 0 ||
    hasPsionicFeat(s, "wild-talent");
  if (r.nonPsionic && psionic) missing.push("non-psionic-character");
  if (r.category !== "general" && !psionic) missing.push("psionic-character");
  for (const req of r.requirements ?? []) {
    const [key, value, num] = req.split(":");
    if (key === "feat" && !hasPsionicFeat(s, value)) missing.push(req);
    else if (key === "bab" && (d?.combat?.baseAttackBonus ?? 0) < Number(value)) missing.push(req);
    else if (key === "will" && (d?.combat?.savingThrows?.will?.base ?? 0) < Number(value))
      missing.push(req);
    else if (key === "manifester" && (psi?.manifesterLevel ?? 0) < Number(value)) missing.push(req);
    else if (
      key === "skill" &&
      !s.skillRankHalves.some(
        (x) => x.skillId.replace(/^srd35-skill-/, "") === value && x.halves >= 2 * Number(num),
      )
    )
      missing.push("skill:" + value);
    else if (key === "reserve" && !(psi?.maximumPowerPoints ?? 0)) missing.push(req);
    else if (key === "ray-focus" && !hasPsionicFeat(s, "weapon-focus", "ray"))
      missing.push("feat:weapon-focus-ray");
    else if (key === "chaotic" && !d?.identity?.alignment?.startsWith("c")) missing.push(req);
    else if (key === "alignment-choice") {
      const mapping: Record<string, string> = {
        chaos: "c",
        chaotic: "c",
        law: "l",
        lawful: "l",
        good: "g",
        evil: "e",
      };
      if (!choice || !mapping[choice] || !d?.identity?.alignment?.includes(mapping[choice]))
        missing.push(req);
    } else if (
      key === "other-metapsionic" &&
      !Object.keys(metapsionicCosts).some((x) => x !== id && hasPsionicFeat(s, x))
    )
      missing.push(req);
    else if (["str", "dex", "con", "int", "wis", "cha"].includes(key)) {
      const a = key as Ability;
      const score =
        s.abilityScores[a] + (d?.abilities?.inherent?.[a] ?? 0) - (d?.abilities?.drain?.[a] ?? 0);
      if (score < Number(value)) missing.push(req);
    }
  }
  return { status: missing.length ? ("unmet" as const) : ("met" as const), missing };
}
export function psionicFeatPassive(s: Classic, stat: string) {
  const bonuses: Record<string, number> = {};
  for (const [id, skills] of [
    ["autonomous", ["autohypnosis", "knowledge-psionics"]],
    ["psionic-affinity", ["psicraft", "use-psionic-device"]],
  ] as const)
    if (hasPsionicFeat(s, id) && skills.some((x) => stat === "skill." + x))
      bonuses["feat." + id] = 2;
  return bonuses;
}
export function psionicContextBonus(s: Classic, task: string) {
  if (
    task === "gain-psionic-focus" &&
    hasPsionicFeat(s, "narrow-mind") &&
    psionicFeatEligibility(s, "narrow-mind").status === "met"
  )
    return 4;
  if (
    ["manifest-defensively", "manifest-grappled"].includes(task) &&
    hasPsionicFeat(s, "combat-manifestation") &&
    psionicFeatEligibility(s, "combat-manifestation").status === "met"
  )
    return 4;
  return 0;
}
export function psionicResistanceSave(s: Classic, psionic: boolean) {
  return psionic &&
    hasPsionicFeat(s, "closed-mind") &&
    psionicFeatEligibility(s, "closed-mind").status === "met"
    ? 2
    : 0;
}
export function metapsionicCost(s: Classic, feat: string, baseCost: number, level: number) {
  if (
    !Object.prototype.hasOwnProperty.call(metapsionicCosts, feat) ||
    !hasPsionicFeat(s, feat) ||
    !s.details?.psionics?.psionicFocus ||
    psionicFeatEligibility(s, feat).status !== "met" ||
    !Number.isInteger(baseCost) ||
    baseCost < 1 ||
    !Number.isInteger(level) ||
    level < 1
  )
    return null;
  const cost = baseCost + metapsionicCosts[feat];
  return cost <= level &&
    cost <=
      (s.details.psionics.currentPowerPoints ?? 0) + (s.details.psionics.temporaryPowerPoints ?? 0)
    ? cost
    : null;
}
