import { campaignSpellEngine } from "@/shared/rules-engine/spell-engine";
import { resolveDruidCompanionAttack } from "@/shared/rules-engine/dnd35-summon-actions";
import { resolveClericTurning } from "@/shared/rules-engine/dnd35-cleric";
import { updateClassicAffliction } from "@/shared/rules-engine/dnd35-afflictions";
import { it, expect } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  activePaladin,
  paladinPathFeet,
  paladinMountSavingThrow,
  resolvePaladinScan,
  paladinMountStats,
  paladinCourageBonus,
  expirePaladinSharedEffects,
  paladinProfile,
  paladinMountProfile,
  paladinMountPenalty,
  paladinGrace,
  paladinFearDiseaseImmune,
  paladinSmite,
  resolvePaladinPower,
  updatePaladin,
  paladinCatalog,
} from "@/shared/rules-engine/dnd35-paladin";
import { classicConditionState } from "@/shared/rules-engine/dnd35-conditions";
import { validateClassicCasting } from "@/shared/rules-engine/dnd35-casting";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const op = "10000000-0000-4000-8000-000000000001",
  mountId = "10000000-0000-4000-8000-000000000002";
const cmd = {
  operationId: op,
  expectedRevision: 1,
  expectedBranch: 0,
  characterId: "paladin",
  action: "advance",
};
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 12, con: 14, int: 12, wis: 16, cha: 16 },
  details: {
    identity: { alignment: "lg", size: "medium", creatureTypeId: "humanoid" },
    combat: {
      armorClass: {},
      attacks: [
        { id: "sword", label: "Sword", mode: "melee", damage: "1d8+3", attackBonuses: [5] },
      ],
    },
  },
};
function hero(level: number) {
  let s = updatePaladin(base, cmd);
  if (!s || s.system !== CampaignSystem.Dnd35) throw Error("level 1");
  for (let l = 2; l <= level; l++) {
    const n = updatePaladin({ ...s, experience: 500 * l * (l - 1) }, cmd);
    if (!n || n.system !== CampaignSystem.Dnd35) throw Error("level " + l);
    s = n;
  }
  return s as Classic;
}
it("uses exact progression, caps single-class advancement and grants correct spell slots", () => {
  expect(paladinProfile(0)).toBeNull();
  expect(paladinProfile(21)).toBeNull();
  expect(paladinProfile(20)).toMatchObject({
    baseAttack: 20,
    fortitude: 12,
    reflex: 6,
    will: 6,
    smite: 5,
    disease: 5,
    turningLevel: 17,
  });
  const s = hero(20);
  expect(s.details?.spellcasting?.[0]).toMatchObject({
    casterLevel: 10,
    tradition: "divine",
    ability: "wis",
  });
  expect(s.details?.combat?.baseAttackBonus).toBe(20);
  expect(paladinCatalog.length).toBe(12);
  expect(updatePaladin(s, cmd)).toBeNull();
  expect(
    updatePaladin({ ...base, details: { ...base.details, identity: { alignment: "ng" } } }, cmd),
  ).toBeNull();
  expect(hero(3).details?.spellcasting).toEqual([]);
});
it("enforces active alignment, falling, atonement, grace and immunity", () => {
  const s = hero(6);
  expect(paladinGrace(s)).toBe(3);
  expect(paladinFearDiseaseImmune(s)).toBe(true);
  expect(paladinGrace(hero(1))).toBe(0);
  expect(
    classicConditionState({
      ...s,
      details: { ...s.details, conditions: [{ conditionId: "shaken" }] },
    }).has("shaken"),
  ).toBe(false);
  expect(dnd35Rules.evaluate(s)?.statistics.find((x) => x.key === "save.fortitude")?.value).toBe(
    10,
  );
  const fallen = updatePaladin(s, { ...cmd, action: "fall", confirmed: true }) as Classic;
  expect(activePaladin(fallen)).toBeNull();
  expect(paladinGrace(fallen)).toBe(0);
  expect(validateClassicCasting(fallen, fallen.details!.spellcasting![0], 1)).toBe(false);
  expect(updatePaladin(fallen, cmd)).toBeNull();
  expect(updatePaladin(fallen, { ...cmd, action: "atone" })).toBeNull();
  expect(
    activePaladin(updatePaladin(fallen, { ...cmd, action: "atone", confirmed: true }) as Classic),
  ).toBeTruthy();
});
it("spends smites against evil and non-evil and protects invalid targets", () => {
  const s = hero(5),
    evil = { ...s, details: { ...s.details, identity: { alignment: "ne" as const } } };
  expect(paladinSmite(s, evil, "sword")).toMatchObject({ attack: 3, damage: 5 });
  const r = paladinSmite(s, s, "sword");
  expect(r).toMatchObject({
    attack: 0,
    damage: 0,
    sheet: { details: { paladin: { smiteUsed: 1 } } },
  });
  expect(paladinSmite(s, evil, "missing")).toBeNull();
  expect(paladinSmite(s, { ...s, details: { ...s.details, identity: {} } }, "sword")).toBeNull();
  const next = paladinSmite(r!.sheet as Classic, evil, "sword")!.sheet as Classic;
  expect(paladinSmite(next, evil, "sword")).toBeNull();
});
it("tracks confirmed daily healing and prevents over-heal, then resets only on a new day", () => {
  const s = hero(4),
    hp = s.details!.combat!.hitPoints!,
    injured = {
      ...s,
      details: {
        ...s.details,
        combat: { ...s.details!.combat, hitPoints: { ...hp, current: hp.maximum! - 15 } },
      },
    };
  const request = {
    operationId: op,
    expectedRevision: 1,
    expectedBranch: 0,
    characterId: "paladin",
    power: "lay-on-hands",
    amount: 5,
    confirmed: true,
  };
  const r = resolvePaladinPower(injured, request, undefined);
  expect(r).toMatchObject({
    results: { healed: 5 },
    sheet: { details: { paladin: { healingUsed: 5 } } },
  });
  expect(resolvePaladinPower(injured, { ...request, amount: 13 }, undefined)).toBeNull();
  expect(resolvePaladinPower(injured, { ...request, confirmed: false }, undefined)).toBeNull();
  const n = updatePaladin(r!.sheet, {
    ...cmd,
    action: "recover",
    confirmed: true,
    gameDay: 1,
  }) as Classic;
  expect(n.details?.paladin?.healingUsed).toBe(0);
  expect(updatePaladin(n, { ...cmd, action: "recover", confirmed: true, gameDay: 1 })).toBeNull();
});
it("tracks mount progression, duration, daily use and loss", () => {
  const s = hero(5);
  expect(paladinMountProfile(4)).toBeNull();
  expect(paladinMountProfile(20)).toMatchObject({
    bonusHitDice: 8,
    naturalArmor: 10,
    strength: 4,
    intelligence: 9,
    spellResistance: 25,
  });
  const call = { ...cmd, action: "call-mount", confirmed: true, gameDay: 1, gameHour: 1, mountId };
  const n = updatePaladin(s, call) as Classic;
  expect(n.details?.paladin?.mount).toMatchObject({
    id: mountId,
    kind: "heavy-warhorse",
    expiresHour: 11,
  });
  expect(updatePaladin(n, call)).toBeNull();
  const loss = updatePaladin(n, {
    ...cmd,
    action: "lose-mount",
    gameDay: 1,
    confirmed: true,
  }) as Classic;
  expect(paladinMountPenalty(loss, 2)).toBe(1);
  expect(paladinMountPenalty(loss, 31)).toBe(0);
  expect(updatePaladin(loss, { ...call, gameDay: 2, gameHour: 25 })).toBeNull();
  expect(updatePaladin(loss, { ...call, gameDay: 31, gameHour: 721 })).toBeTruthy();
});

it("supports weekly disease removal and turning at effective level minus three", () => {
  const s = hero(6);
  const aff = {
    id: mountId,
    profile: {
      kind: "disease",
      dc: 15,
      incubationDays: 1,
      damage: { ability: "con", dice: 1, sides: 4 },
    },
    nextTick: 2,
    consecutiveSuccesses: 0,
  };
  const victim = {
    ...base,
    details: {
      ...base.details,
      identity: { alignment: "ng", creatureTypeId: "humanoid" },
      combat: {
        ...base.details.combat,
        afflictions: [aff],
        hitPoints: { current: 10, maximum: 10 },
      },
    },
  };
  const req = {
    ...cmd,
    action: undefined,
    power: "remove-disease",
    confirmed: true,
    targetId: "victim",
    targetRevision: 1,
    gameDay: 1,
  };
  delete req.action;
  const result = resolvePaladinPower(s, req, victim);
  expect(result).toMatchObject({
    sheet: { details: { paladin: { diseaseUsed: 1, diseaseWeek: 0 } } },
    targets: [{ sheet: { details: { combat: { afflictions: [] } } } }],
  });
  expect(resolvePaladinPower(result!.sheet, req, victim)).toBeNull();
  expect(resolvePaladinPower(result!.sheet, { ...req, gameDay: 8 }, victim)).toMatchObject({
    sheet: { details: { paladin: { diseaseWeek: 1, diseaseUsed: 1 } } },
  });
  expect(resolvePaladinPower(hero(5), req, victim)).toBeNull();
  expect(resolvePaladinPower(s, req, base)).toBeNull();
  expect(
    updateClassicAffliction(
      s,
      {
        operationId: op,
        expectedBranch: 0,
        expectedRevision: 1,
        characterId: "paladin",
        action: "expose",
        afflictionId: mountId,
        profile: aff.profile,
        gameDay: 1,
      },
      undefined,
      () => 1,
    ),
  ).toMatchObject({ outcome: "immune" });
  const clock = {
    status: "active",
    encounterId: mountId,
    version: 1,
    round: 1,
    order: [{ characterId: "paladin" }, { characterId: "victim" }],
    turn: 0,
  };
  const turn = {
    operationId: op,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "paladin",
    encounterId: mountId,
    encounterVersion: 1,
    round: 1,
    mode: "turn",
    targets: [{ characterId: "victim", revision: 1, distanceFeet: 5, lineOfEffect: true }],
  };
  const undead = {
    ...victim,
    details: {
      ...victim.details,
      identity: { creatureTypeId: "undead" },
      advancement: { racialHitDice: 1 },
    },
  };
  const members = [{ characterId: "victim", sheet: undead }];
  expect(resolveClericTurning(s, turn, members, clock, () => 6, true)).toMatchObject({
    sheet: { details: { paladin: { turningUsed: 1 } } },
    results: [{}, { outcome: "destroyed" }],
  });
  expect(resolveClericTurning(hero(3), turn, members, clock, () => 6, true)).toBeNull();
  expect(
    resolveClericTurning(s, { ...turn, mode: "rebuke" }, members, clock, () => 6, true),
  ).toBeNull();
  expect(
    resolveClericTurning(s, { ...turn, greater: true }, members, clock, () => 6, true),
  ).toBeNull();
});
it("rejects forged data and stale turn or mount operations", () => {
  const s = hero(5);
  expect(updatePaladin({}, cmd)).toBeNull();
  expect(
    updatePaladin(
      { ...s, details: { ...s.details, paladin: { ...s.details!.paladin!, level: 6 } } },
      cmd,
    ),
  ).toBeNull();
  expect(updatePaladin({ ...s, experience: 0 }, cmd)).toBeNull();
  expect(updatePaladin(s, { ...cmd, action: "dismiss-mount" })).toBeNull();
  expect(
    updatePaladin(s, { ...cmd, action: "lose-mount", confirmed: true, gameDay: 1 }),
  ).toBeNull();
  const call = { ...cmd, action: "call-mount", confirmed: true, gameDay: 1, gameHour: 0, mountId };
  const m = updatePaladin(s, call) as Classic;
  const d = updatePaladin(m, { ...cmd, action: "dismiss-mount" }) as Classic;
  expect(d.details?.paladin?.mount).toBeUndefined();
  expect(updatePaladin(d, { ...call, gameDay: 2, gameHour: 24, mountId: op })).toBeNull();
  expect(updatePaladin(d, { ...call, gameDay: 2, gameHour: 24 })).toBeTruthy();
  const clock = {
    status: "active",
    encounterId: mountId,
    version: 1,
    round: 1,
    order: [{ characterId: "paladin" }],
    turn: 0,
  };
  expect(updatePaladin(s, cmd, clock)).toBeNull();
  expect(
    updatePaladin(s, { ...call, encounterId: mountId, encounterVersion: 1 }, clock),
  ).toBeTruthy();
  const detect = {
    operationId: op,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "paladin",
    power: "detect-evil",
    confirmed: true,
    encounterId: mountId,
    encounterVersion: 1,
  };
  expect(resolvePaladinPower(s, detect, undefined, clock)).toMatchObject({
    results: { evil: false },
  });
  expect(resolvePaladinPower(s, detect, undefined)).toBeNull();
  expect(resolvePaladinPower(s, { ...detect, encounterVersion: 2 }, undefined, clock)).toBeNull();
});

it("mount health, riding, independent attacks, recovery and separation persist", () => {
  const s = hero(8),
    call = { ...cmd, action: "call-mount", confirmed: true, gameDay: 1, gameHour: 1, mountId };
  const mounted = updatePaladin(s, call) as Classic;
  expect(paladinMountStats(8, "heavy-warhorse")).toMatchObject({
    hd: 8,
    maximumHp: 62,
    armorClass: 20,
  });
  expect(paladinMountStats(8, "warpony")).toMatchObject({ hd: 6, maximumHp: 41 });
  const ride = updatePaladin(mounted, {
    ...cmd,
    action: "mount-ride",
    confirmed: true,
    mounted: true,
  }) as Classic;
  expect(ride.details?.paladin?.mount?.mounted).toBe(true);
  const hurt = updatePaladin(ride, {
    ...cmd,
    action: "mount-injury",
    confirmed: true,
    amount: 10,
    gameDay: 1,
  }) as Classic;
  expect(hurt.details?.paladin?.mount?.currentHp).toBe(52);
  const target = {
    ...base,
    details: {
      ...base.details,
      combat: { armorClass: {}, hitPoints: { current: 40, maximum: 40 } },
    },
  };
  const act = {
    operationId: op,
    expectedBranch: 0,
    casterId: "paladin",
    casterRevision: 1,
    targetId: "target",
    targetRevision: 1,
    summonId: mountId,
    encounterId: op,
    encounterVersion: 1,
  };
  const r = resolveDruidCompanionAttack(hurt, target, act, () => 4);
  expect(r).toMatchObject({
    hit: true,
    casterSheet: { details: { paladin: { mount: { lastActedVersion: 1 } } } },
  });
  expect(resolveDruidCompanionAttack(r?.casterSheet, target, act, () => 4)).toBeNull();
  const far = updatePaladin(hurt, {
    ...cmd,
    action: "mount-distance",
    confirmed: true,
    distanceFeet: 6,
  }) as Classic;
  expect(far.details?.paladin?.mount).toMatchObject({
    mounted: false,
    distanceFeet: 6,
    sharedEffects: [],
  });
  expect(
    updatePaladin(far, { ...cmd, action: "mount-ride", confirmed: true, mounted: true }),
  ).toBeNull();
  expect(
    updatePaladin(far, { ...cmd, action: "mount-time", confirmed: true, gameHour: 0 }),
  ).toBeNull();
  expect(
    updatePaladin(far, { ...cmd, action: "mount-time", confirmed: true, gameHour: 17 })?.details
      ?.paladin?.mount,
  ).toBeUndefined();
  expect(
    updatePaladin(hurt, {
      ...cmd,
      action: "mount-injury",
      confirmed: true,
      amount: 100,
      gameDay: 1,
    })?.details?.paladin,
  ).toMatchObject({ mountLossDay: 1, mountLossLevel: 8 });
});
it("touch against undead only spends healing on a hit; courage and detection are contextual", () => {
  const s = hero(6),
    target = {
      ...base,
      details: {
        ...base.details,
        identity: { alignment: "ne", creatureTypeId: "undead" },
        advancement: { racialHitDice: 10 },
        combat: { armorClass: {}, hitPoints: { current: 20, maximum: 20, temporary: 2 } },
      },
    };
  const p = {
    operationId: op,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "paladin",
    targetId: "victim",
    targetRevision: 1,
    confirmed: true,
    power: "lay-on-hands-undead",
    amount: 5,
    distanceFeet: 5,
    lineOfEffect: true,
  };
  const check = (_s: Classic, k: string) => (k === "armorClass.touch" ? 10 : 4);
  const miss = resolvePaladinPower(s, p, target, undefined, () => 1, check);
  expect(miss).toMatchObject({
    results: { hit: false, damage: 0 },
    sheet: { details: { paladin: { healingUsed: 0 } } },
  });
  const hit = resolvePaladinPower(s, p, target, undefined, () => 20, check);
  expect(hit).toMatchObject({
    results: { hit: true, damage: 5 },
    sheet: { details: { paladin: { healingUsed: 5 } } },
    targets: [{ sheet: { details: { combat: { hitPoints: { current: 17, temporary: 0 } } } } }],
  });
  expect(
    resolvePaladinPower(s, { ...p, distanceFeet: 6 }, target, undefined, () => 20, check),
  ).toBeNull();
  expect(resolvePaladinPower(s, p, base, undefined, () => 20, check)).toBeNull();
  const clock = {
    status: "active",
    encounterId: mountId,
    version: 1,
    round: 1,
    order: [{ characterId: "paladin" }, { characterId: "victim" }],
    turn: 0,
  };
  const courage = resolvePaladinPower(
    s,
    { ...p, power: "aura-of-courage", encounterId: mountId, encounterVersion: 1, distanceFeet: 10 },
    base,
    clock,
  );
  const ally = courage?.targets[0].sheet as Classic;
  expect(paladinCourageBonus(ally, ["fear"])).toBe(4);
  expect(paladinCourageBonus(ally, ["charm"])).toBe(0);
  expect(
    paladinCourageBonus(expirePaladinSharedEffects(ally, mountId, 2, false) as Classic, ["fear"]),
  ).toBe(0);
  expect(
    resolvePaladinPower(
      s,
      {
        ...p,
        power: "aura-of-courage",
        encounterId: mountId,
        encounterVersion: 1,
        distanceFeet: 11,
      },
      base,
      clock,
    ),
  ).toBeNull();
  expect(
    resolvePaladinPower(s, { ...p, power: "detect-evil", scanRounds: 3, distanceFeet: 60 }, target),
  ).toMatchObject({ results: { evil: true, auraCount: 1, strongest: 2, location: "victim" } });
  expect(
    resolvePaladinPower(s, { ...p, power: "detect-evil", scanRounds: 1, distanceFeet: 61 }, target),
  ).toBeNull();
});
it("shares a reviewed spell with the special mount, one slot and one magnitude", () => {
  const s = updatePaladin(hero(5), {
    ...cmd,
    action: "call-mount",
    confirmed: true,
    gameDay: 1,
    gameHour: 1,
    mountId,
  }) as Classic;
  const m = s.details!.paladin!.mount!;
  const caster = {
    ...s,
    details: {
      ...s.details,
      paladin: { ...s.details!.paladin!, mount: { ...m, currentHp: 3 } },
      combat: { ...s.details!.combat, hitPoints: { ...s.details!.combat!.hitPoints!, current: 5 } },
      spellcasting: s.details!.spellcasting!.map((x) => ({
        ...x,
        spells: [{ spellId: "paladin-share", level: 1, prepared: 1, expended: 0 }],
      })),
    },
  };
  const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
  const def = {
    schemaVersion: 1,
    kind: "spell",
    id: "paladin-share",
    revision: 1,
    ruleset: pin,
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
        { source: { kind: "class", id: "paladin", revision: 1, ruleset: pin }, level: 1 },
      ],
      targeting: { mode: "touch" },
      persistence: { mode: "instantaneous" },
      resolution: {
        effects: [{ kind: "healing", amount: { kind: "dice", dice: { count: 1, sides: 8 } } }],
      },
    },
  };
  const input = {
    caster,
    target: caster,
    definition: def,
    sourceId: "paladin",
    spellId: def.id,
    spellRevision: 1,
    level: 1,
    self: true,
    gameMinute: 60,
    shareCompanion: { companionId: mountId, mode: "both" as const, distanceFeet: 5 },
    encounterId: op,
    encounterRound: 1,
  };
  let rolls = 0;
  const r = campaignSpellEngine.cast(pin, input, () => {
    rolls++;
    return 4;
  });
  expect(r?.sharedCompanion).toMatchObject({ healing: 4, remainingHp: 7 });
  expect(rolls).toBe(1);
  expect(r?.casterSheet.details?.spellcasting?.[0].slots?.find((x) => x.level === 1)?.used).toBe(1);
  expect(campaignSpellEngine.cast(pin, { ...input, gameMinute: 660 }, () => 4)).toBeNull();
  expect(campaignSpellEngine.cast(pin, { ...input, gameMinute: undefined }, () => 4)).toBeNull();
});

it("validates grid movement with alternating diagonal cost, difficult terrain and one move per version", () => {
  const call = {
    ...cmd,
    action: "call-mount",
    confirmed: true,
    gameDay: 1,
    gameHour: 0,
    mountId,
    position: { x: 0, y: 0 },
  };
  const m = updatePaladin(hero(11), call) as Classic;
  const r = updatePaladin(m, {
    ...cmd,
    action: "mount-ride",
    confirmed: true,
    mounted: true,
  }) as Classic;
  const clock = {
    status: "active",
    encounterId: mountId,
    round: 1,
    version: 1,
    order: [{ characterId: "paladin" }],
    turn: 0,
  };
  const path = [
    { x: 1, y: 1 },
    { x: 2, y: 2 },
    { x: 3, y: 2 },
  ];
  expect(paladinPathFeet({ x: 0, y: 0 }, path, false)).toBe(20);
  expect(paladinPathFeet({ x: 0, y: 0 }, path, true)).toBe(40);
  expect(paladinPathFeet({ x: 0, y: 0 }, [{ x: 2, y: 0 }], false)).toBeNull();
  const move = {
    ...cmd,
    action: "mount-move",
    confirmed: true,
    path,
    encounterId: mountId,
    encounterVersion: 1,
  };
  const moved = updatePaladin(r, move, clock) as Classic;
  expect(moved.details?.paladin?.mount).toMatchObject({
    position: { x: 3, y: 2 },
    lastMove: { feet: 20 },
  });
  expect(updatePaladin(moved, move, clock)).toBeNull();
  expect(updatePaladin(r, { ...move, path: [{ x: 10, y: 0 }] }, clock)).toBeNull();
  expect(
    updatePaladin(
      r,
      {
        ...move,
        difficultTerrain: true,
        path: Array.from({ length: 7 }, (_, i) => ({ x: i + 1, y: 0 })),
      },
      clock,
    ),
  ).toBeNull();
  expect(updatePaladin(m, move, clock)).toBeNull();
  expect(updatePaladin(r, move)).toBeNull();
});
it("shares only base saves and uses improved evasion, recording exact hp loss", () => {
  const m = updatePaladin(hero(20), {
    ...cmd,
    action: "call-mount",
    confirmed: true,
    gameDay: 1,
    gameHour: 0,
    mountId,
  }) as Classic;
  const p = paladinMountStats(20, "heavy-warhorse")!;
  const fort = paladinMountSavingThrow(m, "fortitude", 20, 12, true, () => 10);
  expect(fort).toMatchObject({ sharedBase: 12, modifier: 15, success: true, damage: 6 });
  expect(paladinMountSavingThrow(m, "reflex", 20, 13, true, () => 20)).toMatchObject({ damage: 0 });
  expect(paladinMountSavingThrow(m, "reflex", 20, 13, true, () => 1)).toMatchObject({ damage: 6 });
  expect(paladinMountSavingThrow(m, "will", 20, 13, false, () => 1)).toMatchObject({
    sharedBase: 6,
    modifier: 7,
    damage: 13,
  });
  const n = updatePaladin(
    m,
    {
      ...cmd,
      action: "mount-save",
      confirmed: true,
      saveKind: "reflex",
      saveDc: 20,
      saveForHalf: true,
      amount: 13,
      gameDay: 1,
    },
    undefined,
    () => 1,
  );
  expect(n?.details?.paladin).toMatchObject({
    lastMountSave: { damage: 6, success: false },
    mount: { currentHp: p.maximumHp - 6 },
  });
  expect(
    updatePaladin(m, {
      ...cmd,
      action: "mount-save",
      confirmed: true,
      saveKind: "reflex",
      saveDc: 20,
      amount: 13,
      gameDay: 1,
    }),
  ).toBeNull();
  expect(paladinMountSavingThrow(hero(20), "will", 20, 13, false, () => 1)).toBeNull();
});
it("commands same-kind lower-HD animals, enforces concentration and daily cap", () => {
  const m = updatePaladin(hero(11), {
    ...cmd,
    action: "call-mount",
    confirmed: true,
    gameDay: 1,
    gameHour: 0,
    mountId,
  }) as Classic;
  const target = {
    ...base,
    details: {
      ...base.details,
      identity: { raceId: "pony", creatureTypeId: "animal", alignment: "n" },
      advancement: { racialHitDice: 2 },
      combat: { armorClass: {}, hitPoints: { current: 10, maximum: 10 } },
    },
  };
  const clock = {
    status: "active",
    encounterId: mountId,
    version: 1,
    round: 1,
    order: [{ characterId: "paladin" }, { characterId: "victim" }],
    turn: 0,
  };
  const c = {
    operationId: op,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "paladin",
    targetId: "victim",
    targetRevision: 1,
    power: "mount-command",
    confirmed: true,
    command: "halt",
    normalAnimalConfirmed: true,
    languageUnderstood: true,
    lineOfEffect: true,
    distanceFeet: 10,
    encounterId: mountId,
    encounterVersion: 1,
  };
  const r = resolvePaladinPower(
    m,
    c,
    target,
    clock,
    () => 1,
    () => 0,
  );
  expect(r).toMatchObject({
    results: { success: true },
    sheet: { details: { paladin: { mountCommandUsed: 1 } } },
    targets: [{ sheet: { details: { paladinMountCommand: { command: "halt" } } } }],
  });
  expect(classicConditionState(r!.targets[0].sheet as Classic).has("dazed")).toBe(true);
  expect(
    expirePaladinSharedEffects(r?.targets[0].sheet, mountId, 2, false)?.details
      ?.paladinMountCommand,
  ).toBeUndefined();
  expect(
    resolvePaladinPower(
      r?.sheet,
      c,
      target,
      clock,
      () => 1,
      () => 0,
    ),
  ).toBeNull();
  expect(
    resolvePaladinPower(
      m,
      c,
      {
        ...target,
        details: { ...target.details, identity: { raceId: "wolf", creatureTypeId: "animal" } },
      },
      clock,
      () => 1,
      () => 0,
    ),
  ).toBeNull();
  const rider = updatePaladin(m, {
    ...cmd,
    action: "mount-ride",
    confirmed: true,
    mounted: true,
  }) as Classic;
  expect(
    resolvePaladinPower(
      rider,
      c,
      target,
      clock,
      () => 1,
      () => 0,
    ),
  ).toMatchObject({
    results: { concentration: 4, success: false },
    sheet: { details: { paladin: { mountCommandUsed: 1 } } },
  });
  expect(
    resolvePaladinPower(
      m,
      c,
      target,
      clock,
      () => 20,
      () => 0,
    ),
  ).toMatchObject({ results: { success: false } });
});
it("scans exact target sets for the three independent stages", () => {
  const s = hero(11);
  const target = (alignment: string, hd: number) => ({
    ...base,
    details: {
      ...base.details,
      identity: { alignment, creatureTypeId: "humanoid" },
      advancement: { racialHitDice: hd },
    },
  });
  const members = [
    { characterId: "a", sheet: target("ne", 11) },
    { characterId: "b", sheet: target("ce", 26) },
    { characterId: "c", sheet: target("lg", 20) },
  ];
  const scan = {
    operationId: op,
    characterId: "paladin",
    expectedBranch: 0,
    expectedRevision: 1,
    power: "detect-evil",
    confirmed: true,
    scanAreaId: "room",
    scanTargets: members.map((x) => ({
      characterId: x.characterId,
      revision: 1,
      distanceFeet: 25,
      lineOfEffect: true,
    })),
  };
  const clock = {
    status: "active",
    encounterId: mountId,
    version: 1,
    round: 1,
    order: [{ characterId: "paladin" }],
    turn: 0,
  };
  const turn = { ...scan, encounterId: mountId, encounterVersion: 1 };
  const a = resolvePaladinScan(s, { ...turn, scanRounds: 1 }, members, clock);
  expect(a?.results).toEqual({ evil: true });
  const b = resolvePaladinScan(a?.sheet, { ...turn, scanRounds: 2, encounterVersion: 2 }, members, {
    ...clock,
    round: 2,
    version: 2,
  });
  expect(b?.results).toEqual({ evil: true, auraCount: 2, strongest: 3 });
  const c = resolvePaladinScan(b?.sheet, { ...turn, scanRounds: 3, encounterVersion: 3 }, members, {
    ...clock,
    round: 3,
    version: 3,
  });
  expect(c?.results).toMatchObject({
    locations: [
      { characterId: "a", strength: 2 },
      { characterId: "b", strength: 3 },
    ],
  });
  expect(resolvePaladinScan(s, { ...turn, scanRounds: 3 }, members, clock)).toBeNull();
  expect(resolvePaladinScan(s, { ...scan, scanRounds: 1 }, members.slice(0, 1))).toBeNull();
  expect(resolvePaladinScan(s, { ...scan, scanRounds: 2, scanTargets: [] }, [])).toMatchObject({
    results: { evil: false, auraCount: 0, strongest: 0 },
  });
});
