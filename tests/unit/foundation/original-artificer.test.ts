import {
  artificerWorkshop,
  advanceArtificer,
} from "@/shared/rules-engine/original/artificer-runtime";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import { expect, it } from "vitest";
import { createD20Catalog, entityReference } from "@/shared/d20/entities";
import {
  artificerDraftProfile,
  artificerDraftCatalog,
  artificerDraftEntity,
  artificerDraftSpellRank,
  artificerDraftReserve,
  artificerDraftSalvage,
} from "@/shared/rules-engine/original/artificer-design";
it("has original versioned class and feature records with exact resolvable grants", () => {
  const catalog = createD20Catalog(artificerDraftCatalog);
  expect(artificerDraftEntity).toMatchObject({
    kind: "class",
    id: "ec-artificer",
    metadata: { source: { license: "original" } },
    data: { maximumClassLevel: 20, adjudication: "reference", keyAbilities: ["int"] },
  });
  if (artificerDraftEntity.kind !== "class") throw Error("class fixture");
  for (const row of artificerDraftEntity.data.progression ?? []) {
    for (const grant of row.grants) expect(catalog.resolve(grant)).not.toBeNull();
    for (const choice of row.choices ?? [])
      for (const option of choice.options ?? []) expect(catalog.resolve(option)).not.toBeNull();
  }
  expect(catalog.resolve(entityReference(artificerDraftEntity))).toEqual(artificerDraftEntity);
});
it("calculates bounded original slots, progression and reserve for every level", () => {
  expect(artificerDraftProfile(1)).toMatchObject({
    hitDie: 8,
    baseAttack: 0,
    maxRank: 1,
    reserveAward: 50,
    reserveMaximum: 250,
  });
  expect(artificerDraftProfile(16)?.maxRank).toBe(7);
  expect(artificerDraftProfile(20)?.maxRank).toBe(9);
  for (let l = 1; l <= 20; l++) {
    const p = artificerDraftProfile(l);
    expect(p?.spellSlots.every((s) => s.slots >= 1 && s.slots <= 4)).toBe(true);
    expect(p?.reserveAward).toBe(l * 50);
  }
  expect(artificerDraftProfile(20)).toMatchObject({ maxRank: 9, reserveMaximum: 5000 });
  expect(artificerDraftProfile(0)).toBeNull();
  expect(artificerDraftProfile(21)).toBeNull();
});
it("allows arcane and divine spell ranks with no lower-rank arbitrage", () => {
  expect(
    artificerDraftSpellRank([
      { tradition: "arcane", rank: 2 },
      { tradition: "divine", rank: 4 },
    ]),
  ).toBe(4);
  expect(artificerDraftSpellRank([{ tradition: "divine", rank: 0 }])).toBe(0);
  expect(artificerDraftSpellRank([])).toBeNull();
  expect(artificerDraftSpellRank([{ tradition: "arcane", rank: 10 }])).toBeNull();
});
it("uses a capped non-resetting reserve and proportional salvage without creating XP", () => {
  expect(artificerDraftReserve(4, 950, 200)).toBe(1000);
  expect(artificerDraftReserve(4, 50, -51)).toBeNull();
  expect(artificerDraftSalvage(4, 100, 100, 5, 10)).toEqual({ recovered: 37, reserve: 137 });
  expect(artificerDraftSalvage(4, 100, 100, 1, 1)).toEqual({ recovered: 75, reserve: 175 });
  expect(artificerDraftSalvage(4, 100, 2, 1, 1)).toEqual({ recovered: 1, reserve: 101 });
  expect(artificerDraftSalvage(4, 990, 100, 1, 1)).toEqual({ recovered: 10, reserve: 1000 });
  expect(artificerDraftSalvage(4, 1000, 100, 1, 1)).toBeNull();
  expect(artificerDraftSalvage(4, 0, 100, 0, 10)).toBeNull();
  expect(artificerDraftSalvage(4, 0, 100, 11, 10)).toBeNull();
});

it("records appraisal, day expiry and rune investment against owned equipped game items", () => {
  const base = {
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
  };
  const cmd = {
    operationId: "00000000-0000-4000-8000-000000000001",
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    discipline: "arcane",
    specialty: "runesmith",
  };
  const one = advanceArtificer(base, cmd);
  if (!one || one.system !== CampaignSystem.Dnd35) throw Error("fixture");
  const a = {
    ...one,
    experience: 6000,
    skillRankHalves: [{ skillId: "spellcraft", halves: 8 }],
    details: {
      ...one.details,
      equipment: { equipped: [{ slot: "body", inventoryEntryId: "armor" }] },
    },
  };
  const two = advanceArtificer(a, cmd),
    three = advanceArtificer(two, cmd),
    four = advanceArtificer(three, cmd);
  if (!four || four.system !== CampaignSystem.Dnd35) throw Error("fixture");
  const source = four.details?.spellcasting?.[0];
  const ready = {
    ...four,
    details: {
      ...four.details,
      spellcasting: [
        {
          ...source,
          slots: [{ level: 1, base: 2, used: 0 }],
          spells: [{ spellId: "fixture", known: true, level: 1, prepared: 2, expended: 0 }],
        },
      ],
    },
  };
  const owned = [{ id: "armor", itemId: "fixture" }];
  const workshop = {
    operationId: cmd.operationId,
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    gameDay: 1,
    workshopConfirmed: true,
  };
  const appraised = artificerWorkshop(
    ready,
    { ...workshop, action: "appraise", inventoryEntryId: "armor" },
    owned,
    1,
    () => 20,
  );
  expect(appraised).toMatchObject({ result: { success: true } });
  const socket = {
    ...workshop,
    action: "socket",
    inventoryEntryId: "armor",
    statistic: "armorClass.normal",
    slotRank: 1,
  };
  expect(artificerWorkshop(appraised?.sheet, socket, [], 1, () => 10)).toBeNull();
  const socketed = artificerWorkshop(appraised?.sheet, socket, owned, 1, () => 10);
  expect(socketed).toMatchObject({
    sheet: {
      details: {
        artificer: { sockets: [{ expiresDay: 3 }] },
        spellcasting: [{ slots: [{ used: 1 }] }],
      },
    },
  });
  expect(artificerWorkshop(socketed?.sheet, socket, owned, 1, () => 10)).toBeNull();
  expect(
    artificerWorkshop(
      socketed?.sheet,
      { ...workshop, action: "advance-day", gameDay: 3 },
      owned,
      1,
      () => 10,
    ),
  ).toMatchObject({ sheet: { details: { artificer: { sockets: [] } } } });
});

it("construct and restoration operations spend verified resources, enforce daily limits and preserve ownership", () => {
  const raw = {
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
  };
  const command = {
    operationId: "00000000-0000-4000-8000-000000000009",
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    discipline: "arcane",
    specialty: "construct-engineer",
  };
  let sheet = advanceArtificer(raw, command);
  if (!sheet || sheet.system !== CampaignSystem.Dnd35) throw Error("fixture");
  sheet = { ...sheet, experience: 190000 };
  for (let n = 2; n <= 20; n++) {
    sheet = advanceArtificer(sheet, command);
    if (!sheet || sheet.system !== CampaignSystem.Dnd35) throw Error("advance");
  }
  const owned = [
    { id: "reagents", itemId: "ec-artificer-reagent", quantity: 100 },
    { id: "relic", itemId: "fixture", quantity: 1 },
  ];
  const work = { ...command, gameDay: 1, workshopConfirmed: true };
  const run = (s: unknown, action: string, extra: object = {}) =>
    artificerWorkshop(
      s,
      {
        operationId: work.operationId,
        expectedBranch: 0,
        characterId: "hero",
        expectedRevision: 1,
        gameDay: 1,
        workshopConfirmed: true,
        action,
        ...extra,
      },
      owned,
      1,
      () => 4,
    );
  expect(run(sheet, "construct-create")).toMatchObject({
    materialSpend: 40,
    sheet: {
      details: { artificer: { construct: { currentHp: 30, maximumHp: 30, active: true } } },
    },
  });
  const c = run(sheet, "construct-create");
  expect(run(c?.sheet, "construct-create")).toBeNull();
  const m = run(c?.sheet, "construct-module", { module: "scout" });
  expect(m).toMatchObject({ materialSpend: 8 });
  const util = run(m?.sheet, "construct-utility", { module: "scout" });
  expect(util).toMatchObject({ result: { bonus: 2 } });
  expect(run(util?.sheet, "construct-utility", { module: "scout" })).toBeNull();
  const damaged = run(util?.sheet, "track-damage", { damage: 15 });
  const repair = run(damaged?.sheet, "construct-repair");
  expect(repair).toMatchObject({
    materialSpend: 9,
    result: { restored: 10 },
    sheet: { details: { artificer: { construct: { currentHp: 25 } } } },
  });
  expect(run(repair?.sheet, "construct-repair")).toBeNull();
  const object = run(repair?.sheet, "track-damage", {
    inventoryEntryId: "relic",
    itemMaximumHp: 20,
    damage: 9,
  });
  expect(run(object?.sheet, "relic-restoration", { inventoryEntryId: "relic" })).toBeNull();
  expect(
    run(object?.sheet, "relic-restoration", { inventoryEntryId: "relic", gameDay: 2 }),
  ).toBeNull();
  const day = run(object?.sheet, "advance-day", { gameDay: 2 });
  expect(
    run(day?.sheet, "relic-restoration", { inventoryEntryId: "relic", gameDay: 2 }),
  ).toMatchObject({ materialSpend: 10, result: { restored: 9 } });
  expect(run(sheet, "portable-workshop")).toMatchObject({
    materialSpend: 10,
    sheet: { details: { artificer: { portableWorkshop: true } } },
  });
});
it("parallel projects share one eight-hour daily budget and a failed project uses one calibration", () => {
  const raw = {
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
  };
  const cmd = {
    operationId: "00000000-0000-4000-8000-000000000003",
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    discipline: "arcane",
    specialty: "runesmith",
  };
  let sheet = advanceArtificer(raw, cmd);
  if (!sheet || sheet.system !== CampaignSystem.Dnd35) throw Error("fixture");
  sheet = { ...sheet, experience: 190000 };
  for (let n = 2; n <= 18; n++) {
    sheet = advanceArtificer(sheet, cmd);
    if (!sheet || sheet.system !== CampaignSystem.Dnd35) throw Error("advance");
  }
  const casting = sheet.details?.spellcasting?.[0];
  const prepared = {
    ...sheet,
    details: {
      ...sheet.details,
      spellcasting: [
        {
          ...casting,
          slots: [{ level: 1, base: 2, used: 0 }],
          spells: [{ spellId: "fixture", known: true, level: 1, prepared: 2, expended: 0 }],
        },
      ],
    },
  };
  const request = {
    operationId: cmd.operationId,
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    gameDay: 1,
    workshopConfirmed: true,
  };
  const id1 = "00000000-0000-4000-8000-000000000004",
    id2 = "00000000-0000-4000-8000-000000000005";
  const start = (s: unknown, id: string) =>
    artificerWorkshop(
      s,
      { ...request, action: "project-start", projectId: id, family: "wand", requiredHours: 8 },
      [],
      undefined,
      () => 10,
    );
  const a = start(prepared, id1),
    b = start(a?.sheet, id2);
  const work = artificerWorkshop(
    b?.sheet,
    { ...request, action: "project-work", projectId: id1, hours: 8 },
    [],
    undefined,
    () => 1,
  );
  expect(work).toMatchObject({
    sheet: { details: { artificer: { projects: [{ status: "failed" }, { status: "active" }] } } },
  });
  expect(
    artificerWorkshop(
      work?.sheet,
      { ...request, action: "project-work", projectId: id2, hours: 1 },
      [],
      undefined,
      () => 20,
    ),
  ).toBeNull();
  const reroll = artificerWorkshop(
    work?.sheet,
    { ...request, action: "calibrate", projectId: id1, slotRank: 1 },
    [],
    undefined,
    () => 20,
  );
  expect(reroll).toMatchObject({
    result: { success: true },
    sheet: {
      details: {
        artificer: { projects: [{ status: "completed", calibrated: true }, { status: "active" }] },
      },
    },
  });
  expect(
    artificerWorkshop(
      reroll?.sheet,
      { ...request, action: "calibrate", projectId: id1, slotRank: 1 },
      [],
      undefined,
      () => 20,
    ),
  ).toBeNull();
});

it("refuses unsupported or stale specialty operations and verifies conversion limits", () => {
  const raw = {
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
  };
  const cmd = {
    operationId: "00000000-0000-4000-8000-000000000008",
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    discipline: "alchemy",
    specialty: "alchemist",
  };
  let s = advanceArtificer(raw, cmd);
  if (!s || s.system !== CampaignSystem.Dnd35) throw Error("fixture");
  const first = s;
  s = { ...s, experience: 190000 };
  for (let i = 2; i <= 20; i++) {
    s = advanceArtificer(s, cmd);
    if (!s || s.system !== CampaignSystem.Dnd35) throw Error("advance");
  }
  expect(advanceArtificer(s, cmd)).toBeNull();
  expect(advanceArtificer(s, { ...cmd, specialty: "runesmith" })).toBeNull();
  expect(advanceArtificer({ ...raw, experience: 100 }, cmd)).toBeNull();
  const owned = [
    { id: "r", itemId: "ec-artificer-reagent", quantity: 100 },
    { id: "a", itemId: "armor" },
    { id: "b", itemId: "armor2" },
  ];
  const request = {
    operationId: cmd.operationId,
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    gameDay: 1,
    workshopConfirmed: true,
  };
  const run = (sheet: unknown, action: string, extra: object = {}, inventory = owned) =>
    artificerWorkshop(sheet, { ...request, action, ...extra }, inventory, 1, () => 20);
  for (const action of [
    "portable-workshop",
    "construct-create",
    "construct-module",
    "construct-repair",
    "construct-utility",
    "field-restoration",
    "relic-restoration",
    "move-socket",
    "masterwork",
    "alchemy-convert",
    "calibrate",
    "project-work",
    "project-start",
  ])
    expect(run(first, action)).toBeNull();
  for (const action of ["construct-create", "portable-workshop"])
    expect(run(s, action, {}, [])).toBeNull();
  expect(run(s, "construct-module", { module: "porter" })).toBeNull();
  expect(run(s, "track-damage", {})).toBeNull();
  expect(
    run(s, "track-damage", { damage: 4, inventoryEntryId: "missing", itemMaximumHp: 10 }),
  ).toBeNull();
  const damaged = run(s, "track-damage", { damage: 4, inventoryEntryId: "a", itemMaximumHp: 10 });
  expect(
    run(damaged?.sheet, "track-damage", { damage: 2, inventoryEntryId: "a", itemMaximumHp: 11 }),
  ).toBeNull();
  expect(
    run(damaged?.sheet, "field-restoration", { inventoryEntryId: "a", slotRank: 1 }),
  ).toBeNull();
  expect(run(damaged?.sheet, "relic-restoration", { inventoryEntryId: "a" }, [])).toBeNull();
  expect(run(s, "masterwork", { family: "wand" })).toMatchObject({
    sheet: { details: { artificer: { masterworkFamily: "wand" } } },
  });
  expect(
    run(run(s, "masterwork", { family: "wand" })?.sheet, "masterwork", { family: "potion" }),
  ).toBeNull();
  expect(run(damaged?.sheet, "advance-day", { gameDay: 1 })).toBeNull();
  expect(run(damaged?.sheet, "appraise", { inventoryEntryId: "a" })).toBeNull(); // untrained
  const source = s.details?.spellcasting?.[0];
  const ready = {
    ...s,
    skillRankHalves: [{ skillId: "spellcraft", halves: 8 }],
    details: {
      ...s.details,
      spellcasting: [
        {
          ...source,
          slots: [{ level: 1, base: 2, used: 0 }],
          spells: [
            { spellId: "one", known: true, level: 1, prepared: 2, expended: 0 },
            { spellId: "two", known: true, level: 1 },
            { spellId: "three", known: true, level: 2 },
          ],
        },
      ],
    },
  };
  const attempt = run(ready, "appraise", { inventoryEntryId: "a" });
  expect(attempt).toMatchObject({ result: { success: true } });
  expect(run(attempt?.sheet, "appraise", { inventoryEntryId: "a" })).toBeNull();
  expect(run(ready, "alchemy-convert", { fromSpellId: "one", toSpellId: "three" })).toBeNull();
  expect(run(ready, "alchemy-convert", { fromSpellId: "missing", toSpellId: "two" })).toBeNull();
  expect(run(ready, "alchemy-convert", { fromSpellId: "one", toSpellId: "one" })).toBeNull();
  const conversion = run(ready, "alchemy-convert", { fromSpellId: "one", toSpellId: "two" });
  expect(conversion).toMatchObject({
    sheet: {
      details: { spellcasting: [{ spells: [{ prepared: 1 }, { prepared: 1 }, { known: true }] }] },
    },
  });
  expect(
    run(conversion?.sheet, "alchemy-convert", { fromSpellId: "one", toSpellId: "two" }),
  ).toBeNull();
});

it("enforces repair materials, modular caps and field restoration slot spending", () => {
  const base = {
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
  };
  const cmd = {
    operationId: "00000000-0000-4000-8000-000000000009",
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    discipline: "arcane",
    specialty: "construct-engineer",
  };
  let sheet = advanceArtificer(base, cmd);
  if (!sheet || sheet.system !== CampaignSystem.Dnd35) throw Error("fixture");
  sheet = { ...sheet, experience: 190000 };
  for (let i = 2; i <= 20; i++) {
    sheet = advanceArtificer(sheet, cmd);
    if (!sheet || sheet.system !== CampaignSystem.Dnd35) throw Error("advance");
  }
  const source = sheet.details?.spellcasting?.[0];
  const ready = {
    ...sheet,
    details: {
      ...sheet.details,
      spellcasting: [
        {
          ...source,
          slots: [{ level: 1, base: 3, used: 0 }],
          spells: [{ spellId: "one", known: true, level: 1, prepared: 3, expended: 0 }],
        },
      ],
    },
  };
  const own = [
    { id: "r", itemId: "ec-artificer-reagent", quantity: 100 },
    { id: "a", itemId: "armor" },
  ];
  const request = {
    operationId: cmd.operationId,
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    gameDay: 1,
    workshopConfirmed: true,
  };
  const run = (s: unknown, action: string, extra: object = {}, inventory = own) =>
    artificerWorkshop(s, { ...request, action, ...extra }, inventory, 1, () => 4);
  const c = run(ready, "construct-create");
  expect(run(c?.sheet, "construct-repair")).toBeNull();
  expect(run(c?.sheet, "construct-module")).toBeNull();
  const m = run(c?.sheet, "construct-module", { module: "porter" });
  expect(run(m?.sheet, "construct-module", { module: "porter" })).toBeNull();
  const m2 = run(m?.sheet, "construct-module", { module: "ward" });
  expect(m2).toMatchObject({
    sheet: { details: { artificer: { construct: { modules: ["porter", "ward"] } } } },
  });
  expect(run(m2?.sheet, "construct-module", { module: "scout" })).toBeNull();
  expect(run(m2?.sheet, "construct-utility", { module: "scout" })).toBeNull();
  expect(run(m2?.sheet, "construct-utility", { module: "porter" })).toMatchObject({
    result: { bonus: 4 },
  });
  const d = run(m2?.sheet, "track-damage", { damage: 100 });
  expect(run(d?.sheet, "construct-utility", { module: "porter" })).toBeNull();
  if (!d?.sheet || d.sheet.system !== CampaignSystem.Dnd35) throw Error("fixture");
  expect(run(d.sheet, "construct-repair", { slotRank: 1 })).toMatchObject({
    result: { restored: 4 },
    sheet: { details: { spellcasting: [{ slots: [{ used: 1 }] }] } },
  });
  expect(run(d.sheet, "construct-repair", {}, [])).toBeNull();
  const object = run(ready, "track-damage", {
    inventoryEntryId: "a",
    itemMaximumHp: 10,
    damage: 5,
  });
  expect(
    run(object?.sheet, "field-restoration", { inventoryEntryId: "a", slotRank: 1 }),
  ).toMatchObject({
    result: { restored: 4 },
    sheet: { details: { artificer: { objectHealth: [{ currentHp: 9 }] } } },
  });
  const destroyed = run(ready, "track-damage", {
    inventoryEntryId: "a",
    itemMaximumHp: 10,
    damage: 10,
  });
  expect(
    run(destroyed?.sheet, "field-restoration", { inventoryEntryId: "a", slotRank: 1 }),
  ).toBeNull();
  expect(
    run(ready, "construct-create", {}, [{ id: "r", itemId: "ec-artificer-reagent", quantity: 39 }]),
  ).toBeNull();
});

it("grants ten bankable crafting-only bonus feat slots at even levels, never duplicates or bypasses prerequisites", async () => {
  const { availableArtificerCraftFeats } =
    await import("@/shared/rules-engine/original/artificer-runtime");
  const cmd = {
    operationId: "00000000-0000-4000-8000-000000000001",
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "hero",
    discipline: "arcane",
    specialty: "runesmith",
  };
  const initial = newBuiltInSheet(CampaignSystem.Dnd35);
  let character = advanceArtificer(initial, cmd);
  if (!character || character.system !== CampaignSystem.Dnd35) throw Error("fixture");
  expect(availableArtificerCraftFeats(character, 1)).toBe(0);
  expect(
    advanceArtificer(character, { ...cmd, action: "claim-feat", workshopFeat: "scribe-scroll" }),
  ).toBeNull();
  for (let level = 2; level <= 20; level++) {
    const current = { ...character, experience: 500 * level * (level - 1) };
    const next = advanceArtificer(current, cmd);
    if (!next || next.system !== CampaignSystem.Dnd35) throw Error("level " + level);
    character = next;
    expect(artificerDraftProfile(level)?.workshopFeatChoice).toBe(level % 2 === 0);
    expect(availableArtificerCraftFeats(character, level)).toBe(Math.floor(level / 2));
    if (level === 2) {
      expect(
        advanceArtificer(character, { ...cmd, action: "claim-feat", workshopFeat: "brew-potion" }),
      ).toBeNull();
      expect(
        advanceArtificer(character, { ...cmd, action: "claim-feat", workshopFeat: "power-attack" }),
      ).toBeNull();
    }
  }
  const claim = (raw: unknown, workshopFeat: string) =>
    advanceArtificer(raw, { ...cmd, action: "claim-feat", workshopFeat });
  expect(claim(character, "craft-construct")).toBeNull();
  for (const f of [
    "scribe-scroll",
    "brew-potion",
    "craft-wondrous-item",
    "craft-magic-arms-and-armor",
    "craft-wand",
    "craft-rod",
    "craft-staff",
    "forge-ring",
    "craft-construct",
    "ec-thrifty-enchantment",
  ]) {
    const prior = character;
    const next = claim(character, f);
    if (!next || next.system !== CampaignSystem.Dnd35) throw Error("feat " + f);
    character = next;
    expect(character.experience).toBe(prior.experience);
    expect(character.details?.artificer).toEqual(prior.details?.artificer);
    expect(claim(character, f)).toBeNull();
  }
  expect(availableArtificerCraftFeats(character, 20)).toBe(0);
  expect(
    artificerDraftEntity.kind === "class" &&
      artificerDraftEntity.data.progression
        ?.filter((r) => r.choices?.some((c) => c.category === "crafting-feat"))
        .map((r) => r.level),
  ).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
});
