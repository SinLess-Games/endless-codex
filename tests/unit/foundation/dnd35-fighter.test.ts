import { it, expect } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  fighterProfile,
  fighterCatalog,
  fighterBonusFeats,
  verifiedFighter,
  fighterFeatEligibility,
  fighterWeaponBonuses,
  updateFighter,
} from "@/shared/rules-engine/dnd35-fighter";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
import { classicFeatEligibility } from "@/shared/rules-engine/dnd35-feats";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const op = "10000000-0000-4000-8000-000000000001",
  pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const cmd = {
  operationId: op,
  expectedRevision: 1,
  expectedBranch: 0,
  characterId: "fighter",
  action: "advance",
};
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 19, con: 14, int: 13, wis: 13, cha: 10 },
  details: {
    identity: { alignment: "ng", creatureTypeId: "humanoid" },
    combat: {
      armorClass: {},
      initiative: { base: 100 },
      attacks: [
        {
          id: "sword",
          weaponDefinitionId: "srd35-weapon-longsword",
          label: "Longsword",
          mode: "melee",
          wielding: "one-handed",
          damage: "1d8+3",
          damageType: ["slashing"],
          criticalThreatMinimum: 19,
          criticalMultiplier: 2,
          attackBonuses: [20],
        },
        {
          id: "bow",
          weaponDefinitionId: "srd35-weapon-longbow",
          label: "Longbow",
          mode: "ranged",
          rangeKind: "projectile",
          rangeIncrementFeet: 100,
          damage: "1d8",
          damageType: ["piercing"],
          attackBonuses: [20],
        },
      ],
    },
  },
};
function hero(level: number) {
  let s = updateFighter(base, cmd);
  if (!s || s.system !== CampaignSystem.Dnd35) throw Error("level1");
  for (let n = 2; n <= level; n++) {
    const a = updateFighter({ ...s, experience: 500 * n * (n - 1) }, cmd);
    if (!a || a.system !== CampaignSystem.Dnd35) throw Error("level " + n);
    s = a;
  }
  return s as Classic;
}
function choose(s: Classic, level: number, featId: string, choice?: string) {
  return updateFighter(s, {
    ...cmd,
    action: "choose-feat",
    bonusLevel: level,
    featId,
    choice,
  }) as Classic;
}
function target() {
  return {
    ...base,
    details: {
      identity: { creatureTypeId: "humanoid" },
      combat: { armorClass: {}, hitPoints: { current: 100, maximum: 100 } },
    },
  };
}
it("gives eleven fighter-only feats in addition to normal feats and exact class progression", () => {
  expect(fighterProfile(0)).toBeNull();
  expect(fighterProfile(21)).toBeNull();
  expect(fighterProfile(20)).toMatchObject({
    baseAttack: 20,
    fortitude: 12,
    reflex: 6,
    will: 6,
    bonusFeats: [1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20],
  });
  const s = hero(20);
  expect(s.details?.proficiencies?.shieldIds).toContain("tower-shield");
  expect(s.details?.combat?.baseAttackBonus).toBe(20);
  expect(s.details?.advancement?.unspentSkillPoints).toBe(69);
  expect(fighterCatalog.length).toBe(2);
  expect(fighterBonusFeats).toHaveLength(48);
  expect(updateFighter(s, cmd)).toBeNull();
  expect(
    dnd35Rules.evaluate(s)?.statistics.find((x) => x.key === "fighter.bonus-feats.remaining")
      ?.value,
  ).toBe(11);
  expect(
    verifiedFighter({
      ...s,
      details: { ...s.details, fighter: { ...s.details!.fighter!, level: 19 } },
    }),
  ).toBeNull();
});
it("validates feat chains and matching weapon, no duplicate choices or nonfighter feats", () => {
  let s = hero(12);
  expect(choose(s, 1, "cleave")).toBeNull();
  expect(choose(s, 1, "toughness")).toBeNull();
  expect(choose(s, 1, "weapon-focus")).toBeNull();
  s = choose(s, 1, "weapon-focus", "longsword");
  expect(s).toBeTruthy();
  expect(choose(s, 2, "weapon-focus", "longsword")).toBeNull();
  expect(choose(s, 1, "power-attack")).toBeNull();
  expect(choose(s, 2, "weapon-specialization", "dagger")).toBeNull();
  s = choose(s, 2, "weapon-specialization", "longsword");
  s = choose(s, 4, "greater-weapon-focus", "longsword");
  s = choose(s, 6, "greater-weapon-specialization", "longsword");
  s = choose(s, 8, "improved-critical", "longsword");
  expect(fighterWeaponBonuses(s, "longsword", "sword")).toEqual({
    attack: 2,
    damage: 4,
    critical: true,
  });
  expect(fighterWeaponBonuses(s, "dagger", "sword")).toEqual({
    attack: 0,
    damage: 0,
    critical: false,
  });
  expect(fighterFeatEligibility(hero(3), "weapon-specialization", "longsword").missing).toContain(
    "fighter:4",
  );
  expect(classicFeatEligibility(s, "greater-weapon-specialization", "longsword").status).toBe(
    "met",
  );
  expect(choose(s, 3, "power-attack")).toBeNull();
  expect(fighterFeatEligibility(s, "mounted-combat").missing).toContain("ride:1");
  const ex = choose(s, 10, "exotic-weapon-proficiency", "sword-bastard");
  expect(ex?.details?.proficiencies?.weaponIds).toContain("sword-bastard");
  expect(choose(s, 10, "exotic-weapon-proficiency", "longsword")).toBeNull();
  expect(choose(s, 10, "rapid-reload", "longsword")).toBeNull();
});
it("applies selected weapon focus/specialization and critical range in combat", () => {
  let s = hero(12);
  for (const [l, f] of [
    [1, "weapon-focus"],
    [2, "weapon-specialization"],
    [4, "greater-weapon-focus"],
    [6, "greater-weapon-specialization"],
    [8, "improved-critical"],
  ] as const)
    s = choose(s, l, f, "longsword");
  const hit = campaignCombatEngine.attack(
    pin,
    { attacker: s, target: target(), attackId: "sword", attackIndex: 0 },
    (sides) => (sides === 20 ? 17 : 2),
  );
  expect(hit).toMatchObject({ attackBonus: 22, critical: true, damage: 18 });
  const recorded = { ...s, details: { ...s.details, featRulesMode: "recorded" } };
  expect(fighterWeaponBonuses(recorded as Classic, "longsword", "sword")).toMatchObject({
    attack: 0,
    damage: 0,
    critical: false,
  });
});
it("provides reviewed archery, point blank and precise shot to trained fighters", () => {
  let s = hero(12);
  s = choose(s, 1, "point-blank-shot");
  s = choose(s, 2, "precise-shot");
  s = choose(s, 4, "rapid-shot");
  s = choose(s, 6, "manyshot");
  s = choose(s, 8, "improved-precise-shot");
  s = choose(s, 10, "far-shot");
  const r = campaignCombatEngine.attack(
    pin,
    {
      attacker: s,
      target: target(),
      attackId: "bow",
      attackIndex: 0,
      distanceFeet: 20,
      rangerStyle: "rapid-shot",
      fullAttack: true,
      targetEngagedInMelee: true,
      coverBonus: 4,
    },
    (sides) => (sides === 20 ? 10 : 2),
  );
  expect(r?.fullAttack?.map((x) => x.attackBonus)).toEqual([19, 19, 14, 9]);
  expect(r?.fullAttack?.[0]).toMatchObject({ armorClass: 14, damage: 3 });
  const far = campaignCombatEngine.attack(
    pin,
    { attacker: s, target: target(), attackId: "bow", attackIndex: 0, distanceFeet: 120 },
    () => 2,
  );
  expect(far?.attackBonus).toBe(20);
});
