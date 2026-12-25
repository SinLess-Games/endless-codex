import { it, expect } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  sorcererProfile,
  sorcererCatalog,
  verifiedSorcerer,
  updateSorcerer,
  familiarProfile,
  familiarMasterBonus,
  learnSorcererSpells,
  expireFamiliarEffects,
} from "@/shared/rules-engine/dnd35-sorcerer";
import { campaignSpellEngine } from "@/shared/rules-engine/spell-engine";
import { learnWizardSpells, prepareClassicSpells } from "@/shared/rules-engine/dnd35-preparation";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const op = "10000000-0000-4000-8000-000000000001",
  enc = "10000000-0000-4000-8000-000000000002",
  pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const cmd = {
  operationId: op,
  expectedRevision: 1,
  expectedBranch: 0,
  characterId: "sorcerer",
  action: "advance",
};
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 10, dex: 14, con: 12, int: 12, wis: 10, cha: 20 },
  details: {
    identity: { alignment: "ng", creatureTypeId: "humanoid", languages: ["common"] },
    combat: { armorClass: {} },
  },
};
const wallet = { cp: 0, sp: 0, gp: 90, pp: 1 };
function hero(level: number) {
  let s = updateSorcerer(base, cmd)?.sheet;
  if (!s || s.system !== CampaignSystem.Dnd35) throw Error("level1");
  for (let n = 2; n <= level; n++) {
    const a = updateSorcerer({ ...s, experience: 500 * n * (n - 1) }, cmd)?.sheet;
    if (!a || a.system !== CampaignSystem.Dnd35) throw Error("level " + n);
    s = a;
  }
  return s as Classic;
}
function def(
  id: string,
  level: number,
  source = "sorcerer",
  targeting = "self",
  effect: unknown = { kind: "healing", amount: { kind: "dice", dice: { count: 1, sides: 8 } } },
) {
  return {
    schemaVersion: 1,
    kind: "spell",
    id,
    revision: 1,
    ruleset: pin,
    name: id,
    metadata: {
      visibility: "catalog",
      tags: [],
      source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
    },
    data: {
      level,
      traditions: ["arcane"],
      spellLists: [{ source: { kind: "class", id: source, revision: 1, ruleset: pin }, level }],
      targeting: { mode: targeting },
      persistence: { mode: "instantaneous" },
      resolution: { effects: [effect] },
    },
  };
}
const entry = (id: string, level = 0) => ({ spellId: id, level, slotLevel: level, count: 1 });
const learn = (
  s: Classic,
  entries: ReturnType<typeof entry>[],
  definitions: unknown[],
  replaceSpellId?: string,
) =>
  learnSorcererSpells(
    s,
    { sourceId: "sorcerer", preparations: entries, replaceSpellId },
    definitions,
  ) as Classic;
const call = {
  ...cmd,
  action: "familiar",
  confirmed: true,
  gameDay: 1,
  ceremonyHours: 24,
  familiarKind: "rat",
};
it("matches exact twenty-level known spell and slot tables", () => {
  expect(sorcererProfile(0)).toBeNull();
  expect(sorcererProfile(21)).toBeNull();
  expect(sorcererProfile(1)?.known).toEqual([4, 2]);
  expect(sorcererProfile(20)).toMatchObject({
    known: [9, 5, 5, 4, 4, 4, 3, 3, 3, 3],
    baseAttack: 10,
    fortitude: 6,
    reflex: 6,
    will: 12,
  });
  const s = hero(20);
  expect(s.details?.spellcasting?.[0]).toMatchObject({
    casterLevel: 20,
    ability: "cha",
    castingMode: "spontaneous",
    tradition: "arcane",
  });
  expect(s.details?.spellcasting?.[0].slots).toHaveLength(10);
  expect(s.details?.proficiencies?.armorIds).toEqual([]);
  expect(sorcererCatalog).toHaveLength(3);
  expect(updateSorcerer(s, cmd)).toBeNull();
  expect(
    verifiedSorcerer({
      ...s,
      details: { ...s.details, sorcerer: { ...s.details!.sorcerer!, level: 19 } },
    }),
  ).toBeNull();
});
it("limits spells known independently of charisma and allows only legal even-level replacement", () => {
  const s = hero(1),
    ids = ["a", "b", "c", "d", "e"],
    defs = ids.map((x) => def(x, 0));
  const a = learn(
    s,
    ids.slice(0, 4).map((x) => entry(x)),
    defs,
  );
  expect(a?.details?.spellcasting?.[0].spells).toHaveLength(4);
  expect(learn(a, [entry("e")], defs)).toBeNull();
  expect(learn(s, [entry("a")], [def("a", 0, "wizard")])).toBeNull();
  expect(learn(s, [entry("a", 2)], [def("a", 2)])).toBeNull();
  let b = learn(hero(3), [entry("a"), entry("first", 1)], [def("a", 0), def("first", 1)]);
  b = updateSorcerer({ ...b, experience: 6000 }, cmd)!.sheet as Classic;
  const swap = learn(b, [entry("e")], [def("e", 0)], "a");
  expect(swap?.details?.sorcerer?.lastSwapLevel).toBe(4);
  expect(learn(swap, [entry("b")], [def("b", 0)], "e")).toBeNull();
  expect(learn(b, [entry("second", 1)], [def("second", 1)], "first")).toBeNull();
  expect(
    learnWizardSpells(
      s,
      {
        characterId: "sorcerer",
        expectedRevision: 1,
        sourceId: "sorcerer",
        day: 1,
        restOrPrayerConfirmed: true,
        learnOnly: true,
        preparations: [entry("a")],
      },
      [def("a", 0)],
    )?.details?.spellcasting?.[0].spells,
  ).toHaveLength(1);
});
it("charges 100 gp exactly, applies familiar bonuses, loss and revival", () => {
  const s = hero(4);
  expect(updateSorcerer(s, call, undefined, undefined, undefined, { ...wallet, pp: 0 })).toBeNull();
  expect(
    updateSorcerer(s, { ...call, ceremonyHours: 23 }, undefined, undefined, undefined, wallet),
  ).toBeNull();
  const r = updateSorcerer(s, call, undefined, undefined, undefined, wallet);
  expect(r?.wallet).toEqual({ cp: 0, sp: 0, gp: 0, pp: 0 });
  const h = r!.sheet as Classic;
  expect(h.details?.sorcerer?.familiar).toMatchObject({ id: op, creatureId: "rat", currentHp: 8 });
  expect(familiarMasterBonus(h, "save.fortitude")).toBe(2);
  expect(familiarMasterBonus(h, "skill.listen")).toBe(2);
  expect(updateSorcerer(h, call, undefined, undefined, undefined, wallet)).toBeNull();
  const far = updateSorcerer(h, {
    ...cmd,
    action: "familiar-distance",
    confirmed: true,
    distanceFeet: 5281,
  })?.sheet as Classic;
  expect(familiarMasterBonus(far, "save.fortitude")).toBe(0);
  const death = updateSorcerer(
    h,
    { ...cmd, action: "lose-familiar", confirmed: true, gameDay: 2 },
    undefined,
    () => 1,
    4,
  )?.sheet as Classic;
  expect(death.details?.sorcerer).toMatchObject({
    replacementAfterDay: 368,
    lastFamiliarLoss: { success: false, experienceLost: 800 },
  });
  expect(death.experience).toBe(5200);
  expect(
    updateSorcerer(death, { ...call, gameDay: 100 }, undefined, undefined, undefined, wallet),
  ).toBeNull();
  const revived = updateSorcerer(death, { ...cmd, action: "raise-familiar", confirmed: true })
    ?.sheet as Classic;
  expect(revived.details?.sorcerer?.familiar?.id).toBe(op);
  expect(familiarProfile(20, "cat", 100, 10, { fortitude: 6, reflex: 6, will: 12 })).toMatchObject({
    naturalArmor: 10,
    int: 15,
    maximumHp: 50,
    spellResistance: 25,
    scry: true,
    deliverTouch: true,
  });
});
it("shares reviewed magic with familiar and resets spontaneous spells without preparation", () => {
  const s = learn(hero(5), [entry("share", 1)], [def("share", 1)]);
  const h = updateSorcerer(
    s,
    { ...call, familiarKind: "cat" },
    undefined,
    undefined,
    undefined,
    wallet,
  )!.sheet as Classic;
  const f = h.details!.sorcerer!.familiar!;
  const caster = {
    ...h,
    details: {
      ...h.details,
      sorcerer: { ...h.details!.sorcerer!, familiar: { ...f, currentHp: 1 } },
      combat: { ...h.details!.combat, hitPoints: { ...h.details!.combat!.hitPoints!, current: 1 } },
    },
  };
  const input = {
    caster,
    target: caster,
    definition: def("share", 1),
    sourceId: "sorcerer",
    spellId: "share",
    spellRevision: 1,
    level: 1,
    self: true,
    shareCompanion: { companionId: op, mode: "both" as const, distanceFeet: 5 },
    encounterId: enc,
    encounterRound: 1,
  };
  let rolls = 0;
  const r = campaignSpellEngine.cast(pin, input, () => {
    rolls++;
    return 4;
  });
  expect(r?.sharedCompanion).toMatchObject({ healing: 4, remainingHp: 5 });
  expect(rolls).toBe(1);
  expect(r?.casterSheet.details?.spellcasting?.[0].slots?.find((x) => x.level === 1)?.used).toBe(1);
  const rest = prepareClassicSpells(
    r?.casterSheet,
    {
      characterId: "sorcerer",
      expectedRevision: 1,
      sourceId: "sorcerer",
      day: 2,
      restOrPrayerConfirmed: true,
      preparations: [],
    },
    [],
  );
  expect(rest?.details?.spellcasting?.[0].spells).toEqual([
    { spellId: "share", level: 1, known: true },
  ]);
  expect(rest?.details?.spellcasting?.[0].slots?.find((x) => x.level === 1)?.used).toBe(0);
  const timed = def("share", 1, "sorcerer", "self", {
    kind: "modifier",
    modifier: { statistic: "armorClass.normal", type: "natural", amount: 2 },
  });
  const t = campaignSpellEngine.cast(
    pin,
    {
      ...input,
      definition: {
        ...timed,
        data: {
          ...timed.data,
          persistence: { mode: "timed", duration: { value: 3, unit: "round" } },
        },
      },
      shareCompanion: { ...input.shareCompanion, mode: "companion-only" },
    },
    () => 4,
  );
  expect(t?.casterSheet.details?.sorcerer?.familiar?.sharedEffects).toHaveLength(1);
  expect(
    expireFamiliarEffects(t?.casterSheet, enc, 4, false)?.details?.sorcerer?.familiar
      ?.sharedEffects,
  ).toEqual([]);
  expect(
    dnd35Rules.evaluate(h)?.statistics.find((x) => x.key === "familiar.intelligence")?.value,
  ).toBe(8);
});

it("familiar species benefits, distance, scry, armor, saves and denial paths", () => {
  const s = hero(14);
  const summon = (kind: string, language?: string) =>
    updateSorcerer(
      s,
      { ...call, familiarKind: kind, language },
      undefined,
      undefined,
      undefined,
      wallet,
    )?.sheet as Classic;
  for (const [kind, statistic, amount] of [
    ["bat", "skill.listen", 5],
    ["cat", "skill.move-silently", 3],
    ["lizard", "skill.climb", 3],
    ["rat", "save.fortitude", 2],
    ["raven", "skill.appraise", 3],
    ["snake-tiny-viper", "skill.bluff", 3],
    ["weasel", "save.reflex", 2],
  ] as const)
    expect(
      familiarMasterBonus(summon(kind, kind === "raven" ? "common" : undefined), statistic),
    ).toBe(amount);
  expect(familiarMasterBonus(summon("hawk"), "skill.spot", "bright")).toBe(5);
  expect(familiarMasterBonus(summon("owl"), "skill.spot", "shadow")).toBe(5);
  expect(familiarMasterBonus(s, "skill.spot")).toBe(0);
  expect(summon("raven")).toBeUndefined();
  expect(summon("raven", "missing")).toBeUndefined();
  expect(summon("cat", "common")).toBeUndefined();
  const toad = summon("toad");
  const hp = s.details!.combat!.hitPoints!.maximum!;
  expect(toad.details?.combat?.hitPoints?.maximum).toBe(hp + 3);
  const away = updateSorcerer(toad, {
    ...cmd,
    action: "familiar-distance",
    confirmed: true,
    distanceFeet: 6000,
  })!.sheet as Classic;
  expect(away.details?.combat?.hitPoints?.maximum).toBe(hp);
  const back = updateSorcerer(away, {
    ...cmd,
    action: "familiar-distance",
    confirmed: true,
    distanceFeet: 0,
  })!.sheet as Classic;
  expect(back.details?.combat?.hitPoints?.maximum).toBe(hp + 3);
  const gone = updateSorcerer(
    back,
    { ...cmd, action: "dismiss-familiar", confirmed: true, gameDay: 2 },
    undefined,
    () => 20,
    4,
  )?.sheet as Classic;
  expect(gone.details?.sorcerer?.lastFamiliarLoss).toMatchObject({
    success: true,
    experienceLost: 1400,
  });
  expect(gone.details?.sorcerer?.lostFamiliar).toBeUndefined();
  expect(gone.details?.combat?.hitPoints?.maximum).toBe(hp);
  const cat = summon("cat"),
    f = cat.details!.sorcerer!.familiar!;
  const scry = { ...cmd, action: "familiar-scry", confirmed: true, gameDay: 3 };
  const viewed = updateSorcerer(cat, scry)?.sheet as Classic;
  expect(viewed.details?.sorcerer?.familiar?.lastScryDay).toBe(3);
  expect(updateSorcerer(viewed, scry)).toBeNull();
  expect(updateSorcerer(s, scry)).toBeNull();
  const gear = updateSorcerer(cat, { ...cmd, action: "gear", armorFailure: 80, shieldFailure: 40 })
    ?.sheet as Classic;
  expect(gear.details?.spellcasting?.[0].arcaneSpellFailurePercent).toBe(100);
  expect(updateSorcerer(cat, { ...cmd, action: "gear", armorFailure: 10 })).toBeNull();
  const save = {
    ...cmd,
    action: "familiar-save",
    confirmed: true,
    amount: 8,
    saveKind: "reflex",
    saveDc: 20,
    saveForHalf: true,
    gameDay: 3,
  };
  expect(
    updateSorcerer(cat, save, undefined, () => 20, 4)?.sheet.details?.sorcerer?.familiar?.currentHp,
  ).toBe(f.currentHp);
  const injured = updateSorcerer(cat, save, undefined, () => 1, 4)?.sheet as Classic;
  expect(injured.details?.sorcerer?.familiar?.currentHp).toBe(f.currentHp - 4);
  expect(
    updateSorcerer(cat, { ...save, saveKind: "fortitude" }, undefined, () => 20, 4)?.sheet.details
      ?.sorcerer?.familiar?.currentHp,
  ).toBe(f.currentHp - 4);
  expect(
    updateSorcerer(cat, { ...save, saveKind: "will", saveForHalf: false }, undefined, () => 1, 4)
      ?.sheet.details?.sorcerer?.familiar?.currentHp,
  ).toBe(f.currentHp - 8);
  expect(updateSorcerer(cat, { ...save, saveDc: undefined }, undefined, () => 1, 4)).toBeNull();
  expect(() => updateSorcerer(cat, save, undefined, () => 21, 4)).toThrow("Invalid game die");
  const heal = { ...cmd, action: "familiar-heal", confirmed: true, amount: 4 };
  expect(updateSorcerer(injured, heal)?.sheet.details?.sorcerer?.familiar?.currentHp).toBe(
    f.currentHp,
  );
  expect(updateSorcerer(cat, heal)).toBeNull();
  const lethal = { ...cmd, action: "familiar-injury", confirmed: true, amount: 1000, gameDay: 3 };
  expect(
    updateSorcerer(cat, lethal, undefined, () => 1, 4)?.sheet.details?.sorcerer?.lostFamiliar
      ?.currentHp,
  ).toBe(0);
  expect(updateSorcerer(cat, lethal)).toBeNull();
  const clock = {
    status: "active",
    encounterId: enc,
    version: 1,
    round: 1,
    turn: 0,
    order: [{ characterId: "sorcerer" }],
  };
  expect(updateSorcerer(cat, cmd, clock)).toBeNull();
  expect(
    updateSorcerer(cat, { ...save, encounterId: enc, encounterVersion: 2 }, clock, () => 20, 4),
  ).toBeNull();
  expect(
    updateSorcerer(cat, { ...save, encounterId: enc, encounterVersion: 1 }, clock, () => 20, 4),
  ).toBeTruthy();
});
it("rejects unsupported and duplicate known spells and invalid familiar profiles", () => {
  const s = hero(4),
    d = def("a", 0),
    e = entry("a");
  expect(learnSorcererSpells({}, { sourceId: "sorcerer", preparations: [e] }, [d])).toBeNull();
  expect(learnSorcererSpells(s, { sourceId: "wizard", preparations: [e] }, [d])).toBeNull();
  expect(learnSorcererSpells(s, { sourceId: "sorcerer", preparations: [] }, [])).toBeNull();
  for (const entry of [
    { ...e, count: 2 },
    { ...e, slotLevel: 1 },
    { ...e, metamagicFeatIds: ["silent-spell"] },
    { ...e, domainId: "war" },
    { ...e, specialistSlot: true },
  ])
    expect(learnSorcererSpells(s, { sourceId: "sorcerer", preparations: [entry] }, [d])).toBeNull();
  expect(learn(s, [e], [d, d])).toBeNull();
  expect(learn(s, [e], [{ ...d, ruleset: { ...pin, rulesetVersion: 2 } }])).toBeNull();
  expect(learn(s, [e], [{ ...d, data: { ...d.data, traditions: ["divine"] } }])).toBeNull();
  expect(learn(s, [e], [{ ...d, metadata: { ...d.metadata, visibility: "private" } }])).toBeNull();
  const learned = learn(s, [e], [d]);
  expect(learn(learned, [e], [d])).toBeNull();
  expect(learn(learned, [entry("b")], [def("b", 0)], "a")).toBeNull();
  expect(familiarProfile(0, "rat", 10, 0, { fortitude: 0, reflex: 0, will: 0 })).toBeNull();
  expect(familiarProfile(1, "wolf", 10, 0, { fortitude: 0, reflex: 0, will: 0 })).toBeNull();
  expect(familiarProfile(1, "rat", 0, 0, { fortitude: 0, reflex: 0, will: 0 })).toBeNull();
  expect(updateSorcerer({}, cmd)).toBeNull();
  expect(updateSorcerer(hero(1), { ...cmd, action: "raise-familiar", confirmed: true })).toBeNull();
});
