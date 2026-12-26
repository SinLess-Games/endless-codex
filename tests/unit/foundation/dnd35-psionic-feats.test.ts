import { expect, it } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  psionicFeatIds,
  psionicFeatRule,
  psionicFeatEligibility,
  psionicFeatPassive,
  psionicContextBonus,
  psionicResistanceSave,
  metapsionicCosts,
  metapsionicCost,
} from "@/shared/rules-engine/dnd35-psionic-feats";
import { classicFeatEligibility, classicFeatBonuses } from "@/shared/rules-engine/dnd35-feats";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const b = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 18, dex: 18, con: 18, int: 18, wis: 18, cha: 18 },
  skillRankHalves: ["spellcraft", "hide", "perform-dance", "jump", "concentration"].map(
    (skillId) => ({ skillId, halves: 20 }),
  ),
  details: {
    identity: { alignment: "cg" },
    featRulesMode: "derived",
    combat: { baseAttackBonus: 12, savingThrows: { will: { base: 5 } } },
    psionics: {
      currentPowerPoints: 30,
      maximumPowerPoints: 30,
      manifesterLevel: 15,
      psionicFocus: true,
    },
  },
} as Classic;
const s = {
  ...b,
  details: {
    ...b.details,
    feats: [
      ...psionicFeatIds.map((featId) => ({ featId })),
      ...[
        "weapon-focus",
        "point-blank-shot",
        "power-attack",
        "improved-sunder",
        "iron-will",
        "manyshot",
        "rapid-shot",
        "dodge",
      ].map((featId) => ({ featId, choice: featId === "weapon-focus" ? "ray" : undefined })),
    ],
  },
} as Classic;
it("reviews all 80 licensed feat prerequisites and applies the correct character restrictions", () => {
  expect(psionicFeatIds).toHaveLength(80);
  expect(new Set(psionicFeatIds).size).toBe(80);
  const non = s.details?.feats?.filter((x) => x.featId !== "wild-talent");
  const mundane = { ...s, details: { ...s.details, feats: non, psionics: undefined } };
  for (const id of psionicFeatIds) {
    const r = psionicFeatRule(id)!;
    expect(classicFeatEligibility(s, id, id === "aligned-attack" ? "good" : undefined).status).toBe(
      r.nonPsionic ? "unmet" : "met",
    );
    if (r.nonPsionic) expect(psionicFeatEligibility(mundane, id).status).toBe("met");
    if (r.category !== "general")
      expect(psionicFeatEligibility(mundane, id).missing).toContain("psionic-character");
  }
  expect(psionicFeatEligibility(b, "missing").status).toBe("unknown");
  expect(psionicFeatEligibility(b, "craft-psionic-construct").missing).toContain(
    "feat:craft-universal-item",
  );
  expect(psionicFeatEligibility(b, "split-psionic-ray").missing).toContain("other-metapsionic");
  expect(psionicFeatEligibility(s, "aligned-attack", "law").status).toBe("unmet");
  expect(psionicFeatEligibility({ ...s, skillRankHalves: [] }, "cloak-dance").missing).toContain(
    "skill:hide",
  );
  expect(
    psionicFeatEligibility(
      { ...mundane, details: { ...mundane.details, identity: { alignment: "lg" } } },
      "chaotic-mind",
    ).missing,
  ).toContain("chaotic");
  expect(
    psionicFeatEligibility(
      { ...s, abilityScores: { ...s.abilityScores, str: 10 } },
      "psionic-weapon",
    ).missing,
  ).toContain("str:13");
  expect(
    psionicFeatEligibility(
      { ...s, details: { ...s.details, combat: { baseAttackBonus: 0 } } },
      "wounding-attack",
    ).missing,
  ).toContain("bab:8");
  expect(
    psionicFeatEligibility(
      { ...s, details: { ...s.details, psionics: { maximumPowerPoints: 1, manifesterLevel: 1 } } },
      "craft-psicrown",
    ).missing,
  ).toContain("manifester:12");
  expect(psionicFeatRule("psionic-talent")?.repeatable).toBe(true);
  expect(
    psionicFeatEligibility(
      { ...mundane, details: { ...mundane.details, combat: {} } },
      "mental-resistance",
    ).missing,
  ).toContain("will:2");
});
it("applies passive and contextual bonuses without turning them into global bonuses", () => {
  expect(psionicFeatPassive(s, "skill.autohypnosis")).toEqual({ "feat.autonomous": 2 });
  expect(classicFeatBonuses(s, "skill.psicraft")).toEqual({ "feat.psionic-affinity": 2 });
  expect(psionicFeatPassive(s, "save.will")).toEqual({});
  expect(psionicContextBonus(s, "gain-psionic-focus")).toBe(4);
  expect(psionicContextBonus(s, "manifest-grappled")).toBe(4);
  expect(psionicContextBonus(b, "manifest-defensively")).toBe(0);
  expect(psionicContextBonus(s, "other")).toBe(0);
  expect(psionicResistanceSave(s, true)).toBe(0);
  const mundane = {
    ...s,
    details: { ...s.details, psionics: undefined, feats: [{ featId: "closed-mind" }] },
  };
  expect(psionicResistanceSave(mundane, true)).toBe(2);
  expect(psionicResistanceSave(mundane, false)).toBe(0);
});
it("checks all metapsionic surcharges, focus, and the manifestation cap", () => {
  expect(Object.keys(metapsionicCosts)).toHaveLength(13);
  for (const [id, cost] of Object.entries(metapsionicCosts))
    expect(metapsionicCost(s, id, 1, 15)).toBe(1 + cost);
  expect(metapsionicCost(s, "quicken-power", 10, 15)).toBeNull();
  expect(metapsionicCost(b, "quicken-power", 1, 15)).toBeNull();
  expect(metapsionicCost(s, "missing", 1, 15)).toBeNull();
  expect(metapsionicCost(s, "extend-power", 0, 15)).toBeNull();
  expect(
    metapsionicCost(
      {
        ...s,
        details: { ...s.details, psionics: { ...s.details?.psionics, psionicFocus: false } },
      },
      "extend-power",
      1,
      15,
    ),
  ).toBeNull();
  expect(
    metapsionicCost(
      {
        ...s,
        details: { ...s.details, psionics: { ...s.details?.psionics, currentPowerPoints: 0 } },
      },
      "extend-power",
      1,
      15,
    ),
  ).toBeNull();
});
