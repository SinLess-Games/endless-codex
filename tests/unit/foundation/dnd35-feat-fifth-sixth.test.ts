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
  combatArcheryWeapon,
  conductivityReaction,
  recordFifthSixthSpellExposure,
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
  expect(combatArcheryWeapon("srd35-weapon-longbow-composite")).toBe(true);
  expect(combatArcheryWeapon("shortbow")).toBe(true);
  expect(combatArcheryWeapon("srd35-weapon-light-crossbow")).toBe(false);
  expect(combatArcheryWeapon("fake longbow label")).toBe(false);
  expect(combatArcheryWeapon(undefined)).toBe(false);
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
  const reaction = campaignCombatEngine.attack(
    pin,
    {
      ...input,
      attacker: s,
      combatExpertise: undefined,
      encounter: { id: clock.encounterId, round: 1 },
    },
    () => 1,
  );
  expect(reaction).toMatchObject({ attackBonus: 6, hit: false });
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
  const action = { ...cmd, action: "catch-fire", environmentalIgnition: true };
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
        minimumManifester: category === "dorje" ? marketCopper / 75000 : capacity,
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
it("completes psionic crown, equipment upgrade, and distinct permanent construct recipes", async () => {
  const { advancePsionicCraft, advanceMagicCraft } =
    await import("@/shared/rules-engine/dnd35-crafting");
  const s = {
    ...base,
    experience: 900000,
    details: {
      ...base.details,
      psionics: {
        ...base.details!.psionics,
        manifesterLevel: 18,
        maximumPowerPoints: 100,
        currentPowerPoints: 100,
        powers: [{ powerId: "srd35-power-astral-construct", level: 1 }],
      },
    },
  };
  const meta = {
    visibility: "catalog",
    tags: [],
    source: { key: "fixture", locator: "fixture", license: "original", attributionKey: "fixture" },
  };
  const wallet = { cp: 0, sp: 0, gp: 100000, pp: 0 };
  const command = {
    operationId: crypto.randomUUID(),
    itemId: "crown",
    itemRevision: 1,
    sourceId: "psionic",
    stage: "start" as const,
    workDay: 1,
  };
  const item = (id: string, category: string, price: number, recipe: object) => ({
    schemaVersion: 1,
    kind: "magic-item",
    id,
    name: id,
    revision: 1,
    ruleset: pin,
    metadata: meta,
    data: { category, price: { amount: price, denomination: "gp" } },
    extension: { dnd35PsionicCraftRecipe: recipe },
  });
  const crown = item("crown", "psicrown", 47250, {
    category: "psicrown",
    marketCopper: 4725000,
    minimumManifester: 18,
    capacity: 900,
    powers: [{ id: "srd35-power-astral-construct", level: 1, points: 17 }],
  });
  const crownStart = advancePsionicCraft(s, crown, command, wallet);
  expect(crownStart).toMatchObject({
    days: 48,
    quantity: 0,
    experienceSpent: 1890,
    sheet: { details: { psionics: { currentPowerPoints: 83 } } },
  });
  const crownBeforeFinish = {
    ...crownStart!.sheet,
    details: {
      ...(crownStart!.sheet as Classic).details,
      magicCraftProjects: [
        { ...(crownStart!.sheet as Classic).details!.magicCraftProjects![0], workedDays: 47 },
      ],
    },
  };
  expect(
    advancePsionicCraft(
      crownBeforeFinish,
      crown,
      { ...command, stage: "work", projectId: command.operationId, workDay: 48 },
      crownStart!.wallet,
    ),
  ).toMatchObject({ quantity: 1, psionicItem: { capacity: 900, remaining: 900 } });
  const master = {
    schemaVersion: 1,
    kind: "weapon",
    id: "srd35-masterwork-weapon-longsword",
    name: "Masterwork sword",
    revision: 1,
    ruleset: pin,
    metadata: meta,
    data: {
      price: { amount: 315, denomination: "gp" },
      damage: [{ dice: { count: 1, sides: 8 }, damageType: "slashing" }],
    },
  };
  const enhance = item("enhance", "psionic-arms-and-armor", 2315, {
    category: "arms-and-armor",
    marketCopper: 231500,
    basePriceCopper: 200000,
    baseItemId: master.id,
    minimumManifester: 5,
    powers: [],
  });
  const upgrading = { ...command, itemId: "enhance", upgradeEntryId: "owned-sword" };
  expect(advancePsionicCraft(s, enhance, upgrading, wallet)).toBeNull();
  const upgraded = advancePsionicCraft(s, enhance, upgrading, wallet, {
    id: "owned-sword",
    definition: master,
  });
  expect(upgraded).toMatchObject({
    quantity: 0,
    copperSpent: 100000,
    experienceSpent: 80,
    days: 2,
  });
  expect(
    advancePsionicCraft(
      upgraded?.sheet,
      enhance,
      { ...upgrading, stage: "work", projectId: command.operationId, workDay: 2 },
      upgraded!.wallet,
      { id: "owned-sword", definition: master },
    ),
  ).toMatchObject({ quantity: 1 });
  const construct = item("construct", "psionic-construct", 150000, {
    category: "construct",
    marketCopper: 15000000,
    basePriceCopper: 14200000,
    extraMaterialCopper: 800000,
    constructHp: 112,
    minimumManifester: 16,
    powers: [],
  });
  const built = advancePsionicCraft(s, construct, { ...command, itemId: "construct" }, wallet);
  expect(built).toMatchObject({
    quantity: 0,
    copperSpent: 7900000,
    experienceSpent: 5680,
    days: 142,
  });
  const ready = {
    ...built!.sheet,
    details: {
      ...(built!.sheet as Classic).details,
      magicCraftProjects: [
        { ...(built!.sheet as Classic).details!.magicCraftProjects![0], workedDays: 141 },
      ],
    },
  };
  expect(
    advancePsionicCraft(
      ready,
      construct,
      {
        ...command,
        itemId: "construct",
        stage: "work",
        projectId: command.operationId,
        workDay: 142,
      },
      built!.wallet,
    ),
  ).toMatchObject({ quantity: 1, psionicItem: { constructHp: 112 } });
  const golem = {
    ...item("golem", "construct", 40000, {}),
    extension: {
      dnd35CraftRecipe: {
        family: "construct",
        basePriceCopper: 4000000,
        minimumCasterLevel: 11,
        constructHp: 90,
        constructMaterialCopper: 2150000,
        constructExperience: 1540,
        prerequisites: [],
      },
    },
  };
  const arc = advanceMagicCraft(
    s,
    golem,
    { ...command, itemId: "golem", sourceId: "wizard" },
    wallet,
  );
  expect(arc).toMatchObject({ quantity: 0, copperSpent: 2150000, experienceSpent: 1540, days: 40 });
  const arcReady = {
    ...arc!.sheet,
    details: {
      ...(arc!.sheet as Classic).details,
      magicCraftProjects: [
        { ...(arc!.sheet as Classic).details!.magicCraftProjects![0], workedDays: 39 },
      ],
    },
  };
  expect(
    advanceMagicCraft(
      arcReady,
      golem,
      {
        ...command,
        itemId: "golem",
        sourceId: "wizard",
        stage: "work",
        projectId: command.operationId,
        workDay: 40,
      },
      arc!.wallet,
    ),
  ).toMatchObject({ quantity: 1, craftedConstruct: { currentHp: 90, maximumHp: 90 } });
});

it("creates epic arms, armor, rods, staffs and wondrous items via the project engine", async () => {
  const { advanceMagicCraft } = await import("@/shared/rules-engine/dnd35-crafting");
  const s = {
    ...base,
    experience: 900000,
    details: {
      ...base.details,
      spellcasting: base.details!.spellcasting!.map((x) => ({ ...x, casterLevel: 35 })),
    },
  };
  const wallet = { cp: 0, sp: 0, gp: 100000, pp: 0 };
  const command = {
    operationId: crypto.randomUUID(),
    itemId: "epic",
    itemRevision: 1,
    sourceId: "wizard",
    stage: "start" as const,
    workDay: 1,
  };
  for (const family of ["weapon", "armor", "rod", "staff", "wondrous"]) {
    const e = {
      schemaVersion: 1,
      kind: "magic-item",
      id: "epic",
      name: "Epic fixture",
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
      data: {
        category: family,
        price: { amount: 10000, denomination: "gp" },
        ...(family === "staff" ? { maximumCharges: 50 } : {}),
      },
      extension: {
        dnd35EpicRecipe: true,
        dnd35CraftRecipe: {
          family,
          basePriceCopper: 1000000,
          minimumCasterLevel: 21,
          charges: family === "staff" ? 50 : 1,
          prerequisites: [],
        },
      },
    };
    const started = advanceMagicCraft(s, e, command, wallet);
    expect(started).toMatchObject({
      quantity: 0,
      copperSpent: 500000,
      experienceSpent: 10100,
      days: 10,
    });
    const ready = {
      ...started!.sheet,
      details: {
        ...(started!.sheet as Classic).details,
        magicCraftProjects: [
          { ...(started!.sheet as Classic).details!.magicCraftProjects![0], workedDays: 9 },
        ],
      },
    };
    expect(
      advanceMagicCraft(
        ready,
        e,
        { ...command, stage: "work", workDay: 10, projectId: command.operationId },
        started!.wallet,
      ),
    ).toMatchObject({ quantity: 1, copperSpent: 0, experienceSpent: 0 });
    const noFeat = {
      ...s,
      details: {
        ...s.details,
        feats: s.details!.feats!.filter((x) => !x.featId.startsWith("craft-epic-")),
      },
    };
    expect(advanceMagicCraft(noFeat, e, command, wallet)).toBeNull();
  }
});
it("repairs an owned crafted construct using the matching feat and wallet", async () => {
  const { repairCraftedConstruct } = await import("@/shared/rules-engine/dnd35-crafting");
  const meta = {
    visibility: "catalog",
    tags: [],
    source: { key: "fixture", locator: "fixture", license: "original", attributionKey: "fixture" },
  };
  for (const category of ["construct", "psionic-construct"]) {
    const e = {
      schemaVersion: 1,
      kind: "magic-item",
      id: "construct",
      name: "Construct fixture",
      revision: 1,
      ruleset: pin,
      metadata: meta,
      data: { category, price: { amount: 1000, denomination: "gp" } },
    };
    const s = {
      ...base,
      details: {
        ...base.details,
        craftedConstructs: [
          { inventoryEntryId: "owned", itemId: "construct", currentHp: 20, maximumHp: 30 },
        ],
      },
    };
    const command = { inventoryEntryId: "owned", repairHp: 5, workDay: 1 },
      wallet = { cp: 0, sp: 0, gp: 500, pp: 0 };
    const repaired = repairCraftedConstruct(s, e, command, wallet);
    expect(repaired).toMatchObject({
      repaired: 5,
      copperSpent: 25000,
      wallet: { gp: 250 },
      sheet: { details: { craftedConstructs: [{ currentHp: 25 }], magicCraftLastDay: 1 } },
    });
    expect(repairCraftedConstruct(repaired?.sheet, e, command, wallet)).toBeNull();
    expect(repairCraftedConstruct(s, e, { ...command, repairHp: 11 }, wallet)).toBeNull();
    expect(
      repairCraftedConstruct(s, e, { ...command, inventoryEntryId: "not-owned" }, wallet),
    ).toBeNull();
  }
});

it("refuses invalid crystal recharging and unauthorized construct repairs without payment", async () => {
  const { activateCraftedPsionicItem, repairCraftedConstruct, advancePsionicCraft } =
    await import("@/shared/rules-engine/dnd35-crafting");
  const crystal = {
    schemaVersion: 1,
    kind: "magic-item",
    id: "crystal",
    name: "Crystal",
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
    data: { category: "cognizance-crystal", price: { amount: 4000, denomination: "gp" } },
    extension: {
      dnd35PsionicCraftRecipe: {
        category: "cognizance-crystal",
        marketCopper: 400000,
        minimumManifester: 3,
        capacity: 3,
        powers: [],
      },
    },
  };
  const s = {
    ...base,
    details: {
      ...base.details,
      psionicItems: [
        {
          inventoryEntryId: "owned",
          itemId: "crystal",
          category: "cognizance-crystal",
          capacity: 3,
          remaining: 1,
          attunedMinute: 10,
        },
      ],
    },
  };
  const cmd = { inventoryEntryId: "owned", gameMinute: 10, rechargePoints: 1 };
  expect(activateCraftedPsionicItem(s, crystal, cmd, 1, () => 1)).toMatchObject({ remaining: 2 });
  for (const change of [
    { rechargePoints: -1 },
    { rechargePoints: 0 },
    { rechargePoints: 1.5 },
    { rechargePoints: 3 },
    { gameMinute: 9 },
    { gameMinute: undefined },
    { attuneMinute: 0 },
    { inventoryEntryId: "other" },
    { powerId: "power" },
    { rechargePoints: undefined },
  ]) {
    expect(activateCraftedPsionicItem(s, crystal, { ...cmd, ...change }, 1, () => 1)).toBeNull();
  }
  expect(
    activateCraftedPsionicItem(
      s,
      crystal,
      { inventoryEntryId: "owned", attuneMinute: 1 },
      1,
      () => 1,
    ),
  ).toBeNull();
  expect(activateCraftedPsionicItem(s, crystal, cmd, 2, () => 1)).toBeNull();
  const empty = {
    ...s,
    details: { ...s.details, psionics: { ...s.details.psionics, currentPowerPoints: 0 } },
  };
  expect(activateCraftedPsionicItem(empty, crystal, cmd, 1, () => 1)).toBeNull();
  const craft = {
    operationId: crypto.randomUUID(),
    itemId: "crystal",
    itemRevision: 1,
    sourceId: "psionic",
    stage: "start" as const,
    workDay: 1,
  };
  const wallet = { cp: 0, sp: 0, gp: 10000, pp: 0 };
  for (const change of [
    { itemRevision: 2 },
    { sourceId: "wizard" },
    { addEnchantment: true },
    { upgradeEntryId: "owned" },
    { workDay: 0 },
    { projectId: "fake" },
  ]) {
    expect(advancePsionicCraft(s, crystal, { ...craft, ...change }, wallet)).toBeNull();
  }
  expect(advancePsionicCraft(s, crystal, { ...craft, stage: "cancel" }, wallet)).toBeNull();
  const started = advancePsionicCraft(s, crystal, craft, wallet);
  expect(started).toMatchObject({ quantity: 0, days: 4 });
  expect(
    advancePsionicCraft(
      started?.sheet,
      crystal,
      { ...craft, stage: "cancel", projectId: craft.operationId },
      started!.wallet,
    ),
  ).toMatchObject({ quantity: 0, copperSpent: 0, sheet: { details: { magicCraftProjects: [] } } });
  const construct = {
    ...crystal,
    id: "construct",
    data: { ...crystal.data, category: "psionic-construct" },
  };
  const injured = {
    ...s,
    details: {
      ...s.details,
      craftedConstructs: [
        { inventoryEntryId: "owned", itemId: "construct", currentHp: 1, maximumHp: 30 },
      ],
    },
  };
  const repair = { inventoryEntryId: "owned", repairHp: 1, workDay: 1 };
  expect(
    repairCraftedConstruct(injured, construct, repair, { cp: 0, sp: 0, gp: 0, pp: 0 }),
  ).toBeNull();
  expect(
    repairCraftedConstruct(injured, construct, { ...repair, repairHp: 21 }, wallet),
  ).toBeNull();
  expect(repairCraftedConstruct(injured, construct, { ...repair, repairHp: 0 }, wallet)).toBeNull();
  expect(repairCraftedConstruct(injured, construct, { ...repair, workDay: 0 }, wallet)).toBeNull();
  expect(
    repairCraftedConstruct(
      { ...injured, details: { ...injured.details, feats: [] } },
      construct,
      repair,
      wallet,
    ),
  ).toBeNull();
});

it("commands an owned permanent construct with its reviewed natural attack profile", async () => {
  const { resolveCraftedConstructAttack } =
    await import("@/shared/rules-engine/dnd35-summon-actions");
  const id = crypto.randomUUID();
  const make = (itemId: string, category: string, hp: number) => ({
    actor: {
      ...base,
      details: {
        ...base.details,
        craftedConstructs: [{ inventoryEntryId: id, itemId, currentHp: hp, maximumHp: hp }],
      },
    },
    item: {
      schemaVersion: 1,
      kind: "magic-item",
      name: "Construct",
      id: itemId,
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
      data: { category, price: { amount: 1000, denomination: "gp" } },
    },
  });
  const command = {
    operationId: crypto.randomUUID(),
    expectedBranch: 0,
    casterId: "one",
    casterRevision: 1,
    targetId: "two",
    targetRevision: 1,
    summonId: id,
    encounterId: crypto.randomUUID(),
    encounterVersion: 1,
    craftedCommand: { ownerDistanceFeet: 60, targetDistanceFeet: 10, canSeeAndHear: true },
  };
  const { actor, item } = make("srd35-crafted-psion-killer", "psionic-construct", 112);
  const strike = resolveCraftedConstructAttack(
    actor,
    base,
    item,
    { ...command, fullNaturalAttack: true },
    (n) => (n === 20 ? 10 : n),
  );
  expect(strike).toMatchObject({
    hit: true,
    damage: 60,
    remainingHp: 20,
    casterSheet: { details: { craftedConstructs: [{ lastActedVersion: 1, combatRounds: 1 }] } },
  });
  expect(
    resolveCraftedConstructAttack(strike?.casterSheet, base, item, command, () => 1),
  ).toBeNull();
  expect(
    resolveCraftedConstructAttack(
      actor,
      base,
      item,
      { ...command, craftedCommand: undefined },
      () => 1,
    ),
  ).toBeNull();
  expect(
    resolveCraftedConstructAttack(
      actor,
      base,
      item,
      { ...command, craftedCommand: { ...command.craftedCommand, ownerDistanceFeet: 61 } },
      () => 1,
    ),
  ).toBeNull();
  expect(
    resolveCraftedConstructAttack(actor, base, { ...item, id: "fake" }, command, () => 1),
  ).toBeNull();
  const clay = make("srd35-crafted-clay-golem", "construct", 90);
  const lost = resolveCraftedConstructAttack(clay.actor, base, clay.item, command, () => 1);
  expect(lost).toMatchObject({
    berserk: true,
    hit: false,
    damage: 0,
    casterSheet: { details: { craftedConstructs: [{ berserk: true }] } },
  });
  expect(
    resolveCraftedConstructAttack(
      lost?.casterSheet,
      base,
      clay.item,
      { ...command, encounterVersion: 2 },
      () => 20,
    ),
  ).toBeNull();
  expect(
    resolveCraftedConstructAttack(clay.actor, base, clay.item, command, (n) => (n === 20 ? 10 : n)),
  ).toMatchObject({
    hit: true,
    damage: 27,
    berserk: false,
    targetSheet: { details: { combat: { hitPoints: { cursedWound: 27 } } } },
  });
  const battle = { round: 2, order: [{ characterId: "one" }, { characterId: "two" }] };
  const prepared = resolveCraftedConstructAttack(
    clay.actor,
    base,
    clay.item,
    command,
    (n) => (n === 20 ? 10 : n),
    battle,
  );
  const hasted = resolveCraftedConstructAttack(
    prepared?.casterSheet,
    base,
    clay.item,
    {
      ...command,
      encounterVersion: 3,
      fullNaturalAttack: true,
      craftedCommand: { ...command.craftedCommand, hasteDay: 1 },
    },
    (n) => (n === 20 ? 10 : n),
    battle,
  );
  expect(hasted).toMatchObject({
    hasteUntilVersion: 9,
    attacks: [{ hit: true }, { hit: true }, { hit: true }],
  });
  expect(
    resolveCraftedConstructAttack(
      hasted?.casterSheet,
      base,
      clay.item,
      {
        ...command,
        encounterVersion: 5,
        craftedCommand: { ...command.craftedCommand, hasteDay: 1 },
      },
      (n) => n,
      battle,
    ),
  ).toBeNull();
  const buffed = {
    ...base,
    details: {
      ...base.details,
      conditions: [
        {
          conditionId: "magic-modifier",
          sourceId: "fixture-buff",
          spellCasterLevel: 8,
          spellEncounterId: command.encounterId,
          spellExpiresRound: 5,
          spellModifier: { statistic: "armorClass.normal", type: "deflection", amount: 1 },
        },
      ],
    },
  };
  const dispel = resolveCraftedConstructAttack(
    actor,
    buffed,
    item,
    { ...command, craftedCommand: { ...command.craftedCommand, dispel: true } },
    (n) => (n === 20 ? 10 : n),
    battle,
  );
  expect(dispel).toMatchObject({
    dispelChecks: [{ sourceId: "fixture-buff", dc: 19, success: true }],
    targetSheet: { details: { conditions: [] } },
  });
  expect(
    resolveCraftedConstructAttack(
      dispel?.casterSheet,
      buffed,
      item,
      {
        ...command,
        encounterVersion: 2,
        craftedCommand: { ...command.craftedCommand, dispel: true },
      },
      (n) => n,
      battle,
    ),
  ).toBeNull();
});

it("reviews the epic resistance cloak as a continuous equipped resistance effect", async () => {
  const { reviewedWondrousEffects } = await import("@/shared/rules-engine/dnd35-crafting");
  expect(reviewedWondrousEffects("ec-epic-resistance-cloak-plus-six")).toEqual(
    ["fortitude", "reflex", "will"].map((save) => ({
      statistic: "save." + save,
      type: "resistance",
      amount: 6,
    })),
  );
  expect(reviewedWondrousEffects("srd35-wondrous-cloak-of-resistance-plus-8")).toEqual([]);
  expect(reviewedWondrousEffects("srd35-wondrous-amulet-of-natural-armor-plus-2")).toHaveLength(2);
});

it("activates original epic warding rods and charged staffs with nonstacking deflection", async () => {
  const { activateEpicWardingItem } = await import("@/shared/rules-engine/dnd35-magic-items");
  const s = {
    ...base,
    details: {
      ...base.details,
      spellcasting: base.details!.spellcasting!.map((x) => ({ ...x, sourceId: "cleric" })),
    },
  };
  const enc = { ...clock, round: 1 };
  const make = (family: string) => ({
    schemaVersion: 1,
    kind: "magic-item",
    name: "Warding",
    id: "ec-epic-warding-" + family,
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
    data: {
      category: family,
      price: { amount: 300000, denomination: "gp" },
      ...(family === "staff" ? { maximumCharges: 50 } : {}),
    },
    extension: { dnd35EpicRecipe: true },
  });
  for (const family of ["rod", "staff"]) {
    const item = make(family);
    const request = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: "hero",
      expectedRevision: 1,
      inventoryEntryId: "owned",
      itemId: item.id,
      itemRevision: 1,
      encounterId: enc.encounterId,
      encounterVersion: enc.version,
    };
    const got = activateEpicWardingItem(s, item, request, 1, enc);
    expect(got).toMatchObject({
      deflectionBonus: 5,
      expiresRound: 211,
      ...(family === "staff" ? { chargesRemaining: 49 } : {}),
    });
    const statistics = campaignRulesEngine.evaluate(pin, got?.sheet)?.statistics;
    expect(statistics?.find((x) => x.key === "armorClass.normal")?.value).toBe(
      (campaignRulesEngine.evaluate(pin, s)?.statistics.find((x) => x.key === "armorClass.normal")
        ?.value ?? 0) + 5,
    );
    expect(activateEpicWardingItem(s, item, request, 2, enc)).toBeNull();
    expect(
      activateEpicWardingItem(s, item, { ...request, encounterVersion: 5 }, 1, enc),
    ).toBeNull();
    expect(expireEncounterSpellEffects(got?.sheet, enc.encounterId, 211, false)).toMatchObject({
      details: { conditions: [] },
    });
    if (family === "staff") expect(activateEpicWardingItem(base, item, request, 1, enc)).toBeNull();
  }
});

it("requires a server-rolled construct body craft check for reviewed golems", async () => {
  const { constructBodyCheck } = await import("@/shared/rules-engine/dnd35-crafting");
  const s = {
    ...base,
    skillRankHalves: [{ skillId: "craft-sculpting", halves: 10 }],
    details: { ...base.details, skillRulesMode: "core-class" as const },
  };
  const command = {
    operationId: crypto.randomUUID(),
    stage: "start",
    bodyCraft: { skillId: "craft-sculpting", toolQuality: "ordinary" as const, take10: false },
  };
  expect(constructBodyCheck(s, "srd35-crafted-clay-golem", command, () => 20)).toMatchObject({
    success: true,
    difficulty: 15,
  });
  expect(constructBodyCheck(s, "srd35-crafted-psion-killer", command, () => 20)).toMatchObject({
    success: true,
    difficulty: 20,
  });
  expect(constructBodyCheck(s, "srd35-crafted-psion-killer", command, () => 1)).toBeNull();
  expect(
    constructBodyCheck(
      s,
      "srd35-crafted-clay-golem",
      { ...command, bodyCraft: undefined },
      () => 20,
    ),
  ).toBeNull();
  expect(
    constructBodyCheck(
      s,
      "srd35-crafted-clay-golem",
      { ...command, bodyCraft: { ...command.bodyCraft, skillId: "craft-alchemy" } },
      () => 20,
    ),
  ).toBeNull();
  expect(
    constructBodyCheck(
      s,
      "srd35-crafted-clay-golem",
      { ...command, stage: "work", bodyCraft: undefined },
      () => 1,
    ),
  ).toMatchObject({ success: true });
});

it("mends owned damaged magical and psionic equipment at half creation cost", async () => {
  const { advanceMagicCraft, advancePsionicCraft } =
    await import("@/shared/rules-engine/dnd35-crafting");
  const s = { ...base, details: { ...base.details, weaponDamage: [{ key: "owned", damage: 3 }] } };
  const def = {
    schemaVersion: 1,
    kind: "magic-item",
    id: "fixture-mend",
    name: "Weapon",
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
    data: { category: "weapon", price: { amount: 2000, denomination: "gp" } },
    extension: {
      dnd35CraftRecipe: {
        family: "weapon",
        basePriceCopper: 200000,
        minimumCasterLevel: 5,
        prerequisites: [],
      },
    },
  };
  const cmd = {
    operationId: crypto.randomUUID(),
    itemId: def.id,
    itemRevision: 1,
    sourceId: "wizard",
    stage: "start" as const,
    workDay: 1,
    upgradeEntryId: "owned",
    mend: true as const,
  };
  const wallet = { cp: 0, sp: 0, gp: 10000, pp: 0 };
  const mended = advanceMagicCraft(s, def, cmd, wallet, { id: "owned", definition: def });
  expect(mended).toMatchObject({
    quantity: 0,
    mended: true,
    experienceSpent: 40,
    copperSpent: 50000,
    days: 1,
    sheet: { details: { weaponDamage: [] } },
  });
  expect(
    advanceMagicCraft(
      mended?.sheet,
      def,
      { ...cmd, operationId: crypto.randomUUID(), workDay: 2 },
      wallet,
      { id: "owned", definition: def },
    ),
  ).toBeNull();
  expect(advanceMagicCraft(s, def, cmd, wallet)).toBeNull();
  const psiDef = {
    ...def,
    data: { ...def.data, category: "psionic-arms-and-armor" },
    extension: {
      dnd35PsionicCraftRecipe: {
        category: "arms-and-armor",
        marketCopper: 200000,
        minimumManifester: 5,
        powers: [],
      },
    },
  };
  expect(
    advancePsionicCraft(s, psiDef, { ...cmd, sourceId: "psionic" }, wallet, {
      id: "owned",
      definition: psiDef,
    }),
  ).toMatchObject({
    quantity: 0,
    mended: true,
    experienceSpent: 40,
    copperSpent: 50000,
    sheet: { details: { weaponDamage: [] } },
  });
  expect(
    advancePsionicCraft(
      { ...s, details: { ...s.details, weaponDamage: [{ key: "owned", damage: 1000000 }] } },
      psiDef,
      { ...cmd, sourceId: "psionic" },
      wallet,
      { id: "owned", definition: psiDef },
    ),
  ).toBeNull();
});

it("applies permanent construct damage reduction, magic immunity, and clay acid healing", async () => {
  const { applyCraftedConstructInjury } = await import("@/shared/rules-engine/dnd35-crafting");
  const item = (id: string, category: string) => ({
    schemaVersion: 1,
    kind: "magic-item",
    id,
    name: id,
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
    data: { category, price: { amount: 1000, denomination: "gp" } },
  });
  const clay = item("srd35-crafted-clay-golem", "construct"),
    killer = item("srd35-crafted-psion-killer", "psionic-construct");
  const actor = (id: string, hp: number, max: number) => ({
    ...base,
    details: {
      ...base.details,
      craftedConstructs: [{ inventoryEntryId: "owned", itemId: id, currentHp: hp, maximumHp: max }],
    },
  });
  const injury = { amount: 20, type: "slashing", source: "ordinary", confirmed: true as const };
  expect(
    applyCraftedConstructInjury(actor(clay.id, 80, 90), clay, "owned", injury, () => 1),
  ).toMatchObject({ damage: 10, currentHp: 70 });
  expect(
    applyCraftedConstructInjury(
      actor(clay.id, 80, 90),
      clay,
      "owned",
      { ...injury, adamantine: true, type: "bludgeoning" },
      () => 1,
    ),
  ).toMatchObject({ damage: 20, currentHp: 60 });
  expect(
    applyCraftedConstructInjury(
      actor(clay.id, 80, 90),
      clay,
      "owned",
      { ...injury, type: "acid", source: "magic", amount: 60 },
      () => 1,
    ),
  ).toMatchObject({ damage: 0, healed: 10, temporaryHp: 10, currentHp: 90 });
  expect(
    applyCraftedConstructInjury(
      actor(killer.id, 112, 112),
      killer,
      "owned",
      { ...injury, type: "fire", source: "psionic", resistanceApplies: true },
      () => 1,
    ),
  ).toMatchObject({ damage: 0, currentHp: 112 });
  expect(
    applyCraftedConstructInjury(
      actor(clay.id, 80, 90),
      clay,
      "owned",
      { ...injury, source: "disintegrate" },
      (n) => n,
    ),
  ).toMatchObject({
    damage: 12,
    currentHp: 68,
    sheet: { details: { craftedConstructs: [{ slowedRounds: 6 }] } },
  });
  expect(
    applyCraftedConstructInjury(actor(clay.id, 5, 90), clay, "owned", injury, () => 1),
  ).toMatchObject({ destroyed: true, currentHp: 0 });
});

it("anchors an owned immovable rod and resolves release, load and DC 30 pushes", async () => {
  const { activateImmovableRod } = await import("@/shared/rules-engine/dnd35-magic-items");
  const item = {
    schemaVersion: 1,
    kind: "magic-item",
    id: "srd35-rod-rod-of-immovable",
    name: "Immovable Rod",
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
    data: { category: "rod", price: { amount: 5000, denomination: "gp" } },
  };
  const s = {
    ...base,
    abilityScores: { ...base.abilityScores, str: 30 },
    details: {
      ...base.details,
      equipment: { equipped: [{ slot: "hand", inventoryEntryId: "rod" }] },
      featContext: { tacticalPosition: { encounterId: clock.encounterId, x: 0, y: 0 } },
    },
  };
  const cmd = {
    operationId: crypto.randomUUID(),
    expectedBranch: 0,
    characterId: "hero",
    expectedRevision: 1,
    inventoryEntryId: "rod",
    itemId: item.id,
    itemRevision: 1,
    encounterId: clock.encounterId,
    encounterVersion: clock.version,
  };
  const anchor = { ...cmd, immovableRod: { action: "anchor", heightFeet: 5, confirmed: true } };
  const got = activateImmovableRod(s, item, anchor, 1, clock, () => 20);
  expect(got).toMatchObject({ anchored: true, rod: { x: 0, y: 0, heightFeet: 5, loadPounds: 0 } });
  expect(activateImmovableRod(got?.sheet, item, anchor, 1, clock, () => 20)).toBeNull();
  const later = { ...clock, version: clock.version + 2 },
    after = { ...cmd, encounterVersion: later.version };
  const push = { ...after, immovableRod: { action: "push", dx: 2, dy: 0, confirmed: true } };
  expect(activateImmovableRod(got?.sheet, item, push, 1, later, () => 20)).toMatchObject({
    rod: { x: 2 },
    check: { dc: 30, success: true },
  });
  expect(activateImmovableRod(got?.sheet, item, push, 1, later, () => 1)).toMatchObject({
    rod: { x: 0 },
    check: { success: false },
  });
  expect(
    activateImmovableRod(
      got?.sheet,
      item,
      { ...after, immovableRod: { action: "load", loadPounds: 8000, confirmed: true } },
      1,
      later,
      () => 1,
    ),
  ).toMatchObject({ anchored: true, rod: { loadPounds: 8000 } });
  expect(
    activateImmovableRod(
      got?.sheet,
      item,
      { ...after, immovableRod: { action: "load", loadPounds: 8001, confirmed: true } },
      1,
      later,
      () => 1,
    ),
  ).toMatchObject({ anchored: false });
  expect(
    activateImmovableRod(
      got?.sheet,
      item,
      { ...after, immovableRod: { action: "release", confirmed: true } },
      1,
      later,
      () => 1,
    ),
  ).toMatchObject({ anchored: false });
});

it("uses a held Staff of Charming with real save, charges, immunity and long duration", async () => {
  const { resolveCharmingStaff } = await import("@/shared/rules-engine/dnd35-magic-items");
  const { advanceElapsedAlchemy } = await import("@/shared/rules-engine/dnd35-alchemy-use");
  const item = {
    schemaVersion: 1,
    kind: "magic-item",
    id: "srd35-staff-staff-of-charming",
    name: "Staff of Charming",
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
    data: { category: "staff", maximumCharges: 50, price: { amount: 16500, denomination: "gp" } },
  };
  const s = {
    ...base,
    details: {
      ...base.details,
      equipment: { equipped: [{ slot: "hand", inventoryEntryId: "staff" }] },
      featContext: { tacticalPosition: { encounterId: clock.encounterId, x: 0, y: 0 } },
    },
  };
  const t = {
    ...base,
    details: {
      ...base.details,
      combat: { ...base.details?.combat, savingThrows: { will: { base: 0 } } },
      featContext: { tacticalPosition: { encounterId: clock.encounterId, x: 1, y: 0 } },
    },
  };
  const enc = { ...clock, round: 1 },
    cmd = {
      characterId: "hero",
      targetId: "enemy",
      encounterId: enc.encounterId,
      encounterVersion: enc.version,
      staffCharm: {
        inventoryEntryId: "staff",
        itemRevision: 1,
        spellId: "charm-person" as const,
        threatened: false,
      },
    };
  const res = resolveCharmingStaff(s, t, item, cmd, enc, () => 1);
  expect(res).toMatchObject({
    result: { charmed: true, chargesRemaining: 49, save: { success: false } },
    targetSheet: { details: { conditions: [{ charmCasterId: "hero" }] } },
  });
  const ended = expireEncounterSpellEffects(res?.targetSheet, enc.encounterId, 2, true);
  expect(ended).toMatchObject({ details: { conditions: [{ charmCasterId: "hero" }] } });
  const duration = res?.result.durationRounds ?? 0;
  expect(advanceElapsedAlchemy(ended, duration, () => 1)).toMatchObject({
    details: { conditions: [] },
  });
  expect(
    resolveCharmingStaff(
      s,
      t,
      item,
      { ...cmd, staffCharm: { ...cmd.staffCharm, spellId: "charm-monster" } },
      enc,
      () => 20,
    ),
  ).toMatchObject({ result: { charmed: false, chargesRemaining: 48, save: { success: true } } });
});

it("resolves weapon attacks against permanent constructs at their own AC and HP", async () => {
  const { craftedConstructCombatTarget, persistCraftedConstructTarget } =
    await import("@/shared/rules-engine/dnd35-crafting");
  for (const [kind, hp, ac] of [
    ["clay-golem", 90, 22],
    ["psion-killer", 112, 28],
  ] as const) {
    const item = {
      schemaVersion: 1,
      kind: "magic-item",
      id: "srd35-crafted-" + kind,
      name: kind,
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
      data: { category: kind === "clay-golem" ? "construct" : "psionic-construct" },
    };
    const owner = {
      ...base,
      details: {
        ...base.details,
        craftedConstructs: [
          { inventoryEntryId: "construct", itemId: item.id, currentHp: hp, maximumHp: hp },
        ],
      },
    };
    const target = craftedConstructCombatTarget(owner, item, "construct");
    const attacker = {
      ...base,
      details: {
        ...base.details,
        combat: {
          ...base.details?.combat,
          attacks: [{ ...base.details!.combat!.attacks![0], attackBonuses: [30], damage: "2d8+5" }],
        },
      },
    };
    const input = { attacker, target, attackId: "sword", attackIndex: 0 };
    const hit = campaignCombatEngine.attack(pin, input, (n) => n);
    expect(hit).toMatchObject({
      hit: true,
      critical: false,
      armorClass: ac,
      damage: 11,
      damageReduced: 10,
    });
    expect(persistCraftedConstructTarget(owner, "construct", hit?.targetSheet)).toMatchObject({
      details: {
        craftedConstructs: [{ currentHp: hp - 11 }],
        combat: { hitPoints: { current: 80 } },
      },
    });
    expect(craftedConstructCombatTarget(owner, item, "unknown")).toBeNull();
  }
});

it("records actual failed spell exposures and applies temporary ability changes to feat mechanics", () => {
  const s = { ...base, details: { ...base.details, featContext: { spelltouchedEnabled: true } } };
  for (const result of [
    { save: { success: true } },
    {},
    { save: { success: false }, resisted: true },
    { save: { success: false }, attackHit: false },
    { save: { success: false }, arcaneFailure: { failed: true } },
    { save: { success: false }, conditionFailure: { failed: true } },
  ]) {
    expect(recordFifthSixthSpellExposure(s, "fireball", result, true)).toEqual(s);
  }
  expect(recordFifthSixthSpellExposure(s, "unknown", { save: { success: false } }, true)).toEqual(
    s,
  );
  expect(
    recordFifthSixthSpellExposure(bare, "fireball", { save: { success: false } }, true),
  ).toEqual(bare);
  const exposed = recordFifthSixthSpellExposure(
    s,
    "fireball",
    { save: { success: false } },
    true,
  ) as Classic;
  expect(fifthSixthEligibility(exposed, "controlled-immolation")?.status).toBe("met");
  expect(
    recordFifthSixthSpellExposure(exposed, "fireball", { save: { success: false } }, true),
  ).toEqual(exposed);
  expect(recordFifthSixthSpellExposure(exposed, "lightning-bolt", {}, false)).toMatchObject({
    details: { featContext: { spellExposure: ["fireball", "lightning-bolt"] } },
  });
  const weakened = {
    ...base,
    details: {
      ...base.details,
      conditions: [{ conditionId: "entangled" }],
      abilities: { damage: { cha: 4 } },
    },
  } as Classic;
  expect(opportunityAllowance(weakened, false, 4)).toBe(3);
  expect(
    campaignRulesEngine
      .evaluate(pin, weakened)
      ?.statistics.find((x) => x.key === "combat.opportunity-attacks")?.value,
  ).toBe(3);
  expect(conductivityReaction(weakened, 20, 5, 0, () => 1)?.dc).toBe(18);
});
