import { reviewedSpellEffects } from "./srd35-reviewed-effects.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { gitBlobHash, parseSpellFile } from "./srd35-spells.mjs";
const sample = `This material is Open Game Content, and is licensed for public use under the terms of the Open Game License v1.0a.

SPELLS (A-B)

Original Fixture

Evocation (Creation) \\[Fire\\]

**Level:** Sor/Wiz 2, Fire 3

**Components:** V, S, M/DF

**Casting Time:** 1 standard action

**Range:** Touch

**Duration:** Instantaneous

**Saving Throw:** None

**Spell Resistance:** No

Original fixture prose which must not be imported.

Second Fixture

Evocation

**Level:** Clr 3

This spell functions like *original fixture*, except for a test detail.
`;
test("stable source hashes and exact class, school, component mapping", () => {
  assert.equal(gitBlobHash(Buffer.from("test\n")), "9daeafb9864cf43055ae93beb0afd6c7d144bfa4");
  const [first, second] = parseSpellFile("SpellsA-B.md", sample);
  assert.equal(first.id, "original-fixture");
  assert.equal(first.data.school, "evocation");
  assert.equal(first.data.subschool, "creation");
  assert.deepEqual(first.data.descriptors, ["fire"]);
  assert.deepEqual(
    first.data.spellLists.map((x) => [x.source.kind, x.source.id, x.level]),
    [
      ["class", "sorcerer", 2],
      ["class", "wizard", 2],
      ["domain", "fire", 3],
    ],
  );
  assert.deepEqual(first.data.components, ["verbal", "somatic", "m-df"]);
  assert.ok(!JSON.stringify(first).includes("Original fixture prose"));
  assert.equal(second.extension.srd35Source.inheritedFrom, "original-fixture");
  assert.ok(second.extension.srd35Source.missing.includes("components"));
  assert.equal(second.extension.srd35Source.mechanicsStatus, "reference-only");
});
test("rejects missing license, protected names and unknown spell-list mappings", () => {
  assert.throws(() =>
    parseSpellFile(
      "SpellsA-B.md",
      sample.replace("This material is Open Game Content", "Unverified"),
    ),
  );
  assert.throws(() =>
    parseSpellFile("SpellsA-B.md", sample.replace("Original Fixture", "Mind Flayer")),
  );
  assert.throws(() => parseSpellFile("SpellsA-B.md", sample.replace("Sor/Wiz 2", "Unknown 2")));
});

test("reviewed spell promotion preserves revision one and verifies source facts", () => {
  const spell = {
    id: "acid-splash",
    revision: 1,
    data: {
      level: 0,
      components: ["verbal", "somatic"],
      savingThrow: "none",
      duration: "Instantaneous",
    },
    extension: { srd35Source: { mechanicsStatus: "reference-only" } },
  };
  const [promoted] = reviewedSpellEffects([spell, { ...spell, id: "unknown" }]);
  assert.equal(promoted.revision, 2);
  assert.equal(spell.revision, 1);
  assert.equal(promoted.data.resolution.attack, "ranged-touch");
  assert.equal(promoted.data.resolution.effects[0].damageType, "acid");
  assert.throws(() => reviewedSpellEffects([{ ...spell, data: { ...spell.data, level: 2 } }]));
});

test("reviewed cures retain exact cleric rank and cap, and refuse altered source", () => {
  const spell = {
    id: "cure-moderate-wounds",
    revision: 1,
    data: {
      school: "conjuration",
      subschool: "healing",
      spellLists: [{ source: { kind: "class", id: "cleric" }, level: 2 }],
    },
    extension: { srd35Source: {} },
  };
  const [p] = reviewedSpellEffects([spell]);
  assert.equal(p.revision, 2);
  assert.deepEqual(p.data.resolution.effects[0].amount, {
    kind: "dice",
    dice: { count: 2, sides: 8 },
    scaling: { basis: "caster-level", step: 1, maximum: 10, modifierPerStep: 1 },
  });
  assert.equal(p.data.targeting.willing, true);
  assert.throws(() =>
    reviewedSpellEffects([{ ...spell, data: { ...spell.data, school: "evocation" } }]),
  );
});
