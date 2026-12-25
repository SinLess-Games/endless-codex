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
  type WeaponProperties,
} from "@/shared/rules-engine/dnd35-weapon-properties";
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
