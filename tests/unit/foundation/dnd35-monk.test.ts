import { it, expect } from "vitest";
import {
  monkProfile,
  monkCatalog,
  monkAttackProfile,
  monkArmorBonus,
  monkSpeedBonus,
  monkEvasion,
  monkSpellResistance,
  monkDamageReduction,
  monkEnchantmentSave,
  updateMonk,
  expireMonk,
  verifiedMonk,
} from "@/shared/rules-engine/dnd35-monk";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const op = "10000000-0000-4000-8000-000000000001",
  enc = "10000000-0000-4000-8000-000000000002";
const cmd = {
  operationId: op,
  expectedBranch: 0,
  expectedRevision: 1,
  characterId: "monk",
  action: "advance",
};
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 14, con: 12, int: 12, wis: 16, cha: 10 },
  details: {
    identity: { alignment: "ln", size: "medium", creatureTypeId: "humanoid" },
    combat: { armorClass: {}, speed: { land: 30 }, initiative: { base: 100 } },
  },
};
function hero(level: number) {
  let s = updateMonk(base, cmd);
  if (!s || s.system !== CampaignSystem.Dnd35) throw Error("level1");
  for (let n = 2; n <= level; n++) {
    const a = updateMonk({ ...s, experience: 500 * n * (n - 1) }, cmd);
    if (!a || a.system !== CampaignSystem.Dnd35) throw Error("level " + n);
    s = a;
  }
  return s as Classic;
}
it("models the exact 20-level attack and unarmed damage progression", () => {
  expect(monkProfile(1)).toMatchObject({
    baseAttack: 0,
    fortitude: 2,
    flurry: [-2, -2],
    unarmedDamage: "1d6",
  });
  expect(monkProfile(8)).toMatchObject({ flurry: [5, 5, 0], unarmedDamage: "1d10" });
  expect(monkProfile(11)).toMatchObject({ flurry: [8, 8, 8, 3], unarmedDamage: "1d10" });
  expect(monkProfile(20)).toMatchObject({
    baseAttack: 15,
    fortitude: 12,
    reflex: 12,
    will: 12,
    flurry: [15, 15, 15, 10, 5],
    unarmedDamage: "2d10",
    acBonus: 4,
    speedBonus: 60,
    healing: 40,
    spellResistance: 30,
    slowFall: null,
  });
  expect(monkProfile(20, "small")?.unarmedDamage).toBe("2d8");
  expect(monkProfile(20, "large")?.unarmedDamage).toBe("4d8");
  expect(monkProfile(0)).toBeNull();
  expect(monkProfile(21)).toBeNull();
  expect(monkProfile(1, "tiny")).toBeNull();
  const m = hero(20);
  expect(m.details?.identity?.creatureTypeId).toBe("outsider");
  expect(m.details?.monk?.originalCreatureType).toBe("humanoid");
  expect(m.details?.feats).toContainEqual({ featId: "improved-unarmed-strike", sourceId: "monk" });
  expect(monkCatalog.length).toBeGreaterThan(18);
  expect(updateMonk(m, cmd)).toBeNull();
});
it("Wisdom AC applies to touch and flat-footed, and armor/load remove flurry and speed", () => {
  const s = hero(20);
  expect(monkArmorBonus(s, 3)).toBe(7);
  expect(monkArmorBonus(s, -2)).toBe(4);
  expect(monkArmorBonus(s, 3, true)).toBe(0);
  expect(monkSpeedBonus(s)).toBe(60);
  expect(monkEvasion(s, false)).toBe(2);
  expect(monkEvasion(s, true)).toBe(0);
  const stats = dnd35Rules.evaluate(s)?.statistics;
  expect(stats?.find((x) => x.key === "armorClass.normal")?.value).toBe(19);
  expect(stats?.find((x) => x.key === "armorClass.touch")?.value).toBe(19);
  expect(stats?.find((x) => x.key === "armorClass.flatFooted")?.value).toBe(17);
  const armored = updateMonk(s, {
    ...cmd,
    action: "gear",
    armor: "light",
    shield: false,
    load: "light",
  }) as Classic;
  expect(monkArmorBonus(armored, 3)).toBe(0);
  expect(monkSpeedBonus(armored)).toBe(0);
  expect(monkAttackProfile(armored, "monk-flurry")).toBeNull();
  expect(monkEvasion(armored, false)).toBe(2);
  const heavy = updateMonk(s, {
    ...cmd,
    action: "gear",
    armor: "heavy",
    shield: true,
    load: "heavy",
  }) as Classic;
  expect(monkEvasion(heavy, false)).toBe(0);
  expect(monkEvasion(hero(1), false)).toBe(0);
  expect(monkEvasion(hero(2), false)).toBe(1);
  expect(monkEnchantmentSave(s, "enchantment")).toBe(2);
  expect(monkEnchantmentSave(s, "evocation")).toBe(0);
  expect(monkSpellResistance(s)).toBe(30);
  expect(monkSpellResistance(hero(12))).toBe(0);
  expect(monkDamageReduction(s, new Set())).toBe(10);
  expect(monkDamageReduction(s, new Set(["magic"]))).toBe(0);
});
it("enforces lawful advancement and banked bonus feats without general prerequisites", () => {
  const s = hero(6);
  expect(
    updateMonk({ ...base, details: { ...base.details, identity: { alignment: "cn" } } }, cmd),
  ).toBeNull();
  expect(updateMonk(s, cmd)).toBeNull();
  expect(updateMonk({}, cmd)).toBeNull();
  const ex = updateMonk(s, { ...cmd, action: "alignment", alignment: "cn" });
  expect(verifiedMonk(ex as Classic)?.level).toBe(6);
  expect(updateMonk({ ...ex, experience: 100000 }, cmd)).toBeNull();
  const choose = { ...cmd, action: "choose-feat", bonusLevel: 1, featId: "stunning-fist" };
  const picked = updateMonk(s, choose);
  expect(picked?.details?.feats).toContainEqual({ featId: "stunning-fist", sourceId: "monk" });
  expect(updateMonk(picked, choose)).toBeNull();
  expect(updateMonk(s, { ...choose, featId: "power-attack" })).toBeNull();
  expect(updateMonk(hero(1), { ...choose, bonusLevel: 2, featId: "combat-reflexes" })).toBeNull();
  expect(updateMonk(s, { ...cmd, action: "gear", armor: "none" })).toBeNull();
});
it("server resolves primary and full flurry attacks including five strikes and Ki tags", () => {
  const s = hero(20);
  const p = monkAttackProfile(s, "monk-flurry");
  expect(p?.attackBonuses).toEqual([18, 18, 18, 13, 8]);
  expect(p?.damageBypassTags).toEqual(["magic", "lawful", "adamantine"]);
  expect(monkAttackProfile(s, "monk-unarmed-nonlethal")?.nonlethal).toBe(true);
  expect(monkAttackProfile(s, "arbitrary")).toBeNull();
  const target = {
    ...base,
    details: {
      ...base.details,
      combat: {
        ...base.details.combat,
        hitPoints: { current: 1000, maximum: 1000 },
        physicalDamageReduction: [{ amount: 10, bypass: ["magic"], match: "any" }],
      },
    },
  };
  const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
  const input = { attacker: s, target, attackId: "monk-flurry", attackIndex: 0 };
  expect(campaignCombatEngine.attack(pin, input, (n) => n)).toBeNull();
  const r = campaignCombatEngine.attack(pin, { ...input, fullAttack: true }, (n) => n);
  expect(r?.fullAttack).toHaveLength(5);
  expect(r?.fullAttack?.every((x) => x.damageReduced === 0)).toBe(true);
  expect(
    campaignCombatEngine.attack(pin, { ...input, attackId: "monk-unarmed" }, (n) => n)?.hit,
  ).toBe(true);
  expect(
    campaignCombatEngine.attack(pin, { ...input, attackId: "monk-unarmed-nonlethal" }, (n) => n)
      ?.nonlethalDamage,
  ).toBeGreaterThan(0);
});
it("healing, daily recovery, abundant step and timed ethereal state are guarded", () => {
  const s = hero(20),
    damaged = {
      ...s,
      details: {
        ...s.details,
        combat: {
          ...s.details?.combat,
          hitPoints: { ...s.details?.combat?.hitPoints, current: 10 },
        },
      },
    };
  const h = updateMonk(damaged, { ...cmd, action: "heal", amount: 10 });
  expect(h?.details?.combat?.hitPoints?.current).toBe(20);
  expect(h?.details?.monk?.healingUsed).toBe(10);
  expect(updateMonk(damaged, { ...cmd, action: "heal", amount: 41 })).toBeNull();
  expect(updateMonk(hero(6), { ...cmd, action: "heal", amount: 1 })).toBeNull();
  const step = {
    ...cmd,
    action: "abundant-step",
    destination: "archive",
    destinationConfirmed: true,
  };
  const moved = updateMonk(s, step);
  expect(moved?.details?.monk?.stepUsed).toBe(true);
  expect(updateMonk(moved, step)).toBeNull();
  expect(updateMonk(hero(11), step)).toBeNull();
  expect(updateMonk(s, { ...step, destinationConfirmed: undefined })).toBeNull();
  const rest = { ...cmd, action: "recover", gameDay: 1, restConfirmed: true };
  const recovered = updateMonk(moved, rest);
  expect(recovered?.details?.monk?.stepUsed).toBe(false);
  expect(updateMonk(recovered, rest)).toBeNull();
  const clock = {
    status: "active",
    encounterId: enc,
    version: 1,
    round: 1,
    order: [{ characterId: "monk" }],
    turn: 0,
  };
  const empty = { ...cmd, action: "empty-body", rounds: 3, encounterId: enc, encounterVersion: 1 };
  const e = updateMonk(s, empty, clock);
  expect(e?.details?.monk?.emptyRoundsUsed).toBe(3);
  expect(e?.details?.conditions?.[0].conditionId).toBe("incorporeal");
  expect(expireMonk(e, enc, 3, false)).toBeNull();
  expect(expireMonk(e, enc, 4, false)?.details?.monk?.emptyBody).toBeUndefined();
  expect(updateMonk(e, { ...empty, action: "end-empty-body" }, clock)?.details?.conditions).toEqual(
    [],
  );
  expect(updateMonk(s, empty)).toBeNull();
  expect(updateMonk(hero(18), empty, clock)).toBeNull();
  expect(updateMonk(s, { ...empty, rounds: 21 }, clock)).toBeNull();
});
