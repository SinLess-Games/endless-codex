import { it, expect } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import { resolveClassicCounterspell } from "@/shared/rules-engine/dnd35-counterspell";
import { campaignSpellEngine, classicSpells } from "@/shared/rules-engine/spell-engine";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
const pin = classicSpells.pin,
  eid = "00000000-0000-4000-8000-000000000001";
const def = (id: string, level: number, cls = "wizard") => ({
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
    traditions: [cls === "wizard" ? "arcane" : "divine"],
    components: ["verbal", "somatic"],
    spellLists: [{ source: { kind: "class", id: cls, revision: 1, ruleset: pin }, level }],
  },
});
function sheet() {
  const x = characterSheetSchema.parse({
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 10, dex: 10, con: 10, int: 18, wis: 18, cha: 10 },
    skillRankHalves: [{ skillId: "spellcraft", halves: 8 }],
    details: {
      skills: { modifiers: [{ skillId: "spellcraft", ability: "int" }] },
      identity: { creatureTypeId: "humanoid" },
      combat: {
        hitPoints: { current: 10, maximum: 10 },
        readiedCounterspell: { encounterId: eid, targetId: "caster", readiedVersion: 2, round: 1 },
      },
      spellcasting: [
        {
          sourceId: "wizard",
          tradition: "arcane",
          ability: "int",
          castingMode: "prepared",
          casterLevel: 5,
          slots: [
            { level: 1, base: 2 },
            { level: 3, base: 1 },
          ],
          spells: [
            { spellId: "fixture", level: 1, prepared: 1 },
            { spellId: "dispel-magic", level: 3, prepared: 1 },
          ],
        },
      ],
    },
  });
  if (x.system !== CampaignSystem.Dnd35) throw Error("fixture");
  return x;
}
it("identifies and counters a matching spell, but failed Spellcraft spends only the readiness", () => {
  const s = sheet(),
    incoming = def("fixture", 1),
    input = {
      counter: s,
      incoming,
      counterDefinition: incoming,
      sourceId: "wizard",
      level: 1,
      incomingLevel: 1,
      incomingCasterLevel: 5,
      encounterId: eid,
      encounterVersion: 3,
      round: 1,
      casterId: "caster",
    };
  const result = resolveClassicCounterspell(input, () => 8);
  expect(result).toMatchObject({
    success: true,
    spent: true,
    identification: { dc: 16, modifier: 8, success: true },
  });
  expect(result?.sheet).toMatchObject({
    details: { spellcasting: [{ spells: [{ expended: 1 }, { spellId: "dispel-magic" }] }] },
  });
  expect(resolveClassicCounterspell({ ...input, counter: result?.sheet }, () => 20)).toBeNull();
  expect(resolveClassicCounterspell(input, () => 1)).toMatchObject({
    success: false,
    spent: false,
  });
  expect(resolveClassicCounterspell({ ...input, casterId: "other" }, () => 20)).toBeNull();
  expect(resolveClassicCounterspell({ ...input, round: 3 }, () => 20)).toBeNull();
  expect(
    resolveClassicCounterspell({ ...input, counterDefinition: def("wrong", 1) }, () => 20),
  ).toBeNull();
  const dispel = resolveClassicCounterspell(
    { ...input, counterDefinition: def("dispel-magic", 3), level: 3 },
    () => 11,
  );
  expect(dispel).toMatchObject({
    success: true,
    spent: true,
    check: { dc: 16, modifier: 5, success: true },
  });
  expect(
    resolveClassicCounterspell(
      { ...input, counterDefinition: def("dispel-magic", 3), level: 3 },
      () => 1,
    ),
  ).toMatchObject({ success: false, spent: true });
});
it("summons only the pinned creature, persists pending round and expires with the encounter", () => {
  const s = sheet();
  s.details!.combat!.readiedCounterspell = undefined;
  const base = def("fixture", 1);
  const spell = {
    ...base,
    data: {
      ...base.data,
      targeting: { mode: "self" },
      casting: { action: "full-round" },
      persistence: { mode: "timed", duration: { value: 100, unit: "round" } },
      resolution: {
        effects: [
          {
            kind: "summon",
            creature: { kind: "creature", id: "fixture-wolf", revision: 1, ruleset: pin },
            quantity: 1,
          },
        ],
      },
    },
  };
  const input = {
    caster: s,
    target: s,
    definition: spell,
    sourceId: "wizard",
    spellId: "fixture",
    spellRevision: 1,
    level: 1,
    self: true,
    encounterId: eid,
    encounterRound: 1,
    summonId: eid,
    summonReadyVersion: 5,
    verifiedSummon: { id: "fixture-wolf", revision: 1 },
  };
  const result = campaignSpellEngine.cast(pin, input, () => 1);
  expect(result).toMatchObject({
    summoned: {
      summonId: eid,
      creatureId: "fixture-wolf",
      quantity: 1,
      expiresRound: 7,
      readyVersion: 5,
    },
    slotsUsed: 1,
  });
  expect(result?.casterSheet).toMatchObject({
    details: { summonedCreatures: [{ creatureId: "fixture-wolf", encounterId: eid }] },
  });
  expect(
    campaignSpellEngine.cast(
      pin,
      { ...input, verifiedSummon: { id: "wrong", revision: 1 } },
      () => 1,
    ),
  ).toBeNull();
  expect(
    campaignSpellEngine.cast(pin, { ...input, summonReadyVersion: undefined }, () => 1),
  ).toBeNull();
  expect(expireEncounterSpellEffects(result?.casterSheet, eid, 6, false)).toBeNull();
  expect(expireEncounterSpellEffects(result?.casterSheet, eid, 7, false)).toMatchObject({
    details: { summonedCreatures: [] },
  });
  expect(expireEncounterSpellEffects(result?.casterSheet, eid, 2, true)).toMatchObject({
    details: { summonedCreatures: [] },
  });
});
