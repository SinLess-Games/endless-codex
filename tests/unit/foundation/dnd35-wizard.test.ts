import { bookPages, appendBookEntries } from "@/shared/rules-engine/dnd35-spellbooks";
import {
  schoolSavantSlots,
  schoolSavantCatalog,
} from "@/shared/rules-engine/original/school-savant";
import { validateClassicCasting } from "@/shared/rules-engine/dnd35-casting";
import { it, expect } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  wizardProfile,
  wizardCatalog,
  wizardCantrips,
  verifiedWizard,
} from "@/shared/rules-engine/dnd35-wizard";
import {
  updateSorcerer,
  sorcererFamiliarProfile,
  familiarMasterBonus,
} from "@/shared/rules-engine/dnd35-sorcerer";
import { learnWizardSpells, prepareClassicSpells } from "@/shared/rules-engine/dnd35-preparation";
import { campaignSpellEngine } from "@/shared/rules-engine/spell-engine";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
  op = "10000000-0000-4000-8000-000000000001";
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 10, dex: 14, con: 12, int: 18, wis: 10, cha: 10 },
  details: {
    identity: { alignment: "ng", creatureTypeId: "humanoid", languages: ["common"] },
    combat: { armorClass: {} },
  },
};
const cmd = {
  operationId: op,
  expectedRevision: 1,
  expectedBranch: 0,
  characterId: "wizard",
  action: "advance",
};
const action = (
  s: unknown,
  c: unknown,
  wallet?: { cp: number; sp: number; gp: number; pp: number },
  definition?: unknown,
  roll?: (sides: number) => number,
) => updateSorcerer(s, c, undefined, roll, 2, wallet, "wizard", definition);
function hero(
  level: number,
  specialization?: string,
  prohibitedSchools?: string[],
  wizardVariant?: "school-savant",
) {
  let s = action(base, { ...cmd, specialization, prohibitedSchools, wizardVariant })?.sheet;
  if (!s) throw Error("wizard 1");
  for (let n = 2; n <= level; n++) {
    s = action({ ...s, experience: 500 * n * (n - 1) }, cmd)?.sheet;
    if (!s) throw Error("wizard " + n);
  }
  return s as Classic;
}
function def(id: string, level: number, school = "evocation", targeting = "touch") {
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
      school,
      traditions: ["arcane"],
      spellLists: [{ source: { kind: "class", id: "wizard", revision: 1, ruleset: pin }, level }],
      targeting: { mode: targeting },
      persistence: { mode: "instantaneous" },
      resolution: {
        attack: "melee-touch",
        effects: [
          {
            kind: "damage",
            damageType: "electricity",
            amount: { kind: "dice", dice: { count: 1, sides: 6 } },
          },
        ],
      },
    },
  };
}
const entry = (spellId: string, level = 1) => ({ spellId, level, slotLevel: level, count: 1 });
const prep = {
  characterId: "wizard",
  expectedRevision: 1,
  sourceId: "wizard",
  day: 1,
  restOrPrayerConfirmed: true,
};
const learn = (s: Classic, entries: ReturnType<typeof entry>[], defs: unknown[]) =>
  learnWizardSpells(s, { ...prep, learnOnly: true, preparations: entries }, defs) as Classic;
it("implements every wizard level with restricted proficiencies and free spellbook slots", () => {
  expect(wizardProfile(0)).toBeNull();
  expect(wizardProfile(21)).toBeNull();
  const one = hero(1);
  expect(one.details?.spellcasting?.[0]).toMatchObject({
    sourceId: "wizard",
    ability: "int",
    castingMode: "prepared",
    casterLevel: 1,
  });
  expect(one.details?.wizard?.freeSpells).toEqual([{ level: 1, remaining: 7, maximumRank: 1 }]);
  expect(one.details?.spellcasting?.[0].spells).toHaveLength(19);
  expect(wizardCantrips).toHaveLength(19);
  expect(one.details?.feats).toContainEqual({ featId: "scribe-scroll", sourceId: "wizard" });
  expect(one.details?.proficiencies?.weaponIds).toHaveLength(5);
  const twenty = hero(20);
  expect(wizardProfile(20)).toMatchObject({
    baseAttack: 10,
    fortitude: 6,
    reflex: 6,
    will: 12,
    bonusFeats: [5, 10, 15, 20],
  });
  expect(twenty.details?.wizard?.freeSpells?.reduce((n, x) => n + x.remaining, 0)).toBe(45);
  expect(twenty.details?.spellcasting?.[0].slots?.map((s) => s.base)).toEqual(Array(10).fill(4));
  expect(action(twenty, cmd)).toBeNull();
  expect(wizardCatalog).toHaveLength(8);
  expect(
    verifiedWizard({
      ...twenty,
      details: { ...twenty.details, wizard: { ...twenty.details!.wizard!, level: 19 } },
    }),
  ).toBeNull();
  expect(action(one, { ...cmd, specialization: "divination" })).toBeNull();
  expect(
    action(base, {
      ...cmd,
      specialization: "evocation",
      prohibitedSchools: ["divination", "illusion"],
    }),
  ).toBeNull();
  expect(
    action(base, {
      ...cmd,
      specialization: "divination",
      prohibitedSchools: ["illusion", "evocation"],
    }),
  ).toBeNull();
});
it("uses the standard first-level allotment, restricted school and specialist preparation", () => {
  const s = hero(1, "evocation", ["illusion", "necromancy"]),
    a = def("shock", 1),
    b = def("banned", 1, "illusion");
  expect(s.details?.spellcasting?.[0].spells?.some((x) => x.spellId === "ghost-sound")).toBe(false);
  expect(s.details?.spellcasting?.[0].slots?.[1].specialist).toBe(1);
  const learned = learn(s, [entry("shock")], [a]);
  expect(learned.details?.wizard?.freeSpells?.[0].remaining).toBe(6);
  expect(learn(learned, [entry("banned")], [b])).toBeNull();
  expect(learn(s, [entry("high", 2)], [def("high", 2)])).toBeNull();
  const defs = Array.from({ length: 7 }, (_, i) => def("more-" + i, 1)),
    entries = defs.map((d) => entry(d.id));
  expect(learn(learned, entries, defs)).toBeNull();
  const prepared = prepareClassicSpells(
    learned,
    { ...prep, preparations: [entry("shock"), { ...entry("shock"), specialistSlot: true }] },
    [a],
  ) as Classic;
  expect(
    prepared?.details?.spellcasting?.[0].spells?.filter((x) => x.spellId === "shock"),
  ).toHaveLength(2);
  const input = {
    caster: prepared,
    target: hero(1),
    definition: a,
    sourceId: "wizard",
    spellId: a.id,
    spellRevision: 1,
    level: 1,
    self: false,
  };
  const normal = campaignSpellEngine.cast(pin, input, (s) => (s === 20 ? 15 : 2));
  expect(normal?.casterSheet.details?.spellcasting?.[0].slots?.[1].used).toBe(1);
  const spec = campaignSpellEngine.cast(
    pin,
    { ...input, caster: normal?.casterSheet, specialistSlot: true },
    (s) => (s === 20 ? 15 : 2),
  );
  expect(spec?.casterSheet.details?.spellcasting?.[0].slots?.[1].specialistUsed).toBe(1);
  expect(
    campaignSpellEngine.cast(
      pin,
      { ...input, caster: spec?.casterSheet, specialistSlot: true },
      (s) => (s === 20 ? 15 : 2),
    ),
  ).toBeNull();
  expect(prepareClassicSpells(prepared, { ...prep, preparations: [] }, [])).toBeNull();
});
it("grants only eligible bonus feats and supports memorized spells without a book", () => {
  const s = learn(hero(5), [entry("shock")], [def("shock", 1)]);
  expect(
    action(s, { ...cmd, action: "claim-feat", bonusLevel: 5, featId: "power-attack" }),
  ).toBeNull();
  expect(
    action(s, { ...cmd, action: "claim-feat", bonusLevel: 5, featId: "craft-staff" }),
  ).toBeNull();
  expect(
    action(s, { ...cmd, action: "claim-feat", bonusLevel: 5, featId: "craft-construct" }),
  ).toBeNull();
  expect(
    action(s, { ...cmd, action: "claim-feat", bonusLevel: 10, featId: "still-spell" }),
  ).toBeNull();
  expect(
    action(s, {
      ...cmd,
      action: "claim-feat",
      bonusLevel: 5,
      featId: "spell-mastery",
      masteredSpells: ["missing"],
    }),
  ).toBeNull();
  const mastered = action(s, {
    ...cmd,
    action: "claim-feat",
    bonusLevel: 5,
    featId: "spell-mastery",
    masteredSpells: ["shock", "read-magic", "detect-magic", "acid-splash"],
  })?.sheet as Classic;
  expect(mastered?.details?.wizard?.spellMastery).toEqual([
    "shock",
    "read-magic",
    "detect-magic",
    "acid-splash",
  ]);
  expect(
    prepareClassicSpells(
      mastered,
      { ...prep, withoutSpellbook: true, preparations: [entry("shock")] },
      [def("shock", 1)],
    ),
  ).toBeTruthy();
  expect(
    prepareClassicSpells(s, { ...prep, withoutSpellbook: true, preparations: [entry("shock")] }, [
      def("shock", 1),
    ]),
  ).toBeNull();
  expect(
    action(mastered, { ...cmd, action: "claim-feat", bonusLevel: 5, featId: "still-spell" }),
  ).toBeNull();
  expect(
    action(s, { ...cmd, action: "claim-feat", bonusLevel: 5, featId: "still-spell" })?.sheet.details
      ?.feats,
  ).toContainEqual({ featId: "still-spell", sourceId: "wizard" });
  expect(
    action(s, { ...cmd, action: "claim-feat", bonusLevel: 5, featId: "craft-wand" })?.sheet.details
      ?.wizard?.bonusChoices,
  ).toHaveLength(1);
});
it("copies verified spells with Spellcraft, exact gold accounting and failure restrictions", () => {
  const s = {
    ...hero(5, "evocation", ["illusion", "necromancy"]),
    skillRankHalves: [{ skillId: "spellcraft", halves: 4 }],
  };
  const d = def("copy", 2),
    copy = {
      ...cmd,
      action: "copy-spell",
      confirmed: true,
      copySpellId: d.id,
      copySpellRevision: 1,
      gameDay: 1,
      studyHours: 24,
    };
  const wallet = { cp: 0, sp: 0, gp: 190, pp: 1 };
  const failed = action(s, copy, wallet, d, () => 1)?.sheet as Classic;
  expect(failed?.details?.wizard?.lastCopy).toMatchObject({ success: false, dc: 17, modifier: 8 });
  expect(action(failed, copy, wallet, d, () => 20)).toBeNull();
  const retry = { ...failed, skillRankHalves: [{ skillId: "spellcraft", halves: 6 }] };
  const copied = action(retry, copy, wallet, d, () => 20);
  expect(copied?.wallet).toEqual({ gp: 0, pp: 0, cp: 0, sp: 0 });
  expect(copied?.sheet.details?.spellcasting?.[0].spells).toContainEqual({
    spellId: "copy",
    level: 2,
    known: true,
  });
  expect(action(s, copy, { ...wallet, gp: 189 }, d, () => 20)).toBeNull();
  expect(action(s, copy, wallet, { ...d, revision: 2 }, () => 20)).toBeNull();
  expect(action(s, { ...copy, studyHours: 23 }, wallet, d, () => 20)).toBeNull();
  expect(action(s, copy, wallet, def("copy", 2, "illusion"), () => 20)).toBeNull();
});
it("shares the same advanced familiar engine with wizard and preserves one familiar", () => {
  const a = def("shock", 1),
    s = learn(hero(3), [entry("shock")], [a]);
  const familiar = {
    ...cmd,
    action: "familiar",
    confirmed: true,
    gameDay: 1,
    ceremonyHours: 24,
    familiarKind: "rat",
  };
  const got = action(s, familiar, { cp: 0, sp: 0, gp: 100, pp: 0 });
  expect(got?.sheet.details?.wizard?.familiar?.creatureId).toBe("rat");
  expect(got?.sheet.details?.sorcerer).toBeUndefined();
  const w = got!.sheet as Classic;
  expect(familiarMasterBonus(w, "save.fortitude")).toBe(2);
  expect(sorcererFamiliarProfile(w, "rat")?.deliverTouch).toBe(true);
  expect(action(w, familiar, { cp: 0, sp: 0, gp: 100, pp: 0 })).toBeNull();
  const prepared = prepareClassicSpells(w, { ...prep, preparations: [entry("shock")] }, [
    a,
  ]) as Classic;
  const input = {
    caster: prepared,
    target: prepared,
    definition: a,
    sourceId: "wizard",
    spellId: a.id,
    spellRevision: 1,
    level: 1,
    self: true,
    familiarTouch: { mode: "charge" as const, familiarId: op, contactConfirmed: true as const },
  };
  const charged = campaignSpellEngine.cast(pin, input, () => 1);
  expect(charged?.casterSheet.details?.wizard?.familiar?.heldTouch).toMatchObject({
    spellId: "shock",
  });
  const target = hero(3);
  const delivered = campaignSpellEngine.cast(
    pin,
    {
      ...input,
      caster: charged?.casterSheet,
      target,
      self: false,
      familiarTouch: { ...input.familiarTouch, mode: "deliver" },
    },
    (s) => (s === 20 ? 15 : 2),
  );
  expect(delivered?.damage).toBe(2);
  expect(delivered?.casterSheet.details?.spellcasting?.[0].slots?.[1].used).toBe(1);
  expect(delivered?.casterSheet.details?.wizard?.familiar?.heldTouch).toBeUndefined();
  expect(dnd35Rules.evaluate(w)?.statistics.some((x) => x.key === "familiar.health")).toBe(true);
});

it("implements original savant slot progression and first-level-only choice", () => {
  expect(schoolSavantCatalog[0].metadata.source.license).toBe("original");
  expect(schoolSavantSlots(1, 1, 1, undefined, undefined)).toEqual({ base: 1, specialist: 0 });
  expect(schoolSavantSlots(1, 1, 1, undefined, "evocation")).toEqual({ base: 1, specialist: 1 });
  expect(schoolSavantSlots(1, 1, 1, "school-savant", "evocation")).toEqual({
    base: 1,
    specialist: 2,
  });
  expect(schoolSavantSlots(8, 1, 4, "school-savant", "evocation")).toEqual({
    base: 3,
    specialist: 3,
  });
  expect(schoolSavantSlots(15, 1, 4, "school-savant", "evocation")).toEqual({
    base: 3,
    specialist: 4,
  });
  expect(schoolSavantSlots(20, 9, 4, "school-savant", "evocation")).toEqual({
    base: 3,
    specialist: 4,
  });
  expect(schoolSavantSlots(20, 0, 4, "school-savant", "evocation")).toEqual({
    base: 4,
    specialist: 1,
  });
  expect(action(base, { ...cmd, wizardVariant: "school-savant" })).toBeNull();
  expect(
    action(base, {
      ...cmd,
      wizardVariant: "school-savant",
      specialization: "evocation",
      prohibitedSchools: ["illusion"],
    }),
  ).toBeNull();
  expect(
    action(base, {
      ...cmd,
      wizardVariant: "school-savant",
      specialization: "evocation",
      prohibitedSchools: ["illusion", "divination"],
    }),
  ).toBeNull();
  const div = hero(1, "divination", ["illusion"], "school-savant");
  expect(div.details?.wizard?.variant).toBe("school-savant");
  expect(div.details?.wizard?.prohibitedSchools).toEqual(["illusion"]);
  expect(
    action({ ...hero(1), experience: 1000 }, { ...cmd, wizardVariant: "school-savant" }),
  ).toBeNull();
  const s = hero(20, "evocation", ["illusion", "necromancy"], "school-savant");
  expect(s.details?.wizard?.freeSpells.reduce((n, x) => n + x.remaining, 0)).toBe(26);
  expect(s.details?.spellcasting?.[0].slots?.[9]).toMatchObject({ base: 3, specialist: 4 });
  expect(s.details?.features?.some((f) => f.featureId === "ec-school-savant")).toBe(true);
  const source = s.details!.spellcasting![0];
  expect(validateClassicCasting(s, source, 9)).toBe(true);
  expect(
    validateClassicCasting(
      s,
      { ...source, slots: source.slots?.map((x) => (x.level === 9 ? { ...x, base: 4 } : x)) },
      9,
    ),
  ).toBe(false);
  expect(
    validateClassicCasting(
      s,
      { ...source, slots: source.slots?.map((x) => (x.level === 9 ? { ...x, specialist: 5 } : x)) },
      9,
    ),
  ).toBe(false);
});
it("allocates and spends multiple reviewed school slots without permitting other schools", () => {
  const a = def("shock", 1),
    b = def("shock-two", 1),
    other = def("other", 1, "abjuration"),
    s = learn(
      hero(8, "evocation", ["illusion", "necromancy"], "school-savant"),
      [entry(a.id), entry(b.id), entry(other.id)],
      [a, b, other],
    );
  const spec = (spellId: string, count: number) => ({
    ...entry(spellId),
    count,
    specialistSlot: true as const,
  });
  expect(
    prepareClassicSpells(s, { ...prep, preparations: [spec(other.id, 1)] }, [other]),
  ).toBeNull();
  expect(
    prepareClassicSpells(s, { ...prep, preparations: [spec(a.id, 3), spec(b.id, 1)] }, [a, b]),
  ).toBeNull();
  const p = prepareClassicSpells(
    s,
    { ...prep, preparations: [spec(a.id, 2), spec(b.id, 1), entry(a.id)] },
    [a, b],
  ) as Classic;
  expect(p?.details?.spellcasting?.[0].slots?.[1]).toMatchObject({
    specialist: 3,
    specialistUsed: 0,
  });
  const target = hero(8),
    input = {
      caster: p,
      target,
      definition: a,
      sourceId: "wizard",
      spellId: a.id,
      spellRevision: 1,
      level: 1,
      self: false,
      specialistSlot: true as const,
    };
  const roll = (n: number) => (n === 20 ? 15 : 3);
  const cast1 = campaignSpellEngine.cast(pin, input, roll);
  const cast2 = campaignSpellEngine.cast(pin, { ...input, caster: cast1?.casterSheet }, roll);
  expect(cast2?.casterSheet.details?.spellcasting?.[0].slots?.[1].specialistUsed).toBe(2);
  expect(campaignSpellEngine.cast(pin, { ...input, caster: cast2?.casterSheet }, roll)).toBeNull();
  const third = campaignSpellEngine.cast(
    pin,
    { ...input, caster: cast2?.casterSheet, definition: b, spellId: b.id },
    roll,
  );
  expect(third?.casterSheet.details?.spellcasting?.[0].slots?.[1].specialistUsed).toBe(3);
  expect(
    campaignSpellEngine.cast(
      pin,
      { ...input, caster: third?.casterSheet, definition: b, spellId: b.id },
      roll,
    ),
  ).toBeNull();
  const normal = campaignSpellEngine.cast(
    pin,
    { ...input, caster: third?.casterSheet, specialistSlot: undefined },
    roll,
  );
  expect(normal?.casterSheet.details?.spellcasting?.[0].slots?.[1].used).toBe(1);
});

it("tracks spellbook pages, supports backup books, and refuses absent inventory", () => {
  const bookId = "10000000-0000-4000-8000-000000000010",
    backupId = "10000000-0000-4000-8000-000000000011";
  const enrolled = updateSorcerer(
    base,
    cmd,
    undefined,
    undefined,
    undefined,
    undefined,
    "wizard",
    undefined,
    { startingBookId: bookId, ownedIds: [] },
  )!.sheet as Classic;
  expect(enrolled.details?.wizard?.books?.[0].entries).toHaveLength(19);
  const w = enrolled.details!.wizard!;
  expect(bookPages(w.books![0])).toBe(19);
  const a = def("shock", 1);
  const learned = learnWizardSpells(
    enrolled,
    { ...prep, learnOnly: true, bookId, preparations: [entry(a.id)] },
    [a],
    [bookId],
  ) as Classic;
  expect(bookPages(learned.details!.wizard!.books![0])).toBe(20);
  expect(
    learnWizardSpells(
      enrolled,
      { ...prep, learnOnly: true, bookId, preparations: [entry(a.id)] },
      [a],
      [],
    ),
  ).toBeNull();
  expect(
    prepareClassicSpells(learned, { ...prep, preparations: [entry(a.id)] }, [a], []),
  ).toBeNull();
  expect(
    prepareClassicSpells(learned, { ...prep, preparations: [entry(a.id)] }, [a], [bookId]),
  ).toBeTruthy();
  const full = {
    id: bookId,
    entries: Array.from({ length: 11 }, (_, i) => ({ spellId: "spell" + i, level: 9 })).concat([
      { spellId: "cantrip", level: 0 },
    ]),
  };
  expect(bookPages(full)).toBe(100);
  expect(appendBookEntries(full, [entry("over", 1)])).toBeNull();
  expect(appendBookEntries({ id: bookId, entries: [entry("x")] }, [entry("x")])).toBeNull();
  const backed = updateSorcerer(
    learned,
    { ...cmd, action: "buy-spellbook", confirmed: true },
    undefined,
    undefined,
    undefined,
    { cp: 0, sp: 0, gp: 65, pp: 0 },
    "wizard",
    undefined,
    { newBookId: backupId, ownedIds: [bookId] },
  );
  expect(backed?.wallet?.gp).toBe(50);
  const duplicate = {
    ...cmd,
    action: "duplicate-spell",
    confirmed: true,
    copySpellId: a.id,
    bookId: backupId,
    studyHours: 24,
  };
  const copied = updateSorcerer(
    backed?.sheet,
    duplicate,
    undefined,
    undefined,
    undefined,
    backed?.wallet,
    "wizard",
    undefined,
    { ownedIds: [bookId, backupId] },
  );
  expect(copied?.wallet?.gp).toBe(0);
  expect(copied?.sheet.details?.wizard?.books?.[1].entries).toEqual([{ spellId: a.id, level: 1 }]);
  expect(
    prepareClassicSpells(copied?.sheet, { ...prep, preparations: [entry(a.id)] }, [a], [backupId]),
  ).toBeTruthy();
  expect(
    updateSorcerer(
      backed?.sheet,
      duplicate,
      undefined,
      undefined,
      undefined,
      backed?.wallet,
      "wizard",
      undefined,
      { ownedIds: [backupId] },
    ),
  ).toBeNull();
  expect(
    updateSorcerer(
      backed?.sheet,
      duplicate,
      undefined,
      undefined,
      undefined,
      backed?.wallet,
      "wizard",
      undefined,
      { ownedIds: [bookId] },
    ),
  ).toBeNull();
});
