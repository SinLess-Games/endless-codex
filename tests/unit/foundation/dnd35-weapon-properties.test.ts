import { expect, it } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  applyWeaponAttacker,
  applyWeaponTarget,
  availablePowerPoints,
  spendPowerPoints,
  weaponImpact,
  reviewedWeaponProperties,
  weaponPropertyProfile,
  weaponManeuverBenefits,
  cleaveAllowance,
  qualifyingCleave,
  reviewedSunderDurability,
  resolveSunder,
  isBrokenWeapon,
  type WeaponProperties,
} from "@/shared/rules-engine/dnd35-weapon-properties";
import { updateClassicAffliction } from "@/shared/rules-engine/dnd35-afflictions";
import { classicRecordedLevel } from "@/shared/rules-engine/dnd35-progression";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const enc = { id: "00000000-0000-4000-8000-000000000002", round: 1 };
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 14, con: 14, int: 12, wis: 14, cha: 10 },
  details: {
    identity: { creatureTypeId: "humanoid" },
    combat: {
      armorClass: {},
      hitPoints: { current: 100, maximum: 100 },
      attacks: [
        {
          id: "sword",
          label: "Sword",
          mode: "melee",
          attackBonuses: [10, 5],
          damage: "1d8+5",
          damageType: ["slashing"],
          enhancement: 2,
          wielding: "one-handed",
          criticalThreatMinimum: 19,
          criticalMultiplier: 2,
        },
      ],
      baseAttackBonus: 10,
    },
    psionics: { currentPowerPoints: 10, maximumPowerPoints: 10, psionicFocus: true },
  },
} as Classic;
const props = (properties: WeaponProperties["properties"]): WeaponProperties => ({
  key: "sword-instance",
  properties,
  manifesterLevel: 10,
  enhancement: 2,
});
const apply = (
  properties: WeaponProperties["properties"],
  target: Classic = base,
  hit = true,
  crit = true,
) =>
  weaponImpact(
    {
      properties: props(properties),
      attacker: base,
      target,
      hit,
      critical: crit,
      multiplier: 3,
      physicalDamage: 20,
      baseWeaponDamage: 12,
      mode: "melee",
      willModifier: 1,
    },
    (sides) => sides,
  );
it("resolves extra damage and resource effects without multiplying bonus dice", () => {
  expect(
    apply([
      "psychokinetic",
      "psychokinetic-burst",
      "vicious",
      "wounding",
      "mindcrusher",
      "bodyfeeder",
      "mindfeeder",
      "soulbreaker",
    ]),
  ).toMatchObject({
    extraDamage: 28,
    selfDamage: 6,
    constitutionDamage: 1,
    powerPointsLost: 6,
    negativeLevels: 1,
    bodyfeeder: 48,
    mindfeeder: 48,
  });
  const w = apply(["wounding", "mindcrusher", "soulbreaker"])!;
  expect(applyWeaponTarget(base, w)).toMatchObject({
    details: {
      abilities: { damage: { con: 1 } },
      combat: { negativeLevels: 1 },
      psionics: { currentPowerPoints: 4 },
    },
  });
  const a = applyWeaponAttacker(base, apply(["bodyfeeder", "mindfeeder", "vicious"])!, enc)!;
  expect(a.details?.combat?.hitPoints).toMatchObject({ current: 94, temporary: 32 });
  expect(availablePowerPoints(a.details?.psionics)).toBe(42);
  expect(spendPowerPoints(a.details!.psionics!, 35)).toMatchObject({
    temporaryPowerPoints: 0,
    currentPowerPoints: 7,
  });
  expect(expireEncounterSpellEffects(a, enc.id, 101, false)).toMatchObject({
    details: { combat: { hitPoints: { temporary: 0 } }, psionics: { temporaryPowerPoints: 0 } },
  });
  expect(applyWeaponAttacker(base, apply(["mindfeeder"])!)).toBeNull();
  expect(apply(["psychokinetic", "vicious"], base, false)).toMatchObject({
    extraDamage: 0,
    selfDamage: 0,
  });
  const undead = { ...base, details: { ...base.details, identity: { creatureTypeId: "undead" } } };
  expect(apply(["wounding", "bodyfeeder", "mindfeeder", "soulbreaker"], undead)).toMatchObject({
    constitutionDamage: 0,
    negativeLevels: 0,
    bodyfeeder: 0,
    mindfeeder: 0,
  });
  const depleted = { ...base, details: { ...base.details, psionics: { currentPowerPoints: 0 } } };
  expect(
    weaponImpact(
      {
        properties: props(["mindcrusher"]),
        attacker: base,
        target: depleted,
        hit: true,
        critical: false,
        multiplier: 2,
        physicalDamage: 10,
        baseWeaponDamage: 4,
        mode: "melee",
        willModifier: 0,
      },
      () => 1,
    ),
  ).toMatchObject({ wisdomDamage: 1, save: { success: false } });
});
it("resolves ordinary catalog weapon properties and resistance with protected attacker updates", () => {
  const target = {
    ...base,
    details: {
      ...base.details,
      combat: { ...base.details?.combat, energyResistance: [{ typeId: "fire", amount: 3 }] },
    },
  };
  const r = campaignCombatEngine.attack(
    pin,
    {
      attacker: base,
      target,
      attackId: "sword",
      attackIndex: 0,
      weaponProperties: props(["flaming", "vicious", "collision"]),
      encounter: enc,
    },
    (sides) => (sides === 20 ? 15 : sides),
  );
  expect(r).toMatchObject({
    hit: true,
    damage: 33,
    weaponImpact: { extraDamage: 15, selfDamage: 6 },
    attackerSheet: { details: { combat: { hitPoints: { current: 94 } } } },
  });
  const miss = campaignCombatEngine.attack(
    pin,
    {
      attacker: base,
      target: base,
      attackId: "sword",
      attackIndex: 0,
      weaponProperties: props(["lucky"]),
      encounter: enc,
      lucky: { gameDay: 1 },
    },
    (() => {
      let n = 0;
      return (sides) => (sides === 20 ? (++n === 1 ? 1 : 15) : sides);
    })(),
  );
  expect(miss).toMatchObject({
    hit: true,
    luckyRerolled: true,
    attackerSheet: { details: { weaponPropertyUses: [{ key: "sword-instance", luckyDay: 1 }] } },
  });
  expect(
    campaignCombatEngine.attack(
      pin,
      {
        attacker: miss?.attackerSheet,
        target: base,
        attackId: "sword",
        attackIndex: 0,
        weaponProperties: props(["lucky"]),
        encounter: enc,
        lucky: { gameDay: 1 },
      },
      () => 1,
    ),
  ).toBeNull();
  const defense = campaignCombatEngine.attack(
    pin,
    {
      attacker: base,
      target: base,
      attackId: "sword",
      attackIndex: 0,
      weaponProperties: props(["defending"]),
      encounter: enc,
      defending: 2,
    },
    (sides) => (sides === 20 ? 15 : sides),
  );
  expect(defense).toMatchObject({
    attackBonus: 8,
    attackerSheet: { details: { defendingWeapon: { amount: 2 } } },
  });
  expect(expireEncounterSpellEffects(defense?.attackerSheet, enc.id, 2, false)?.system).toBe(
    "dnd-3.5",
  );
  expect(weaponManeuverBenefits(props(["sundering", "mighty-cleaving"]))).toEqual({
    improvedSunder: true,
    extraCleave: 1,
  });
});
it("rejects unverified weapon metadata and unsupported weapon modes", () => {
  const def = {
    schemaVersion: 1,
    kind: "magic-item",
    id: "test-weapon",
    revision: 1,
    ruleset: pin,
    name: "Weapon",
    metadata: {
      visibility: "catalog",
      tags: ["weapon"],
      source: { key: "original", locator: "test", license: "original", attributionKey: "original" },
    },
    data: {
      category: "weapon",
      baseItem: { kind: "weapon", id: "srd35-weapon-longsword", revision: 1, ruleset: pin },
      casterLevel: 10,
    },
    extension: { enhancement: 2, properties: ["flaming"] },
  };
  expect(reviewedWeaponProperties(def, "srd35-weapon-longsword")).toMatchObject({
    enhancement: 2,
    properties: ["flaming"],
  });
  expect(reviewedWeaponProperties(def, "wrong")).toBeNull();
  expect(
    reviewedWeaponProperties(
      { ...def, extension: { enhancement: 2, properties: ["flaming", "flaming"] } },
      "srd35-weapon-longsword",
    ),
  ).toBeNull();
  const a = base.details!.combat!.attacks![0];
  expect(weaponPropertyProfile({ ...a, mode: "ranged" }, props(["vicious"]))).toBeNull();
  expect(weaponPropertyProfile({ ...a, damageType: ["bludgeoning"] }, props(["keen"]))).toBeNull();
});

it("enforces cleave eligibility and reviewed sunder durability", () => {
  const actor = {
    ...base,
    details: { ...base.details, feats: [{ featId: "cleave" }, { featId: "improved-sunder" }] },
  } as Classic;
  expect(cleaveAllowance(base, props(["mighty-cleaving"]))).toBe(0);
  expect(cleaveAllowance(actor)).toBe(1);
  expect(cleaveAllowance(actor, props(["mighty-cleaving"]))).toBe(2);
  expect(
    cleaveAllowance({
      ...actor,
      details: { ...actor.details, feats: [{ featId: "cleave" }, { featId: "great-cleave" }] },
    }),
  ).toBe(1000);
  expect(qualifyingCleave({ hit: true, damage: 4, previousHp: 4, remainingHp: 0 })).toBe(true);
  expect(qualifyingCleave({ hit: true, damage: 4, previousHp: 0, remainingHp: -4 })).toBe(false);
  expect(
    qualifyingCleave({
      hit: true,
      damage: 4,
      previousHp: 4,
      remainingHp: 4,
      remainingNonlethal: 5,
    }),
  ).toBe(true);
  expect(qualifyingCleave({ hit: false, damage: 0, previousHp: 4, remainingHp: 4 })).toBe(false);
  expect(reviewedSunderDurability("srd35-weapon-longsword", 2)).toEqual({
    hardness: 14,
    maximum: 25,
  });
  expect(reviewedSunderDurability("unknown", 0)).toBeNull();
  expect(reviewedSunderDurability("longsword", 6)).toBeNull();
  const atk = {
    ...base.details!.combat!.attacks![0],
    damage: "2d8+8",
    wielding: "two-handed" as const,
  };
  const def = { ...base.details!.combat!.attacks![0], inventoryEntryId: "test-weapon" };
  const object = { key: "test-weapon", hardness: 10, maximum: 5, mindBlade: false };
  expect(resolveSunder(base, base, atk, def, undefined, object, () => 1)).toBeNull();
  let n = 0;
  const won = resolveSunder(actor, base, atk, def, undefined, object, (sides) =>
    n++ === 1 ? 1 : sides,
  )!;
  expect(won.sunder).toMatchObject({ destroyed: true, objectRemaining: 0 });
  expect(isBrokenWeapon(won.targetSheet as Classic, def)).toBe(true);
  expect(
    resolveSunder(actor, won.targetSheet as Classic, atk, def, undefined, object, () => 1),
  ).toBeNull();
  const missed = resolveSunder(
    actor,
    base,
    { ...atk, attackBonuses: [-100] },
    def,
    undefined,
    object,
    () => 1,
  )!;
  expect(missed.sunder).toMatchObject({ destroyed: false, objectRemaining: 5 });
  expect(
    resolveSunder(actor, base, { ...atk, damage: "not dice" }, def, undefined, object, () => 1),
  ).toBeNull();
  expect(() => resolveSunder(actor, base, atk, def, undefined, object, () => 0)).toThrow();
});

it("tracks soulbreaker drains to their due day and resolves each save once", () => {
  const target = {
    ...base,
    experience: 10000,
    details: {
      ...base.details,
      advancement: { classLevels: [{ classId: "fighter", level: 5 }] },
      combat: { ...base.details!.combat, savingThrows: { fortitude: { base: 4 } } },
    },
  } as Classic;
  const impact = apply(["soulbreaker"])!;
  const drained = applyWeaponTarget(target, impact, 10)!;
  expect(drained.details?.combat).toMatchObject({
    negativeLevels: 1,
    soulbreakerDrains: [{ dueDay: 11, count: 1 }],
  });
  expect(applyWeaponTarget(drained, impact, 9)).toBeNull();
  const cmd = {
    operationId: crypto.randomUUID(),
    expectedBranch: 0,
    characterId: "target",
    expectedRevision: 1,
    action: "resolve-soulbreaker",
    afflictionId: crypto.randomUUID(),
    gameDay: 11,
  };
  expect(updateClassicAffliction(drained, { ...cmd, gameDay: 10 }, undefined, () => 1)).toBeNull();
  const resisted = updateClassicAffliction(drained, cmd, undefined, () => 20)!;
  expect(resisted).toMatchObject({
    outcome: "resisted",
    losses: 0,
    sheet: { details: { combat: { negativeLevels: 0 } } },
  });
  const lost = updateClassicAffliction(drained, cmd, undefined, () => 1)!;
  expect(lost).toMatchObject({
    outcome: "permanent-level-loss",
    losses: 1,
    sheet: { experience: 8000, details: { combat: { negativeLevels: 0, permanentLevelLoss: 1 } } },
  });
  expect(classicRecordedLevel(lost.sheet)).toMatchObject({ characterLevel: 4, effectiveLevel: 4 });
  expect(updateClassicAffliction(lost.sheet, cmd, undefined, () => 1)).toBeNull();
});

it("rejects unsupported property and maneuver situations rather than fabricating results", () => {
  const atk = base.details!.combat!.attacks![0];
  const object = { key: "weapon", hardness: 10, maximum: 5, mindBlade: false };
  const sunder = (a: typeof atk, b: typeof atk, target = base) =>
    resolveSunder(base, target, a, b, props(["sundering"]), object, (sides) => sides);
  expect(sunder({ ...atk, mode: "ranged" }, atk)).toBeNull();
  expect(sunder(atk, { ...atk, mode: "natural" })).toBeNull();
  expect(sunder({ ...atk, damageType: ["piercing"] }, atk)).toBeNull();
  expect(sunder({ ...atk, wielding: undefined }, atk)).toBeNull();
  expect(sunder(atk, { ...atk, attackBonuses: undefined })).toBeNull();
  expect(sunder({ ...atk, attackBonuses: undefined }, atk)).toBeNull();
  expect(sunder({ ...atk, damage: "21d8" }, atk)).toBeNull();
  expect(sunder({ ...atk, damage: "1d101" }, atk)).toBeNull();
  expect(
    sunder(atk, atk, {
      ...base,
      details: {
        ...base.details,
        combat: { ...base.details!.combat, hitPoints: { current: 0, maximum: 100 } },
      },
    }),
  ).toBeNull();
  expect(sunder(atk, atk)).toMatchObject({ sunder: { objectRemaining: 2, destroyed: false } });
  const input = {
    properties: props(["flaming", "frost", "shock"]),
    attacker: base,
    target: base,
    hit: true,
    critical: false,
    multiplier: 2,
    physicalDamage: 4,
    baseWeaponDamage: 3,
    mode: "melee",
  };
  const target = {
    ...base,
    details: {
      ...base.details,
      combat: {
        ...base.details!.combat,
        energyResistance: [
          { typeId: "fire", amount: 5 },
          { typeId: "fire", amount: 3 },
        ],
      },
    },
  };
  expect(weaponImpact({ ...input, target }, () => 5)).toBeNull();
  expect(() => weaponImpact(input, () => 0)).toThrow();
  expect(
    weaponImpact({ ...input, properties: props(["vicious"]), mode: "ranged" }, () => 5),
  ).toBeNull();
  expect(
    weaponImpact(
      {
        ...input,
        target: {
          ...base,
          details: {
            ...base.details,
            combat: { ...base.details!.combat, immunities: ["cold", "electricity-damage"] },
          },
        },
      },
      () => 5,
    ),
  ).toMatchObject({ extraDamage: 5 });
  const empty = { ...base, details: { ...base.details, psionics: { currentPowerPoints: 0 } } };
  expect(
    weaponImpact({ ...input, target: empty, properties: props(["mindcrusher"]) }, () => 20),
  ).toBeNull();
  expect(
    weaponImpact(
      { ...input, target: empty, properties: props(["mindcrusher"]), willModifier: 0 },
      () => 20,
    ),
  ).toMatchObject({ wisdomDamage: 0, save: { success: true } });
  expect(applyWeaponAttacker(base, apply(["bodyfeeder"])!)).toBeNull();
  expect(applyWeaponTarget({ ...base, details: undefined }, apply(["wounding"])!)).toBeNull();
  const spellTarget = {
    ...base,
    details: {
      ...base.details,
      conditions: [
        { conditionId: "blessed", spellCasterLevel: 1 },
        { conditionId: "protected", spellCasterLevel: 20 },
        { conditionId: "prone" },
      ],
    },
  } as Classic;
  const effect = weaponImpact(
    { ...input, properties: props(["suppression"]), target: spellTarget },
    () => 1,
  )!;
  expect(effect.dispelled).toEqual(["blessed"]);
  expect(
    applyWeaponTarget(spellTarget, effect)?.details?.conditions?.map((x) => x.conditionId),
  ).toEqual(["protected", "prone"]);
});

it("tracks only electricity that remains after resistance, not other weapon damage", () => {
  const resistant = {
    ...base,
    details: {
      ...base.details,
      combat: { ...base.details?.combat, energyResistance: [{ typeId: "electricity", amount: 2 }] },
    },
  };
  expect(apply(["flaming", "shock"], resistant)).toMatchObject({
    extraDamage: 10,
    electricityDamage: 4,
  });
  expect(
    apply(["shock"], {
      ...resistant,
      details: {
        ...resistant.details,
        combat: { ...resistant.details.combat, immunities: ["electricity"] },
      },
    }),
  ).toMatchObject({ extraDamage: 0 });
  expect(apply(["shock"], resistant, false)?.electricityDamage).toBeUndefined();
});
