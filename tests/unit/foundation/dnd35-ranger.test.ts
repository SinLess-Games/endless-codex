import {
  companionCombatProfile,
  resolveCompanionSave,
} from "@/shared/rules-engine/dnd35-companion-combat";
import { campaignSpellEngine } from "@/shared/rules-engine/spell-engine";
import { resolveClassicSkillAction } from "@/shared/rules-engine/dnd35-skill-actions";
import { expireDruidSharedEffects } from "@/shared/rules-engine/dnd35-druid";
import { it, expect } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  rangerProfile,
  rangerCatalog,
  verifiedRanger,
  rangerStyleFeats,
  rangerFavoredEnemy,
  rangerFavoredSkill,
  rangerTerrain,
  rangerTrackDifficulty,
  rangerEvasion,
  updateRanger,
} from "@/shared/rules-engine/dnd35-ranger";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
import { resolveDruidCompanionAttack } from "@/shared/rules-engine/dnd35-summon-actions";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const op = "10000000-0000-4000-8000-000000000001",
  enc = "10000000-0000-4000-8000-000000000002",
  pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const cmd = {
  operationId: op,
  expectedRevision: 1,
  expectedBranch: 0,
  characterId: "ranger",
  action: "advance",
};
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 16, con: 12, int: 12, wis: 16, cha: 14 },
  details: {
    identity: { alignment: "ng", creatureTypeId: "humanoid", size: "medium" },
    combat: {
      armorClass: {},
      speed: { land: 30 },
      attacks: [
        {
          id: "bow",
          label: "Longbow",
          mode: "ranged",
          rangeIncrementFeet: 100,
          rangeKind: "projectile",
          damage: "1d8+1",
          attackBonuses: [20],
          damageType: ["piercing"],
        },
        {
          id: "sword",
          label: "Sword",
          mode: "melee",
          wielding: "one-handed",
          damage: "1d8+3",
          attackBonuses: [20],
          damageType: ["slashing"],
        },
        {
          id: "dagger",
          label: "Dagger",
          mode: "melee",
          wielding: "light",
          damage: "1d4+1",
          attackBonuses: [20],
          damageType: ["piercing"],
        },
      ],
    },
  },
};
function hero(level: number, style = "archery") {
  let s = updateRanger(base, { ...cmd, enemy: "undead" });
  if (!s || s.system !== CampaignSystem.Dnd35) throw Error("level1");
  for (let n = 2; n <= level; n++) {
    const advance = {
      ...cmd,
      ...(n === 2 ? { style } : {}),
      ...(n % 5 === 0
        ? {
            enemy: ["dragon", "outsider-evil", "humanoid-orc", "animal"][n / 5 - 1],
            increaseEnemy: "undead",
          }
        : {}),
    };
    const a = updateRanger({ ...s, experience: 500 * n * (n - 1) }, advance);
    if (!a || a.system !== CampaignSystem.Dnd35) throw Error("level " + n);
    s = a;
  }
  return s as Classic;
}
function victim(type = "undead", subtypes: string[] = []) {
  return {
    ...base,
    details: {
      ...base.details,
      identity: { creatureTypeId: type, subtypeIds: subtypes },
      combat: { armorClass: {}, hitPoints: { current: 1000, maximum: 1000 } },
    },
  } as Classic;
}
it("tracks all twenty levels, favored enemies and skill points, spell slots and style progression", () => {
  expect(rangerProfile(0)).toBeNull();
  expect(rangerProfile(21)).toBeNull();
  expect(rangerProfile(20)).toMatchObject({
    baseAttack: 20,
    fortitude: 12,
    reflex: 12,
    will: 6,
    enemyCount: 5,
    enemyBonusBudget: 18,
    styleTier: 3,
    companionLevel: 10,
  });
  const s = hero(20);
  expect(s.details?.ranger?.enemies).toEqual([
    { id: "undead", bonus: 10 },
    { id: "dragon", bonus: 2 },
    { id: "outsider-evil", bonus: 2 },
    { id: "humanoid-orc", bonus: 2 },
    { id: "animal", bonus: 2 },
  ]);
  expect(s.details?.spellcasting?.[0]).toMatchObject({
    casterLevel: 10,
    tradition: "divine",
    ability: "wis",
  });
  expect(s.details?.feats?.map((f) => f.featId)).toEqual(["track", "endurance"]);
  expect(rangerCatalog.length).toBe(15);
  expect(updateRanger(s, cmd)).toBeNull();
  expect(updateRanger(base, cmd)).toBeNull();
  expect(updateRanger({ ...hero(1), experience: 1000 }, cmd)).toBeNull();
  expect(rangerStyleFeats(s)).toEqual(["rapid-shot", "manyshot", "improved-precise-shot"]);
  expect(rangerStyleFeats(hero(20, "two-weapon"))).toEqual([
    "two-weapon-fighting",
    "improved-two-weapon-fighting",
    "greater-two-weapon-fighting",
  ]);
  const heavy = updateRanger(s, { ...cmd, action: "gear", armor: "heavy" }) as Classic;
  expect(rangerStyleFeats(heavy)).toEqual([]);
  expect(rangerEvasion(heavy, false)).toBe(0);
  expect(rangerEvasion(s, true)).toBe(0);
  expect(rangerEvasion(s, false)).toBe(1);
  expect(
    verifiedRanger({
      ...s,
      details: { ...s.details, ranger: { ...s.details!.ranger!, level: 19 } },
    }),
  ).toBeNull();
});
it("uses highest matching favored enemy for damage and contextual skills", () => {
  const s = hero(20);
  expect(rangerFavoredEnemy(s, "undead")).toBe(10);
  expect(rangerFavoredEnemy(s, "outsider", ["evil", "good"])).toBe(2);
  expect(rangerFavoredEnemy(s, "humanoid", ["orc"])).toBe(2);
  expect(rangerFavoredEnemy(s, "humanoid", ["human"])).toBe(0);
  expect(rangerFavoredSkill(s, "spot", victim())).toBe(10);
  expect(rangerFavoredSkill(s, "heal", victim())).toBe(0);
  const r = campaignCombatEngine.attack(
    pin,
    { attacker: s, target: victim(), attackId: "sword", attackIndex: 0 },
    () => 2,
  );
  expect(r).toMatchObject({ damage: 15, hit: true });
  expect(
    dnd35Rules.evaluate(s)?.statistics.find((x) => x.key === "ranger.enemy.undead")?.value,
  ).toBe(10);
  expect(
    dnd35Rules.evaluate(s)?.statistics.find((x) => x.key === "skill.wild-empathy")?.value,
  ).toBe(22);
});
it("resolves archery extra shots, manyshot and dual wielding, rejects wrong choices", () => {
  const s = hero(11),
    target = victim();
  const rapid = {
    attacker: s,
    target,
    attackId: "bow",
    attackIndex: 0,
    fullAttack: true as const,
    rangerStyle: "rapid-shot" as const,
    distanceFeet: 20,
  };
  const r = campaignCombatEngine.attack(pin, rapid, (sides) => (sides === 20 ? 10 : 2));
  expect(r?.fullAttack).toHaveLength(4);
  expect(r?.fullAttack?.map((x) => x.attackBonus)).toEqual([18, 18, 13, 8]);
  const many = campaignCombatEngine.attack(
    pin,
    { ...rapid, fullAttack: undefined, rangerStyle: "manyshot" },
    (sides) => (sides === 20 ? 10 : 2),
  );
  expect(many).toMatchObject({ attackBonus: 14, damage: 27 });
  expect(
    campaignCombatEngine.attack(
      pin,
      { ...rapid, fullAttack: undefined, rangerStyle: "manyshot", distanceFeet: 31 },
      () => 2,
    ),
  ).toBeNull();
  const haste = (a: Classic) => ({
    ...a,
    details: {
      ...a.details,
      featContext: {
        blindingSpeed: { day: 1, used: 1, active: { encounterId: enc, expiresVersion: 10 } },
      },
    },
  });
  const fast = campaignCombatEngine.attack(pin, { ...rapid, attacker: haste(s) }, (n) =>
    n === 20 ? 10 : 2,
  );
  expect(fast?.fullAttack?.map((x) => x.attackBonus)).toEqual([19, 19, 14, 9, 19]);
  const fastMany = campaignCombatEngine.attack(
    pin,
    { ...rapid, attacker: haste(s), fullAttack: undefined, rangerStyle: "manyshot" },
    (n) => (n === 20 ? 10 : 2),
  );
  expect(fastMany?.fullAttack).toBeUndefined();
  const heavy = updateRanger(s, { ...cmd, action: "gear", armor: "medium" });
  expect(campaignCombatEngine.attack(pin, { ...rapid, attacker: heavy }, () => 2)).toBeNull();
  const twf = {
    attacker: hero(20, "two-weapon"),
    target,
    attackId: "sword",
    attackIndex: 0,
    fullAttack: true as const,
    rangerStyle: "two-weapon" as const,
    rangerOffhandId: "dagger",
  };
  const w = campaignCombatEngine.attack(pin, twf, (sides) => (sides === 20 ? 10 : 2));
  expect(w?.fullAttack).toHaveLength(7);
  expect(
    campaignCombatEngine.attack(pin, { ...twf, attacker: haste(twf.attacker) }, (n) =>
      n === 20 ? 10 : 2,
    )?.fullAttack,
  ).toHaveLength(8);
  expect(w?.fullAttack?.map((x) => x.attackBonus)).toEqual([18, 13, 8, 3, 18, 13, 8]);
  expect(campaignCombatEngine.attack(pin, { ...twf, rangerOffhandId: "bow" }, () => 2)).toBeNull();
});
it("handles woodland stride, swift tracker and hide eligibility", () => {
  const s = hero(17);
  expect(
    rangerTerrain(s, { naturalTerrain: true, observed: true, trackingSpeed: "double" }),
  ).toMatchObject({ normalMovement: true, hideAllowed: true, trackingPenalty: -10 });
  expect(
    rangerTerrain(s, { naturalTerrain: true, magicalTerrain: true, observed: true }),
  ).toMatchObject({ normalMovement: false, hideAllowed: false });
  expect(rangerTerrain(hero(7), { trackingSpeed: "normal" }).trackingPenalty).toBe(-5);
  expect(rangerTerrain(hero(8), { trackingSpeed: "normal" }).trackingPenalty).toBe(0);
  expect(rangerTerrain(hero(13), { naturalTerrain: true, observed: true }).hideAllowed).toBe(false);
  expect(rangerTerrain(hero(13), { naturalTerrain: true, observed: false }).hideAllowed).toBe(true);
});
it("manages half-level animal companions with health, training, attacks and recovery", () => {
  const c = { ...cmd, action: "companion", formId: "wolf", ceremonyConfirmed: true };
  expect(updateRanger(hero(3), c)).toBeNull();
  const s = updateRanger(hero(8), c) as Classic;
  expect(s.details?.ranger?.companion).toMatchObject({ id: op, creatureId: "wolf", currentHp: 27 });
  expect(updateRanger(s, c)).toBeNull();
  const t = updateRanger(s, { ...cmd, action: "companion-trick", trick: "attack" }) as Classic;
  expect(t.details?.ranger?.companion?.tricks).toEqual(["attack"]);
  expect(updateRanger(t, { ...cmd, action: "companion-trick", trick: "attack" })).toBeNull();
  const hurt = updateRanger(t, { ...cmd, action: "companion-damage", amount: 5 }) as Classic;
  expect(hurt.details?.ranger?.companion?.currentHp).toBe(22);
  const heal = updateRanger(hurt, {
    ...cmd,
    action: "companion-care",
    careConfirmed: true,
    gameDay: 1,
    amount: 5,
  }) as Classic;
  expect(heal.details?.ranger?.companion?.currentHp).toBe(27);
  const act = {
    operationId: enc,
    expectedBranch: 0,
    casterId: "ranger",
    casterRevision: 1,
    targetId: "target",
    targetRevision: 1,
    summonId: op,
    encounterId: enc,
    encounterVersion: 1,
  };
  const r = resolveDruidCompanionAttack(heal, victim(), act, (sides) => (sides === 20 ? 15 : 2));
  expect(r).toMatchObject({
    hit: true,
    casterSheet: { details: { ranger: { companion: { lastActedVersion: 1 } } } },
  });
  expect(resolveDruidCompanionAttack(r?.casterSheet, victim(), act, () => 2)).toBeNull();
  expect(
    updateRanger(heal, { ...cmd, action: "companion-distance", distanceFeet: 6 })?.details?.ranger
      ?.companion?.distanceFeet,
  ).toBe(6);
  expect(
    updateRanger(heal, { ...cmd, action: "release" })?.details?.ranger?.companion,
  ).toBeUndefined();
});

it("honors improved precise shot and favored enemy checks against an exact target", () => {
  const r = hero(11),
    target = victim();
  const input = {
    attacker: r,
    target,
    attackId: "bow",
    attackIndex: 0,
    distanceFeet: 20,
    coverBonus: 4 as const,
    concealmentPercent: 20 as const,
  };
  const hit = campaignCombatEngine.attack(pin, input, () => 2);
  expect(hit).toMatchObject({ hit: true, armorClass: 13 });
  const early = campaignCombatEngine.attack(pin, { ...input, attacker: hero(6) }, () => 2);
  expect(early).toMatchObject({ hit: false, armorClass: 17 });
  expect(
    campaignCombatEngine.attack(pin, { ...input, concealmentPercent: 50 }, () => 2),
  ).toMatchObject({ hit: false });
  const c = {
    operationId: op,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "ranger",
    skillId: "survival",
    task: "track",
    mode: "roll",
    opponent: { characterId: "quarry", revision: 1 },
    context: { difficulty: 15, trackingSpeed: "normal" },
  };
  const tracked = resolveClassicSkillAction(r, c, target, () => 10);
  expect(tracked?.modifier).toBe(9);
  expect(tracked?.success).toBe(true);
  expect(resolveClassicSkillAction(hero(7), c, target, () => 10)?.modifier).toBe(2);
  const empathy = resolveClassicSkillAction(
    r,
    {
      ...c,
      skillId: "wild-empathy",
      task: "influence-attitude",
      opponent: undefined,
      enoughTime: true,
      context: { animalKind: "animal", distanceFeet: 10 },
    },
    undefined,
    () => 10,
  );
  expect(empathy).toMatchObject({ modifier: 13, total: 23 });
});
it("shares personal spells and expiry with the ranger's own companion", () => {
  const s = updateRanger(hero(8), {
    ...cmd,
    action: "companion",
    formId: "wolf",
    ceremonyConfirmed: true,
  }) as Classic;
  const c = s.details!.ranger!.companion!;
  const sheet = {
    ...s,
    details: {
      ...s.details,
      combat: { ...s.details!.combat, hitPoints: { ...s.details!.combat!.hitPoints!, current: 5 } },
      ranger: { ...s.details!.ranger!, companion: { ...c, currentHp: 3 } },
      spellcasting: s.details!.spellcasting!.map((x) => ({
        ...x,
        spells: [{ spellId: "ranger-share", level: 1, prepared: 1, expended: 0 }],
      })),
    },
  };
  const def = {
    schemaVersion: 1,
    kind: "spell",
    id: "ranger-share",
    revision: 1,
    ruleset: pin,
    name: "Share fixture",
    metadata: {
      visibility: "catalog",
      tags: [],
      source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
    },
    data: {
      level: 1,
      traditions: ["divine"],
      spellLists: [
        { source: { kind: "class", id: "ranger", revision: 1, ruleset: pin }, level: 1 },
      ],
      targeting: { mode: "touch" },
      persistence: { mode: "instantaneous" },
      resolution: {
        effects: [{ kind: "healing", amount: { kind: "dice", dice: { count: 1, sides: 8 } } }],
      },
    },
  };
  const input = {
    caster: sheet,
    target: sheet,
    definition: def,
    sourceId: "ranger",
    spellId: def.id,
    spellRevision: 1,
    level: 1,
    self: true,
    shareCompanion: { companionId: c.id, mode: "both" as const, distanceFeet: 5 },
    encounterId: enc,
    encounterRound: 1,
  };
  const r = campaignSpellEngine.cast(pin, input, () => 4);
  expect(r?.sharedCompanion).toMatchObject({ healing: 4, remainingHp: 7 });
  expect(r?.casterSheet.details?.ranger?.companion?.currentHp).toBe(7);
  expect(
    campaignSpellEngine.cast(
      pin,
      { ...input, shareCompanion: { ...input.shareCompanion, distanceFeet: 6 } },
      () => 4,
    ),
  ).toBeNull();
  const timed = {
    ...def,
    data: {
      ...def.data,
      targeting: { mode: "self" },
      persistence: { mode: "timed", duration: { value: 3, unit: "round" } },
      resolution: {
        effects: [
          {
            kind: "modifier",
            modifier: { statistic: "armorClass.normal", type: "natural", amount: 2 },
          },
        ],
      },
    },
  };
  const b = campaignSpellEngine.cast(
    pin,
    {
      ...input,
      definition: timed,
      shareCompanion: { ...input.shareCompanion, mode: "companion-only" },
    },
    () => 4,
  );
  expect(b?.casterSheet.details?.ranger?.companion?.sharedEffects).toHaveLength(1);
  expect(
    expireDruidSharedEffects(b?.casterSheet, enc, 4, false)?.details?.ranger?.companion
      ?.sharedEffects,
  ).toEqual([]);
});

it("companion saves use source stats, evasion, devotion and durable damage", () => {
  const p = companionCombatProfile(10, "wolf");
  expect(p).toMatchObject({ effective: 10, saves: { fortitude: 8, reflex: 10, will: 3 } });
  expect(p?.attacks[0]).toHaveLength(2);
  expect(companionCombatProfile(1, "badger")?.attacks[0]).toHaveLength(3);
  expect(companionCombatProfile(10, "dire-rat")?.attacks).toEqual([]);
  expect(companionCombatProfile(1, "ape")).toBeNull();
  expect(resolveCompanionSave(10, "wolf", "reflex", 12, 10, true, false, () => 20)).toMatchObject({
    success: true,
    damage: 0,
  });
  expect(resolveCompanionSave(10, "wolf", "reflex", 12, 10, true, false, () => 1)).toMatchObject({
    success: false,
    damage: 10,
  });
  expect(resolveCompanionSave(10, "wolf", "will", 20, 10, false, true, () => 10)).toMatchObject({
    modifier: 7,
    damage: 10,
  });
  const s = updateRanger(hero(20), {
    ...cmd,
    action: "companion",
    formId: "wolf",
    ceremonyConfirmed: true,
  }) as Classic;
  const max = s.details!.ranger!.companion!.maximumHp;
  const n = updateRanger(
    s,
    {
      ...cmd,
      action: "companion-save",
      confirmed: true,
      saveKind: "reflex",
      saveDc: 100,
      saveForHalf: true,
      amount: 10,
    },
    undefined,
    () => 1,
  );
  expect(n?.details?.ranger).toMatchObject({
    lastCompanionSave: { success: false, damage: 10 },
    companion: { currentHp: max - 10 },
  });
  const act = {
    operationId: enc,
    expectedBranch: 0,
    casterId: "ranger",
    casterRevision: 1,
    targetId: "target",
    targetRevision: 1,
    summonId: op,
    encounterId: enc,
    encounterVersion: 1,
    fullNaturalAttack: true,
  };
  const r = resolveDruidCompanionAttack(s, victim(), act, (sides) => (sides === 20 ? 16 : 2));
  expect(r?.attacks).toHaveLength(2);
  expect(resolveDruidCompanionAttack(r?.casterSheet, victim(), act, () => 2)).toBeNull();
  expect(
    resolveDruidCompanionAttack(s, victim(), { ...act, naturalOption: 4 }, () => 2),
  ).toBeNull();
});
it("validates tracking DC, retries, distance and woodland movement", () => {
  const context = {
    surface: "firm",
    groupSize: 3,
    largestSize: "large",
    trailHours: 48,
    rainHours: 2,
    freshSnow: true,
    visibility: "fog",
    hiddenTrail: true,
  };
  expect(rangerTrackDifficulty(context)).toBe(35);
  expect(rangerTrackDifficulty({ ...context, passWithoutTrace: true })).toBeNull();
  expect(
    rangerTrackDifficulty({ ...context, previousFailure: true, retrySearchMinutes: 59 }),
  ).toBeNull();
  expect(rangerTrackDifficulty({ ...context, previousFailure: true, retrySearchMinutes: 60 })).toBe(
    35,
  );
  const c = {
    operationId: op,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "ranger",
    skillId: "survival",
    task: "track",
    mode: "roll",
    context: { trail: context, trackingSpeed: "normal" },
  };
  expect(resolveClassicSkillAction(hero(8), c, undefined, () => 10)).toMatchObject({
    difficulty: 35,
    modifier: 3,
  });
  const s = updateRanger(hero(7), {
    ...cmd,
    action: "position",
    confirmed: true,
    position: { x: 0, y: 0 },
  }) as Classic;
  const clock = {
    status: "active",
    encounterId: enc,
    version: 1,
    round: 1,
    order: [{ characterId: "ranger" }],
    turn: 0,
  };
  const move = {
    ...cmd,
    action: "wilderness-move",
    confirmed: true,
    terrain: "natural-undergrowth",
    path: Array.from({ length: 5 }, (_, i) => ({ x: i + 1, y: 0 })),
    encounterId: enc,
    encounterVersion: 1,
  };
  const n = updateRanger(s, move, clock);
  expect(n?.details?.ranger).toMatchObject({ position: { x: 5, y: 0 }, lastMove: { feet: 25 } });
  expect(updateRanger(n, move, clock)).toBeNull();
  expect(updateRanger(s, { ...move, terrain: "magical-undergrowth" }, clock)).toBeNull();
  expect(updateRanger(s, { ...move, path: [{ x: 8, y: 0 }] }, clock)).toBeNull();
});
it("manyshot chooses arrow count with separate reduction; one-handed offhand uses heavier penalty", () => {
  const target = {
    ...victim(),
    details: {
      ...victim().details,
      combat: {
        ...victim().details!.combat,
        physicalDamageReduction: [{ amount: 3, bypass: [], match: "any" }],
      },
    },
  };
  const s = hero(11);
  const shot = {
    attacker: s,
    target,
    attackId: "bow",
    attackIndex: 0,
    rangerStyle: "manyshot" as const,
    rangerArrowCount: 2,
    distanceFeet: 20,
  };
  const r = campaignCombatEngine.attack(pin, shot, (sides) => (sides === 20 ? 10 : 2));
  expect(r).toMatchObject({ attackBonus: 16, damage: 12, damageReduced: 6 });
  expect(campaignCombatEngine.attack(pin, { ...shot, rangerArrowCount: 4 }, () => 2)).toBeNull();
  const t = hero(11, "two-weapon");
  const heavy = {
    ...t,
    details: {
      ...t.details,
      combat: {
        ...t.details!.combat,
        attacks: t.details!.combat!.attacks!.map((a) =>
          a.id === "dagger" ? { ...a, wielding: "one-handed" } : a,
        ),
      },
    },
  };
  const w = campaignCombatEngine.attack(
    pin,
    {
      attacker: heavy,
      target: victim(),
      attackId: "sword",
      attackIndex: 0,
      rangerStyle: "two-weapon",
      rangerOffhandId: "dagger",
      fullAttack: true,
    },
    (sides) => (sides === 20 ? 10 : 2),
  );
  expect(w?.fullAttack?.[0].attackBonus).toBe(16);
});
