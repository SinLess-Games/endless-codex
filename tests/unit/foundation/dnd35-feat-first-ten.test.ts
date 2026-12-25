import { expect, it } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  abilityFocusBonus,
  accurateJauntRoll,
  teleportOutcome,
  wearableCapacity,
  validWearableSlots,
  armorProficient,
  nonproficientArmorPenalty,
  alignedAttackTag,
  antipsionicMagicBonus,
  antipsionicDispelDc,
  updateFirstTen,
  firstTenIds,
} from "@/shared/rules-engine/dnd35-feat-first-ten";
import { classicFeatEligibility, classicFeatBonuses } from "@/shared/rules-engine/dnd35-feats";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const s = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 18, dex: 14, con: 14, int: 14, wis: 14, cha: 14 },
  skillRankHalves: [{ skillId: "spellcraft", halves: 10 }],
  details: {
    identity: { alignment: "cg" },
    featRulesMode: "derived",
    features: [
      { featureId: "breath", category: "supernatural", specialAttack: true },
      { featureId: "poison", category: "extraordinary", specialAttack: true },
    ],
    combat: {
      baseAttackBonus: 8,
      armorClass: {},
      armorCategory: "heavy",
      hitPoints: { maximum: 80, current: 80 },
      attacks: [
        {
          id: "sword",
          label: "Sword",
          mode: "melee",
          attackBonuses: [10],
          damage: "1d8+3",
          damageType: ["slashing"],
          wielding: "one-handed",
        },
      ],
    },
    skills: { armorCheckPenalty: -4 },
  },
} as Classic;
const withFeats = (...feats: { featId: string; choice?: string }[]) =>
  ({ ...s, details: { ...s.details, feats } }) as Classic;
const cmd = {
  operationId: crypto.randomUUID(),
  characterId: "hero",
  expectedBranch: 0,
  expectedRevision: 1,
  confirmed: true,
};
const grant = (x: Classic, featId: string, choice?: string) =>
  updateFirstTen(x, { ...cmd, action: "grant-feat", featId, choice })?.sheet as Classic;
it("checks selected special attack, repeatable nonstacking DC and the four existing skill feats", () => {
  expect(firstTenIds).toHaveLength(10);
  expect(classicFeatEligibility(s, "ability-focus", "unknown").status).toBe("unmet");
  let a = grant(s, "ability-focus", "breath");
  expect(abilityFocusBonus(a, "breath")).toBe(2);
  expect(abilityFocusBonus(a, "poison")).toBe(0);
  expect(grant(a, "ability-focus", "breath")).toBeUndefined();
  a = grant(a, "ability-focus", "poison");
  expect(abilityFocusBonus(a, "poison")).toBe(2);
  a = {
    ...a,
    details: {
      ...a.details,
      feats: [...(a.details?.feats ?? []), { featId: "ability-focus", choice: "breath" }],
    },
  };
  expect(abilityFocusBonus(a, "breath")).toBe(2);
  for (const [f, skills] of [
    ["acrobatic", ["jump", "tumble"]],
    ["agile", ["balance", "escape-artist"]],
    ["alertness", ["listen", "spot"]],
    ["animal-affinity", ["handle-animal", "ride"]],
  ] as const) {
    const t = grant(s, f);
    for (const skill of skills)
      expect(classicFeatBonuses(t, "skill." + skill)).toEqual({ ["feat." + f]: 2 });
  }
});
it("confirms exposure and rolls two independent travel outcomes", () => {
  expect(grant(s, "accurate-jaunt")).toBeUndefined();
  const enabled = updateFirstTen(s, { ...cmd, action: "enable-spelltouched" })?.sheet as Classic;
  expect(updateFirstTen(enabled, { ...cmd, action: "enable-spelltouched" })).toBeNull();
  expect(
    updateFirstTen(enabled, {
      ...cmd,
      action: "record-exposure",
      spell: "teleport",
      saveRequired: true,
      failedSave: false,
    }),
  ).toBeNull();
  const exposed = updateFirstTen(enabled, {
    ...cmd,
    action: "record-exposure",
    spell: "teleport",
    saveRequired: true,
    failedSave: true,
  })?.sheet as Classic;
  const a = grant(exposed, "accurate-jaunt");
  expect(a).toBeTruthy();
  let n = 0;
  expect(accurateJauntRoll(a, "teleport", () => (++n === 1 ? 98 : 15))).toEqual({
    rolls: [98, 15],
    preferred: 15,
  });
  expect(accurateJauntRoll(s, "teleport", () => 80)).toEqual({ rolls: [80], preferred: 80 });
  expect(accurateJauntRoll(a, "plane-shift", () => 10)).toEqual({ rolls: [50, 50], preferred: 50 });
  expect(accurateJauntRoll(a, "shadow-walk", () => 2)).toEqual({ rolls: [2, 2], preferred: 2 });
  expect(accurateJauntRoll(a, "shadow-walk", () => 20)).toBeNull();
  expect(teleportOutcome("once", 76)).toBe("on-target");
  expect(teleportOutcome("once", 88)).toBe("off-target");
  expect(teleportOutcome("once", 96)).toBe("similar-area");
  expect(teleportOutcome("once", 100)).toBe("mishap");
  expect(
    updateFirstTen(
      a,
      { ...cmd, action: "travel-roll", spell: "teleport", familiarity: "once" },
      undefined,
      () => 80,
    )?.result,
  ).toMatchObject({ rolls: [80, 80], outcomes: ["off-target", "off-target"] });
});
it("caps epic wearable slots and removes nonproficiency attack penalties only with the feat", () => {
  expect(wearableCapacity(s, "ring")).toBe(2);
  expect(wearableCapacity(s, "unknown")).toBeNull();
  expect(grant(s, "additional-magic-item-space", "ring")).toBeUndefined();
  const epic = {
    ...s,
    experience: 210000,
    details: { ...s.details, advancement: { classLevels: [{ classId: "wizard", level: 21 }] } },
  } as Classic;
  let a = grant(epic, "additional-magic-item-space", "ring");
  expect(wearableCapacity(a, "ring")).toBe(3);
  expect(grant(a, "additional-magic-item-space", "ring")).toBeUndefined();
  a = grant(a, "additional-magic-item-space", "head");
  expect(wearableCapacity(a, "head")).toBe(2);
  const equipped = {
    ...a,
    details: {
      ...a.details,
      equipment: {
        equipped: [1, 2, 3].map((n) => ({ slot: "ring", inventoryEntryId: "ring-" + n })),
      },
    },
  } as Classic;
  expect(validWearableSlots(equipped)).toBe(true);
  expect(validWearableSlots({ ...equipped, details: { ...equipped.details, feats: [] } })).toBe(
    false,
  );
  expect(armorProficient(s, "heavy")).toBe(false);
  expect(nonproficientArmorPenalty(s)).toBe(-4);
  expect(grant(s, "armor-proficiency-heavy")).toBeUndefined();
  const medium = withFeats(
    { featId: "armor-proficiency-light" },
    { featId: "armor-proficiency-medium" },
  );
  expect(armorProficient(medium, "medium")).toBe(true);
  const heavy = grant(medium, "armor-proficiency-heavy");
  expect(nonproficientArmorPenalty(heavy)).toBe(0);
  const r = campaignCombatEngine.attack(
    pin,
    { attacker: s, target: s, attackId: "sword", attackIndex: 0 },
    (sides) => (sides === 20 ? 15 : sides),
  );
  expect(r?.attackBonus).toBe(6);
});
it("spends focus even on a miss, adds aligned damage once and respects power resistance only", () => {
  const a = {
    ...withFeats({ featId: "aligned-attack", choice: "good" }),
    details: {
      ...s.details,
      feats: [{ featId: "aligned-attack", choice: "good" }],
      psionics: { maximumPowerPoints: 2, currentPowerPoints: 2, psionicFocus: true },
    },
  } as Classic;
  expect(alignedAttackTag(a, "evil")).toBeNull();
  expect(alignedAttackTag(a, "good")).toBe("good");
  const target = {
    ...s,
    details: {
      ...s.details,
      combat: {
        ...s.details!.combat,
        physicalDamageReduction: [{ amount: 10, bypass: ["good"], match: "any" }],
      },
    },
  } as Classic;
  const r = campaignCombatEngine.attack(
    pin,
    { attacker: a, target, attackId: "sword", attackIndex: 0, alignedAttack: "good" },
    (sides) => (sides === 20 ? 15 : sides),
  )!;
  expect(r).toMatchObject({
    damage: 17,
    damageReduced: 0,
    alignedAttack: { tag: "good", extraDamage: 6 },
    attackerSheet: { details: { psionics: { psionicFocus: false } } },
  });
  const miss = campaignCombatEngine.attack(
    pin,
    { attacker: a, target, attackId: "sword", attackIndex: 0, alignedAttack: "good" },
    () => 1,
  )!;
  expect(miss).toMatchObject({
    hit: false,
    alignedAttack: { extraDamage: 0 },
    attackerSheet: { details: { psionics: { psionicFocus: false } } },
  });
  expect(
    campaignCombatEngine.attack(
      pin,
      {
        attacker: miss.attackerSheet,
        target,
        attackId: "sword",
        attackIndex: 0,
        alignedAttack: "good",
      },
      () => 20,
    ),
  ).toBeNull();
  const caster = grant(s, "antipsionic-magic");
  expect(antipsionicMagicBonus(caster, target)).toBe(0);
  expect(
    antipsionicMagicBonus(caster, {
      ...target,
      details: { ...target.details, combat: { ...target.details!.combat, powerResistance: 15 } },
    }),
  ).toBe(2);
  expect(antipsionicDispelDc(caster, 5)).toBe(18);
});

it("persists only the GM-confirmed arrival for a specific server travel roll", () => {
  const a = updateFirstTen(
    s,
    { ...cmd, action: "travel-roll", spell: "teleport", familiarity: "very" },
    undefined,
    () => 15,
  )!;
  const arrive = {
    ...cmd,
    operationId: crypto.randomUUID(),
    action: "travel-arrive",
    travelOperationId: cmd.operationId,
    destination: "city-gate",
  };
  const r = updateFirstTen(a.sheet, arrive)!;
  expect(r.result).toMatchObject({ locationId: "city-gate" });
  expect(r.sheet.details?.featContext?.locationId).toBe("city-gate");
  expect(updateFirstTen(r.sheet, arrive)).toBeNull();
  expect(updateFirstTen(a.sheet, { ...arrive, travelOperationId: crypto.randomUUID() })).toBeNull();
  const bad = updateFirstTen(
    s,
    { ...cmd, action: "travel-roll", spell: "teleport", familiarity: "once" },
    undefined,
    () => 100,
  )!;
  expect(updateFirstTen(bad.sheet, arrive)).toBeNull();
});
