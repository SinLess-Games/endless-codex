import { it, expect } from "vitest";
import {
  clericProfile,
  clericCatalog,
  clericDomainSpells,
  updateCleric,
  clericSpellAllowed,
  clericCasterBonus,
  clericTurningLimit,
  resolveClericTurning,
  clericAlignmentAllowed,
  verifiedCleric,
  resolveClericPower,
  expireClericPowers,
  clericStrengthBonus,
  clericTravelActive,
  consumeClericLuck,
  consumeDivineWard,
  clericMagicDeviceLevel,
} from "@/shared/rules-engine/dnd35-cleric";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { isClassicClassSkill } from "@/shared/rules-engine/dnd35-skills";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const op = "10000000-0000-4000-8000-000000000001",
  enc = "10000000-0000-4000-8000-000000000002";
const cmd = {
  operationId: op,
  characterId: "cleric",
  expectedBranch: 0,
  expectedRevision: 1,
  action: "advance",
};
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 10, dex: 10, con: 12, int: 14, wis: 19, cha: 14 },
  details: { identity: { alignment: "ng" }, combat: { initiative: { base: 100 } } },
};
function hero(level = 1, domains = ["healing", "sun"], conversion = "cure", alignment = "ng") {
  let r = updateCleric(
    { ...base, details: { ...base.details, identity: { alignment } } },
    { ...cmd, domains, conversion, prayerHour: 6 },
  );
  if (!r || r.system !== CampaignSystem.Dnd35) throw Error("enroll");
  for (let n = 2; n <= level; n++) {
    const u = updateCleric({ ...r, experience: 500 * n * (n - 1) }, cmd);
    if (!u || u.system !== CampaignSystem.Dnd35) throw Error("advance " + n);
    r = u;
  }
  return r as Classic;
}
it("models every level, all 22 domains and nine exact ranks per domain", () => {
  const h = hero(20);
  expect(clericProfile(20)).toEqual({
    level: 20,
    hitDie: 8,
    baseAttack: 15,
    fortitude: 12,
    reflex: 6,
    will: 12,
  });
  expect(h.details?.advancement?.classLevels).toEqual([
    { classId: "cleric", level: 20, hitDie: 8 },
  ]);
  expect(h.details?.spellcasting?.[0].slots?.map((s) => [s.level, s.base, s.domain])).toEqual([
    [0, 6, 0],
    [1, 5, 1],
    [2, 5, 1],
    [3, 5, 1],
    [4, 5, 1],
    [5, 5, 1],
    [6, 4, 1],
    [7, 4, 1],
    [8, 4, 1],
    [9, 4, 1],
  ]);
  expect(Object.keys(clericDomainSpells)).toHaveLength(22);
  expect(Object.values(clericDomainSpells).every((x) => x.length === 9)).toBe(true);
  expect(clericCatalog.filter((x) => x.kind === "domain")).toHaveLength(22);
  expect(clericCatalog).toHaveLength(48);
  expect(clericProfile(0)).toBeNull();
  expect(clericProfile(21)).toBeNull();
  expect(updateCleric(h, cmd)).toBeNull();
});
it("rejects invalid patron, domain, conversion, XP and duplicate selection", () => {
  const enroll = { ...cmd, domains: ["healing", "sun"], conversion: "cure", prayerHour: 6 };
  for (const input of [
    { ...enroll, domains: ["sun", "sun"] },
    { ...enroll, domains: ["evil", "sun"] },
    { ...enroll, conversion: "inflict" },
    { ...enroll, prayerHour: undefined },
    { ...enroll, domains: ["war", "sun"] },
    { ...enroll, patronAlignment: "ng" },
    { ...enroll, domains: undefined },
  ])
    expect(updateCleric(base, input)).toBeNull();
  expect(clericAlignmentAllowed("ng", "lg")).toBe(true);
  expect(clericAlignmentAllowed("cg", "lg")).toBe(false);
  expect(clericAlignmentAllowed("n", "ng")).toBe(false);
  expect(clericAlignmentAllowed("n", "n")).toBe(true);
  const patron = {
    ...base,
    details: { ...base.details, identity: { alignment: "ng", deity: "fictional patron" } },
  };
  expect(
    updateCleric(patron, { ...enroll, patronAlignment: "ng", patronDomains: ["sun"] }),
  ).toBeNull();
  expect(
    updateCleric(patron, { ...enroll, patronAlignment: "ng", patronDomains: ["sun", "healing"] }),
  ).not.toBeNull();
  const h = hero();
  expect(updateCleric(h, cmd)).toBeNull();
  expect(updateCleric(h, { ...cmd, action: "advance", domains: ["air", "earth"] })).toBeNull();
  expect(updateCleric(h, cmd, true)).toBeNull();
  expect(
    verifiedCleric({
      ...h,
      details: { ...h.details, cleric: { ...h.details!.cleric!, level: 4 } },
    }),
  ).toBeNull();
  const neutral = hero(1, ["luck", "knowledge"], "inflict", "n");
  expect(neutral.details?.cleric?.conversion).toBe("inflict");
});
it("enforces spell alignment, passive domain powers and daily recovery", () => {
  const h = hero(1, ["healing", "good"]);
  expect(clericSpellAllowed(h, ["evil"])).toBe(false);
  expect(clericSpellAllowed(h, ["good"])).toBe(true);
  expect(clericCasterBonus(h, "conjuration", "healing", ["good"])).toBe(2);
  expect(clericCasterBonus(h, "evocation", undefined, [])).toBe(0);
  expect(clericCasterBonus(hero(1, ["knowledge", "travel"]), "divination", undefined, [])).toBe(1);
  expect(isClassicClassSkill(hero(1, ["animal", "trickery"]), "cleric", "hide")).toBe(true);
  expect(isClassicClassSkill(hero(1, ["animal", "trickery"]), "cleric", "knowledge-nature")).toBe(
    true,
  );
  expect(clericTurningLimit(h)).toBe(5);
  expect(
    clericTurningLimit({ ...h, details: { ...h.details, feats: [{ featId: "extra-turning" }] } }),
  ).toBe(9);
  const fallen = updateCleric(h, { ...cmd, action: "fall" });
  expect(fallen?.details?.cleric?.exCleric).toBe(true);
  expect(clericSpellAllowed(fallen as Classic, [])).toBe(false);
  expect(clericCasterBonus(fallen as Classic, "conjuration", "healing", [])).toBe(0);
  expect(updateCleric(fallen, { ...cmd, action: "atone" })?.details?.cleric?.exCleric).toBe(false);
  expect(updateCleric(h, { ...cmd, action: "atone" })).toBeNull();
  expect(updateCleric(h, { ...cmd, action: "recover", gameDay: 1 })).toBeNull();
  const recovered = updateCleric(h, {
    ...cmd,
    action: "recover",
    gameDay: 1,
    prayerConfirmed: true,
  });
  expect(recovered?.details?.cleric?.lastRecoveryDay).toBe(1);
  expect(
    updateCleric(recovered, { ...cmd, action: "recover", gameDay: 1, prayerConfirmed: true }),
  ).toBeNull();
});
const clock = {
  encounterId: enc,
  version: 1,
  round: 1,
  status: "active",
  order: [{ characterId: "cleric" }, { characterId: "u" }, { characterId: "v" }],
  turn: 0,
};
const turning = {
  operationId: op,
  characterId: "cleric",
  expectedBranch: 0,
  expectedRevision: 1,
  encounterId: enc,
  encounterVersion: 1,
  round: 1,
  mode: "turn",
  targets: [{ characterId: "u", revision: 1, distanceFeet: 5, lineOfEffect: true }],
};
function undead(hd: number, type = "undead", subtypeIds: string[] = []) {
  return {
    ...base,
    details: {
      identity: { creatureTypeId: type, subtypeIds },
      advancement: { racialHitDice: hd },
      combat: { hitPoints: { current: 10, maximum: 10 } },
    },
  };
}
it("resolves server dice, turning, destruction, resistance, greater turning and separate domain pools", () => {
  const c = hero(3),
    m = [{ characterId: "u", sheet: undead(2) }];
  const r = resolveClericTurning(c, turning, m, clock, () => 6, true);
  expect(r?.sheet.details?.cleric?.turningUsed).toBe(1);
  expect(r?.targets[0].sheet.details?.conditions?.[0]).toMatchObject({
    conditionId: "turned",
    spellExpiresRound: 11,
  });
  expect(
    resolveClericTurning(hero(4), turning, m, clock, () => 6, true)?.targets[0].sheet.details
      ?.conditions?.[0].conditionId,
  ).toBe("dead");
  expect(
    resolveClericTurning(c, { ...turning, greater: true }, m, clock, () => 6, true)?.sheet.details
      ?.cleric?.domainUses.sun,
  ).toBe(1);
  const resisted = resolveClericTurning(
    c,
    { ...turning, targets: [{ ...turning.targets[0], turnResistance: 8 }] },
    m,
    clock,
    () => 6,
    true,
  );
  expect(resisted?.targets).toEqual([]);
  const air = hero(3, ["air", "earth"]);
  const elemental = [{ characterId: "u", sheet: undead(2, "elemental", ["earth"]) }];
  expect(
    resolveClericTurning(air, { ...turning, channel: "air" }, elemental, clock, () => 6, true)
      ?.sheet.details?.cleric?.domainUses.air,
  ).toBe(1);
  const evil = hero(4, ["death", "evil"], "inflict", "ne");
  expect(
    resolveClericTurning(evil, { ...turning, mode: "rebuke" }, m, clock, () => 6, true)?.results[1],
  ).toMatchObject({ outcome: "commanded" });
  expect(
    resolveClericTurning(
      hero(3, ["death", "evil"], "inflict", "ne"),
      { ...turning, mode: "rebuke" },
      m,
      clock,
      () => 6,
      true,
    )?.targets[0].sheet.details?.conditions?.[0].conditionId,
  ).toBe("cowering");
});
it("denies non-owned turn, missing symbol, unselected domains, exhausted resources and stale parameters", () => {
  const c = hero(3),
    m = [{ characterId: "u", sheet: undead(2) }];
  for (const q of [
    { ...turning, mode: "rebuke" },
    { ...turning, channel: "plant" },
    { ...turning, encounterVersion: 2 },
    { ...turning, round: 2 },
    { ...turning, targets: [] },
    { ...turning, targets: [{ ...turning.targets[0], distanceFeet: 61 }] },
    { ...turning, targets: [{ ...turning.targets[0], characterId: "cleric" }] },
  ])
    expect(resolveClericTurning(c, q, m, clock, () => 6, true)).toBeNull();
  expect(resolveClericTurning(c, turning, m, clock, () => 6, false)).toBeNull();
  expect(resolveClericTurning(c, turning, m, { ...clock, turn: 1 }, () => 6, true)).toBeNull();
  expect(
    resolveClericTurning(
      c,
      turning,
      [{ characterId: "u", sheet: undead(2, "humanoid") }],
      clock,
      () => 6,
      true,
    ),
  ).toBeNull();
  expect(
    resolveClericTurning(
      c,
      turning,
      [{ characterId: "u", sheet: undead(0) }],
      clock,
      () => 6,
      true,
    ),
  ).toBeNull();
  expect(
    resolveClericTurning(
      { ...c, details: { ...c.details, cleric: { ...c.details!.cleric!, turningUsed: 5 } } },
      turning,
      m,
      clock,
      () => 6,
      true,
    ),
  ).toBeNull();
  expect(() => resolveClericTurning(c, turning, m, clock, () => 100, true)).toThrow();
});

it("domain activation spends its own pool, expires Strength and Travel, and resets only on recovery", () => {
  const c = hero(10, ["strength", "travel"]),
    power = {
      operationId: op,
      expectedBranch: 0,
      expectedRevision: 1,
      characterId: "cleric",
      encounterId: enc,
      encounterVersion: 1,
      round: 1,
    };
  const stat = () => 10;
  const strength = resolveClericPower(
    c,
    { ...power, power: "strength" },
    undefined,
    clock,
    () => 6,
    stat,
  );
  expect(clericStrengthBonus(strength?.sheet as Classic)).toBe(10);
  expect(
    resolveClericPower(
      strength?.sheet,
      { ...power, power: "strength" },
      undefined,
      clock,
      () => 6,
      stat,
    ),
  ).toBeNull();
  expect(
    expireClericPowers(strength?.sheet, enc, 2, false)?.details?.cleric?.strength,
  ).toBeUndefined();
  const travel = resolveClericPower(
    c,
    { ...power, power: "travel", rounds: 3 },
    undefined,
    clock,
    () => 6,
    stat,
  );
  expect(clericTravelActive(travel?.sheet as Classic)).toBe(true);
  expect(travel?.sheet.details?.cleric?.domainUses.travel).toBe(3);
  expect(
    resolveClericPower(
      c,
      { ...power, power: "travel", rounds: 11 },
      undefined,
      clock,
      () => 6,
      stat,
    ),
  ).toBeNull();
  expect(expireClericPowers(travel?.sheet, enc, 3, false)).toBeNull();
  expect(expireClericPowers(travel?.sheet, enc, 4, false)?.details?.cleric?.travel).toBeUndefined();
});
it("Protection ward, Animal, Luck and Magic domain powers have isolated state", () => {
  const p = hero(5, ["protection", "animal"]),
    power = { operationId: op, expectedBranch: 0, expectedRevision: 1, characterId: "cleric" };
  const target = hero(1),
    stat = () => 10;
  const ward = resolveClericPower(
    p,
    {
      ...power,
      power: "protection",
      targetId: "u",
      targetRevision: 1,
      touchConfirmed: true,
      gameMinute: 10,
    },
    target,
    undefined,
    () => 6,
    stat,
  );
  expect(ward?.targets[0].sheet.details?.divineWard).toMatchObject({
    amount: 5,
    expiresMinute: 70,
  });
  const consumed = consumeDivineWard(ward!.targets[0].sheet, 20, 2);
  expect(consumed.bonus).toBe(3);
  expect(consumed.sheet.details?.divineWard).toBeUndefined();
  expect(consumeDivineWard(ward!.targets[0].sheet, 70, 0).bonus).toBe(0);
  expect(
    resolveClericPower(
      p,
      { ...power, power: "protection", targetId: "u", targetRevision: 1 },
      target,
      undefined,
      () => 6,
      stat,
    ),
  ).toBeNull();
  expect(
    resolveClericPower(
      p,
      { ...power, power: "animal", gameMinute: 10 },
      undefined,
      undefined,
      () => 6,
      stat,
    )?.sheet.details?.cleric?.animalSpeechThroughMinute,
  ).toBe(15);
  const c = hero(8, ["luck", "magic"]);
  const luck = resolveClericPower(
    c,
    { ...power, power: "luck" },
    undefined,
    undefined,
    () => 6,
    stat,
  );
  expect(luck?.sheet.details?.cleric?.luckReady).toBe(true);
  expect(consumeClericLuck(luck?.sheet as Classic)?.details?.cleric?.luckReady).toBe(false);
  expect(consumeClericLuck(c)).toBeNull();
  expect(clericMagicDeviceLevel(c)).toBe(4);
  expect(clericMagicDeviceLevel(p)).toBe(0);
});
it("death touch checks the attack and living target, and destruction arms an attack", () => {
  const c = hero(5, ["death", "destruction"], "inflict", "ne"),
    power = {
      operationId: op,
      expectedBranch: 0,
      expectedRevision: 1,
      characterId: "cleric",
      encounterId: enc,
      encounterVersion: 1,
      round: 1,
    };
  const target = undead(2, "humanoid"),
    stat = () => 10;
  const death = resolveClericPower(
    c,
    { ...power, power: "death", targetId: "u", targetRevision: 1, touchConfirmed: true },
    target,
    clock,
    () => 6,
    stat,
  );
  expect(death?.results[0]).toMatchObject({ death: true, total: 30 });
  expect(death?.targets[0].sheet.details?.conditions?.[0].conditionId).toBe("dead");
  expect(
    resolveClericPower(
      c,
      { ...power, power: "death", targetId: "u", targetRevision: 1, touchConfirmed: true },
      undead(2),
      clock,
      () => 6,
      stat,
    ),
  ).toBeNull();
  const smite = resolveClericPower(
    c,
    { ...power, power: "destruction" },
    undefined,
    clock,
    () => 6,
    stat,
  );
  expect(smite?.sheet.details?.cleric?.destructionReady).toBe(true);
  expect(
    resolveClericPower(
      smite?.sheet,
      { ...power, power: "destruction" },
      undefined,
      clock,
      () => 6,
      stat,
    ),
  ).toBeNull();
});
it("command capacity persists, dismisses and supports bolstering", () => {
  const c = hero(4, ["death", "evil"], "inflict", "ne"),
    m = [{ characterId: "u", sheet: undead(2) }];
  const command = resolveClericTurning(c, { ...turning, mode: "rebuke" }, m, clock, () => 6, true);
  expect(command?.sheet.details?.cleric?.command).toEqual([
    { characterId: "u", channel: "undead", hitDice: 2 },
  ]);
  const dismissed = resolveClericPower(
    command?.sheet,
    {
      operationId: op,
      expectedBranch: 0,
      expectedRevision: 1,
      characterId: "cleric",
      power: "dismiss-command",
      commandTargetId: "u",
    },
    undefined,
    undefined,
    () => 6,
    () => 10,
  );
  expect(dismissed?.sheet.details?.cleric?.command).toEqual([]);
  const bolster = resolveClericTurning(c, { ...turning, mode: "bolster" }, m, clock, () => 6, true);
  expect(bolster?.targets[0].sheet.details?.clericBolster?.expiresRound).toBe(11);
});
it("rejects forged power targets, unavailable domains, expired states and insufficient death rolls", () => {
  const power = {
      operationId: op,
      expectedBranch: 0,
      expectedRevision: 1,
      characterId: "cleric",
      encounterId: enc,
      encounterVersion: 1,
      round: 1,
    },
    c = hero(5, ["death", "destruction"], "inflict", "ne"),
    target = undead(2, "humanoid"),
    stat = () => 10;
  for (const q of [
    { ...power, power: "death", targetId: "u", targetRevision: 1 },
    { ...power, power: "death", targetId: "cleric", targetRevision: 1, touchConfirmed: true },
    { ...power, power: "strength" },
    { ...power, power: "destruction", encounterVersion: 2 },
    { ...power, power: "destruction", round: 2 },
    { ...power, power: "dismiss-command", commandTargetId: "u" },
  ])
    expect(resolveClericPower(c, q, target, clock, () => 6, stat)).toBeNull();
  const death = {
    ...power,
    power: "death",
    targetId: "u",
    targetRevision: 1,
    touchConfirmed: true,
  };
  expect(resolveClericPower(c, death, target, clock, () => 1, stat)?.results[0]).toMatchObject({
    hit: false,
    death: false,
  });
  expect(
    resolveClericPower(
      c,
      death,
      {
        ...target,
        details: { ...target.details, combat: { hitPoints: { current: 100, maximum: 100 } } },
      },
      clock,
      () => 6,
      stat,
    )?.results[0],
  ).toMatchObject({ hit: true, death: false });
  expect(
    resolveClericPower(
      c,
      death,
      target,
      clock,
      () => 6,
      () => undefined,
    ),
  ).toBeNull();
  expect(resolveClericPower({}, death, target, clock, () => 6, stat)).toBeNull();
  const fallen = updateCleric(c, { ...cmd, action: "fall" });
  expect(resolveClericPower(fallen, death, target, clock, () => 6, stat)).toBeNull();
  expect(consumeDivineWard(target, 20, 0).bonus).toBe(0);
  expect(expireClericPowers(c, enc, 1, false)).toBeNull();
  expect(expireClericPowers({}, enc, 1, false)).toBeNull();
  const protect = hero(5, ["protection", "luck"]),
    self = {
      ...power,
      power: "protection",
      encounterId: undefined,
      encounterVersion: undefined,
      round: undefined,
      targetId: "cleric",
      targetRevision: 1,
      touchConfirmed: true,
      gameMinute: 10,
    };
  const ward = resolveClericPower(protect, self, protect, undefined, () => 6, stat);
  expect(ward?.sheet.details?.divineWard?.amount).toBe(5);
  expect(resolveClericPower(ward?.sheet, self, protect, undefined, () => 6, stat)).toBeNull();
  expect(consumeDivineWard(ward?.sheet as Classic, 9, 0).sheet.details?.divineWard).toBeDefined();
  expect(consumeDivineWard(ward?.sheet as Classic, 20, 10).bonus).toBe(0);
});
