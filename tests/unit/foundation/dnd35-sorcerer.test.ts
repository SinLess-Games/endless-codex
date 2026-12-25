import { resolveDruidCompanionAttack } from "@/shared/rules-engine/dnd35-summon-actions";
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
  familiarSkillModifier,
  familiarNaturalRoutine,
  sorcererFamiliarProfile,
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

it("holds a paid touch spell through misses and resolves it once from the familiar", () => {
  const spell = def("shock", 1, "sorcerer", "touch", {
    kind: "damage",
    damageType: "electricity",
    amount: { kind: "dice", dice: { count: 1, sides: 6 } },
  });
  const touch = {
    ...spell,
    data: { ...spell.data, resolution: { ...spell.data.resolution, attack: "melee-touch" } },
  };
  const s = learn(hero(3), [entry("shock", 1)], [touch]);
  const h = updateSorcerer(
    s,
    { ...call, familiarKind: "cat" },
    undefined,
    undefined,
    undefined,
    wallet,
  )!.sheet as Classic;
  const input = {
    caster: h,
    target: h,
    definition: touch,
    sourceId: "sorcerer",
    spellId: "shock",
    spellRevision: 1,
    level: 1,
    self: true,
    encounterId: enc,
    encounterRound: 1,
    encounterVersion: 1,
    familiarTouch: { mode: "charge" as const, familiarId: op, contactConfirmed: true as const },
  };
  const charge = campaignSpellEngine.cast(pin, input, () => {
    throw Error("charge should not roll damage or attack");
  });
  expect(charge?.familiarTouch).toMatchObject({ mode: "charge", holding: true });
  expect(charge?.damage).toBe(0);
  const charged = charge!.casterSheet as Classic;
  expect(charged.details?.sorcerer?.familiar?.heldTouch).toMatchObject({
    spellId: "shock",
    level: 1,
    casterLevel: 3,
  });
  const target = {
    ...h,
    details: {
      identity: { creatureTypeId: "humanoid" },
      combat: { armorClass: { touchOverride: 14 }, hitPoints: { current: 30, maximum: 30 } },
    },
  };
  const delivery = {
    ...input,
    caster: charged,
    target,
    self: false,
    familiarTouch: { ...input.familiarTouch, mode: "deliver" as const },
  };
  const miss = campaignSpellEngine.cast(pin, delivery, () => 1);
  expect(miss?.familiarTouch).toMatchObject({ holding: true, hit: false });
  expect(miss?.damage).toBe(0);
  expect(
    campaignSpellEngine.cast(pin, { ...delivery, caster: miss?.casterSheet }, () => 20),
  ).toBeNull();
  const hit = campaignSpellEngine.cast(
    pin,
    { ...delivery, encounterVersion: 2, caster: miss?.casterSheet },
    (s) => (s === 20 ? 10 : 4),
  );
  expect(hit?.familiarTouch).toMatchObject({ holding: false, hit: true });
  expect(hit?.damage).toBe(4);
  expect(hit?.remainingHp).toBe(26);
  expect(hit?.casterSheet.details?.spellcasting?.[0].slots?.find((x) => x.level === 1)?.used).toBe(
    1,
  );
  expect(
    campaignSpellEngine.cast(
      pin,
      { ...delivery, encounterVersion: 3, caster: hit?.casterSheet },
      () => 20,
    ),
  ).toBeNull();
  expect(campaignSpellEngine.cast(pin, { ...delivery, spellRevision: 2 }, () => 20)).toBeNull();
  const away = updateSorcerer(h, {
    ...cmd,
    action: "familiar-distance",
    confirmed: true,
    distanceFeet: 5,
  })!.sheet;
  expect(
    campaignSpellEngine.cast(pin, { ...input, caster: away, target: away }, () => 1),
  ).toBeNull();
  const direct = campaignSpellEngine.cast(pin, { ...delivery, familiarTouch: undefined }, (s) =>
    s === 20 ? 20 : 4,
  );
  expect(direct?.casterSheet.details?.sorcerer?.familiar?.heldTouch).toBeUndefined();
});
it("gates familiar communication and resistance by level, species and distance", () => {
  const s = hero(13);
  const h = updateSorcerer(
    s,
    { ...call, familiarKind: "cat" },
    undefined,
    undefined,
    undefined,
    wallet,
  )!.sheet as Classic;
  const communicate = {
    ...cmd,
    action: "familiar-communicate",
    confirmed: true,
    gameDay: 2,
    communicationMode: "empathic",
    message: "fear",
  };
  expect(
    updateSorcerer(h, communicate)?.sheet.details?.sorcerer?.familiar?.lastCommunication,
  ).toMatchObject({ mode: "empathic", message: "fear" });
  expect(updateSorcerer(h, { ...communicate, message: "detailed description" })).toBeNull();
  expect(
    updateSorcerer(h, { ...communicate, communicationMode: "master-speech", message: "hello" }),
  ).toBeTruthy();
  expect(
    updateSorcerer(h, {
      ...communicate,
      communicationMode: "kind-speech",
      animalKind: "feline",
      message: "hello",
    }),
  ).toBeTruthy();
  expect(
    updateSorcerer(h, { ...communicate, communicationMode: "kind-speech", animalKind: "bird" }),
  ).toBeNull();
  expect(updateSorcerer(h, { ...communicate, communicationMode: "raven-speech" })).toBeNull();
  const far = updateSorcerer(h, {
    ...cmd,
    action: "familiar-distance",
    confirmed: true,
    distanceFeet: 5281,
  })!.sheet;
  expect(updateSorcerer(far, communicate)).toBeNull();
  const resist = { ...cmd, action: "familiar-resistance", confirmed: true, casterLevel: 4 };
  expect(
    updateSorcerer(h, resist, undefined, () => 13)?.sheet.details?.sorcerer?.familiar
      ?.lastResistance,
  ).toMatchObject({ resistance: 18, resisted: true });
  expect(
    updateSorcerer(h, resist, undefined, () => 14)?.sheet.details?.sorcerer?.familiar
      ?.lastResistance?.resisted,
  ).toBe(false);
  expect(updateSorcerer(h, resist)).toBeNull();
  expect(() => updateSorcerer(h, resist, undefined, () => 21)).toThrow("Invalid game die");
  const low = updateSorcerer(hero(1), call, undefined, undefined, undefined, wallet)!.sheet;
  expect(updateSorcerer(low, resist, undefined, () => 1)).toBeNull();
  expect(updateSorcerer(low, { ...communicate, communicationMode: "master-speech" })).toBeNull();
  expect(
    updateSorcerer(low, { ...communicate, communicationMode: "kind-speech", animalKind: "rodent" }),
  ).toBeNull();
  const located = updateSorcerer(h, {
    ...cmd,
    action: "familiar-location",
    confirmed: true,
    locationId: "tower",
  })!.sheet;
  expect(
    updateSorcerer(located, {
      ...cmd,
      action: "familiar-scry",
      confirmed: true,
      gameDay: 3,
      locationId: "tower",
    })?.sheet.details?.sorcerer?.familiar?.lastScryLocation,
  ).toBe("tower");
});

it("uses the larger skill rank plus familiar's own ability and reviewed species attacks", () => {
  const h = updateSorcerer(
    hero(7),
    { ...call, familiarKind: "cat" },
    undefined,
    undefined,
    undefined,
    wallet,
  )!.sheet as Classic;
  expect(familiarSkillModifier(h, "hide")).toBe(14);
  expect(familiarSkillModifier(h, "hide", "undergrowth")).toBe(18);
  expect(
    familiarSkillModifier({ ...h, skillRankHalves: [{ skillId: "hide", halves: 10 }] }, "hide"),
  ).toBe(19);
  expect(familiarSkillModifier(h, "climb")).toBe(6);
  expect(familiarSkillModifier(h, "disable-device")).toBeNull();
  expect(familiarSkillModifier(h, "knowledge-arcana")).toBeNull();
  expect(familiarNaturalRoutine(h)).toHaveLength(3);
  const cmdSkill = {
    ...cmd,
    action: "familiar-skill",
    confirmed: true,
    skillId: "hide",
    skillDc: 20,
  };
  expect(
    updateSorcerer(h, cmdSkill, undefined, () => 6)?.sheet.details?.sorcerer?.familiar?.lastSkill,
  ).toMatchObject({ roll: 6, modifier: 14, success: true });
  expect(
    updateSorcerer(h, cmdSkill, undefined, () => 5)?.sheet.details?.sorcerer?.familiar?.lastSkill
      ?.success,
  ).toBe(false);
  expect(
    updateSorcerer(h, { ...cmdSkill, skillId: "disable-device" }, undefined, () => 20),
  ).toBeNull();
  expect(() => updateSorcerer(h, cmdSkill, undefined, () => 21)).toThrow("Invalid game die");
  const bat = updateSorcerer(
    hero(7),
    { ...call, familiarKind: "bat" },
    undefined,
    undefined,
    undefined,
    wallet,
  )!.sheet as Classic;
  expect(familiarSkillModifier(bat, "spot", "no-blindsense")).toBe(4);
  expect(familiarNaturalRoutine(bat)).toBeNull();
  const owl = updateSorcerer(
    hero(7),
    { ...call, familiarKind: "owl" },
    undefined,
    undefined,
    undefined,
    wallet,
  )!.sheet as Classic;
  expect(familiarSkillModifier(owl, "spot", "shadow")).toBe(14);
  const snake = updateSorcerer(
    hero(7),
    { ...call, familiarKind: "snake-tiny-viper" },
    undefined,
    undefined,
    undefined,
    wallet,
  )!.sheet as Classic;
  expect(familiarNaturalRoutine(snake)?.[0].label).toBe("Bite");
  const clock = {
    status: "active",
    encounterId: enc,
    version: 2,
    round: 1,
    turn: 0,
    order: [{ characterId: "sorcerer" }],
  };
  const first = updateSorcerer(
    h,
    { ...cmdSkill, encounterId: enc, encounterVersion: 2 },
    clock,
    () => 10,
  )?.sheet;
  expect(first?.details?.sorcerer?.familiar?.lastActedVersion).toBe(2);
  expect(
    updateSorcerer(first, { ...cmdSkill, encounterId: enc, encounterVersion: 2 }, clock, () => 10),
  ).toBeNull();
});

it("checks familiar movement budget and contact on the grid", () => {
  const h = updateSorcerer(
    hero(7),
    { ...call, familiarKind: "hawk" },
    undefined,
    undefined,
    undefined,
    wallet,
  )!.sheet as Classic;
  const positioned = updateSorcerer(h, {
    ...cmd,
    action: "familiar-position",
    confirmed: true,
    position: { x: 0, y: 0 },
    masterPosition: { x: 0, y: 0 },
  })!.sheet as Classic;
  const clock = {
    status: "active",
    encounterId: enc,
    version: 2,
    round: 1,
    turn: 0,
    order: [{ characterId: "sorcerer" }],
  };
  const move = {
    ...cmd,
    action: "familiar-move",
    confirmed: true,
    encounterId: enc,
    encounterVersion: 2,
    movementMode: "fly",
    path: Array.from({ length: 12 }, (_, i) => ({ x: i + 1, y: 0 })),
  };
  const moved = updateSorcerer(positioned, move, clock)?.sheet as Classic;
  expect(moved?.details?.sorcerer?.familiar).toMatchObject({
    position: { x: 12, y: 0 },
    distanceFeet: 60,
    lastMove: { feet: 60, version: 2 },
  });
  expect(updateSorcerer(moved, move, clock)).toBeNull();
  expect(updateSorcerer(positioned, { ...move, difficultTerrain: true }, clock)).toBeNull();
  expect(updateSorcerer(positioned, { ...move, movementMode: "walk" }, clock)).toBeNull();
  expect(updateSorcerer(positioned, { ...move, movementMode: "swim" }, clock)).toBeNull();
  expect(updateSorcerer(positioned, { ...move, path: [{ x: 4, y: 0 }] }, clock)).toBeNull();
  const target = {
    ...hero(1),
    details: {
      identity: { creatureTypeId: "humanoid" },
      combat: { armorClass: {}, hitPoints: { current: 25, maximum: 25 } },
    },
  };
  const attack = {
    ...cmd,
    casterId: "sorcerer",
    casterRevision: 1,
    targetId: "target",
    targetRevision: 1,
    summonId: op,
    encounterId: enc,
    encounterVersion: 2,
  };
  const { characterId, expectedRevision, action, ...legal } = attack;
  void characterId;
  void expectedRevision;
  void action;
  expect(
    resolveDruidCompanionAttack(
      moved,
      target,
      { ...legal, familiarTargetPosition: { x: 11, y: 0 } },
      () => 2,
    ),
  ).toBeNull();
  expect(
    resolveDruidCompanionAttack(
      moved,
      target,
      { ...legal, fullNaturalAttack: true, familiarTargetPosition: { x: 12, y: 0 } },
      () => 2,
    ),
  ).toBeNull();
  expect(
    resolveDruidCompanionAttack(
      moved,
      target,
      { ...legal, familiarTargetPosition: { x: 12, y: 0 } },
      (s) => (s === 20 ? 15 : 2),
    ),
  ).toMatchObject({ hit: true });
});
it("tracks the fantasy viper affliction and weasel attachment until detachment", () => {
  const create = (kind: string) =>
    updateSorcerer(
      hero(7),
      { ...call, familiarKind: kind },
      undefined,
      undefined,
      undefined,
      wallet,
    )!.sheet as Classic;
  const target = {
    ...hero(1),
    details: {
      identity: { creatureTypeId: "humanoid" },
      combat: {
        armorClass: {},
        hitPoints: { current: 25, maximum: 25 },
        savingThrows: { fortitude: { base: 0 } },
      },
    },
  };
  const q = {
    operationId: "10000000-0000-4000-8000-000000000003",
    expectedBranch: 0,
    casterId: "sorcerer",
    casterRevision: 1,
    targetId: "target",
    targetRevision: 1,
    summonId: op,
    encounterId: enc,
    encounterVersion: 2,
  };
  const venom = resolveDruidCompanionAttack(
    create("snake-tiny-viper"),
    target,
    q,
    (s) => (s === 20 ? 10 : 1),
    4,
  );
  expect(venom?.targetSheet.details?.combat?.afflictions?.[0]).toMatchObject({
    id: q.operationId,
    nextTick: 14,
    encounterId: enc,
  });
  expect(
    resolveDruidCompanionAttack(create("snake-tiny-viper"), target, q, () => 1)?.targetSheet.details
      ?.combat?.afflictions,
  ).toBeUndefined();
  const first = resolveDruidCompanionAttack(create("weasel"), target, q, (s) =>
    s === 20 ? 15 : 1,
  );
  expect(first?.casterSheet.details?.sorcerer?.familiar?.attached).toEqual({
    targetId: "target",
    encounterId: enc,
  });
  const actor = first!.casterSheet as Classic;
  expect(sorcererFamiliarProfile(actor, "weasel")?.armorClass).toBe(16);
  expect(resolveDruidCompanionAttack(actor, target, q, () => 1)).toBeNull();
  expect(
    resolveDruidCompanionAttack(
      actor,
      target,
      { ...q, encounterVersion: 3, targetId: "other" },
      () => 1,
    ),
  ).toBeNull();
  const tick = resolveDruidCompanionAttack(
    actor,
    first!.targetSheet,
    { ...q, encounterVersion: 3 },
    () => 1,
  );
  expect(tick).toMatchObject({ hit: true, damage: 1, attached: true });
  const clock = {
    status: "active",
    encounterId: enc,
    version: 3,
    round: 2,
    turn: 0,
    order: [{ characterId: "sorcerer" }],
  };
  const detach = {
    ...cmd,
    action: "familiar-detach",
    confirmed: true,
    encounterId: enc,
    encounterVersion: 3,
  };
  expect(updateSorcerer(actor, detach, clock)).toBeNull();
  expect(
    updateSorcerer(actor, { ...detach, pinnedConfirmed: true }, clock)?.sheet.details?.sorcerer
      ?.familiar?.attached,
  ).toBeUndefined();
  expect(
    expireFamiliarEffects(actor, enc, 2, true)?.details?.sorcerer?.familiar?.attached,
  ).toBeUndefined();
});
