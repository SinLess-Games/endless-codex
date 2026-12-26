import { expect, it } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  fifthSixthIds,
  fifthSixthEligibility,
  activeFifthSixth,
  combatCastingBonus,
  combatExpertiseAmount,
  expertiseDodge,
  opportunityAllowance,
  combatArcherySafe,
  conductivityReaction,
  immolationActive,
  immolationDamage,
  epicCraftQuote,
  psionicCraftQuote,
  constructRepairQuote,
} from "@/shared/rules-engine/dnd35-feat-fifth-sixth";
import { updateFirstTen } from "@/shared/rules-engine/dnd35-feat-first-ten";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  experience: 500000,
  abilityScores: { str: 18, dex: 18, con: 18, int: 18, wis: 18, cha: 18 },
  skillRankHalves: [
    { skillId: "knowledge-arcana", halves: 70 },
    { skillId: "spellcraft", halves: 70 },
  ],
  details: {
    advancement: { classLevels: [{ classId: "wizard", level: 30 }] },
    featRulesMode: "derived",
    identity: { alignment: "cg", creatureTypeId: "humanoid", size: "medium" },
    combat: {
      baseAttackBonus: 10,
      armorClass: {},
      hitPoints: { current: 80, maximum: 80 },
      attacks: [
        {
          id: "sword",
          label: "Sword",
          mode: "melee",
          attackBonuses: [10, 5],
          damage: "1d8+3",
          damageType: ["slashing"],
          wielding: "two-handed",
        },
      ],
    },
    psionics: {
      currentPowerPoints: 30,
      maximumPowerPoints: 30,
      manifesterLevel: 15,
      psionicFocus: true,
    },
    spellcasting: [
      {
        sourceId: "wizard",
        tradition: "arcane",
        castingMode: "prepared",
        casterLevel: 20,
        ability: "int",
        slots: [],
        spells: [],
      },
    ],
    featContext: { spelltouchedEnabled: true, spellExposure: ["fireball", "lightning-bolt"] },
    feats: [
      ...fifthSixthIds,
      ...["dodge", "mobility", "point-blank-shot", "craft-wondrous-item", "craft-universal-item"],
    ].map((featId) => ({ featId })),
  },
} as Classic;
const bare = {
  ...base,
  skillRankHalves: [],
  abilityScores: { ...base.abilityScores, int: 10, dex: 6 },
  details: {
    ...base.details,
    advancement: undefined,
    feats: [],
    featContext: undefined,
    psionics: undefined,
    spellcasting: undefined,
  },
} as Classic;
const clock = {
  status: "active",
  encounterId: crypto.randomUUID(),
  version: 4,
  order: [{ characterId: "hero" }, { characterId: "enemy" }],
  turn: 0,
};
const cmd = {
  operationId: crypto.randomUUID(),
  expectedBranch: 0,
  expectedRevision: 1,
  characterId: "hero",
  confirmed: true,
  encounterId: clock.encounterId,
  encounterVersion: clock.version,
};
it("reviews all twenty prerequisite rules and denies missing requirements", () => {
  expect(fifthSixthIds).toHaveLength(20);
  for (const id of fifthSixthIds) expect(fifthSixthEligibility(base, id)?.status, id).toBe("met");
  for (const id of fifthSixthIds.filter(
    (x) => !["combat-casting", "combat-reflexes"].includes(x),
  )) {
    if (id !== "combat-manifestation")
      expect(fifthSixthEligibility(bare, id)?.status, id).toBe("unmet");
  }
  expect(fifthSixthEligibility(base, "other")).toBeNull();
  expect(activeFifthSixth(bare, "combat-casting")).toBe(false);
  expect(combatCastingBonus(base, "cast-defensively")).toBe(4);
  expect(combatCastingBonus(base, "other")).toBe(0);
  expect(combatCastingBonus(bare, "cast-pinned")).toBe(0);
  expect(opportunityAllowance(base, true)).toBe(5);
  expect(opportunityAllowance(bare, true)).toBe(0);
  expect(opportunityAllowance(bare, false)).toBe(1);
  expect(
    opportunityAllowance({ ...base, abilityScores: { ...base.abilityScores, dex: 6 } }, false),
  ).toBe(1);
  expect(combatArcherySafe(base, "bow")).toBe(true);
  expect(combatArcherySafe(base, "other")).toBe(false);
  expect(combatArcherySafe(bare, "bow")).toBe(false);
  for (const n of [0, 1.5, 6, NaN]) expect(combatExpertiseAmount(base, n)).toBeNull();
  expect(combatExpertiseAmount(bare, 1)).toBeNull();
  expect(combatExpertiseAmount(base, 5)).toBe(5);
});
it("applies Expertise on a missed or successful melee attack and ends it on the next turn", () => {
  const input = {
    attacker: base,
    target: bare,
    attackId: "sword",
    attackIndex: 0,
    combatExpertise: 4,
    encounter: { id: clock.encounterId, round: 1, version: 4, turnCount: 2 },
  };
  const a = campaignCombatEngine.attack(pin, input, () => 1)!;
  expect(a.hit).toBe(false);
  expect(a.attackBonus).toBe(6);
  const s = a.attackerSheet as Classic;
  expect(expertiseDodge(s)).toBe(4);
  const ac = (v: Classic) =>
    campaignRulesEngine.evaluate(pin, v)?.statistics.find((x) => x.key === "armorClass.normal")
      ?.value;
  expect(ac(s)).toBe((ac(base) ?? 0) + 4);
  expect(
    expertiseDodge(expireEncounterSpellEffects(s, clock.encounterId, 2, false, 6) as Classic),
  ).toBe(0);
  expect(campaignCombatEngine.attack(pin, { ...input, encounter: undefined }, () => 1)).toBeNull();
  expect(campaignCombatEngine.attack(pin, { ...input, combatExpertise: 6 }, () => 1)).toBeNull();
  expect(campaignCombatEngine.attack(pin, { ...input, attacker: bare }, () => 1)).toBeNull();
});
it("uses electricity damage and a bounded reaction save, and times controlled immolation", () => {
  expect(conductivityReaction(base, 20, 30, 0, () => 1)?.damage).toBe(10);
  expect(conductivityReaction(base, 20, 0, 100, () => 20)?.damage).toBe(5);
  for (const [damage, distance, reflex] of [
    [0, 1, 0],
    [1, -1, 0],
    [1, 31, 0],
    [1, 1, 0.5],
    [1, NaN, 0],
    [0.5, 1, 0],
  ])
    expect(conductivityReaction(base, damage, distance, reflex, () => 20)).toBeNull();
  expect(conductivityReaction(bare, 20, 20, 0, () => 20)).toBeNull();
  expect(conductivityReaction(base, 20, 20, 0, () => 21)).toBeNull();
  expect(conductivityReaction(base, 20, 20, 10, () => 10)?.success).toBe(true);
  expect(conductivityReaction(base, 20, 20, 0, () => 10)?.success).toBe(false);
  expect(immolationActive(base)).toBe(false);
  expect(immolationDamage(base, "melee", () => 6)).toBe(0);
  const action = { ...cmd, action: "catch-fire" };
  expect(updateFirstTen(bare, action, clock, () => 2)).toBeNull();
  expect(updateFirstTen(base, action, clock, () => 5)).toBeNull();
  const r = updateFirstTen(base, action, clock, () => 2)!;
  expect(r.result).toMatchObject({ rounds: 2, fireDamage: 0 });
  const s = r.sheet as Classic;
  expect(immolationActive(s)).toBe(true);
  expect(immolationDamage(s, "melee", () => 6)).toBe(6);
  expect(immolationDamage(s, "natural", () => 0)).toBeNull();
  expect(immolationDamage(s, "ranged", () => 6)).toBe(0);
  expect(updateFirstTen(s, action, clock, () => 2)).toBeNull();
  expect(
    immolationActive(expireEncounterSpellEffects(s, clock.encounterId, 3, false, 8) as Classic),
  ).toBe(false);
  const a = campaignCombatEngine.attack(
    pin,
    {
      attacker: bare,
      target: s,
      attackId: "sword",
      attackIndex: 0,
      encounter: { id: clock.encounterId, round: 1, version: 4, turnCount: 2 },
    },
    () => 6,
  );
  expect(a).not.toBeNull();
  const hit = campaignCombatEngine.attack(
    pin,
    {
      attacker: bare,
      target: s,
      attackId: "sword",
      attackIndex: 0,
      encounter: { id: clock.encounterId, round: 1, version: 4, turnCount: 2 },
    },
    (sides) => (sides === 20 ? 20 : Math.min(sides, 4)),
  )!;
  expect(hit.attackerSheet?.details?.combat?.hitPoints?.current).toBe(76);
});
it("quotes all reviewed epic, psionic and construct expense categories only for eligible crafters", () => {
  for (const family of ["weapon", "armor", "rod", "staff", "wondrous"] as const) {
    expect(epicCraftQuote(base, family, 1000000)).toEqual({
      materialCopper: 500000,
      experience: 10100,
      days: 10,
    });
    expect(epicCraftQuote(bare, family, 1000000)).toBeNull();
  }
  for (const family of [
    "cognizance-crystal",
    "dorje",
    "psicrown",
    "arms-and-armor",
    "construct",
  ] as const) {
    expect(psionicCraftQuote(base, family, 100000)).toEqual({
      materialCopper: 50000,
      experience: 40,
      days: 1,
    });
    expect(psionicCraftQuote(bare, family, 100000)).toBeNull();
  }
  for (const v of [0, 0.5, NaN]) {
    expect(epicCraftQuote(base, "weapon", v)).toBeNull();
    expect(psionicCraftQuote(base, "dorje", v)).toBeNull();
  }
  expect(constructRepairQuote(base, 20)).toEqual({ repairHp: 20, copper: 100000, days: 1 });
  for (const v of [0, 21, 0.5]) expect(constructRepairQuote(base, v)).toBeNull();
  expect(constructRepairQuote(bare, 10)).toBeNull();
});
it("builds a cognizance crystal and multi-day dorje project using real gold, XP and daily power points", async () => {
  const { advancePsionicCraft } = await import("@/shared/rules-engine/dnd35-crafting");
  const s = {
    ...base,
    details: {
      ...base.details,
      psionics: {
        ...base.details!.psionics,
        powers: [{ powerId: "srd35-power-energy-ray", level: 1 }],
      },
    },
  };
  const make = (
    id: string,
    category: string,
    marketCopper: number,
    capacity: number,
    powers: unknown[],
  ) => ({
    schemaVersion: 1,
    kind: "magic-item",
    id,
    revision: 1,
    ruleset: pin,
    name: id,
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
    data: {
      category,
      price: { amount: marketCopper / 100, denomination: "gp" },
      ...(category === "dorje" ? { maximumCharges: 50 } : {}),
    },
    extension: {
      dnd35PsionicCraftRecipe: {
        category,
        marketCopper,
        minimumManifester: category === "dorje" ? 1 : capacity,
        capacity,
        powers,
      },
    },
  });
  const crystal = make("crystal", "cognizance-crystal", 100000, 1, []);
  const command = {
    operationId: crypto.randomUUID(),
    itemId: "crystal",
    itemRevision: 1,
    sourceId: "psionic",
    stage: "start" as const,
    workDay: 1,
  };
  const wallet = { cp: 0, sp: 0, gp: 10000, pp: 0 };
  expect(advancePsionicCraft(s, crystal, command, wallet)).toMatchObject({
    quantity: 1,
    copperSpent: 50000,
    experienceSpent: 40,
    psionicItem: { capacity: 1, remaining: 0 },
  });
  const dorje = make("dorje", "dorje", 75000, 50, [
    { id: "srd35-power-energy-ray", level: 1, points: 1 },
  ]);
  expect(advancePsionicCraft(s, dorje, { ...command, itemId: "dorje" }, wallet)).toMatchObject({
    quantity: 1,
    experienceSpent: 30,
    psionicItem: { capacity: 50, remaining: 50 },
    sheet: { details: { psionics: { currentPowerPoints: 29 } } },
  });
  const big = make("dorje", "dorje", 225000, 50, [
    { id: "srd35-power-energy-ray", level: 1, points: 3 },
  ]);
  const started = advancePsionicCraft(s, big, { ...command, itemId: "dorje" }, wallet);
  expect(started).toMatchObject({
    quantity: 0,
    days: 3,
    experienceSpent: 90,
    sheet: { details: { psionics: { currentPowerPoints: 27 } } },
  });
  expect(
    advancePsionicCraft(
      started?.sheet,
      big,
      { ...command, itemId: "dorje", stage: "work", projectId: command.operationId },
      wallet,
    ),
  ).toBeNull();
  const worked = advancePsionicCraft(
    started?.sheet,
    big,
    { ...command, itemId: "dorje", stage: "work", projectId: command.operationId, workDay: 2 },
    started!.wallet,
  );
  expect(worked).toMatchObject({
    quantity: 0,
    experienceSpent: 0,
    copperSpent: 0,
    sheet: { details: { psionics: { currentPowerPoints: 24 } } },
  });
  expect(
    advancePsionicCraft(
      worked?.sheet,
      big,
      { ...command, itemId: "dorje", stage: "work", projectId: command.operationId, workDay: 3 },
      worked!.wallet,
    ),
  ).toMatchObject({
    quantity: 1,
    psionicItem: { remaining: 50 },
    sheet: { details: { psionics: { currentPowerPoints: 21 }, magicCraftProjects: [] } },
  });
});
it("uses a verified electrical injury receipt once for Conductivity", async () => {
  const { recordConductivity } = await import("@/shared/rules-engine/dnd35-feat-fifth-sixth");
  const { resolveSpecialAttack } = await import("@/shared/rules-engine/dnd35-feat-first-ten");
  const a = {
    ...base,
    details: {
      ...base.details,
      featContext: {
        ...base.details?.featContext,
        tacticalPosition: { encounterId: clock.encounterId, x: 0, y: 0, side: "a" },
      },
    },
  };
  const b = {
    ...bare,
    details: {
      ...bare.details,
      featContext: { tacticalPosition: { encounterId: clock.encounterId, x: 2, y: 0, side: "b" } },
    },
  };
  const command = {
    ...cmd,
    featureId: "conductivity",
    targetId: "enemy",
    targetRevision: 1,
    encounterId: clock.encounterId,
    encounterVersion: clock.version,
    confirmed: true,
  };
  expect(
    resolveSpecialAttack(
      a,
      b,
      command,
      clock,
      () => 1,
      () => 0,
    ),
  ).toBeNull();
  const charged = recordConductivity(a, 20, "electricity", clock, cmd.operationId);
  const got = resolveSpecialAttack(
    charged,
    b,
    command,
    clock,
    () => 1,
    () => 0,
  );
  expect(got).toMatchObject({
    result: { damage: 10, dc: 20, targetChanged: true, sourceOperationId: cmd.operationId },
    targetSheet: { details: { combat: { hitPoints: { current: 70 } } } },
  });
  expect(
    resolveSpecialAttack(
      got?.sheet,
      b,
      command,
      clock,
      () => 1,
      () => 0,
    ),
  ).toBeNull();
  expect(
    resolveSpecialAttack(
      charged,
      b,
      { ...command, encounterVersion: 5 },
      { ...clock, version: 5 },
      () => 1,
      () => 0,
    ),
  ).toBeNull();
  expect(recordConductivity(a, 20, "fire", clock, cmd.operationId)).toEqual(a);
});
