import { expect, it } from "vitest";
import {
  barbarianProfile,
  updateBarbarian,
  barbarianCatalog,
  barbarianRage,
  barbarianFlankable,
  barbarianTrapSense,
  barbarianDamageReduction,
  barbarianEnchantmentSave,
  barbarianFastMovement,
  expireBarbarianRage,
} from "@/shared/rules-engine/dnd35-barbarian";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicConditionState } from "@/shared/rules-engine/dnd35-conditions";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
import { createD20Catalog } from "@/shared/d20/entities";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const cmd = {
  operationId: "10000000-0000-4000-8000-000000000001",
  expectedBranch: 0,
  expectedRevision: 1,
  characterId: "hero",
  action: "advance",
};
const enc = "10000000-0000-4000-8000-000000000002";
const clock = {
  encounterId: enc,
  version: 1,
  round: 1,
  status: "active",
  order: [{ characterId: "hero" }],
  turn: 0,
};
const initial = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10 },
  details: {
    identity: { alignment: "cn" },
    combat: { armorClass: { armor: 2 }, speed: { land: 30 } },
  },
};
function hero(level: number) {
  let s = updateBarbarian(initial, cmd);
  if (!s || s.system !== CampaignSystem.Dnd35) throw Error("level 1");
  for (let n = 2; n <= level; n++) {
    const next = updateBarbarian({ ...s, experience: 500 * n * (n - 1) }, cmd);
    if (!next || next.system !== CampaignSystem.Dnd35) throw Error("level " + n);
    s = next;
  }
  return s as Classic;
}
function trigger(s: Classic) {
  return updateBarbarian(
    s,
    { ...cmd, action: "rage-start", encounterId: enc, encounterVersion: 1 },
    clock,
  ) as Classic | null;
}
it("registers all class levels and grants licensed class features", () => {
  const catalog = createD20Catalog(barbarianCatalog);
  const cls = barbarianCatalog.find((e) => e.kind === "class")!;
  expect(cls.data.maximumClassLevel).toBe(20);
  for (const p of cls.data.progression ?? [])
    for (const g of p.grants) expect(catalog.resolve(g)).not.toBeNull();
  expect(barbarianProfile(0)).toBeNull();
  expect(barbarianProfile(21)).toBeNull();
  expect(barbarianProfile(20)).toMatchObject({
    rageUses: 6,
    rageAbility: 8,
    rageWill: 4,
    trapSense: 6,
    damageReduction: 5,
    baseAttack: 20,
    fortitude: 12,
    reflex: 6,
    will: 6,
  });
  const s = hero(20);
  expect(s.details?.advancement?.classLevels).toEqual([
    { classId: "barbarian", level: 20, hitDie: 12 },
  ]);
  expect(s.details?.combat?.baseAttackBonus).toBe(20);
  expect(barbarianTrapSense(s)).toBe(6);
  expect(barbarianDamageReduction(s)).toBe(5);
  expect(barbarianFlankable(s, 23)).toBe(false);
  expect(barbarianFlankable(s, 24)).toBe(true);
  expect(updateBarbarian(s, cmd)).toBeNull();
  expect(
    updateBarbarian(
      { ...initial, details: { ...initial.details, identity: { alignment: "lg" } } },
      cmd,
    ),
  ).toBeNull();
});
it("rage boosts abilities and ordinary HP, expires on own turn, and cannot be replayed in the encounter", () => {
  const s = hero(1),
    rage = trigger(s);
  expect(rage).not.toBeNull();
  if (!rage) throw Error("rage");
  expect(rage.details?.barbarian?.rage).toMatchObject({
    abilityBonus: 4,
    willBonus: 2,
    expiresRound: 8,
    hpBonus: 2,
  });
  expect(rage.details?.combat?.hitPoints?.current).toBe(
    (s.details?.combat?.hitPoints?.current ?? 0) + 2,
  );
  expect(
    dnd35Rules.evaluate(rage)?.statistics.find((x) => x.key === "ability.str.effective")?.value,
  ).toBe(20);
  expect(classicConditionState(rage).canCast).toBe(false);
  expect(classicConditionState(rage).canCheck("craft-woodworking")).toBe(false);
  expect(classicConditionState(rage).canCheck("intimidate")).toBe(true);
  expect(trigger(rage)).toBeNull();
  expect(expireBarbarianRage(rage, enc, 8, false, "other", "hero")).toBeNull();
  const ended = expireBarbarianRage(rage, enc, 8, false, "hero", "hero") as Classic;
  expect(ended.details?.barbarian?.rage).toBeUndefined();
  expect(ended.details?.combat?.hitPoints).toEqual(s.details?.combat?.hitPoints);
  expect(classicConditionState(ended).has("fatigued")).toBe(true);
  expect(trigger(ended)).toBeNull();
  const cleared = expireBarbarianRage(ended, enc, 9, true) as Classic;
  expect(classicConditionState(cleared).has("fatigued")).toBe(false);
  expect(
    updateBarbarian(cleared, { ...cmd, action: "recover", gameDay: 1, restConfirmed: true })
      ?.details?.barbarian?.usedRages,
  ).toBe(0);
  expect(updateBarbarian(cleared, { ...cmd, action: "recover", gameDay: 1 }, clock)).toBeNull();
});
it("improves rage, saves, movement, literacy, and removes fatigue at seventeen", () => {
  const s = hero(14),
    rage = trigger(s)!;
  expect(barbarianRage(rage)?.abilityBonus).toBe(6);
  expect(barbarianEnchantmentSave(rage)).toBe(4);
  expect(barbarianEnchantmentSave(s)).toBe(0);
  expect(barbarianFastMovement(s)).toBe(10);
  const heavy = updateBarbarian(s, {
    ...cmd,
    action: "gear",
    armor: "heavy",
    load: "light",
  }) as Classic;
  expect(barbarianFastMovement(heavy)).toBe(0);
  const literate = updateBarbarian(s, { ...cmd, action: "literacy" }) as Classic;
  expect(literate.details?.barbarian?.literacy).toBe(true);
  expect(updateBarbarian(literate, { ...cmd, action: "literacy" })).toBeNull();
  const at17 = trigger(hero(17))!;
  const stop = updateBarbarian(
    at17,
    { ...cmd, action: "rage-end", encounterId: enc, encounterVersion: 1 },
    clock,
  ) as Classic;
  expect(classicConditionState(stop).has("fatigued")).toBe(false);
  expect(barbarianRage(trigger(hero(20))!)?.abilityBonus).toBe(8);
});

it("checks real combat damage reduction and rage combat modifiers", async () => {
  const { classicCombat } = await import("@/shared/rules-engine/combat-engine");
  const s = hero(7),
    rage = trigger(s)!;
  const attack = {
    ...rage,
    details: {
      ...rage.details,
      combat: {
        ...rage.details?.combat,
        attacks: [
          {
            id: "strike",
            label: "Strike",
            mode: "melee",
            attackBonuses: [8],
            damage: "1d6+3",
            damageType: ["slashing"],
            wielding: "two-handed",
          },
        ],
      },
    },
  };
  const target = hero(7);
  const hit = classicCombat.attack(
    { attacker: attack, target, attackId: "strike", attackIndex: 0 },
    (sides) => (sides === 20 ? 15 : 6),
  );
  expect(hit).toMatchObject({ hit: true, attackBonus: 10, damageReduced: 1, damage: 11 });
  const neutral = {
    ...rage,
    details: { ...rage.details, identity: { ...rage.details?.identity, alignment: "ln" } },
  };
  expect(barbarianRage(neutral)).toBeUndefined();
  const lawful = updateBarbarian(s, { ...cmd, action: "alignment", alignment: "ln" }) as Classic;
  expect(updateBarbarian({ ...lawful, experience: 999999 }, cmd)).toBeNull();
  expect(trigger(lawful)).toBeNull();
  expect(barbarianDamageReduction(lawful)).toBe(1);
  expect(
    classicConditionState({
      ...hero(2),
      details: { ...hero(2).details, conditions: [{ conditionId: "flat-footed" }] },
    }).loseDex,
  ).toBe(false);
});

it("enforces encounter timing, exhaustion, level eligibility and daily recovery", () => {
  const s = hero(3),
    c = { ...cmd, action: "rage-start", encounterId: enc, encounterVersion: 1 };
  expect(updateBarbarian(s, c)).toBeNull();
  expect(updateBarbarian(s, c, { ...clock, version: 2 })).toBeNull();
  expect(updateBarbarian(s, c, { ...clock, order: [{ characterId: "other" }] })).toBeNull();
  expect(
    updateBarbarian(
      { ...s, details: { ...s.details, conditions: [{ conditionId: "exhausted" }] } },
      c,
      clock,
    ),
  ).toBeNull();
  expect(updateBarbarian({ ...s, experience: 0 }, cmd)).toBeNull();
  expect(
    updateBarbarian(s, { ...cmd, action: "gear", armor: "light", load: "heavy" })?.details
      ?.barbarian?.load,
  ).toBe("heavy");
  expect(
    barbarianFastMovement(
      updateBarbarian(s, { ...cmd, action: "gear", armor: "light", load: "heavy" }) as Classic,
    ),
  ).toBe(0);
  const recovered = updateBarbarian(s, {
    ...cmd,
    action: "recover",
    gameDay: 1,
    restConfirmed: true,
  });
  expect(
    updateBarbarian(recovered, { ...cmd, action: "recover", gameDay: 1, restConfirmed: true }),
  ).toBeNull();
  expect(updateBarbarian(s, { ...cmd, action: "gear" })).toBeNull();
  expect(updateBarbarian(s, { ...cmd, action: "alignment" })).toBeNull();
  expect(updateBarbarian(s, { ...cmd, action: "advance" }, clock)).toBeNull();
  expect(updateBarbarian({}, cmd)).toBeNull();
  expect(expireBarbarianRage(s, enc, 2, false)).toBeNull();
  expect(barbarianFlankable(s, 0)).toBe(true);
  const stats = dnd35Rules.evaluate(s)?.statistics;
  const normal = stats?.find((x) => x.key === "save.reflex")?.value;
  const trap = stats?.find((x) => x.key === "save.reflex-trap")?.value;
  expect(trap).toBe((normal ?? 0) + 1);
});
