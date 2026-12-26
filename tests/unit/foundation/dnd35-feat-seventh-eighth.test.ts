import { expect, it } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  seventhEighthIds,
  seventhEighthEligibility,
  epicDamageReduction,
} from "@/shared/rules-engine/dnd35-feat-seventh-eighth";
import { updateFirstTen } from "@/shared/rules-engine/dnd35-feat-first-ten";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
import { monkDeflect } from "@/shared/rules-engine/dnd35-monk";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  experience: 500000,
  abilityScores: { str: 26, dex: 26, con: 26, int: 18, wis: 18, cha: 18 },
  skillRankHalves: [
    { skillId: "perform-sing", halves: 60 },
    { skillId: "survival", halves: 60 },
  ],
  details: {
    identity: { creatureTypeId: "humanoid", size: "medium" },
    advancement: { classLevels: [{ classId: "fighter", level: 30 }] },
    combat: {
      baseAttackBonus: 10,
      armorClass: { armor: 10, natural: 10 },
      hitPoints: { current: 80, maximum: 80 },
      savingThrows: { fortitude: { base: 0 } },
      attacks: [
        {
          id: "sword",
          label: "Sword",
          mode: "melee",
          weaponDefinitionId: "longsword",
          attackBonuses: [10, 5],
          damage: "1d8+3",
          damageType: ["slashing"],
          wielding: "one-handed",
        },
      ],
    },
    psionics: {
      maximumPowerPoints: 20,
      currentPowerPoints: 20,
      manifesterLevel: 5,
      psionicFocus: true,
    },
    spellcasting: [
      {
        sourceId: "wizard",
        ability: "int",
        tradition: "arcane",
        castingMode: "prepared",
        casterLevel: 5,
        slots: [],
        spells: [],
      },
    ],
    feats: [
      "damage-reduction",
      "damage-reduction",
      "deep-impact",
      "psionic-weapon",
      "deflect-arrows",
      "improved-unarmed-strike",
      "power-attack",
      "cleave",
      "great-cleave",
      "improved-initiative",
      "endurance",
      "diehard",
    ].map((featId) => ({ featId })),
    features: [
      { featureId: "bardic-music", category: "class" },
      { featureId: "slippery-mind", category: "class" },
    ],
  },
} as Classic;
const grant = (featId: string, choice?: string) =>
  updateFirstTen(base, {
    operationId: crypto.randomUUID(),
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "hero",
    confirmed: true,
    action: "grant-feat",
    featId,
    choice,
  });
it("lists twenty and checks reviewed prerequisites and repeatability", () => {
  expect(seventhEighthIds).toHaveLength(20);
  for (const id of [
    "craft-universal-item",
    "craft-wand",
    "craft-wondrous-item",
    "damage-reduction",
    "deadly-precision",
    "deafening-song",
    "deceitful",
    "deep-impact",
    "deflect-arrows",
    "deft-hands",
    "delay-power",
    "dexterous-fortitude",
    "dexterous-will",
    "diehard",
    "diligent",
    "dire-charge",
    "disguise-spell",
  ])
    expect(seventhEighthEligibility(base, id)?.status, id).toBe("met");
  for (const id of ["death-of-enemies", "devastating-critical", "diminutive-wild-shape"])
    expect(seventhEighthEligibility(base, id)?.status, id).toBe("unmet");
  expect(
    grant("damage-reduction")?.sheet.details?.feats?.filter((x) => x.featId === "damage-reduction"),
  ).toHaveLength(3);
  expect(grant("deep-impact")).toBeNull();
  expect(seventhEighthEligibility(base, "unknown")).toBeNull();
});
it("Deep Impact spends focus even on a miss and preserves physical DR", () => {
  const target = {
    ...base,
    details: {
      ...base.details,
      feats: base.details!.feats!.filter((x) => x.featId === "damage-reduction"),
    },
  };
  const input = {
    attacker: base,
    target,
    attackId: "sword",
    attackIndex: 0,
    deepImpact: true as const,
  };
  const hit = campaignCombatEngine.attack(pin, input, (n) => (n === 20 ? 12 : 8));
  expect(hit).toMatchObject({
    hit: true,
    armorClass: 18,
    damage: 5,
    damageReduced: 6,
    attackerSheet: { details: { psionics: { psionicFocus: false } } },
  });
  expect(campaignCombatEngine.attack(pin, input, () => 1)).toMatchObject({
    hit: false,
    attackerSheet: { details: { psionics: { psionicFocus: false } } },
  });
  expect(
    campaignCombatEngine.attack(pin, { ...input, attacker: hit?.attackerSheet }, () => 20),
  ).toBeNull();
  expect(campaignCombatEngine.attack(pin, { ...input, fullAttack: true }, () => 20)).toBeNull();
  expect(epicDamageReduction(target)).toBe(6);
});
it("lets a non-monk deflect once per round", () => {
  const req = { aware: true, freeHand: true, ordinaryProjectile: true },
    enc = crypto.randomUUID();
  const deflected = monkDeflect(base, req, enc, 1);
  expect(deflected?.details?.featContext?.arrowDeflection).toEqual({ encounterId: enc, round: 1 });
  expect(monkDeflect(deflected as Classic, req, enc, 1)).toBeNull();
  expect(monkDeflect(deflected as Classic, req, enc, 2)).not.toBeNull();
});

it("Devastating Critical uses the chosen weapon and a real Fortitude save", () => {
  const attacker = {
    ...base,
    details: {
      ...base.details,
      feats: [
        ...(base.details?.feats ?? []),
        ...[
          "improved-critical",
          "overwhelming-critical",
          "weapon-focus",
          "devastating-critical",
        ].map((featId) => ({ featId, choice: "longsword" })),
      ],
    },
  } as Classic;
  const target = { ...base, details: { ...base.details, feats: [] } };
  const input = { attacker, target, attackId: "sword", attackIndex: 0 };
  let rolls = [20, 20, 3, 3, 1];
  expect(campaignCombatEngine.attack(pin, input, () => rolls.shift() ?? 1)).toMatchObject({
    critical: true,
    remainingHp: -10,
    deathCriticalSaves: [{ feat: "devastating-critical", dc: 33, success: false }],
  });
  rolls = [20, 20, 3, 3, 20];
  expect(campaignCombatEngine.attack(pin, input, () => rolls.shift() ?? 1)).toMatchObject({
    critical: true,
    deathCriticalSaves: [{ success: true }],
  });
  expect(seventhEighthEligibility(attacker, "devastating-critical", "greataxe")?.status).toBe(
    "unmet",
  );
});

it("creates and mends reviewed universal items and mends wondrous items for half cost", async () => {
  const { advanceMagicCraft, advancePsionicCraft } =
    await import("@/shared/rules-engine/dnd35-crafting");
  const s = {
    ...base,
    details: {
      ...base.details,
      feats: [
        ...(base.details?.feats ?? []),
        { featId: "craft-universal-item" },
        { featId: "craft-wondrous-item" },
      ],
      weaponDamage: [{ key: "owned", damage: 2 }],
    },
    skillRankHalves: [...base.skillRankHalves, { skillId: "search", halves: 20 }],
  };
  const def = {
    schemaVersion: 1,
    kind: "magic-item",
    id: "fixture-universal",
    name: "Fixture",
    revision: 1,
    ruleset: pin,
    metadata: {
      visibility: "catalog",
      tags: [],
      source: {
        key: "fixture",
        locator: "fixture",
        license: "original",
        attributionKey: "fixture",
      },
    },
    data: { category: "universal", price: { amount: 1000, denomination: "gp" } },
    extension: {
      dnd35PsionicCraftRecipe: {
        category: "universal",
        marketCopper: 100000,
        minimumManifester: 3,
        powers: [],
        skillPrerequisites: [{ skillId: "search", ranks: 10 }],
      },
    },
  };
  const cmd = {
    operationId: crypto.randomUUID(),
    itemId: def.id,
    itemRevision: 1,
    sourceId: "psionic",
    stage: "start" as const,
    workDay: 1,
  };
  const wallet = { cp: 0, sp: 0, gp: 10000, pp: 0 };
  expect(advancePsionicCraft(s, def, cmd, wallet)).toMatchObject({
    quantity: 1,
    copperSpent: 50000,
    experienceSpent: 40,
    days: 1,
  });
  expect(advancePsionicCraft({ ...s, skillRankHalves: [] }, def, cmd, wallet)).toBeNull();
  expect(
    advancePsionicCraft(s, def, { ...cmd, upgradeEntryId: "owned", mend: true }, wallet, {
      id: "owned",
      definition: def,
    }),
  ).toMatchObject({ quantity: 0, mended: true, copperSpent: 25000, experienceSpent: 20 });
  const wondrous = {
    ...def,
    data: { ...def.data, category: "wondrous" },
    extension: {
      dnd35CraftRecipe: {
        family: "wondrous",
        basePriceCopper: 100000,
        minimumCasterLevel: 3,
        prerequisites: [],
      },
    },
  };
  expect(
    advanceMagicCraft(
      s,
      wondrous,
      { ...cmd, sourceId: "wizard", upgradeEntryId: "owned", mend: true },
      wallet,
      { id: "owned", definition: wondrous },
    ),
  ).toMatchObject({ quantity: 0, mended: true, copperSpent: 25000, experienceSpent: 20 });
});

it("stabilizes Diehard automatically and prices Disguise Spell at one extra slot", async () => {
  const { classicDyingTick } = await import("@/shared/rules-engine/dnd35-conditions");
  const { classicMetamagic } = await import("@/shared/rules-engine/dnd35-metamagic");
  const s = {
    ...base,
    details: {
      ...base.details,
      combat: { ...base.details?.combat, hitPoints: { current: -3, maximum: 80 } },
    },
  } as Classic;
  expect(
    classicDyingTick(s, () => {
      throw Error("must not roll");
    }),
  ).toMatchObject({ details: { combat: { hitPoints: { current: -3, stable: true } } } });
  const caster = {
    ...base,
    details: {
      ...base.details,
      feats: [...(base.details?.feats ?? []), { featId: "disguise-spell" }],
    },
  } as Classic;
  expect(classicMetamagic(caster, 1, 2, ["disguise-spell"])).toMatchObject({ disguise: true });
  expect(classicMetamagic(caster, 1, 1, ["disguise-spell"])).toBeNull();
});
