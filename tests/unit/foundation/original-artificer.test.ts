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
