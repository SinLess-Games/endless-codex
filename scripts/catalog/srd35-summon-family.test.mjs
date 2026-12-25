import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSummonOptions } from "./srd35-summon-options.mjs";
import { parseCreatureTables } from "./srd35-summon-creatures.mjs";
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
