import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEquipment } from "./srd35-equipment.mjs";
const source = `Table: Trade Goods

| Cost | Item |
|---|---|
| 1 gp | One pound of cinnamon, or one goat |

Table: Weapons

| Simple Weapons | Cost | Dmg (S) | Dmg (M) | Critical | Range Increment | Weight^1^ | Type^2^ |
|---|---|---|---|---|---|---|---|
| Light Melee Weapons | | | | | | | |
| Dagger | 2 gp | 1d3 | 1d4 | 19-20/x2 | 10 ft. | 1 lb. | Piercing or slashing |
| Arrows (20) | 1 gp | \\- | \\- | \\- | \\- | 3 lb. | \\- |
| Arrows (20) | 1 gp | \\- | \\- | \\- | \\- | 3 lb. | \\- |

Table: Armor and Shields

| Armor | Cost | Armor/Shield Bonus | Maximum Dex Bonus | Armor Check Penalty | Arcane Spell Failure Chance | (30 ft.) | (20 ft.) | Weight |
|---|---|---|---|---|---|---|---|---|
| Heavy armor | | | | | | | | |
| Full plate | 1,500 gp | +8 | +1 | -6 | 35% | 20 ft. | 15 ft. | 50 lb. |

Table: Goods and Services

| Adventuring Gear | | |
|---|---|---|
| Item | Cost | Weight |
| Flask (empty) | 3 cp | 1-1/2 lb. |
| Everburning torch | 110 gp | 1 lb. |
| Holy water (flask) | 25 gp | 1 lb. |
`;
test("preserves exact mundane prices, armor stats and damage alternatives, excludes magical items", () => {
  const rows = parseEquipment(source);
  const armor = rows.find((x) => x.name === "Full plate");
  assert.deepEqual(armor.data.price, { amount: 1500, denomination: "gp" });
  assert.equal(armor.data.armorBonus, 8);
  assert.equal(armor.data.arcaneSpellFailurePercent, 35);
  assert.equal(rows.find((x) => x.name === "Flask (empty)").data.weight.amount, 1.5);
  assert.equal(rows.filter((x) => x.name === "Arrows (20)").length, 1);
  assert.ok(rows.find((x) => x.name === "Dagger").data.traits.includes("special-resolution"));
  assert.ok(rows.find((x) => x.name === "one goat").data.traits.includes("reference-only"));
  assert.ok(!rows.some((x) => x.name === "Everburning torch" || x.name === "Holy water (flask)"));
});
