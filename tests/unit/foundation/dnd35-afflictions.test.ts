import { expect, it } from "vitest";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import {
  attachClassicPoison,
  updateClassicAffliction,
  tickClassicPoison,
  carryClassicPoison,
} from "@/shared/rules-engine/dnd35-afflictions";
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  details: { combat: { savingThrows: { fortitude: { base: 2 } } } },
};
const id = "00000000-0000-4000-8000-000000000001";
const clock = { encounterId: id, version: 1, round: 1, status: "active" };
const common = {
  operationId: id,
  expectedBranch: 0,
  characterId: "hero",
  expectedRevision: 1,
  afflictionId: id,
};
const dmg = { ability: "str", dice: 1, sides: 4 };
const poison = {
  ...common,
  action: "expose",
  encounterId: id,
  encounterVersion: 1,
  profile: { kind: "poison", dc: 15, initial: dmg, secondary: dmg },
};
const disease = {
  ...common,
  action: "expose",
  gameDay: 1,
  profile: { kind: "disease", dc: 15, incubationDays: 2, damage: dmg },
};
const fail = (sides: number) => (sides === 20 ? 1 : 2);
const pass = (sides: number) => sides;
it("resolves fictional initial and secondary saves once, including encounter carryover", () => {
  const a = updateClassicAffliction(base, poison, clock, fail);
  expect(a).toMatchObject({
    outcome: "tracked",
    save: { success: false },
    sheet: {
      details: { abilities: { damage: { str: 2 } }, combat: { afflictions: [{ nextTick: 11 }] } },
    },
  });
  expect(tickClassicPoison(a?.sheet, id, 10, fail)).toBeNull();
  const b = tickClassicPoison(a?.sheet, id, 11, fail);
  expect(b).toMatchObject({
    details: { abilities: { damage: { str: 4 } }, combat: { afflictions: [] } },
  });
  expect(tickClassicPoison(b, id, 11, fail)).toBeNull();
  const carry = carryClassicPoison(a?.sheet, id, 4);
  expect(carry).toMatchObject({ details: { combat: { afflictions: [{ nextTick: 7 }] } } });
  expect(
    updateClassicAffliction(
      carry,
      { ...common, action: "advance", elapsedRounds: 6 },
      undefined,
      pass,
    ),
  ).toBeNull();
  expect(
    updateClassicAffliction(
      carry,
      { ...common, action: "advance", elapsedRounds: 7 },
      undefined,
      pass,
    ),
  ).toMatchObject({
    outcome: "resolved",
    save: { success: true },
    sheet: { details: { combat: { afflictions: [] } } },
  });
  expect(updateClassicAffliction(base, poison, clock, pass)).toMatchObject({
    save: { success: true },
    sheet: { details: { combat: { afflictions: [{ nextTick: 11 }] } } },
  });
});
it("enforces disease incubation, consecutive saves, failed save damage and no time skipping", () => {
  expect(updateClassicAffliction(base, disease, undefined, pass)).toMatchObject({
    outcome: "resisted",
  });
  const a = updateClassicAffliction(base, disease, undefined, fail);
  expect(a).toMatchObject({ sheet: { details: { combat: { afflictions: [{ nextTick: 3 }] } } } });
  const advance = (s: unknown, gameDay: number, roll = pass) =>
    updateClassicAffliction(s, { ...common, action: "advance", gameDay }, undefined, roll);
  expect(advance(a?.sheet, 2)).toBeNull();
  expect(advance(a?.sheet, 4)).toBeNull();
  const b = advance(a?.sheet, 3);
  expect(b).toMatchObject({
    outcome: "ongoing",
    sheet: { details: { combat: { afflictions: [{ consecutiveSuccesses: 1, nextTick: 4 }] } } },
  });
  const c = advance(b?.sheet, 4, fail);
  expect(c).toMatchObject({
    sheet: {
      details: {
        abilities: { damage: { str: 2 } },
        combat: { afflictions: [{ consecutiveSuccesses: 0, nextTick: 5 }] },
      },
    },
  });
  expect(advance(advance(c?.sheet, 5)?.sheet, 6)).toMatchObject({
    outcome: "resolved",
    sheet: { details: { combat: { afflictions: [] } } },
  });
  expect(
    updateClassicAffliction(a?.sheet, { ...common, action: "cure" }, undefined, pass),
  ).toMatchObject({ outcome: "cured" });
});
it("rejects invalid clocks, duplicate exposures, missing saves and respects game immunities", () => {
  expect(updateClassicAffliction(base, poison, undefined, fail)).toBeNull();
  expect(updateClassicAffliction(base, { ...poison, encounterVersion: 2 }, clock, fail)).toBeNull();
  expect(updateClassicAffliction(base, disease, clock, fail)).toBeNull();
  expect(
    updateClassicAffliction(newBuiltInSheet(CampaignSystem.Dnd35), disease, undefined, fail),
  ).toBeNull();
  const a = updateClassicAffliction(base, poison, clock, fail);
  expect(updateClassicAffliction(a?.sheet, poison, clock, fail)).toBeNull();
  expect(
    updateClassicAffliction(
      { ...base, details: { combat: { ...base.details.combat, immunities: ["poison"] } } },
      poison,
      clock,
      fail,
    ),
  ).toMatchObject({ outcome: "immune" });
  expect(() => updateClassicAffliction(base, poison, clock, () => 0)).toThrow("Invalid die");
});

it("carries an unfinished fictional effect into a new encounter clock", () => {
  const a = updateClassicAffliction(base, poison, clock, fail);
  const carry = carryClassicPoison(a?.sheet, id, 5);
  expect(carryClassicPoison(carry, id, 5)).toBeNull();
  const newId = "00000000-0000-4000-8000-000000000002";
  expect(attachClassicPoison(carry, newId)).toMatchObject({
    details: { combat: { afflictions: [{ encounterId: newId, nextTick: 7 }] } },
  });
  expect(
    updateClassicAffliction(
      carry,
      { ...common, action: "advance", elapsedRounds: 6 },
      undefined,
      pass,
    ),
  ).toMatchObject({ outcome: "resolved" });
});
