import { describe, expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { classicFeatEligibility, classicFeatBonuses } from "@/shared/rules-engine/dnd35-feats";
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
function fixture(derived = true) {
  const sheet = characterSheetSchema.parse({
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 13, dex: 19, con: 14, int: 13, wis: 10, cha: 10 },
    skillRankHalves: [
      { skillId: "climb", halves: 4 },
      { skillId: "swim", halves: 2 },
    ],
    details: {
      ...(derived ? { featRulesMode: "derived" } : {}),
      combat: {
        baseAttackBonus: 6,
        initiative: { miscellaneous: 1 },
        savingThrows: { fortitude: { base: 2 }, reflex: { base: 2 }, will: { base: 2 } },
      },
      skills: {
        modifiers: [
          { skillId: "climb", ability: "str" },
          { skillId: "swim", ability: "str" },
        ],
      },
      feats: [
        { featId: "srd35-feat-athletic" },
        { featId: "athletic" },
        { featId: "skill-focus", choice: "climb" },
        { featId: "skill-focus", choice: "swim" },
        { featId: "great-fortitude" },
        { featId: "iron-will" },
        { featId: "lightning-reflexes" },
        { featId: "improved-initiative" },
        { featId: "power-attack" },
        { featId: "cleave" },
        { featId: "two-weapon-fighting" },
        { featId: "improved-two-weapon-fighting" },
        { featId: "custom-unverified" },
        { featId: "constructor" },
        { featId: "skill-focus", choice: "invalid" },
      ],
    },
  });
  if (sheet.system !== CampaignSystem.Dnd35) throw Error("wrong fixture");
  return sheet;
}
describe("reviewed classic feat rules", () => {
  it("adds passive effects once per feat, with separate Skill Focus choices and existing records preserved", () => {
    const sheet = fixture();
    const before = JSON.stringify(sheet);
    const view = campaignRulesEngine.evaluate(pin, sheet);
    expect(Object.fromEntries(view!.statistics.map((s) => [s.key, s.value]))).toMatchObject({
      initiative: 9,
      "save.fortitude": 6,
      "save.reflex": 8,
      "save.will": 4,
      "skill.climb": 8,
      "skill.swim": 7,
    });
    expect(classicFeatBonuses(sheet, "skill.climb")).toEqual({
      "feat.athletic": 2,
      "feat.skill-focus": 3,
    });
    expect(classicFeatBonuses(sheet, "skill.jump")).toEqual({});
    expect(classicFeatBonuses(fixture(false), "initiative")).toEqual({});
    expect(JSON.stringify(sheet)).toBe(before);
  });
  it("checks transitive prerequisites and unknowns without granting feats", () => {
    const sheet = fixture();
    expect(classicFeatEligibility(sheet, "srd35-feat-great-cleave").status).toBe("met");
    expect(classicFeatEligibility(sheet, "greater-two-weapon-fighting")).toEqual({
      status: "unmet",
      missing: ["bab:11"],
    });
    expect(classicFeatEligibility(sheet, "spring-attack").missing).toEqual([
      "feat:dodge",
      "feat:mobility",
    ]);
    expect(classicFeatEligibility(sheet, "skill-focus", "climb").status).toBe("met");
    expect(classicFeatEligibility(sheet, "skill-focus", "unknown").status).toBe("unmet");
    expect(classicFeatEligibility(sheet, "custom-unverified").status).toBe("unknown");
    expect(classicFeatEligibility(sheet, "constructor").status).toBe("unknown");
    sheet.abilityScores.str = 12;
    expect(classicFeatEligibility(sheet, "great-cleave").missing).toContain("feat:cleave");
    expect(classicFeatEligibility(sheet, "power-attack").missing).toEqual(["str:13"]);
  });
  it("uses current effective ability and refuses absent prerequisites or missing skill selection", () => {
    const sheet = fixture();
    sheet.details!.abilities = {
      damage: { str: 2 },
      temporary: { str: 1 },
      inherent: { str: 1 },
      drain: { str: 1 },
    };
    expect(classicFeatEligibility(sheet, "power-attack").status).toBe("unmet");
    expect(classicFeatEligibility(sheet, "weapon-finesse").status).toBe("met");
    expect(classicFeatEligibility(sheet, "skill-focus").status).toBe("unmet");
    delete sheet.details!.combat!.baseAttackBonus;
    expect(classicFeatEligibility(sheet, "weapon-finesse").status).toBe("unmet");
    expect(classicFeatEligibility(sheet, "improved-trip").missing).toEqual([
      "feat:combat-expertise",
    ]);
  });
});
