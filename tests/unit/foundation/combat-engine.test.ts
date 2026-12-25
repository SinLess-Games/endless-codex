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
