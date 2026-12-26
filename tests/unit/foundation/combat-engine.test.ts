import { describe, it, expect, vi } from "vitest";
import {
  campaignCombatEngine,
  createCombatEngine,
  classicCombat,
} from "@/shared/rules-engine/combat-engine";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import { secureDie } from "@/worker/database/campaign-combat";
const pin = classicCombat.pin,
  base = newBuiltInSheet(CampaignSystem.Dnd35);
const profile = {
  id: "strike",
  label: "Training strike",
  mode: "melee",
  damage: "1d6+2",
  damageType: ["bludgeoning"],
  attackBonuses: [5],
  criticalThreatMinimum: 19,
  criticalMultiplier: 2,
};
const attacker = {
  ...base,
  details: { combat: { hitPoints: { current: 10, maximum: 10 }, attacks: [profile] } },
};
const target = {
  ...base,
  details: {
    combat: { hitPoints: { current: 20, maximum: 20, temporary: 3 }, armorClass: { armor: 4 } },
  },
};
const input = { attacker, target, attackId: "strike", attackIndex: 0 };
describe("edition-pinned fantasy combat", () => {
  it("handles normal hits, misses, natural rolls and temporary HP", () => {
    const hit = campaignCombatEngine.attack(
      pin,
      input,
      vi.fn().mockReturnValueOnce(10).mockReturnValue(4),
    );
    expect(hit).toMatchObject({
      hit: true,
      attackRoll: 10,
      armorClass: 14,
      damage: 6,
      temporaryAbsorbed: 3,
      remainingHp: 17,
      remainingTemporary: 0,
      critical: false,
    });
    const miss = campaignCombatEngine.attack(pin, input, () => 1);
    expect(miss).toMatchObject({ hit: false, damage: 0, remainingHp: 20, targetSheet: target });
    expect(campaignCombatEngine.attack(pin, input, () => 2)?.hit).toBe(false);
    expect(target.details.combat.hitPoints.current).toBe(20);
  });
  it("confirms threats and rolls independent critical damage dice", () => {
    const roll = vi
      .fn()
      .mockReturnValueOnce(20)
      .mockReturnValueOnce(20)
      .mockReturnValueOnce(3)
      .mockReturnValueOnce(5);
    expect(campaignCombatEngine.attack(pin, input, roll)).toMatchObject({
      critical: true,
      confirmation: 20,
      damage: 12,
      remainingHp: 11,
    });
    const noCrit = vi.fn().mockReturnValueOnce(19).mockReturnValueOnce(1).mockReturnValueOnce(4);
    expect(campaignCombatEngine.attack(pin, input, noCrit)).toMatchObject({
      hit: true,
      critical: false,
      damage: 6,
    });
  });
  it("refuses unknown versions, unsupported mechanics and malformed dice", () => {
    const make = (patch: object) => ({
      ...input,
      attacker: {
        ...attacker,
        details: { combat: { ...attacker.details.combat, attacks: [{ ...profile, ...patch }] } },
      },
    });
    for (const patch of [
      { damage: "unparsed" },
      { damage: "0d6" },
      { damage: "1d101" },
      { mode: "ranged" },
      { ammunition: 1 },
      { damageType: [] },
      { criticalMultiplier: 5 },
    ])
      expect(campaignCombatEngine.attack(pin, make(patch), () => 10)).toBeNull();
    for (const change of [
      { attackId: "unknown" },
      { attackIndex: -1 },
      { attackIndex: 1 },
      {
        target: {
          ...target,
          details: { combat: { ...target.details.combat, damageReduction: ["unsupported"] } },
        },
      },
      { target: { ...base } },
      { attacker: { ...base } },
      { target: newBuiltInSheet(CampaignSystem.Pathfinder2eRemaster) },
    ])
      expect(campaignCombatEngine.attack(pin, { ...input, ...change }, () => 10)).toBeNull();
    expect(campaignCombatEngine.attack({ ...pin, rulesetVersion: 2 }, input, () => 10)).toBeNull();
    expect(campaignCombatEngine.attack(pin, input, () => 0)).toBeNull();
    expect(campaignCombatEngine.attack(pin, input, () => 21)).toBeNull();
    expect(
      createCombatEngine([
        {
          pin,
          attack: () => {
            throw new Error("fixture");
          },
        },
      ]).attack(pin, input, () => 10),
    ).toBeNull();
  });
  it("uses touch AC and permits negative damage modifiers with one point minimum", () => {
    const a = {
      ...attacker,
      details: {
        combat: {
          ...attacker.details.combat,
          attacks: [{ ...profile, mode: "touch", damage: "1d6-9" }],
        },
      },
    };
    expect(
      campaignCombatEngine.attack(
        pin,
        { ...input, attacker: a },
        vi.fn().mockReturnValueOnce(5).mockReturnValueOnce(1),
      ),
    ).toMatchObject({
      armorClass: 10,
      hit: true,
      damage: 1,
      remainingHp: 20,
      remainingTemporary: 2,
    });
    for (const sides of [2, 4, 6, 8, 12, 20, 100])
      expect(secureDie(sides)).toBeGreaterThanOrEqual(1);
    for (const sides of [1, 101, 2.5]) expect(() => secureDie(sides)).toThrow(RangeError);
  });
});

describe("expanded 3.5 combat mechanics", () => {
  const attackWith = (patch: object) => ({
    ...attacker,
    details: { combat: { ...attacker.details.combat, attacks: [{ ...profile, ...patch }] } },
  });
  const targetWith = (patch: object) => ({
    ...target,
    details: { combat: { ...target.details.combat, ...patch } },
  });
  const roll = () => vi.fn().mockReturnValueOnce(10).mockReturnValue(4);
  it("applies only the strongest unbypassed physical reduction, then temporary HP", () => {
    const protectedTarget = targetWith({
      physicalDamageReduction: [
        { amount: 2, bypass: [], match: "any" },
        { amount: 5, bypass: ["silver", "magic"], match: "all" },
        { amount: 3, bypass: ["magic"], match: "any" },
      ],
    });
    expect(
      campaignCombatEngine.attack(pin, { ...input, target: protectedTarget }, roll()),
    ).toMatchObject({ damage: 1, damageReduced: 5, remainingTemporary: 2, remainingHp: 20 });
    expect(
      campaignCombatEngine.attack(
        pin,
        {
          ...input,
          target: protectedTarget,
          attacker: attackWith({ enhancement: 1, damageBypassTags: ["silver"] }),
        },
        roll(),
      ),
    ).toMatchObject({ damage: 4, damageReduced: 2, remainingHp: 19 });
    expect(
      campaignCombatEngine.attack(
        pin,
        { ...input, target: protectedTarget, attacker: attackWith({ mode: "touch" }) },
        roll(),
      ),
    ).toMatchObject({ damage: 6, damageReduced: 0 });
  });
  it("tracks nonlethal separately and prevents attacks from unconscious characters", () => {
    const result = campaignCombatEngine.attack(
      pin,
      { ...input, attacker: attackWith({ nonlethal: true }) },
      roll(),
    );
    expect(result).toMatchObject({
      damage: 6,
      nonlethalDamage: 6,
      remainingNonlethal: 6,
      remainingHp: 20,
      remainingTemporary: 3,
      targetSheet: { details: { combat: { hitPoints: { nonlethal: 6 } } } },
    });
    const incapacitated = {
      ...attacker,
      details: {
        combat: {
          ...attacker.details.combat,
          hitPoints: { current: 10, maximum: 10, nonlethal: 11 },
        },
      },
    };
    expect(
      campaignCombatEngine.attack(pin, { ...input, attacker: incapacitated }, roll()),
    ).toBeNull();
  });
  it("uses DM-confirmed range increments and refuses out-of-range or untracked ammunition", () => {
    const ranged = attackWith({ mode: "ranged", rangeKind: "projectile", rangeIncrementFeet: 30 });
    expect(
      campaignCombatEngine.attack(pin, { ...input, attacker: ranged, distanceFeet: 31 }, roll()),
    ).toMatchObject({ attackBonus: 3, hit: false });
    expect(
      campaignCombatEngine.attack(pin, { ...input, attacker: ranged, distanceFeet: 30 }, roll()),
    ).toMatchObject({ attackBonus: 5, hit: true });
    expect(
      campaignCombatEngine.attack(pin, { ...input, attacker: ranged, distanceFeet: 301 }, roll()),
    ).toBeNull();
    expect(campaignCombatEngine.attack(pin, { ...input, attacker: ranged }, roll())).toBeNull();
    expect(
      campaignCombatEngine.attack(
        pin,
        {
          ...input,
          attacker: attackWith({ mode: "ranged", rangeKind: "thrown", rangeIncrementFeet: 10 }),
          distanceFeet: 51,
        },
        roll(),
      ),
    ).toBeNull();
    expect(campaignCombatEngine.attack(pin, { ...input, distanceFeet: 1 }, roll())?.hit).toBe(true);
    expect(campaignCombatEngine.attack(pin, { ...input, distanceFeet: 6 }, roll())).toBeNull();
  });
});
it("applies condition attack/damage/defense and concealment modifiers", () => {
  const sick = {
    ...attacker,
    details: {
      ...attacker.details,
      conditions: [{ conditionId: "sickened" }, { conditionId: "shaken" }],
    },
  };
  expect(
    campaignCombatEngine.attack(pin, { ...input, attacker: sick }, (sides) =>
      sides === 20 ? 18 : 4,
    ),
  ).toMatchObject({ attackBonus: 1, damage: 4 });
  const dazed = { ...sick, details: { ...sick.details, conditions: [{ conditionId: "dazed" }] } };
  expect(campaignCombatEngine.attack(pin, { ...input, attacker: dazed }, () => 20)).toBeNull();
  const prone = {
    ...target,
    details: { ...target.details, conditions: [{ conditionId: "prone" }] },
  };
  expect(
    campaignCombatEngine.attack(pin, { ...input, target: prone }, (sides) =>
      sides === 20 ? 10 : 4,
    ),
  ).toMatchObject({ armorClass: 10, hit: true });
  const blinded = {
    ...attacker,
    details: { ...attacker.details, conditions: [{ conditionId: "blinded" }] },
  };
  expect(
    campaignCombatEngine.attack(pin, { ...input, attacker: blinded }, (sides) =>
      sides === 100 ? 50 : 20,
    ),
  ).toMatchObject({ hit: false, damage: 0 });
  expect(
    campaignCombatEngine.attack(pin, { ...input, attacker: blinded }, (sides) =>
      sides === 100 ? 51 : sides === 20 ? 10 : 4,
    ),
  ).toMatchObject({ hit: true, damage: 6 });
});

it("resolves a full iterative attack in sequence and keeps each individual outcome", () => {
  const a = {
    ...attacker,
    details: {
      combat: {
        ...attacker.details.combat,
        baseAttackBonus: 6,
        attacks: [{ ...profile, attackBonuses: [8, 3] }],
      },
    },
  };
  const r = campaignCombatEngine.attack(
    pin,
    { ...input, attacker: a, fullAttack: true },
    vi
      .fn()
      .mockReturnValueOnce(10)
      .mockReturnValueOnce(4)
      .mockReturnValueOnce(12)
      .mockReturnValueOnce(3),
  );
  expect(r).toMatchObject({
    hit: true,
    damage: 11,
    previousHp: 20,
    remainingHp: 12,
    temporaryAbsorbed: 3,
    fullAttack: [
      { attackBonus: 8, damage: 6, remainingHp: 17 },
      { attackBonus: 3, damage: 5, remainingHp: 12 },
    ],
  });
  expect(campaignCombatEngine.attack(pin, { ...input, fullAttack: true }, () => 10)).toBeNull();
  expect(
    campaignCombatEngine.attack(
      pin,
      { ...input, attacker: a, fullAttack: true, attackIndex: 1 },
      () => 10,
    ),
  ).toBeNull();
});
it("validates Power Attack feat, BAB, strength, handedness and damage", () => {
  const a = {
    ...attacker,
    abilityScores: { ...attacker.abilityScores, str: 16 },
    details: {
      feats: [{ featId: "power-attack" }],
      combat: {
        ...attacker.details.combat,
        baseAttackBonus: 3,
        attacks: [{ ...profile, wielding: "two-handed" }],
      },
    },
  };
  const r = campaignCombatEngine.attack(
    pin,
    { ...input, attacker: a, powerAttack: 2 },
    vi.fn().mockReturnValueOnce(15).mockReturnValueOnce(4),
  );
  expect(r).toMatchObject({ attackBonus: 3, damage: 10, remainingHp: 13 });
  expect(
    campaignCombatEngine.attack(pin, { ...input, attacker: a, powerAttack: 4 }, () => 10),
  ).toBeNull();
  expect(campaignCombatEngine.attack(pin, { ...input, powerAttack: 1 }, () => 10)).toBeNull();
});

it("supports the fictional coup de grace action only against helpless characters", () => {
  const helpless = {
    ...target,
    details: {
      ...target.details,
      conditions: [{ conditionId: "helpless" }],
      combat: { ...target.details.combat, savingThrows: { fortitude: { base: 2 } } },
    },
  };
  const fail = vi.fn().mockReturnValueOnce(4).mockReturnValueOnce(4).mockReturnValueOnce(1);
  expect(
    campaignCombatEngine.attack(pin, { ...input, target: helpless, coupDeGrace: true }, fail),
  ).toMatchObject({
    critical: true,
    damage: 12,
    remainingHp: -10,
    coupDeGraceSave: { success: false },
  });
  const success = vi.fn().mockReturnValueOnce(4).mockReturnValueOnce(4).mockReturnValueOnce(20);
  expect(
    campaignCombatEngine.attack(pin, { ...input, target: helpless, coupDeGrace: true }, success),
  ).toMatchObject({ critical: true, remainingHp: 11, coupDeGraceSave: { success: true } });
  expect(campaignCombatEngine.attack(pin, { ...input, coupDeGrace: true }, () => 10)).toBeNull();
  expect(
    campaignCombatEngine.attack(
      pin,
      { ...input, target: helpless, coupDeGrace: true, fullAttack: true },
      () => 10,
    ),
  ).toBeNull();
});
