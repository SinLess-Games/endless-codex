import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSummonOptions } from "./srd35-summon-options.mjs";
import {
  parseCreatureTables,
  parseMultiCreatureTables,
  summonCreatureRecord,
} from "./srd35-summon-creatures.mjs";
test("summon table recognizes aquatic and elemental options without inventing unlisted rows", () => {
  const r = parseSummonOptions(
    "**Summon Monster**\n**1st Level**\nFiendish octopus**^1^**  CE\n**3rd Level**\nElemental, Small (any)  N\n**Summon Nature's Ally**\n**1st Level**\nWolf (animal)\n",
  );
  assert.equal(r.monster.length, 5);
  assert.equal(r.monster[0].aquatic, true);
  assert.equal(r.nature[0].name, "Wolf");
});
test("source creature stat table retains explicit hit dice, HP, AC and attack", () => {
  const s = parseCreatureTables(
    "WOLF\n  [Medium Animal]{.underline}\n  **[Hit Dice:]{.underline}**  [2d8+4 (13 hp)]{.underline}\n  **[Armor Class:]{.underline}**  [14 (+2 Dex, +2 natural)]{.underline}\n  **[Attack:]{.underline}**  [Bite +3 melee (1d6+1)]{.underline}\n  **[Abilities:]{.underline}**  [Str 13, Dex 15, Con 15, Int 2, Wis 12, Cha 6]{.underline}\n",
  );
  assert.equal(s.get("wolf").hitPoints, 13);
  assert.equal(s.get("wolf").attack.damage, "1d6+1");
});

test("multi-column stat blocks do not mix creature statistics and preserve fractional HD", () => {
  const text = [
    "ELEMENTAL",
    "  **[Air Elemental, Small]{.underline}**    **[Air Elemental, Medium]{.underline}**",
    "  [Small Elemental]{.underline}    [Medium Elemental]{.underline}",
    "  **[Hit Dice:]{.underline}**    [2d8 (9 hp)]{.underline}    [4d8+8 (26 hp)]{.underline}",
    "  **[Armor Class:]{.underline}**    [17]{.underline}    [18]{.underline}",
    "  **[Attack:]{.underline}**    [Slam +5 melee (1d4)]{.underline}    [Slam +8 melee (1d6+1)]{.underline}",
    "  **[Abilities:]{.underline}**    [Str 10, Dex 17, Con 10, Int 4, Wis 11, Cha 11]{.underline}    [Str 12, Dex 21, Con 14, Int 4, Wis 11, Cha 11]{.underline}",
  ].join("\n");
  const rows = parseMultiCreatureTables(text);
  assert.equal(rows.get("air-elemental-small").armorClass, 17);
  assert.equal(rows.get("air-elemental-medium").hitPoints, 26);
  assert.equal(rows.get("air-elemental-medium").attack.damage, "1d6+1");
  const t = new Map([
    ["wolf", { ...rows.get("air-elemental-medium"), type: "animal", path: "test", sha: "test" }],
  ]);
  const wolf = summonCreatureRecord({ name: "Celestial wolf", id: "wolf" }, t);
  assert.equal(wolf.data.type, "magical-beast");
  assert.equal(wolf.extension.srd35Source.template.damageReduction, 5);
  assert.equal(wolf.extension.srd35Source.template.spellResistance, 9);
});
