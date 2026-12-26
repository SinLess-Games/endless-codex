import { expect, it } from "vitest";
import {
  bardProfile,
  bardCatalog,
  bardSongs,
  updateBard,
  learnBardSpells,
  performBard,
  expireBardMusic,
  bardKnowledgeBonus,
  bardSituationalSave,
  bardCourageDamage,
  bardEffectModifiers,
} from "@/shared/rules-engine/dnd35-bard";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
import { classicConditionState } from "@/shared/rules-engine/dnd35-conditions";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
const op = "10000000-0000-4000-8000-000000000001",
  enc = "10000000-0000-4000-8000-000000000002";
const cmd = {
  operationId: op,
  expectedBranch: 0,
  expectedRevision: 1,
  characterId: "bard",
  action: "advance",
};
const initial = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 10, dex: 12, con: 12, int: 14, wis: 10, cha: 18 },
  details: { identity: { alignment: "cn" }, combat: { armorClass: { armor: 2 }, initiative: {} } },
};
function hero(level: number) {
  let s = updateBard(initial, cmd);
  if (!s || s.system !== CampaignSystem.Dnd35) throw Error("level1");
  for (let n = 2; n <= level; n++) {
    const u = updateBard({ ...s, experience: 500 * n * (n - 1) }, cmd);
    if (!u || u.system !== CampaignSystem.Dnd35) throw Error("level " + n);
    s = u;
  }
  return {
    ...s,
    skillRankHalves: [
      { skillId: "perform-sing", halves: (level + 3) * 2 },
      { skillId: "knowledge-history", halves: 10 },
    ],
  } as Classic;
}
const stats = (s: Classic, k: string) =>
  dnd35Rules.evaluate(s)?.statistics.find((x) => x.key === k)?.value;
const clock = {
  encounterId: enc,
  version: 1,
  round: 1,
  status: "active",
  order: [{ characterId: "bard" }, { characterId: "ally" }],
  turn: 0,
};
const target = {
  characterId: "ally",
  revision: 1,
  distanceFeet: 20,
  canHear: true,
  canSee: true,
  willing: true,
};
const music = {
  ...cmd,
  action: "start",
  song: "inspire-courage",
  performSkill: "perform-sing",
  targets: [target],
  encounterId: enc,
  encounterVersion: 1,
  round: 1,
  gameDay: 1,
  safeConfirmed: true,
};
it("models the complete level 1–20 bard progression and exact known slots", () => {
  const b = hero(20);
  expect(b.details?.advancement?.classLevels).toEqual([{ classId: "bard", level: 20, hitDie: 6 }]);
  expect(bardProfile(20)).toMatchObject({
    known: [6, 5, 5, 5, 5, 5, 4],
    baseAttack: 15,
    fortitude: 6,
    reflex: 12,
    will: 12,
    musicUses: 20,
    inspireCourage: 4,
  });
  expect(bardProfile(0)).toBeNull();
  expect(bardProfile(21)).toBeNull();
  expect(bardCatalog.length).toBe(12);
  expect(bardKnowledgeBonus(b)).toBe(24);
  expect(
    updateBard({ ...initial, details: { ...initial.details, identity: { alignment: "lg" } } }, cmd),
  ).toBeNull();
  expect(updateBard(b, cmd)).toBeNull();
});
it("learns class-specific spells only within known capacity and resets casting independently", () => {
  const b = hero(1),
    def = (id: string, level = 0, source = "bard") => ({
      schemaVersion: 1,
      kind: "spell",
      id,
      revision: 1,
      ruleset: pin,
      name: id,
      metadata: {
        visibility: "catalog",
        tags: [],
        source: {
          key: "fixture",
          locator: "fixture",
          license: "original",
          attributionKey: "fixture",
        },
      },
      data: {
        level,
        spellLists: [{ source: { kind: "class", id: source, revision: 1, ruleset: pin }, level }],
      },
    });
  const p = (id: string) => ({ spellId: id, level: 0, slotLevel: 0, count: 1 });
  const request = { sourceId: "bard", preparations: ["a", "b", "c", "d"].map(p) };
  const learned = learnBardSpells(
    b,
    request,
    ["a", "b", "c", "d"].map((x) => def(x)),
  );
  expect(learned).toMatchObject({
    details: {
      spellcasting: [
        { spells: [{ spellId: "a" }, { spellId: "b" }, { spellId: "c" }, { spellId: "d" }] },
      ],
    },
  });
  expect(
    learnBardSpells(learned, { sourceId: "bard", preparations: [p("e")] }, [def("e")]),
  ).toBeNull();
  expect(
    learnBardSpells(b, { sourceId: "bard", preparations: [p("e")] }, [def("e", 0, "wizard")]),
  ).toBeNull();
  expect(
    learnBardSpells(b, { sourceId: "bard", preparations: [p("e")], replaceSpellId: "a" }, [
      def("e"),
    ]),
  ).toBeNull();
  const gear = updateBard(b, {
    ...cmd,
    action: "gear",
    armor: "light",
    armorFailure: 20,
    shieldFailure: 5,
  });
  expect(gear).toMatchObject({ details: { spellcasting: [{ arcaneSpellFailurePercent: 5 }] } });
});
it("inspire courage has daily use, attack and damage bonuses, typed saves and lingering expiration", () => {
  const b = hero(8),
    ally = hero(1),
    r = performBard(b, music, [{ characterId: "ally", sheet: ally }], clock, () => 10, stats);
  expect(r).toMatchObject({
    sheet: { details: { bard: { musicUsed: 1, active: { song: "inspire-courage" } } } },
    targets: [{ sheet: { details: { bardEffects: [{ amount: 2 }] } } }],
  });
  if (
    !r ||
    r.sheet.system !== CampaignSystem.Dnd35 ||
    r.targets[0].sheet.system !== CampaignSystem.Dnd35
  )
    throw Error("music");
  const t = r.targets[0].sheet;
  expect(bardCourageDamage(t)).toBe(2);
  expect(bardSituationalSave(t, ["fear"], 1, 10)).toBe(3);
  expect(bardSituationalSave(t, [], 1, 10)).toBe(1);
  expect(classicConditionState(r.sheet).canCast).toBe(false);
  expect(
    performBard(r.sheet, music, [{ characterId: "ally", sheet: t }], clock, () => 10, stats),
  ).toBeNull();
  const stop = performBard(
    r.sheet,
    { ...music, action: "stop" },
    [{ characterId: "ally", sheet: t }],
    clock,
    () => 10,
    stats,
  );
  expect(stop?.sheet.details?.bard?.active).toBeUndefined();
  expect(expireBardMusic(t, enc, 6, false)?.details?.bardEffects).toEqual([]);
  const fresh = updateBard(stop?.sheet, {
    ...cmd,
    action: "recover",
    gameDay: 1,
    restConfirmed: true,
  });
  expect(fresh?.details?.bard?.musicUsed).toBe(0);
  expect(
    performBard(
      hero(1),
      { ...music, song: "inspire-heroics" },
      [{ characterId: "ally", sheet: ally }],
      clock,
      () => 10,
      stats,
    ),
  ).toBeNull();
});
it("qualifies every performance by level and skill and enforces concentration and target restrictions", () => {
  expect(Object.keys(bardSongs).filter((x) => x !== "deafening-song")).toHaveLength(9);
  const b = hero(20),
    ally = hero(1);
  for (const song of [
    "countersong",
    "inspire-competence",
    "inspire-greatness",
    "inspire-heroics",
  ]) {
    const r = performBard(
      b,
      { ...music, song, skillId: "climb" },
      [{ characterId: "ally", sheet: ally }],
      clock,
      () => 10,
      stats,
    );
    expect(r).not.toBeNull();
  }
  expect(
    performBard(
      b,
      { ...music, targets: [{ ...target, canHear: false }] },
      [{ characterId: "ally", sheet: ally }],
      clock,
      () => 10,
      stats,
    ),
  ).toBeNull();
  expect(
    performBard(
      b,
      { ...music, song: "fascinate" },
      [{ characterId: "ally", sheet: ally }],
      clock,
      () => 10,
      stats,
    ),
  ).toBeNull();
  const safe = { ...music, encounterId: undefined, encounterVersion: undefined, song: "fascinate" };
  const f = performBard(b, safe, [{ characterId: "ally", sheet: ally }], undefined, () => 1, stats);
  expect(f).toMatchObject({
    targets: [{ sheet: { details: { conditions: [{ conditionId: "fascinated" }] } } }],
  });
  if (!f || f.sheet.system !== CampaignSystem.Dnd35) throw Error("fascinate");
  const suggestion = performBard(
    f.sheet,
    {
      ...safe,
      action: "suggest",
      song: "suggestion",
      suggestion: "Wait here",
      targets: [{ ...target, languageUnderstood: true }],
    },
    f.targets,
    undefined,
    () => 1,
    stats,
  );
  expect(suggestion?.results).toMatchObject([
    { suggestion: "Wait here", save: { success: false } },
  ]);
});

it("rejects malformed, stale, unavailable and inappropriate song actions", () => {
  const b = hero(20),
    ally = hero(1),
    members = [{ characterId: "ally", sheet: ally }];
  const invalid = [
    { ...music, encounterVersion: 2 },
    { ...music, round: 2 },
    { ...music, targets: [] },
    { ...music, targets: [target, target] },
    { ...music, performSkill: "climb" },
    { ...music, performSkill: "perform-flute" },
    { ...music, song: "suggestion" },
    { ...music, song: "inspire-competence", skillId: undefined },
    { ...music, targets: [{ ...target, distanceFeet: 31 }] },
    { ...music, targets: [{ ...target, willing: false }] },
    {
      ...music,
      song: "inspire-competence",
      skillId: "climb",
      targets: [{ ...target, canSee: false }],
    },
    { ...music, action: "maintain" },
    { ...music, action: "stop" },
    { ...music, action: "suggest" },
    { ...music, encounterId: undefined, encounterVersion: undefined, safeConfirmed: false },
  ];
  for (const c of invalid) expect(performBard(b, c, members, clock, () => 10, stats)).toBeNull();
  expect(performBard({}, music, members, clock, () => 10, stats)).toBeNull();
  expect(
    performBard(b, music, [{ characterId: "x", sheet: ally }], clock, () => 10, stats),
  ).toBeNull();
  expect(
    performBard(b, music, [{ characterId: "ally", sheet: {} }], clock, () => 10, stats),
  ).toBeNull();
  expect(
    performBard(
      { ...b, details: { ...b.details, bard: { ...b.details?.bard, musicUsed: 20 } } },
      music,
      members,
      clock,
      () => 10,
      stats,
    ),
  ).toBeNull();
  expect(
    performBard(
      { ...b, details: { ...b.details, conditions: [{ conditionId: "stunned" }] } },
      music,
      members,
      clock,
      () => 10,
      stats,
    ),
  ).toBeNull();
  const deaf = { ...b, details: { ...b.details, conditions: [{ conditionId: "deafened" }] } };
  expect(performBard(deaf, music, members, clock, () => 1, stats)).toMatchObject({
    results: [{ failed: "deafened" }],
    sheet: { details: { bard: { musicUsed: 1 } } },
  });
  const started = performBard(
    b,
    { ...music, song: "countersong" },
    members,
    clock,
    () => 10,
    stats,
  )!;
  const nextClock = { ...clock, version: 2, round: 2 };
  const maintain = {
    ...music,
    song: "countersong",
    action: "maintain",
    round: 2,
    encounterVersion: 2,
  };
  expect(
    performBard(started.sheet, maintain, started.targets, nextClock, () => 12, stats),
  ).not.toBeNull();
  expect(
    performBard(
      started.sheet,
      { ...maintain, round: 3, encounterVersion: 3 },
      started.targets,
      { ...clock, round: 3, version: 3 },
      () => 12,
      stats,
    ),
  ).toBeNull();
  expect(
    expireBardMusic(started.sheet, enc, 3, false, "bard", "bard")?.details?.bard?.active,
  ).toBeUndefined();
  expect(expireBardMusic(b, enc, 2, false)).toBeNull();
  expect(expireBardMusic({}, enc, 2, false)).toBeNull();
});
it("performs freedom, greatness and heroics with their distinct durations and restrictions", () => {
  const b = hero(20),
    ally = hero(1),
    members = [{ characterId: "ally", sheet: ally }];
  const safe = {
    ...music,
    encounterId: undefined,
    encounterVersion: undefined,
    song: "song-of-freedom",
    freedomConditionId: "paralyzed",
  };
  const afflicted = {
    ...ally,
    details: {
      ...ally.details,
      conditions: [{ conditionId: "paralyzed", sourceId: "spell", spellCasterLevel: 1 }],
    },
  };
  let r = performBard(
    b,
    safe,
    [{ characterId: "ally", sheet: afflicted }],
    undefined,
    () => 20,
    stats,
  );
  expect(r).not.toBeNull();
  for (let n = 2; n <= 11; n++)
    r = performBard(
      r?.sheet,
      { ...safe, action: "maintain", round: n },
      r!.targets,
      undefined,
      () => 20,
      stats,
    );
  expect(r?.targets[0].sheet.details?.conditions).toEqual([]);
  expect(r?.sheet.details?.bard?.active).toBeUndefined();
  const great = performBard(
    b,
    { ...music, song: "inspire-greatness" },
    members,
    clock,
    () => 10,
    stats,
  )!;
  expect(great.targets[0].sheet.details?.combat?.hitPoints?.temporary).toBe(22);
  expect(
    expireBardMusic(great.targets[0].sheet, enc, 6, false)?.details?.combat?.hitPoints?.temporary,
  ).toBe(0);
  const occupied = {
    ...ally,
    details: {
      ...ally.details,
      combat: {
        ...ally.details?.combat,
        hitPoints: { ...ally.details?.combat?.hitPoints, temporary: 1 },
      },
    },
  };
  expect(
    performBard(
      b,
      { ...music, song: "inspire-greatness" },
      [{ characterId: "ally", sheet: occupied }],
      clock,
      () => 10,
      stats,
    ),
  ).toBeNull();
  const heroic = performBard(
    b,
    { ...music, song: "inspire-heroics" },
    members,
    clock,
    () => 10,
    stats,
  )!;
  const h = performBard(
    heroic.sheet,
    { ...music, song: "inspire-heroics", action: "maintain", round: 2, encounterVersion: 2 },
    heroic.targets,
    { ...clock, round: 2, version: 2 },
    () => 10,
    stats,
  );
  expect(h?.targets[0].sheet.details?.bardEffects?.[0].amount).toBe(4);
});
it("enforces spell replacement limits and lawful bard retains features but cannot level", () => {
  const b = hero(5),
    legal = { ...cmd, action: "alignment", alignment: "ln" };
  const ex = updateBard(b, legal);
  expect(ex?.details?.bard?.level).toBe(5);
  expect(updateBard({ ...ex, experience: 50000 }, cmd)).toBeNull();
  expect(
    updateBard(b, { ...cmd, action: "gear", armor: "heavy", armorFailure: 45, shieldFailure: 10 }),
  ).toMatchObject({ details: { spellcasting: [{ arcaneSpellFailurePercent: 55 }] } });
  expect(updateBard(b, { ...cmd, action: "gear" })).toBeNull();
  expect(updateBard(b, { ...cmd, action: "alignment" })).toBeNull();
  expect(updateBard(b, { ...cmd, action: "recover", gameDay: 1 })).toBeNull();
  const rest = updateBard(b, { ...cmd, action: "recover", gameDay: 1, restConfirmed: true });
  expect(
    updateBard(rest, { ...cmd, action: "recover", gameDay: 1, restConfirmed: true }),
  ).toBeNull();
  expect(updateBard(b, cmd, true)).toBeNull();
  const f = (id: string, level = 0) => ({
    schemaVersion: 1,
    kind: "spell",
    id,
    revision: 1,
    ruleset: pin,
    name: id,
    metadata: {
      visibility: "catalog",
      tags: [],
      source: {
        key: "fixture",
        locator: "fixture",
        license: "original",
        attributionKey: "fixture",
      },
    },
    data: {
      level,
      spellLists: [{ source: { kind: "class", id: "bard", revision: 1, ruleset: pin }, level }],
    },
  });
  const p = (spellId: string, level = 0) => ({ spellId, level, slotLevel: level, count: 1 });
  const learned = learnBardSpells(b, { sourceId: "bard", preparations: [p("a"), p("b", 1)] }, [
    f("a"),
    f("b", 1),
  ]);
  expect(
    learnBardSpells(learned, { sourceId: "bard", preparations: [p("c", 1)], replaceSpellId: "b" }, [
      f("c", 1),
    ]),
  ).toBeNull();
  const replaced = learnBardSpells(
    learned,
    { sourceId: "bard", preparations: [p("c")], replaceSpellId: "a" },
    [f("c")],
  );
  expect(replaced).toMatchObject({
    details: {
      bard: { lastSwapLevel: 5 },
      spellcasting: [{ spells: [{ spellId: "b" }, { spellId: "c" }] }],
    },
  });
  expect(
    learnBardSpells(replaced, { sourceId: "bard", preparations: [p("a")], replaceSpellId: "c" }, [
      f("a"),
    ]),
  ).toBeNull();
  expect(
    learnBardSpells(b, { sourceId: "bard", preparations: [{ ...p("a"), count: 2 }] }, [f("a")]),
  ).toBeNull();
  expect(learnBardSpells(b, { sourceId: "bard", preparations: [p("a")] }, [])).toBeNull();
});

it("keeps overlapping heroics from adding duplicate dodge and does not improve negative saves without countersong", () => {
  const ally = hero(1);
  expect(bardSituationalSave(ally, [], -20, 1)).toBe(-20);
  const e = {
    id: op,
    sourceCharacterId: "bard",
    song: "inspire-heroics" as const,
    expiresRound: 5,
    amount: 4,
  };
  const affected = {
    ...ally,
    details: { ...ally.details, bardEffects: [e, { ...e, id: enc, sourceCharacterId: "other" }] },
  };
  expect(bardEffectModifiers(affected, "armorClass.normal")).toHaveLength(1);
  expect(bardEffectModifiers(affected, "save.will")).toHaveLength(1);
  const singing = {
    ...ally,
    details: { ...ally.details, bardEffects: [{ ...e, song: "countersong" as const, check: 22 }] },
  };
  expect(bardSituationalSave(singing, ["sonic"], -20, 2)).toBe(20);
});

it("Deafening Song uses a music attempt, Fortitude save and ten-round expiry", () => {
  const hero20 = hero(20);
  const b = {
    ...hero20,
    experience: 225000,
    skillRankHalves: [{ skillId: "perform-sing", halves: 48 }],
    details: {
      ...hero20.details,
      advancement: {
        classLevels: [
          { classId: "bard", level: 20 },
          { classId: "fighter", level: 1 },
        ],
      },
      feats: [...(hero20.details?.feats ?? []), { featId: "deafening-song" }],
    },
  } as Classic;
  const targetSheet = hero(1),
    members = [{ characterId: "ally", sheet: targetSheet }],
    command = { ...music, song: "deafening-song" };
  const hit = performBard(b, command, members, clock, () => 1, stats);
  expect(hit).toMatchObject({
    sheet: { details: { bard: { musicUsed: 1, active: { expiresRound: 11 } } } },
    targets: [{ sheet: { details: { conditions: [{ conditionId: "deafened" }] } } }],
  });
  expect(expireBardMusic(hit?.targets[0].sheet, enc, 11, false)).toMatchObject({
    details: { conditions: [] },
  });
  expect(performBard(b, command, members, clock, () => 20, stats)?.results).toMatchObject([
    { save: { success: true } },
  ]);
  expect(performBard(hero20, command, members, clock, () => 1, stats)).toBeNull();
});
