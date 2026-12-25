import { expect, it } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  nextTenIds,
  nextTenEligibility,
  armorSkinBonus,
  automaticMetamagicRank,
  augmentSummon,
  augmentedAlchemy,
  reviewedAlchemyProfile,
} from "@/shared/rules-engine/dnd35-feat-next-ten";
import { classicFeatEligibility, classicFeatBonuses } from "@/shared/rules-engine/dnd35-feats";
import {
  updateFirstTen,
  armorProficient,
  nonproficientArmorPenalty,
} from "@/shared/rules-engine/dnd35-feat-first-ten";
import { classicMetamagic } from "@/shared/rules-engine/dnd35-metamagic";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { advanceMundaneCraft } from "@/shared/rules-engine/dnd35-crafting";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  experience: 500000,
  abilityScores: { str: 14, dex: 14, con: 14, int: 26, wis: 14, cha: 14 },
  skillRankHalves: [
    { skillId: "craft-alchemy", halves: 48 },
    { skillId: "spellcraft", halves: 60 },
  ],
  details: {
    featRulesMode: "derived",
    skillRulesMode: "core-class",
    advancement: { classLevels: [{ classId: "wizard", level: 30 }] },
    combat: {
      armorClass: { natural: 2 },
      armorCategory: "medium",
      hitPoints: { current: 40, maximum: 40 },
    },
    skills: { armorCheckPenalty: -3 },
    spellcasting: [
      {
        sourceId: "wizard",
        tradition: "arcane",
        castingMode: "prepared",
        casterLevel: 20,
        ability: "int",
        slots: [{ level: 9, base: 4, used: 0 }],
        spells: [],
      },
    ],
    feats: [
      { featId: "quicken-spell" },
      { featId: "silent-spell" },
      { featId: "still-spell" },
      { featId: "spell-focus", choice: "conjuration" },
    ],
  },
} as Classic;
const cmd = {
  operationId: crypto.randomUUID(),
  expectedBranch: 0,
  expectedRevision: 1,
  characterId: "hero",
  confirmed: true,
  action: "grant-feat",
};
const grant = (s: Classic, id: string) =>
  updateFirstTen(s, { ...cmd, featId: id })?.sheet as Classic;
it("checks armor proficiency and stacks epic natural armor without affecting touch AC", () => {
  expect(nextTenIds).toHaveLength(10);
  expect(classicFeatEligibility(base, "armor-proficiency-medium").status).toBe("unmet");
  const light = grant(base, "armor-proficiency-light"),
    medium = grant(light, "armor-proficiency-medium");
  expect(armorProficient(medium, "medium")).toBe(true);
  expect(nonproficientArmorPenalty(medium)).toBe(0);
  const a = grant(grant(base, "armor-skin"), "armor-skin");
  expect(armorSkinBonus(a)).toBe(2);
  const stats = campaignRulesEngine.evaluate(pin, a)?.statistics;
  expect(stats?.find((x) => x.key === "armorClass.normal")?.value).toBe(16);
  expect(stats?.find((x) => x.key === "armorClass.touch")?.value).toBe(12);
  const lower = {
    ...base,
    details: { ...base.details, advancement: { classLevels: [{ classId: "wizard", level: 20 }] } },
  } as Classic;
  expect(grant(lower, "armor-skin")).toBeUndefined();
  for (const [f, skill] of [
    ["athletic", "climb"],
    ["autonomous", "autohypnosis"],
  ] as const)
    expect(classicFeatBonuses(grant(base, f), "skill." + skill)).toEqual({ ["feat." + f]: 2 });
});
it("enforces epic automatic metamagic prerequisites and increases the free spell rank by three", () => {
  const a = grant(
    grant(grant(base, "automatic-quicken-spell"), "automatic-silent-spell"),
    "automatic-still-spell",
  );
  expect(automaticMetamagicRank(a, "quicken-spell")).toBe(3);
  expect(classicMetamagic(a, 3, 3, ["quicken-spell", "silent-spell", "still-spell"])).toMatchObject(
    {
      quicken: true,
      silent: true,
      still: true,
      automatic: ["quicken-spell", "silent-spell", "still-spell"],
    },
  );
  expect(classicMetamagic(a, 4, 4, ["quicken-spell"])).toBeNull();
  const b = grant(a, "automatic-quicken-spell");
  expect(automaticMetamagicRank(b, "quicken-spell")).toBe(6);
  expect(classicMetamagic(b, 6, 6, ["quicken-spell"])).toMatchObject({ quicken: true });
  expect(automaticMetamagicRank(base, "quicken-spell")).toBe(-1);
  expect(automaticMetamagicRank(base, "unknown")).toBe(-1);
  const noRanks = { ...base, skillRankHalves: [] };
  expect(nextTenEligibility(noRanks, "automatic-quicken-spell", false)?.missing).toContain(
    "skill:spellcraft:30",
  );
  const noSpell = { ...base, details: { ...base.details, spellcasting: [], feats: [] } };
  expect(nextTenEligibility(noSpell, "automatic-still-spell", false)?.missing).toEqual(
    expect.arrayContaining(["feat:still-spell", "ninth-level-spells"]),
  );
});
it("applies summon enhancement only with the conjuration prerequisite", () => {
  const animal = { hitPoints: 13, hitDice: 2, str: 13, con: 15 };
  expect(augmentSummon(base, animal)).toBeUndefined();
  const a = grant(base, "augment-summoning");
  expect(augmentSummon(a, animal)).toEqual({
    strength: 17,
    constitution: 19,
    bonusHp: 4,
    attackBonus: 2,
    damageBonus: 2,
  });
  expect(augmentSummon(a, { ...animal, con: undefined })).toBeUndefined();
  expect(augmentSummon(a, { ...animal, con: 0 })).toBeUndefined();
  expect(
    grant({ ...base, details: { ...base.details, feats: [] } }, "augment-summoning"),
  ).toBeUndefined();
});
it("charges the augmented alchemical project fivefold and raises DC twenty", () => {
  const a = grant(base, "augmented-alchemy");
  expect(augmentedAlchemy(a, { priceCopper: 1000, difficulty: 15, damage: 6 })).toEqual({
    priceCopper: 5000,
    difficulty: 35,
    damage: 12,
  });
  expect(
    augmentedAlchemy(a, { priceCopper: 1000, difficulty: 15, durationRounds: 10 }),
  ).toMatchObject({ durationRounds: 20 });
  expect(augmentedAlchemy(a, { priceCopper: 1000, difficulty: 15, areaFeet: 10 })).toMatchObject({
    areaFeet: 20,
  });
  expect(augmentedAlchemy(a, { priceCopper: 1000, difficulty: 15 })).toBeNull();
  expect(augmentedAlchemy(base, { priceCopper: 1000, difficulty: 15, damage: 6 })).toBeNull();
  expect(reviewedAlchemyProfile("srd35-equipment-acid")).toEqual({ damage: 6 });
  expect(reviewedAlchemyProfile("unknown")).toBeUndefined();
  const e = {
    schemaVersion: 1,
    kind: "equipment",
    id: "srd35-equipment-acid",
    revision: 1,
    ruleset: pin,
    name: "Acid",
    metadata: {
      visibility: "catalog",
      tags: ["equipment"],
      source: { key: "original", locator: "test", license: "original", attributionKey: "original" },
    },
    data: { price: { amount: 10, denomination: "gp" } },
  };
  const c = {
    operationId: cmd.operationId,
    itemId: e.id,
    itemRevision: 1,
    sourceId: "wizard",
    stage: "start" as const,
    workDay: 7,
    mundane: {
      skillId: "craft-alchemy",
      period: "week" as const,
      toolQuality: "ordinary" as const,
      take10: false,
      augmentedAlchemy: true as const,
    },
  };
  const r = advanceMundaneCraft(a, e, c, { cp: 0, sp: 0, gp: 100, pp: 0 }, () => 20);
  expect(r).toMatchObject({
    quantity: 1,
    copperSpent: 1667,
    augmentedAlchemy: { damage: 12, priceCopper: 5000, difficulty: 35 },
  });
});
