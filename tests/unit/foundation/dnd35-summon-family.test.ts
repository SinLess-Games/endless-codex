import { expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import { selectSummonOption } from "@/shared/rules-engine/dnd35-summon-options";
import { resolveSummonAttack } from "@/shared/rules-engine/dnd35-summon-actions";
import { negotiatePlanarAlly } from "@/shared/rules-engine/dnd35-planar-ally";
import { concentrationAfterDamage } from "@/shared/rules-engine/concentration";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const eid = "00000000-0000-4000-8000-000000000001";
const metadata = {
  visibility: "catalog",
  tags: [],
  source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
};
const creature = {
  schemaVersion: 1,
  kind: "creature",
  id: "wolf",
  revision: 1,
  ruleset: pin,
  name: "Wolf",
  metadata,
  data: { level: 2, type: "animal", hitPoints: 13, armorClass: 14 },
  extension: { srd35Source: { attack: { label: "Bite", bonus: 3, damage: "1d6+1" } } },
};
const ref = { kind: "creature", id: "wolf", revision: 1, ruleset: pin };
const spell = {
  schemaVersion: 1,
  kind: "spell",
  id: "summon-nature-s-ally-iii",
  revision: 2,
  ruleset: pin,
  name: "Summon",
  metadata,
  data: {
    level: 3,
    traditions: ["divine"],
    targeting: { mode: "self" },
    casting: { action: "full-round" },
    persistence: { mode: "timed", duration: { value: 100, unit: "round" } },
    resolution: { effects: [{ kind: "special", mechanic: "summon-option" }] },
  },
  extension: {
    summonOptions: {
      family: "nature",
      rank: 3,
      options: [{ creature: ref, rank: 1, aquatic: false, reviewed: true }],
    },
  },
};
const s = characterSheetSchema.parse({
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  experience: 1000,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 18, cha: 10 },
  details: {
    combat: { hitPoints: { current: 20, maximum: 20 }, armorClass: { armor: 2 } },
    spellcasting: [
      {
        sourceId: "cleric",
        tradition: "divine",
        ability: "wis",
        castingMode: "prepared",
        casterLevel: 8,
        slots: [{ level: 4, base: 1 }],
        spells: [{ spellId: "planar-ally-lesser", level: 4, prepared: 1 }],
      },
    ],
    summonedCreatures: [
      {
        summonId: eid,
        creatureId: "wolf",
        creatureRevision: 1,
        spellId: "summon",
        encounterId: eid,
        expiresRound: 5,
        readyVersion: 3,
        spellLevel: 1,
        concentrationModifier: 0,
        quantity: 1,
        hitPoints: 13,
        maximumHitPoints: 13,
      },
    ],
  },
});
it("selects only legal options and rolls lower-rank quantity, never unreviewed creatures", () => {
  const choice = {
    creatureId: "wolf",
    quantity: "lower-d4-plus-one" as const,
    focusId: "srd35-equipment-holly-and-mistletoe",
  };
  expect(selectSummonOption(spell, choice, "divine", () => 3)).toMatchObject({
    data: { resolution: { effects: [{ kind: "summon", quantity: 4 }] } },
  });
  expect(
    selectSummonOption(
      { ...spell, extension: { summonOptions: { ...spell.extension.summonOptions, rank: 9 } } },
      choice,
      "divine",
      () => 4,
    ),
  ).toMatchObject({ data: { resolution: { effects: [{ kind: "summon", quantity: 5 }] } } });
  expect(selectSummonOption(spell, { ...choice, quantity: "one" }, "divine", () => 3)).toBeNull();
  expect(
    selectSummonOption(spell, { ...choice, creatureId: "wrong" }, "divine", () => 3),
  ).toBeNull();
  expect(selectSummonOption(spell, choice, "arcane", () => 3)).toBeNull();
  expect(selectSummonOption(spell, { ...choice, focusId: "wrong" }, "divine", () => 3)).toBeNull();
  expect(
    selectSummonOption(
      {
        ...spell,
        extension: {
          summonOptions: {
            ...spell.extension.summonOptions,
            options: [{ creature: ref, rank: 1, aquatic: true, reviewed: true }],
          },
        },
      },
      choice,
      "divine",
      () => 3,
    ),
  ).toBeNull();
});
it("interrupts pending summoning on damage and enables one basic action only after activation", () => {
  const cmd = {
    operationId: eid,
    expectedBranch: 0,
    casterId: "caster",
    casterRevision: 2,
    targetId: "target",
    targetRevision: 2,
    summonId: eid,
    encounterId: eid,
    encounterVersion: 3,
  };
  expect(concentrationAfterDamage(s, 5, () => 1)).toMatchObject({
    check: { dc: 16, success: false },
    sheet: { details: { summonedCreatures: [] } },
  });
  expect(resolveSummonAttack(s, s, creature, cmd, 2, () => 4)).toBeNull();
  const active = expireEncounterSpellEffects(s, eid, 2, false, 3);
  expect(active).toMatchObject({ details: { summonedCreatures: [{ readyVersion: undefined }] } });
  const hit = resolveSummonAttack(active, s, creature, cmd, 2, (sides) => (sides === 20 ? 12 : 4));
  expect(hit).toMatchObject({ hit: true, damage: 5, remainingHp: 15 });
  expect(resolveSummonAttack(hit?.casterSheet, s, creature, cmd, 2, () => 4)).toBeNull();
});
it("validates planar ally Hit Dice, XP and negotiated gold before spending slots", () => {
  const call = {
    ...spell,
    id: "planar-ally-lesser",
    revision: 2,
    data: { level: 4, subschool: "calling", traditions: ["divine"] },
  };
  const outsider = {
    ...creature,
    id: "outsider",
    data: { ...creature.data, type: "outsider", level: 4 },
  };
  const cmd = {
    operationId: eid,
    expectedBranch: 0,
    casterId: "caster",
    casterRevision: 2,
    spellId: "planar-ally-lesser",
    spellRevision: 2,
    creatureId: "outsider",
    creatureRevision: 1,
    quantity: 1,
    task: "Guard a gate",
    term: "hours",
    hazard: "safe",
    focusId: "srd35-equipment-holy-symbol-wooden",
    bargainConfirmed: true,
    castingTimeConfirmed: true,
  };
  const result = negotiatePlanarAlly(s, call, outsider, cmd, 2000);
  expect(result).toMatchObject({
    goldRemaining: 1000,
    contract: { paymentGp: 1000, experienceCost: 100, maximumDuration: 8, status: "agreed" },
    sheet: { experience: 900 },
  });
  expect(negotiatePlanarAlly(s, call, outsider, cmd, 999)).toBeNull();
  expect(
    negotiatePlanarAlly(s, call, { ...outsider, data: { ...outsider.data, level: 7 } }, cmd, 10000),
  ).toBeNull();
  expect(negotiatePlanarAlly(s, call, outsider, { ...cmd, quantity: 2 }, 10000)).toBeNull();
  expect(negotiatePlanarAlly(result?.sheet, call, outsider, cmd, 10000)).toBeNull();
});
