import { campaignSpellEngine } from "@/shared/rules-engine/spell-engine";
import { resolveClassicSkillAction } from "@/shared/rules-engine/dnd35-skill-actions";
import { classicNpcAttitude } from "@/shared/rules-engine/dnd35-skill-effects";
import { expect, it } from "vitest";
import {
  druidProfile,
  druidForms,
  druidCatalog,
  druidCreatureCatalog,
  druidCompanionProfile,
  updateDruid,
  druidMagicAllowed,
  druidSense,
  verifiedDruid,
  expireDruidSharedEffects,
  druidFeySave,
  druidWoodlandStride,
  druidTrackless,
  druidCompanionSave,
} from "@/shared/rules-engine/dnd35-druid";
import { resolveDruidCompanionAttack } from "@/shared/rules-engine/dnd35-summon-actions";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const op = "10000000-0000-4000-8000-000000000001",
  enc = "10000000-0000-4000-8000-000000000002";
const cmd = {
  operationId: op,
  expectedBranch: 0,
  characterId: "druid",
  expectedRevision: 1,
  action: "advance",
};
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 10, dex: 12, con: 12, int: 14, wis: 19, cha: 14 },
  details: {
    identity: { alignment: "ng", size: "medium", languages: ["common"] },
    combat: {
      armorClass: { armor: 3 },
      initiative: { base: 100 },
      speed: { land: 30 },
      attacks: [
        {
          id: "club",
          label: "club",
          mode: "melee",
          attackBonuses: [2],
          damage: "1d6",
          damageType: ["bludgeoning"],
        },
      ],
    },
  },
};
function hero(level: number) {
  let h = updateDruid(base, cmd);
  if (!h || h.system !== CampaignSystem.Dnd35) throw Error("level1");
  for (let n = 2; n <= level; n++) {
    const r = updateDruid({ ...h, experience: 500 * n * (n - 1) }, cmd);
    if (!r || r.system !== CampaignSystem.Dnd35) throw Error("level " + n);
    h = r;
  }
  return h as Classic;
}
const shape = { ...cmd, action: "shape", formId: "wolf", familiarConfirmed: true, gameHour: 1 };
it("models all twenty levels, daily shapes, casting ranks, languages and catalog data", () => {
  const s = hero(20);
  expect(druidProfile(20)).toMatchObject({
    baseAttack: 15,
    fortitude: 12,
    reflex: 6,
    will: 12,
    shapeUses: 6,
    elementalUses: 3,
  });
  expect(druidProfile(0)).toBeNull();
  expect(druidProfile(21)).toBeNull();
  expect(s.details?.identity?.languages).toEqual(["common", "druidic"]);
  expect(s.details?.spellcasting?.[0]).toMatchObject({
    casterLevel: 20,
    conversion: "summon-nature-ally",
    tradition: "divine",
  });
  expect(s.details?.spellcasting?.[0].slots?.map((x) => x.domain)).toEqual(Array(10).fill(0));
  expect(druidCatalog).toHaveLength(12);
  expect(druidCreatureCatalog).toHaveLength(105);
  expect(Object.keys(druidForms)).toHaveLength(105);
  expect(updateDruid(s, cmd)).toBeNull();
  expect(druidSense(s, "survival")).toBe(2);
  expect(druidSense(s, "srd35-skill-knowledge-nature")).toBe(2);
  expect(druidSense(s, "climb")).toBe(0);
  expect(
    dnd35Rules.evaluate(s)?.statistics.find((x) => x.key === "skill.wild-empathy")?.value,
  ).toBe(22);
});
it("requires eligible neutral alignment and real advancement XP", () => {
  expect(
    updateDruid({ ...base, details: { ...base.details, identity: { alignment: "lg" } } }, cmd),
  ).toBeNull();
  expect(updateDruid({ ...base, experience: 1 }, cmd)).toBeNull();
  expect(updateDruid(hero(1), cmd)).toBeNull();
  expect(updateDruid({}, cmd)).toBeNull();
  expect(updateDruid(base, { ...cmd, action: "bogus" })).toBeNull();
  expect(updateDruid({ ...base, details: { ...base.details, identity: {} } }, cmd)).toBeNull();
  expect(
    updateDruid({ ...base, details: { ...base.details, advancement: { racialHitDice: 1 } } }, cmd),
  ).toBeNull();
  expect(
    verifiedDruid({
      ...hero(1),
      details: { ...hero(1).details, druid: { ...hero(1).details?.druid, level: 2 } },
    } as Classic),
  ).toBeNull();
});
it("changes only physical ability scores and natural combat data and reverts without resetting wounds", () => {
  const s = hero(5),
    r = updateDruid(s, shape);
  expect(r?.details?.druid?.shapeUsed).toBe(1);
  expect(r?.details?.druid?.shape).toMatchObject({ formId: "wolf", expiresHour: 6 });
  expect(r?.abilityScores).toMatchObject({
    str: 13,
    dex: 15,
    con: 15,
    int: s.abilityScores.int,
    wis: s.abilityScores.wis,
    cha: s.abilityScores.cha,
  });
  expect(r?.details?.combat?.attacks?.[0].id).toBe("wild-natural");
  expect(r?.details?.identity?.size).toBe("medium");
  if (!r || r.system !== CampaignSystem.Dnd35) throw Error("shape");
  expect(druidMagicAllowed(r, [], true)).toBe(false);
  expect(
    druidMagicAllowed(
      { ...r, details: { ...r.details, feats: [{ featId: "natural-spell" }] } },
      [],
      true,
    ),
  ).toBe(true);
  const damaged = {
    ...r,
    details: {
      ...r.details,
      combat: { ...r.details?.combat, hitPoints: { ...r.details?.combat?.hitPoints, current: 4 } },
    },
  };
  const revert = updateDruid(damaged, { ...cmd, action: "revert", gameHour: 2 });
  expect(revert?.abilityScores).toEqual(s.abilityScores);
  expect(revert?.details?.combat?.armorClass).toEqual(s.details?.combat?.armorClass);
  expect(revert?.details?.combat?.attacks).toEqual(s.details?.combat?.attacks);
  expect(revert?.details?.combat?.hitPoints?.current).toBe(4);
  expect(updateDruid(revert, { ...shape, gameHour: 2 })).toBeNull();
  expect(
    updateDruid(r, { ...cmd, action: "time", gameHour: 6 })?.details?.druid?.shape,
  ).toBeUndefined();
  expect(updateDruid(r, { ...cmd, action: "time", gameHour: 0 })).toBeNull();
});
it("checks size, creature type, familiarity, HD, elemental pools and turn version", () => {
  for (const [level, id] of [
    [4, "wolf"],
    [5, "ape"],
    [10, "cat"],
    [11, "assassin-vine"],
    [14, "treant"],
    [15, "air-elemental-small"],
    [16, "earth-elemental-huge"],
    [5, "tyrannosaurus"],
    [20, "not-a-form"],
  ] as const)
    expect(updateDruid(hero(level), { ...shape, formId: id })).toBeNull();
  const forms: [[number, string], ...[number, string][]] = [
    [8, "ape"],
    [11, "cat"],
    [12, "assassin-vine"],
    [15, "treant"],
    [16, "earth-elemental-small"],
    [20, "earth-elemental-huge"],
  ];
  for (const [level, id] of forms)
    expect(updateDruid(hero(level), { ...shape, formId: id })).not.toBeNull();
  const elemental = updateDruid(hero(20), { ...shape, formId: "earth-elemental-huge" });
  expect(elemental?.details?.druid).toMatchObject({ shapeUsed: 0, elementalUsed: 1 });
  expect(updateDruid(hero(5), { ...shape, familiarConfirmed: undefined })).toBeNull();
  const clock = {
    status: "active",
    encounterId: enc,
    version: 1,
    order: [{ characterId: "druid" }],
    turn: 0,
  };
  expect(updateDruid(hero(5), shape, clock)).toBeNull();
  expect(
    updateDruid(hero(5), { ...shape, gameHour: 0, encounterId: enc, encounterVersion: 1 }, clock),
  ).not.toBeNull();
  expect(
    updateDruid(hero(5), { ...shape, gameHour: 1, encounterId: enc, encounterVersion: 1 }, clock),
  ).toBeNull();
});
it("enforces metal armor recovery, fall, atonement, daily uses and thousand faces", () => {
  const s = hero(13);
  expect(druidMagicAllowed(s, ["evil"])).toBe(false);
  expect(druidMagicAllowed(s, ["good"])).toBe(true);
  const metal = updateDruid(s, {
    ...cmd,
    action: "gear",
    metalArmor: true,
    metalShield: false,
    gameHour: 2,
  });
  expect(druidMagicAllowed(metal as Classic, [])).toBe(false);
  const removed = updateDruid(metal, {
    ...cmd,
    action: "gear",
    metalArmor: false,
    metalShield: false,
    gameHour: 3,
  });
  expect(druidMagicAllowed(removed as Classic, [])).toBe(false);
  const waiting = updateDruid(removed, { ...cmd, action: "time", gameHour: 27 });
  expect(druidMagicAllowed(waiting as Classic, [])).toBe(true);
  const fallen = updateDruid(waiting, { ...cmd, action: "fall" });
  expect(druidSense(fallen as Classic, "survival")).toBe(0);
  expect(druidMagicAllowed(fallen as Classic, [])).toBe(false);
  expect(updateDruid(fallen, { ...cmd, action: "atone" })?.details?.druid?.exDruid).toBe(false);
  expect(
    updateDruid(s, { ...cmd, action: "appearance", appearance: "Traveling elder" })?.details?.druid
      ?.appearance,
  ).toBe("Traveling elder");
  expect(updateDruid(hero(12), { ...cmd, action: "appearance", appearance: "Elder" })).toBeNull();
  expect(updateDruid(s, { ...cmd, action: "gear", metalArmor: false })).toBeNull();
  expect(updateDruid(s, { ...cmd, action: "recover", gameDay: 1 })).toBeNull();
  const recovered = updateDruid(s, {
    ...cmd,
    action: "recover",
    gameDay: 1,
    prayerConfirmed: true,
  });
  expect(recovered?.details?.druid?.lastRecoveryDay).toBe(1);
  expect(
    updateDruid(recovered, { ...cmd, action: "recover", gameDay: 1, prayerConfirmed: true }),
  ).toBeNull();
});
it("companion eligibility, tier bonuses, durable attacks and dismissal", () => {
  expect(druidCompanionProfile(1, "wolf", false)).toMatchObject({
    effective: 1,
    bonusHd: 0,
    bonusTricks: 1,
  });
  expect(druidCompanionProfile(20, "wolf", false)).toMatchObject({
    bonusHd: 12,
    naturalArmor: 12,
    bonusTricks: 7,
    features: expect.arrayContaining(["improved-evasion"]),
  });
  expect(druidCompanionProfile(3, "ape", false)).toBeNull();
  expect(druidCompanionProfile(4, "ape", false)?.effective).toBe(1);
  expect(druidCompanionProfile(1, "porpoise", false)).toBeNull();
  expect(druidCompanionProfile(1, "porpoise", true)).not.toBeNull();
  const s = hero(3),
    comp = updateDruid(s, { ...cmd, action: "companion", formId: "wolf", ceremonyConfirmed: true });
  expect(comp?.details?.druid?.companion).toMatchObject({ creatureId: "wolf", adjustment: 0 });
  expect(
    updateDruid(comp, { ...cmd, action: "companion", formId: "dog", ceremonyConfirmed: true }),
  ).toBeNull();
  expect(updateDruid(s, { ...cmd, action: "companion", formId: "wolf" })).toBeNull();
  const target = {
    ...base,
    details: {
      ...base.details,
      combat: {
        ...base.details.combat,
        hitPoints: { current: 40, maximum: 40 },
        armorClass: { armor: 0 },
      },
    },
  };
  const action = {
    operationId: op,
    expectedBranch: 0,
    casterId: "druid",
    casterRevision: 1,
    targetId: "enemy",
    targetRevision: 1,
    summonId: op,
    encounterId: enc,
    encounterVersion: 1,
  };
  const r = resolveDruidCompanionAttack(comp, target, action, (sides) => sides);
  expect(r?.hit).toBe(true);
  expect(r?.casterSheet.details?.druid?.companion?.lastActedVersion).toBe(1);
  expect(resolveDruidCompanionAttack(r?.casterSheet, target, action, (sides) => sides)).toBeNull();
  expect(
    updateDruid(comp, { ...cmd, action: "release" })?.details?.druid?.companion,
  ).toBeUndefined();
  expect(updateDruid(s, { ...cmd, action: "release" })).toBeNull();
});

it("companion training, injury and recovery are persisted with tier defenses", () => {
  const c = updateDruid(hero(15), {
    ...cmd,
    action: "companion",
    formId: "wolf",
    ceremonyConfirmed: true,
  });
  const trained = updateDruid(c, { ...cmd, action: "companion-trick", trick: "attack" });
  expect(trained?.details?.druid?.companion?.tricks).toEqual(["attack"]);
  expect(updateDruid(trained, { ...cmd, action: "companion-trick", trick: "attack" })).toBeNull();
  const hurt = updateDruid(trained, { ...cmd, action: "companion-damage", amount: 10 });
  expect(hurt?.details?.druid?.companion?.currentHp).toBe(
    (trained?.details?.druid?.companion?.currentHp ?? 0) - 10,
  );
  const care = { ...cmd, action: "companion-care", amount: 5, gameDay: 1, careConfirmed: true };
  const healed = updateDruid(hurt, care);
  expect(healed?.details?.druid?.companion?.currentHp).toBe(
    (hurt?.details?.druid?.companion?.currentHp ?? 0) + 5,
  );
  expect(updateDruid(healed, care)).toBeNull();
  expect(druidCompanionSave(15, "wolf", "reflex", true, true, false)?.factor).toBe(0);
  expect(druidCompanionSave(15, "wolf", "reflex", false, true, false)?.factor).toBe(0.5);
  expect(druidCompanionSave(15, "wolf", "will", true, false, true)?.bonus).toBe(4);
  expect(druidFeySave(hero(4), true)).toBe(4);
  expect(druidWoodlandStride(hero(2), false)).toBe(true);
  expect(druidWoodlandStride(hero(2), true)).toBe(false);
  expect(druidTrackless(hero(3), true, false)).toBe(true);
  expect(druidTrackless(hero(3), true, true)).toBe(false);
});

it("wild empathy uses the server's druid level and Charisma, within reviewed range and time", () => {
  const d = hero(5),
    req = {
      operationId: op,
      expectedBranch: 0,
      expectedRevision: 1,
      characterId: "druid",
      skillId: "wild-empathy",
      task: "influence-attitude",
      mode: "roll",
      enoughTime: true,
      context: { animalKind: "animal", distanceFeet: 30 },
    };
  const result = resolveClassicSkillAction(d, req, null, () => 15);
  expect(result).toMatchObject({ modifier: 7, total: 22 });
  expect(classicNpcAttitude("indifferent", result!.total)).toBe("friendly");
  expect(
    resolveClassicSkillAction(
      d,
      { ...req, context: { animalKind: "magical-beast", animalIntelligence: 2, distanceFeet: 20 } },
      null,
      () => 15,
    )?.modifier,
  ).toBe(3);
  expect(
    resolveClassicSkillAction(
      d,
      { ...req, context: { animalKind: "animal", distanceFeet: 31 } },
      null,
      () => 15,
    ),
  ).toBeNull();
  expect(resolveClassicSkillAction(d, { ...req, enoughTime: false }, null, () => 15)).toBeNull();
});
it("companion controls fail closed after death, wrong trick, over-healing and missing ceremony", () => {
  const h = hero(1),
    c = updateDruid(h, { ...cmd, action: "companion", formId: "wolf", ceremonyConfirmed: true });
  expect(updateDruid(c, { ...cmd, action: "companion-trick", trick: "invalid" })).toBeNull();
  const trained = updateDruid(c, { ...cmd, action: "companion-trick", trick: "attack" });
  expect(updateDruid(trained, { ...cmd, action: "companion-trick", trick: "guard" })).toBeNull();
  expect(updateDruid(h, { ...cmd, action: "companion-trick", trick: "attack" })).toBeNull();
  expect(updateDruid(h, { ...cmd, action: "companion-damage", amount: 1 })).toBeNull();
  expect(
    updateDruid(c, {
      ...cmd,
      action: "companion-care",
      amount: 1,
      gameDay: 1,
      careConfirmed: true,
    }),
  ).toBeNull();
  const dead = updateDruid(c, { ...cmd, action: "companion-damage", amount: 100 });
  expect(dead?.details?.druid?.companion?.currentHp).toBe(0);
  expect(
    updateDruid(dead, {
      ...cmd,
      action: "companion-care",
      amount: 1,
      gameDay: 1,
      careConfirmed: true,
    }),
  ).toBeNull();
  expect(updateDruid(dead, { ...cmd, action: "companion-damage", amount: 1 })).toBeNull();
  expect(druidCompanionSave(1, "invalid", "reflex", true, true, false)).toBeNull();
  expect(druidCompanionSave(1, "wolf", "reflex", true, true, false)?.factor).toBe(0.5);
  assertDefense();
  function assertDefense() {
    expect(druidFeySave(h, true)).toBe(0);
    expect(druidFeySave(hero(4), false)).toBe(0);
    expect(druidWoodlandStride(h, false)).toBe(false);
    expect(druidTrackless(h, true, false)).toBe(false);
  }
});

const sharePin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
function shareFixture(
  mode = "touch",
  effect: unknown = { kind: "healing", amount: { kind: "dice", dice: { count: 1, sides: 8 } } },
  timed = false,
) {
  const druid = updateDruid(hero(5), {
    ...cmd,
    action: "companion",
    formId: "wolf",
    ceremonyConfirmed: true,
  }) as Classic;
  const c = druid.details!.druid!.companion!;
  const sheet = {
    ...druid,
    details: {
      ...druid.details,
      identity: { ...druid.details?.identity, creatureTypeId: "humanoid" },
      druid: { ...druid.details!.druid!, companion: { ...c, currentHp: 3 } },
      combat: {
        ...druid.details?.combat,
        hitPoints: { ...druid.details?.combat?.hitPoints, current: 5 },
      },
      spellcasting: druid.details?.spellcasting?.map((s) => ({
        ...s,
        spells: [{ spellId: "share-fixture", level: 1, prepared: 1, expended: 0 }],
      })),
    },
  };
  const def = {
    schemaVersion: 1,
    kind: "spell",
    id: "share-fixture",
    revision: 1,
    ruleset: sharePin,
    name: "Shared fixture",
    metadata: {
      visibility: "catalog",
      tags: [],
      source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
    },
    data: {
      level: 1,
      traditions: ["divine"],
      spellLists: [
        { source: { kind: "class", id: "druid", revision: 1, ruleset: sharePin }, level: 1 },
      ],
      targeting: { mode },
      persistence: timed
        ? { mode: "timed", duration: { value: 3, unit: "round" } }
        : { mode: "instantaneous" },
      resolution: { effects: [effect] },
    },
  };
  const input = {
    caster: sheet,
    target: sheet,
    definition: def,
    sourceId: "druid",
    spellId: def.id,
    spellRevision: 1,
    level: 1,
    self: true,
    shareCompanion: { companionId: c.id, mode: "both" as const, distanceFeet: 5 },
    encounterId: enc,
    encounterRound: 1,
  };
  return { sheet, input };
}
it("Share Spells heals both with a single roll and slot, validates ownership and range", () => {
  const { sheet, input } = shareFixture();
  let rolls = 0;
  const r = campaignSpellEngine.cast(sharePin, input, () => {
    rolls++;
    return 4;
  });
  expect(r?.sharedCompanion).toMatchObject({ healing: 4, remainingHp: 7 });
  expect(r?.casterSheet.details?.combat?.hitPoints?.current).toBe(9);
  expect(r?.casterSheet.details?.spellcasting?.[0].slots?.find((s) => s.level === 1)?.used).toBe(1);
  expect(rolls).toBe(1);
  expect(
    campaignSpellEngine.cast(
      sharePin,
      { ...input, shareCompanion: { ...input.shareCompanion, distanceFeet: 6 } },
      () => 4,
    ),
  ).toBeNull();
  expect(
    campaignSpellEngine.cast(
      sharePin,
      { ...input, shareCompanion: { ...input.shareCompanion, companionId: enc } },
      () => 4,
    ),
  ).toBeNull();
  expect(campaignSpellEngine.cast(sharePin, { ...input, self: false }, () => 4)).toBeNull();
  expect(
    campaignSpellEngine.cast(
      sharePin,
      { ...input, caster: r?.casterSheet, target: r?.casterSheet },
      () => 4,
    ),
  ).toBeNull();
  expect(sheet.details.druid?.companion.currentHp).toBe(3);
});
it("personal spell can be cast on the companion alone and timed effects expire or stop when separated", () => {
  const { input } = shareFixture(
    "self",
    { kind: "modifier", modifier: { statistic: "armorClass.normal", type: "natural", amount: 2 } },
    true,
  );
  const shared = campaignSpellEngine.cast(
    sharePin,
    { ...input, shareCompanion: { ...input.shareCompanion, mode: "companion-only" } },
    () => 4,
  );
  expect(shared?.casterSheet.details?.conditions).toBeUndefined();
  expect(shared?.sharedCompanion?.effects).toEqual(["share-fixture"]);
  expect(shared?.casterSheet.details?.druid?.companion?.sharedEffects?.[0]).toMatchObject({
    expiresRound: 4,
    modifier: { amount: 2 },
  });
  const expired = expireDruidSharedEffects(shared?.casterSheet, enc, 4, false);
  expect(expired?.details?.druid?.companion?.sharedEffects).toEqual([]);
  expect(expireDruidSharedEffects(shared?.casterSheet, enc, 3, false)).toBeNull();
  const away = updateDruid(shared?.casterSheet, {
    ...cmd,
    action: "companion-distance",
    distanceFeet: 6,
  });
  expect(away?.details?.druid?.companion?.sharedEffects).toEqual([]);
  const back = updateDruid(away, { ...cmd, action: "companion-distance", distanceFeet: 5 });
  expect(back?.details?.druid?.companion?.sharedEffects).toEqual([]);
});
it("companion shared effects reject hostile, concentration, wrong source, distant or unavailable companions", () => {
  const { input, sheet } = shareFixture();
  const cast = (x: typeof input | Record<string, unknown>) =>
    campaignSpellEngine.cast(sharePin, x as typeof input, () => 4);
  expect(cast({ ...input, sourceId: "cleric" })).toBeNull();
  expect(cast({ ...input, companionTarget: true })).toBeNull();
  expect(
    cast({ ...input, shareCompanion: { ...input.shareCompanion, mode: "companion-only" } }),
  ).toBeNull();
  expect(
    cast({ ...input, shareCompanion: { ...input.shareCompanion, distanceFeet: -1 } }),
  ).toBeNull();
  const distant = updateDruid(sheet, { ...cmd, action: "companion-distance", distanceFeet: 10 });
  expect(cast({ ...input, caster: distant, target: distant })).toBeNull();
  const noComp = updateDruid(sheet, { ...cmd, action: "release" });
  expect(cast({ ...input, caster: noComp, target: noComp })).toBeNull();
  const harm = shareFixture("touch", {
    kind: "damage",
    damageType: "fire",
    amount: { kind: "fixed", value: 3 },
  });
  expect(cast(harm.input)).toBeNull();
  const negative = shareFixture(
    "self",
    { kind: "modifier", modifier: { statistic: "armorClass.normal", type: "natural", amount: -2 } },
    true,
  );
  expect(cast(negative.input)).toBeNull();
  const temporary = shareFixture(
    "self",
    { kind: "temporary-hit-points", amount: { kind: "fixed", value: 3 } },
    true,
  );
  const t = cast(temporary.input);
  expect(t?.sharedCompanion?.temporaryHp).toBe(3);
  expect(
    expireDruidSharedEffects(t?.casterSheet, enc, 4, false)?.details?.druid?.companion?.temporaryHp,
  ).toBe(0);
  expect(
    expireDruidSharedEffects(t?.casterSheet, "10000000-0000-4000-8000-000000000009", 4, false),
  ).toBeNull();
  const damage = updateDruid(t?.casterSheet, { ...cmd, action: "companion-damage", amount: 2 });
  expect(damage?.details?.druid?.companion?.temporaryHp).toBe(1);
  expect(damage?.details?.druid?.companion?.currentHp).toBe(3);
});
it("allows reviewed Colossal animal forms only after the epic size feats", () => {
  const s = hero(20);
  const epic = {
    ...s,
    experience: 210000,
    details: {
      ...s.details,
      advancement: {
        ...s.details?.advancement,
        classLevels: [
          ...(s.details?.advancement?.classLevels ?? []),
          { classId: "fighter", level: 1 },
        ],
      },
      feats: [{ featId: "gargantuan-wild-shape" }, { featId: "colossal-wild-shape" }],
    },
  };
  expect(updateDruid(s, { ...shape, formId: "baleen-whale-colossal" })).toBeNull();
  expect(updateDruid(epic, { ...shape, formId: "baleen-whale-colossal" })).toMatchObject({
    details: {
      identity: { size: "colossal" },
      druid: { shape: { formId: "baleen-whale-colossal" } },
      combat: { speed: { swim: 40 } },
    },
  });
});
