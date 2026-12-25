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
  expect(artificerDraftSalvage(4, 100, 100, 5, 10)).toEqual({ recovered: 20, reserve: 120 });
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
