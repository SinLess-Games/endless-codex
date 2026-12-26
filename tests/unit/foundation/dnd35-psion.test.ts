import { expect, it } from "vitest";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import {
  psionProfile,
  psionPowerLevel,
  updatePsion,
  verifiedPsion,
  psicrystalProfile,
  psicrystalBonuses,
  psionCatalog,
} from "@/shared/rules-engine/dnd35-psion";
import { classicMinimumExperience } from "@/shared/rules-engine/dnd35-progression";
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 10, dex: 12, con: 14, int: 18, wis: 10, cha: 10 },
  details: { identity: { raceId: "human", languages: ["common"] } },
};
const cmd = {
  operationId: "00000000-0000-4000-8000-000000000001",
  expectedBranch: 0,
  characterId: "one",
  expectedRevision: 1,
};
const run = (
  s: unknown,
  action: string,
  extra: Record<string, unknown> = {},
  clock?: { status: string },
) => updatePsion(s, { ...cmd, action, ...extra }, clock, () => 12);
const level = (n: number) => {
  let s: unknown = base;
  for (let i = 1; i <= n; i++) {
    s = run(
      { ...(s as object), experience: classicMinimumExperience(i) },
      "advance",
      i === 1 ? { discipline: "psychometabolism" } : {},
    );
    if (!s) throw Error("advance " + i);
  }
  return s as Extract<
    NonNullable<ReturnType<typeof updatePsion>>,
    { system: CampaignSystem.Dnd35 }
  >;
};
it("matches all psion levels and Intelligence reserve calculations", () => {
  expect(psionCatalog).toHaveLength(9);
  expect(psionProfile(20, 18)).toMatchObject({
    basePoints: 343,
    bonusPoints: 40,
    maximumPoints: 383,
    powersKnown: 36,
    maximumPowerLevel: 9,
    baseAttack: 10,
    will: 12,
    bonusFeats: [1, 5, 10, 15, 20],
  });
  expect(psionProfile(1, 18)).toMatchObject({ maximumPoints: 4, powersKnown: 3 });
  for (const x of [0, 21, 1.1]) expect(psionProfile(x, 18)).toBeNull();
  expect(run(base, "advance")).toBeNull();
  expect(run(base, "advance", { discipline: "psychometabolism" }, { status: "active" })).toBeNull();
  const s = level(20);
  expect(verifiedPsion(s)?.level).toBe(20);
  expect(s.details?.psionics).toMatchObject({
    maximumPowerPoints: 383,
    currentPowerPoints: 383,
    ability: "int",
  });
  expect(s.details?.combat).toMatchObject({
    baseAttackBonus: 10,
    savingThrows: { will: { base: 12 } },
  });
  expect(run(s, "advance")).toBeNull();
});
it("enforces discipline and power rank access, feats and reviewed point spending", () => {
  const s = level(5);
  expect(psionPowerLevel("srd35-power-animal-affinity", "psychometabolism")).toBe(2);
  expect(psionPowerLevel("srd35-power-animal-affinity", "telepathy")).toBeNull();
  expect(run(s, "learn", { powerIds: ["srd35-power-anchored-navigation"] })).toBeNull();
  expect(
    run(s, "learn", { powerIds: ["srd35-power-body-adjustment", "srd35-power-body-adjustment"] }),
  ).toBeNull();
  const learned = run(s, "learn", {
    powerIds: ["srd35-power-body-adjustment", "srd35-power-animal-affinity"],
  });
  expect(learned).toMatchObject({
    details: {
      psionics: {
        powers: [
          { powerId: "srd35-power-body-adjustment", level: 3 },
          { powerId: "srd35-power-animal-affinity", level: 2 },
        ],
      },
    },
  });
  expect(
    run(learned, "manifest", {
      powerId: "srd35-power-animal-affinity",
      points: 3,
      confirmed: true,
    }),
  ).toBeNull();
  expect(
    run(learned, "manifest", {
      powerId: "srd35-power-body-adjustment",
      points: 7,
      confirmed: true,
    }),
  ).toBeNull();
  const healed = run(
    {
      ...learned,
      details: {
        ...s.details,
        psionics: (learned as typeof s).details?.psionics,
        combat: { ...s.details?.combat, hitPoints: { current: 4, maximum: 30, nonlethal: 3 } },
      },
    },
    "manifest",
    { powerId: "srd35-power-body-adjustment", points: 5, confirmed: true },
  );
  expect(healed).toMatchObject({
    details: {
      psionics: { currentPowerPoints: 30 },
      combat: { hitPoints: { current: 16, nonlethal: 0 } },
    },
  });
  const recovered = run(healed, "recover", { gameDay: 1, confirmed: true });
  expect(recovered).toMatchObject({
    details: { psionics: { currentPowerPoints: 35, psionicFocus: false } },
  });
  expect(run(recovered, "recover", { gameDay: 1, confirmed: true })).toBeNull();
  expect(run(s, "choose-feat", { bonusLevel: 1, featId: "psionic-affinity" })).toBeNull();
  const talent = run(s, "choose-feat", { bonusLevel: 1, featId: "psionic-talent" });
  expect(talent).toMatchObject({ details: { psionics: { maximumPowerPoints: 37 } } });
  expect(run(talent, "choose-feat", { bonusLevel: 1, featId: "psicrystal-affinity" })).toBeNull();
  const expanded = run(talent, "choose-feat", {
    bonusLevel: 5,
    featId: "expanded-knowledge",
    powerId: "srd35-power-energy-missile",
  });
  expect(expanded).toMatchObject({
    details: {
      psionics: {
        powers: [{ powerId: "srd35-power-energy-missile", sourceId: "expanded-knowledge" }],
      },
    },
  });
});
it("gates crystal creation and proximity-sensitive bonuses and abilities", () => {
  const s = level(15);
  expect(run(s, "create-crystal", { personality: "hero", language: "common" })).toBeNull();
  const f = run(s, "choose-feat", { bonusLevel: 1, featId: "psicrystal-affinity" });
  expect(run(f, "create-crystal", { personality: "hero", language: "unknown" })).toBeNull();
  const c = run(f, "create-crystal", { personality: "hero", language: "common" }) as typeof s;
  expect(psicrystalProfile(c)).toMatchObject({
    naturalArmor: 7,
    intelligence: 13,
    flight: true,
    powerResistance: 20,
    channelPower: true,
  });
  expect(psicrystalBonuses(c, "save.fortitude")).toEqual({ psicrystalPersonality: 2 });
  expect(psicrystalBonuses(c, "skill.listen")).toEqual({ psicrystalAlertness: 2 });
  const fly = run(c, "crystal-flight", { confirmed: true }) as typeof s;
  expect(psicrystalProfile(fly)?.flySpeed).toBe(50);
  const away = run(fly, "crystal-distance", { distanceFeet: 5281, confirmed: true }) as typeof s;
  expect(psicrystalBonuses(away, "save.fortitude")).toEqual({});
  expect(run(away, "create-crystal", { personality: "hero", language: "common" })).toBeNull();
  expect(pin.system).toBe("dnd-3.5");
});

it("handles personal purification and metapsionic costs, focus, and resource denial", () => {
  const s = level(10);
  const learned = run(s, "learn", {
    powerIds: ["srd35-power-body-adjustment", "srd35-power-body-purification"],
  }) as typeof s;
  const injured = {
    ...learned,
    details: {
      ...learned.details,
      abilities: { damage: { str: 6 }, drain: { str: 2 } },
      combat: { ...learned.details?.combat, hitPoints: { current: 10, maximum: 40 } },
    },
  };
  expect(
    run(injured, "manifest", {
      powerId: "srd35-power-body-purification",
      points: 7,
      ability: "str",
      confirmed: true,
    }),
  ).toMatchObject({ details: { abilities: { damage: { str: 2 }, drain: { str: 2 } } } });
  for (const extra of [
    { points: 4 },
    { points: 11 },
    { ability: undefined },
    { confirmed: undefined },
    { metapsionic: "empower-power" },
  ])
    expect(
      run(injured, "manifest", {
        powerId: "srd35-power-body-purification",
        points: 5,
        ability: "str",
        confirmed: true,
        ...extra,
      }),
    ).toBeNull();
  const f = run(injured, "choose-feat", { bonusLevel: 1, featId: "empower-power" }) as typeof s;
  const focused = {
    ...f,
    details: { ...f.details, psionics: { ...f.details?.psionics, psionicFocus: true } },
  };
  const m = {
    powerId: "srd35-power-body-adjustment",
    points: 7,
    confirmed: true,
    metapsionic: "empower-power",
  };
  expect(run(f, "manifest", m)).toBeNull();
  expect(run(focused, "manifest", m)).toMatchObject({
    details: {
      psionics: { psionicFocus: false, currentPowerPoints: 101 },
      combat: { hitPoints: { current: 28 } },
    },
  });
  const body = run(s, "choose-feat", { bonusLevel: 1, featId: "psionic-body" }) as typeof s;
  expect(body.details?.combat?.hitPoints?.maximum).toBe(
    (s.details?.combat?.hitPoints?.maximum ?? 0) + 2,
  );
  expect(run(body, "choose-feat", { bonusLevel: 5, featId: "combat-manifestation" })).toMatchObject(
    {
      details: {
        combat: { hitPoints: { maximum: (s.details?.combat?.hitPoints?.maximum ?? 0) + 4 } },
      },
    },
  );
});
it("uses crystal construct defense, skills, focus, grid movement, and reviewed powers", async () => {
  const { resolveCrystalDelivery } = await import("@/shared/rules-engine/dnd35-psion");
  const { expireEncounterSpellEffects } = await import("@/shared/rules-engine/spell-expiration");
  const s = level(15);
  const f = run(s, "choose-feat", { bonusLevel: 1, featId: "psicrystal-affinity" });
  const g = run(f, "choose-feat", { bonusLevel: 5, featId: "psicrystal-containment" });
  const l = run(g, "learn", {
    powerIds: ["srd35-power-vigor", "srd35-power-dissipating-touch", "srd35-power-energy-ray"],
  });
  const c = run(l, "create-crystal", {
    personality: "single-minded",
    language: "common",
  }) as typeof s;
  const r = (x: unknown, action: string, extra: Record<string, unknown> = {}, n = 20) =>
    updatePsion(x, { ...cmd, action, confirmed: true, ...extra }, undefined, () => n);
  expect(
    r(c, "crystal-save", { saveKind: "fortitude", effect: "poison", dc: 99, damage: 50 }),
  ).toMatchObject({
    details: { psion: { psicrystal: { lastSave: { immune: true, damage: 0 } } } },
  });
  expect(
    r(c, "crystal-save", { saveKind: "reflex", dc: 99, saveForHalf: true, damage: 30 }, 1),
  ).toMatchObject({
    details: { psion: { psicrystal: { lastSave: { damage: 7, success: false } } } },
  });
  expect(r(c, "crystal-resistance", { manifesterLevel: 2 }, 1)).toMatchObject({
    details: { psion: { psicrystal: { lastResistance: { resisted: true } } } },
  });
  expect(r(c, "crystal-skill", { skillId: "search", dc: 10 })).toMatchObject({
    details: { psion: { psicrystal: { lastSkill: { modifier: 5 } } } },
  });
  expect(r(c, "crystal-skill", { skillId: "climb", dc: 10 })).toBeNull();
  const walking = r(c, "crystal-propel") as typeof c;
  expect(r(walking, "crystal-skill", { skillId: "climb", dc: 20, take10: true })).toMatchObject({
    details: { psion: { psicrystal: { lastSkill: { roll: 10, modifier: 10, success: true } } } },
  });
  expect(
    r(c, "crystal-communicate", {
      communicationMode: "speech",
      message: "Hello",
      target: "npc",
      targetLanguage: true,
      targetDistance: 31,
    }),
  ).toBeNull();
  expect(
    r(c, "crystal-communicate", { communicationMode: "link", message: "Hello" }),
  ).toMatchObject({
    details: { psion: { psicrystal: { lastCommunication: { message: "Hello" } } } },
  });
  const focused = r(c, "crystal-focus") as typeof c;
  expect(focused.details?.psion?.psicrystal?.focus).toBe(true);
  expect(r(focused, "crystal-focus")).toBeNull();
  expect(r(focused, "crystal-spend-focus", { dc: 20 })).toMatchObject({
    details: { psion: { psicrystal: { focus: false, lastSkill: { roll: 15 } } } },
  });
  const enc = "00000000-0000-4000-8000-000000000002";
  const clock = {
    status: "active",
    encounterId: enc,
    version: 1,
    round: 1,
    order: [{ characterId: "one" }],
    turn: 0,
  };
  const e = (x: unknown, action: string, extra: Record<string, unknown> = {}, version = 1) =>
    updatePsion(
      x,
      { ...cmd, action, confirmed: true, encounterId: enc, encounterVersion: version, ...extra },
      { ...clock, version },
      () => 20,
    );
  const positioned = e(walking, "crystal-position", {
    position: { x: 0, y: 0 },
    masterPosition: { x: 0, y: 0 },
  });
  expect(
    e(positioned, "crystal-move", { movementMode: "walk", path: [{ x: 2, y: 0 }] }),
  ).toBeNull();
  const moved = e(positioned, "crystal-move", {
    movementMode: "walk",
    path: [
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ],
  }) as typeof c;
  expect(moved.details?.psion?.psicrystal?.distanceFeet).toBe(10);
  expect(e(moved, "crystal-move", { movementMode: "walk", path: [{ x: 3, y: 0 }] })).toBeNull();
  const vigor = e(positioned, "crystal-vigor", { points: 2, shareMode: "both" }) as typeof c;
  expect(vigor.details?.psion?.psicrystal?.temporaryHp).toBe(10);
  expect(vigor.details?.combat?.hitPoints?.temporary).toBe(10);
  expect(
    e(vigor, "crystal-position", { position: { x: 2, y: 0 }, masterPosition: { x: 0, y: 0 } }, 2),
  ).toMatchObject({ details: { psion: { psicrystal: { temporaryHp: 0 } } } });
  expect(expireEncounterSpellEffects(vigor, enc, 151, false)).toMatchObject({
    details: { psion: { psicrystal: { temporaryHp: 0 } }, combat: { hitPoints: { temporary: 0 } } },
  });
  const charged = e(positioned, "crystal-touch-charge", { points: 2 }) as typeof c;
  expect(charged.details?.psion?.psicrystal?.heldTouch?.points).toBe(2);
  const target = {
    ...s,
    details: {
      ...s.details,
      combat: { ...s.details?.combat, hitPoints: { maximum: 30, current: 30 } },
    },
  };
  const delivery = {
    ...cmd,
    targetId: "two",
    targetRevision: 1,
    encounterId: enc,
    encounterVersion: 2,
    mode: "touch",
    confirmed: true,
    distanceFeet: 0,
  };
  const miss = resolveCrystalDelivery(
    charged,
    target,
    delivery,
    { ...clock, version: 2 },
    10,
    0,
    () => 1,
  );
  expect(miss).toMatchObject({
    hit: false,
    damage: 0,
    sheet: { details: { psion: { psicrystal: { heldTouch: { points: 2 } } } } },
  });
  const hit = resolveCrystalDelivery(
    charged,
    target,
    delivery,
    { ...clock, version: 2 },
    10,
    0,
    (sides) => sides,
  );
  expect(hit).toMatchObject({
    hit: true,
    damage: 12,
    targetSheet: { details: { combat: { hitPoints: { current: 18 } } } },
  });
  const channel = resolveCrystalDelivery(
    positioned,
    target,
    {
      ...delivery,
      mode: "channel",
      powerId: "srd35-power-energy-ray",
      points: 3,
      distanceFeet: 20,
    },
    { ...clock, version: 2 },
    10,
    0,
    (sides) => sides,
  );
  expect(channel).toMatchObject({ hit: true, damage: 15 });
});
it("manifests reviewed Mind Thrust through barriers, spends focus even on failure, and applies Closed Mind", async () => {
  const { resolveTargetedPower } = await import("@/shared/rules-engine/dnd35-targeted-power");
  const advanced = level(10);
  const learned = run(advanced, "learn", {
    powerIds: ["srd35-power-mind-thrust"],
  }) as typeof advanced;
  const feat = run(learned, "choose-feat", {
    bonusLevel: 1,
    featId: "burrowing-power",
  }) as typeof advanced;
  const s = {
    ...feat,
    skillRankHalves: [{ skillId: "psicraft", halves: 10 }],
    details: {
      ...feat.details,
      skillRulesMode: "core-class",
      psionics: { ...feat.details?.psionics, psionicFocus: true },
    },
  };
  const target = {
    ...base,
    details: {
      ...base.details,
      combat: { hitPoints: { current: 50, maximum: 50 }, savingThrows: { will: { base: 0 } } },
      feats: [{ featId: "closed-mind" }],
    },
  };
  const clock = {
    status: "active",
    encounterId: crypto.randomUUID(),
    version: 1,
    order: [{ characterId: "one" }, { characterId: "two" }],
    turn: 0,
  };
  const action = {
    ...cmd,
    targetId: "two",
    targetRevision: 1,
    encounterId: clock.encounterId,
    encounterVersion: 1,
    confirmed: true,
    powerId: "srd35-power-mind-thrust",
    points: 3,
    distanceFeet: 10,
    lineOfSight: true,
  };
  const cast = (extra: object, die: (n: number) => number) =>
    resolveTargetedPower(s, target, { ...action, ...extra }, clock, die);
  expect(cast({}, (n) => (n === 20 ? 1 : n))).toMatchObject({
    damage: 30,
    pointsSpent: 3,
    save: { modifier: 2, success: false },
  });
  expect(
    cast({ barrier: { hardness: 1, thicknessFeet: 1 } }, (n) => (n === 20 ? 20 : n)),
  ).toMatchObject({
    damage: 0,
    pointsSpent: 5,
    bypass: { success: true },
    sheet: { details: { psionics: { psionicFocus: false } } },
  });
  expect(cast({ barrier: { thicknessFeet: 1 } }, () => 1)).toMatchObject({
    damage: 0,
    bypass: { success: false },
    sheet: { details: { psionics: { psionicFocus: false } } },
  });
  const crystal = {
    ...s,
    details: {
      ...s.details,
      psionicItems: [
        {
          inventoryEntryId: "crystal",
          itemId: "fixture-crystal",
          category: "cognizance-crystal",
          capacity: 3,
          remaining: 3,
          attunedMinute: 20,
        },
      ],
    },
  };
  const withCrystal = { ...action, storedInventoryEntryId: "crystal", gameMinute: 20 };
  expect(
    resolveTargetedPower(crystal, target, withCrystal, clock, (n) => (n === 20 ? 1 : n)),
  ).toMatchObject({
    pointsSpent: 3,
    sheet: {
      details: {
        psionics: { currentPowerPoints: s.details!.psionics!.currentPowerPoints },
        psionicItems: [{ remaining: 0 }],
      },
    },
  });
  expect(
    resolveTargetedPower(crystal, target, { ...withCrystal, gameMinute: 19 }, clock, (n) => n),
  ).toBeNull();
  expect(
    resolveTargetedPower(crystal, target, { ...withCrystal, points: 4 }, clock, (n) => n),
  ).toBeNull();
  const dorje = {
    ...s,
    details: {
      ...s.details,
      equipment: { equipped: [{ slot: "hand", inventoryEntryId: "dorje" }] },
      psionicItems: [
        {
          inventoryEntryId: "dorje",
          itemId: "fixture-dorje",
          category: "dorje",
          capacity: 50,
          remaining: 2,
        },
      ],
    },
  };
  const dorjeDefinition = {
    schemaVersion: 1,
    kind: "magic-item",
    id: "fixture-dorje",
    name: "Dorje",
    revision: 1,
    ruleset: { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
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
    data: { category: "dorje", price: { amount: 2250, denomination: "gp" }, maximumCharges: 50 },
    extension: {
      dnd35PsionicCraftRecipe: {
        category: "dorje",
        marketCopper: 225000,
        minimumManifester: 3,
        capacity: 50,
        powers: [{ id: "srd35-power-mind-thrust", level: 1, points: 3 }],
      },
    },
  };
  const use = { ...action, storedInventoryEntryId: "dorje" };
  expect(
    resolveTargetedPower(
      dorje,
      target,
      use,
      clock,
      (n) => (n === 20 ? 1 : n),
      [],
      false,
      dorjeDefinition,
    ),
  ).toMatchObject({
    damage: 30,
    pointsSpent: 0,
    itemChargesSpent: 1,
    save: { dc: 12 },
    sheet: {
      details: {
        psionicItems: [{ remaining: 1 }],
        psionics: { currentPowerPoints: s.details!.psionics!.currentPowerPoints },
      },
    },
  });
  const lowAbilityWilder = {
    ...dorje,
    abilityScores: { ...dorje.abilityScores, cha: 10 },
    details: {
      ...dorje.details,
      psion: undefined,
      wilder: { level: 1 },
      advancement: { classLevels: [{ classId: "wilder", level: 1 }] },
      psionics: {
        ability: "cha",
        manifesterLevel: 1,
        currentPowerPoints: 0,
        maximumPowerPoints: 0,
      },
    },
  };
  expect(
    resolveTargetedPower(
      lowAbilityWilder,
      target,
      use,
      clock,
      (n) => (n === 20 ? 1 : n),
      [],
      false,
      dorjeDefinition,
    ),
  ).toMatchObject({ damage: 30, pointsSpent: 0, itemChargesSpent: 1, save: { dc: 12 } });
  expect(
    resolveTargetedPower(
      {
        ...lowAbilityWilder,
        details: {
          ...lowAbilityWilder.details,
          wilder: undefined,
          psychicWarrior: { level: 1, bonusChoices: [] },
          advancement: { classLevels: [{ classId: "psychic-warrior", level: 1 }] },
          psionics: { ...lowAbilityWilder.details.psionics, ability: "wis" },
        },
      },
      target,
      use,
      clock,
      () => 1,
      [],
      false,
      dorjeDefinition,
    ),
  ).toBeNull();
  const deviceUser = {
    ...dorje,
    skillRankHalves: [{ skillId: "use-psionic-device", halves: 8 }],
    abilityScores: { ...dorje.abilityScores, cha: 12 },
    details: { ...dorje.details, psion: undefined, psionics: undefined, advancement: undefined },
  };
  const deviceUse = { ...use, usePsionicDevice: true, gameMinute: 30 };
  const deviceSuccess = resolveTargetedPower(
    deviceUser,
    target,
    deviceUse,
    clock,
    (n) => (n === 20 ? 20 : n),
    [],
    false,
    dorjeDefinition,
  );
  expect(deviceSuccess).toMatchObject({
    itemChargesSpent: 1,
    deviceCheck: { success: true, dc: 20 },
  });
  const failDevice = resolveTargetedPower(
    deviceUser,
    target,
    deviceUse,
    clock,
    () => 1,
    [],
    false,
    dorjeDefinition,
  );
  expect(failDevice).toMatchObject({
    itemChargesSpent: 0,
    damage: 0,
    deviceCheck: { success: false },
    sheet: { details: { psionicItems: [{ remaining: 2, deviceLockedUntilMinute: 1470 }] } },
  });
  expect(
    resolveTargetedPower(
      failDevice?.sheet,
      target,
      { ...deviceUse, gameMinute: 1469 },
      clock,
      () => 20,
      [],
      false,
      dorjeDefinition,
    ),
  ).toBeNull();
  expect(
    resolveTargetedPower(
      { ...deviceUser, skillRankHalves: [] },
      target,
      deviceUse,
      clock,
      () => 20,
      [],
      false,
      dorjeDefinition,
    ),
  ).toBeNull();
  expect(resolveTargetedPower(dorje, target, use, clock, () => 1)).toBeNull();
  expect(
    resolveTargetedPower(
      { ...dorje, details: { ...dorje.details, equipment: undefined } },
      target,
      use,
      clock,
      () => 20,
      [],
      false,
      dorjeDefinition,
    ),
  ).toBeNull();
  for (const extra of [
    { points: 4 },
    { defensively: true },
    { barrier: { thicknessFeet: 1 } },
    { distanceFeet: 100 },
  ])
    expect(
      resolveTargetedPower(
        dorje,
        target,
        { ...use, ...extra },
        clock,
        () => 1,
        [],
        false,
        dorjeDefinition,
      ),
    ).toBeNull();
  const { grappleManifestation } = await import("@/shared/rules-engine/dnd35-targeted-power");
  const grappled = {
    ...s,
    details: {
      ...s.details,
      conditions: [{ conditionId: "grappling" }],
      feats: [...(s.details?.feats ?? []), { featId: "combat-manifestation" }],
    },
  };
  const without = { ...grappled, details: { ...grappled.details, feats: [] } };
  const check = grappleManifestation(grappled);
  expect(check).toMatchObject({
    dc: 21,
    modifier: (grappleManifestation(without)?.modifier ?? 0) + 4,
  });
  expect(resolveTargetedPower(grappled, target, action, clock, () => 1)).toBeNull();
  expect(
    resolveTargetedPower(
      grappled,
      target,
      action,
      clock,
      (n) => (n === 20 ? 1 : n),
      [],
      false,
      undefined,
      true,
    ),
  ).toMatchObject({ damage: 30, pointsSpent: 3 });
  expect(
    resolveTargetedPower(grappled, target, action, clock, () => 1, [], true, undefined, true),
  ).toMatchObject({ damage: 0, pointsSpent: 3 });
  expect(
    grappleManifestation({
      ...grappled,
      details: {
        ...grappled.details,
        conditions: [{ conditionId: "pinned" }, { conditionId: "stunned" }],
      },
    }),
  ).toBeNull();
  expect(cast({ points: 20 }, () => 1)).toBeNull();
  expect(cast({ lineOfSight: false }, () => 1)).toBeNull();
  expect(cast({ distanceFeet: 1000 }, () => 1)).toBeNull();
});
it("chains reviewed Energy Ray damage to distinct nearby targets with one focus and point expenditure", async () => {
  const { resolveTargetedPower } = await import("@/shared/rules-engine/dnd35-targeted-power");
  const advanced = level(10);
  const learned = run(advanced, "learn", {
    powerIds: ["srd35-power-energy-ray"],
  }) as typeof advanced;
  const feat = run(learned, "choose-feat", {
    bonusLevel: 1,
    featId: "chain-power",
  }) as typeof advanced;
  const caster = {
    ...feat,
    details: { ...feat.details, psionics: { ...feat.details?.psionics, psionicFocus: true } },
  };
  const target = {
    ...base,
    details: {
      ...base.details,
      combat: {
        armorClass: {},
        hitPoints: { current: 50, maximum: 50 },
        energyResistance: [{ typeId: "fire", amount: 2 }],
      },
    },
  };
  const clock = {
    status: "active",
    encounterId: crypto.randomUUID(),
    version: 1,
    order: [{ characterId: "one" }, { characterId: "two" }, { characterId: "three" }],
    turn: 0,
  };
  const action = {
    ...cmd,
    targetId: "two",
    targetRevision: 1,
    encounterId: clock.encounterId,
    encounterVersion: 1,
    confirmed: true,
    powerId: "srd35-power-energy-ray",
    points: 3,
    distanceFeet: 10,
    lineOfSight: true,
    energy: "fire",
    chain: [{ characterId: "three", revision: 1, distanceFeet: 30 }],
  };
  const secondary = [{ characterId: "three", sheet: target }];
  const result = resolveTargetedPower(caster, target, action, clock, (n) => n, secondary);
  expect(result).toMatchObject({
    pointsSpent: 9,
    damage: 19,
    secondary: [{ characterId: "three", damage: 8 }],
    sheet: { details: { psionics: { psionicFocus: false } } },
  });
  expect(
    resolveTargetedPower(
      caster,
      target,
      { ...action, chain: [{ characterId: "two", revision: 1, distanceFeet: 1 }] },
      clock,
      (n) => n,
      secondary,
    ),
  ).toBeNull();
  expect(resolveTargetedPower(caster, target, action, clock, () => 1, secondary)).toMatchObject({
    hit: false,
    damage: 0,
    secondary: [],
    pointsSpent: 9,
  });
  expect(
    resolveTargetedPower(caster, target, { ...action, points: 5 }, clock, (n) => n, secondary),
  ).toBeNull();
});
it("creates an actual boosted astral construct, waits a round, uses its slam and expires", async () => {
  const { astralConstructProfile } = await import("@/shared/rules-engine/dnd35-astral-construct");
  const { resolveAstralAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const { expireEncounterSpellEffects } = await import("@/shared/rules-engine/spell-expiration");
  const advanced = level(5);
  const shaper = {
    ...advanced,
    details: {
      ...advanced.details,
      psion: { ...advanced.details?.psion, discipline: "metacreativity" },
      psionics: { ...advanced.details?.psionics, disciplines: ["metacreativity"] },
    },
  };
  const learned = run(shaper, "learn", {
    powerIds: ["srd35-power-astral-construct"],
  }) as typeof advanced;
  const s = run(learned, "choose-feat", {
    bonusLevel: 1,
    featId: "boost-construct",
  }) as typeof advanced;
  const enc = crypto.randomUUID(),
    clock = {
      status: "active",
      encounterId: enc,
      version: 1,
      round: 1,
      order: [{ characterId: "one" }, { characterId: "two" }],
      turn: 0,
    };
  const choices = [
    { menu: "a", ability: "buff" },
    { menu: "a", ability: "celerity" },
  ];
  const action = {
    ...cmd,
    action: "astral-construct",
    confirmed: true,
    points: 3,
    distanceFeet: 15,
    astralChoices: choices,
    boostConstruct: true,
    encounterId: enc,
    encounterVersion: 1,
  };
  const crown = {
    ...shaper,
    details: {
      ...shaper.details,
      equipment: { equipped: [{ slot: "head", inventoryEntryId: "crown" }] },
      psionicItems: [
        {
          inventoryEntryId: "crown",
          itemId: "fixture-crown",
          category: "psicrown",
          capacity: 900,
          remaining: 18,
        },
      ],
    },
  };
  const crownDef = {
    schemaVersion: 1,
    kind: "magic-item",
    id: "fixture-crown",
    name: "Crown",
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
    data: { category: "psicrown", price: { amount: 47250, denomination: "gp" } },
    extension: {
      dnd35PsionicCraftRecipe: {
        category: "psicrown",
        marketCopper: 4725000,
        minimumManifester: 18,
        capacity: 900,
        powers: [{ id: "srd35-power-astral-construct", level: 1, points: 17 }],
      },
    },
  };
  const crownAction = {
    ...action,
    storedInventoryEntryId: "crown",
    boostConstruct: undefined,
    astralChoices: [choices[0]],
  };
  expect(updatePsion(crown, crownAction, clock, () => 1, crownDef)).toMatchObject({
    details: {
      psionics: { currentPowerPoints: shaper.details!.psionics!.currentPowerPoints },
      psionicItems: [{ remaining: 15 }],
      summonedCreatures: [{ expiresRound: 20, astral: { level: 2 } }],
    },
  });
  const trainedCrownUser = {
    ...crown,
    skillRankHalves: [{ skillId: "use-psionic-device", halves: 8 }],
    abilityScores: { ...crown.abilityScores, cha: 12 },
    details: { ...crown.details, psion: undefined, psionics: undefined, advancement: undefined },
  };
  const deviceCrown = { ...crownAction, usePsionicDevice: true, gameMinute: 30 };
  expect(updatePsion(trainedCrownUser, deviceCrown, clock, () => 20, crownDef)).toMatchObject({
    details: { psionicItems: [{ remaining: 15 }], summonedCreatures: [{ astral: { level: 2 } }] },
  });
  expect(updatePsion(trainedCrownUser, deviceCrown, clock, () => 1, crownDef)).toMatchObject({
    details: { psionicItems: [{ remaining: 18, deviceLockedUntilMinute: 1470 }] },
  });
  expect(updatePsion(crown, crownAction, clock)).toBeNull();
  expect(
    updatePsion(
      { ...crown, details: { ...crown.details, equipment: undefined } },
      crownAction,
      clock,
      () => 20,
      crownDef,
    ),
  ).toBeNull();
  expect(
    updatePsion(crown, { ...crownAction, boostConstruct: true }, clock, () => 1, crownDef),
  ).toBeNull();
  expect(updatePsion(crown, { ...crownAction, points: 19 }, clock, () => 1, crownDef)).toBeNull();
  expect(
    updatePsion(
      crown,
      { ...crownAction, storedInventoryEntryId: "unowned" },
      clock,
      () => 1,
      crownDef,
    ),
  ).toBeNull();
  const created = updatePsion(s, action, clock);
  expect(created).toMatchObject({
    details: {
      summonedCreatures: [
        { hitPoints: 36, readyVersion: 3, expiresRound: 7, astral: { level: 2, boosted: true } },
      ],
    },
  });
  expect(astralConstructProfile(2, choices as never, true)).toMatchObject({
    speed: 50,
    hitPoints: 36,
  });
  expect(updatePsion(learned, action, clock)).toBeNull();
  expect(updatePsion(s, { ...action, points: 2 }, clock)).toBeNull();
  expect(
    updatePsion(s, { ...action, astralChoices: [{ menu: "a", ability: "unknown" }] }, clock),
  ).toBeNull();
  const target = {
    ...base,
    details: { combat: { armorClass: {}, hitPoints: { current: 50, maximum: 50 } } },
  };
  const attack = { summonId: cmd.operationId, encounterId: enc, encounterVersion: 3 };
  expect(resolveAstralAttack(created, target, attack, 2, (n) => n)).toBeNull();
  const ready = expireEncounterSpellEffects(created, enc, 2, false, 3);
  const hit = resolveAstralAttack(ready, target, attack, 2, (n) => n);
  expect(hit).toMatchObject({ hit: true, damage: 20, remainingHp: 30 });
  expect(resolveAstralAttack(hit?.casterSheet, target, attack, 2, (n) => n)).toBeNull();
  expect(expireEncounterSpellEffects(ready, enc, 7, false, 13)).toMatchObject({
    details: { summonedCreatures: [] },
  });
});
it("applies psionic insight and removes it against a Chaotic Mind opponent", async () => {
  const { campaignCombatEngine } = await import("@/shared/rules-engine/combat-engine");
  const { campaignRulesEngine } = await import("@/shared/rules-engine");
  const s = level(5),
    learned = run(s, "learn", {
      powerIds: ["srd35-power-precognition-offensive", "srd35-power-precognition-defensive"],
    }) as typeof s;
  const enc = crypto.randomUUID(),
    clock = {
      status: "active",
      encounterId: enc,
      version: 1,
      round: 1,
      order: [{ characterId: "one" }, { characterId: "two" }],
      turn: 0,
    };
  const caster = {
    ...learned,
    details: {
      ...learned.details,
      combat: {
        ...learned.details?.combat,
        attacks: [
          {
            id: "sword",
            label: "Sword",
            mode: "melee",
            attackBonuses: [5],
            damage: "1d6",
            damageType: ["slashing"],
          },
        ],
      },
    },
  };
  const prep = (powerId: string) =>
    updatePsion(
      caster,
      {
        ...cmd,
        action: "precognition",
        confirmed: true,
        powerId,
        points: 4,
        encounterId: enc,
        encounterVersion: 1,
      },
      clock,
    );
  const offensive = prep("srd35-power-precognition-offensive"),
    defensive = prep("srd35-power-precognition-defensive");
  expect(offensive).toBeTruthy();
  expect(defensive).toBeTruthy();
  const normal = {
    ...base,
    abilityScores: { ...base.abilityScores, cha: 16 },
    details: {
      identity: { alignment: "cg" },
      combat: {
        armorClass: {},
        hitPoints: { current: 50, maximum: 50 },
        attacks: [
          {
            id: "sword",
            label: "Sword",
            mode: "melee",
            attackBonuses: [5],
            damage: "1d6",
            damageType: ["slashing"],
          },
        ],
      },
    },
  };
  const chaotic = {
    ...normal,
    details: { ...normal.details, feats: [{ featId: "chaotic-mind" }] },
  };
  const attack = (attacker: unknown, target: unknown) =>
    campaignCombatEngine.attack(
      pin,
      { attacker, target, attackId: "sword", attackIndex: 0 },
      (n) => (n === 20 ? 15 : n),
    );
  expect(attack(offensive, normal)?.attackBonus).toBe(7);
  expect(attack(offensive, chaotic)?.attackBonus).toBe(5);
  const plain = campaignRulesEngine
    .evaluate(pin, caster)
    ?.statistics.find((x) => x.key === "armorClass.normal")?.value;
  expect(attack(normal, defensive)?.armorClass).toBe((plain ?? 0) + 2);
  expect(attack(chaotic, defensive)?.armorClass).toBe(plain);
});
it("uses astral construct movement, injury, and fast healing with round accounting", async () => {
  const { expireEncounterSpellEffects } = await import("@/shared/rules-engine/spell-expiration");
  const advanced = level(10);
  const shaper = {
    ...advanced,
    details: {
      ...advanced.details,
      psion: { ...advanced.details?.psion, discipline: "metacreativity" },
      psionics: { ...advanced.details?.psionics, disciplines: ["metacreativity"] },
    },
  };
  const s = run(shaper, "learn", { powerIds: ["srd35-power-astral-construct"] }) as typeof advanced;
  const enc = crypto.randomUUID(),
    clock = {
      status: "active",
      encounterId: enc,
      version: 1,
      round: 1,
      order: [{ characterId: "one" }, { characterId: "two" }],
      turn: 0,
    };
  const action = {
    ...cmd,
    action: "astral-construct",
    confirmed: true,
    points: 9,
    distanceFeet: 15,
    astralChoices: [{ menu: "b", ability: "fast-healing" }],
    encounterId: enc,
    encounterVersion: 1,
  };
  const created = updatePsion(s, action, clock);
  const ready = expireEncounterSpellEffects(created, enc, 2, false, 3);
  const doAction = (raw: unknown, action: string, extra: object) =>
    updatePsion(
      raw,
      {
        ...cmd,
        action,
        confirmed: true,
        astralId: cmd.operationId,
        encounterId: enc,
        encounterVersion: 3,
        ...extra,
      },
      { ...clock, version: 3, round: 2 },
    );
  const injured = doAction(ready, "astral-injury", { damage: 10, damageType: "slashing" });
  expect(injured).toMatchObject({ details: { summonedCreatures: [{ hitPoints: 63 }] } });
  const placed = doAction(injured, "astral-position", { position: { x: 0, y: 0 } });
  const moved = doAction(placed, "astral-move", { movementMode: "walk", path: [{ x: 1, y: 0 }] });
  expect(moved).toMatchObject({
    details: { summonedCreatures: [{ astral: { position: { x: 1, y: 0 } } }] },
  });
  expect(
    doAction(moved, "astral-move", { movementMode: "walk", path: [{ x: 2, y: 0 }] }),
  ).toBeNull();
  const healed = expireEncounterSpellEffects(moved, enc, 3, false, 5);
  expect(healed).toMatchObject({ details: { summonedCreatures: [{ hitPoints: 65 }] } });
  expect(expireEncounterSpellEffects(healed, enc, 3, false, 6)).toBeNull();
});
it("resolves astral energy touch, smite and rend without repeating limited abilities", async () => {
  const { resolveAstralAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const s = level(15),
    enc = crypto.randomUUID(),
    id = crypto.randomUUID();
  const victim = {
    ...base,
    details: { combat: { armorClass: {}, hitPoints: { current: 200, maximum: 200 } } },
  };
  const make = (level: number, choices: { menu: string; ability: string }[], boosted = false) => ({
    ...s,
    details: {
      ...s.details,
      summonedCreatures: [
        {
          summonId: id,
          creatureId: "astral",
          creatureRevision: 1,
          spellId: "srd35-power-astral-construct",
          encounterId: enc,
          expiresRound: 20,
          hitPoints: 100,
          maximumHitPoints: 100,
          quantity: 1,
          astral: { level, choices, boosted },
        },
      ],
    },
  });
  const command = {
    summonId: id,
    encounterId: enc,
    encounterVersion: 3,
    astralSmite: true as const,
  };
  const striker = make(
    5,
    [
      { menu: "b", ability: "smite" },
      { menu: "b", ability: "energy-touch-fire" },
    ],
    true,
  );
  const hit = resolveAstralAttack(striker, victim, command, 2, (n) => (n === 20 ? 15 : n));
  expect(hit).toMatchObject({
    damage: 28,
    casterSheet: { details: { summonedCreatures: [{ astral: { smiteUsed: true } }] } },
  });
  expect(
    resolveAstralAttack(hit?.casterSheet, victim, { ...command, encounterVersion: 5 }, 3, (n) => n),
  ).toBeNull();
  const shred = make(7, [{ menu: "c", ability: "rend" }]);
  expect(
    resolveAstralAttack(
      shred,
      victim,
      { summonId: id, encounterId: enc, encounterVersion: 3, fullNaturalAttack: true },
      2,
      (n) => (n === 20 ? 15 : n),
    ),
  ).toMatchObject({ hit: true, damage: 70 });
});
it("enforces astral Power Attack and Trip, and applies fixed game ability burn from Poison Touch", async () => {
  const { resolveAstralAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const s = level(15),
    enc = crypto.randomUUID(),
    id = crypto.randomUUID();
  const target = {
    ...base,
    details: {
      identity: { size: "medium" },
      combat: {
        armorClass: {},
        hitPoints: { current: 100, maximum: 100 },
        savingThrows: { fortitude: { base: 0 } },
      },
    },
  };
  const make = (level: number, choices: { menu: string; ability: string }[], boosted = false) => ({
    ...s,
    details: {
      ...s.details,
      summonedCreatures: [
        {
          summonId: id,
          creatureId: "astral",
          creatureRevision: 1,
          spellId: "srd35-power-astral-construct",
          encounterId: enc,
          expiresRound: 20,
          hitPoints: 100,
          maximumHitPoints: 100,
          quantity: 1,
          astral: { level, choices, boosted },
        },
      ],
    },
  });
  const action = {
    summonId: id,
    encounterId: enc,
    encounterVersion: 3,
    operationId: crypto.randomUUID(),
    expectedBranch: 0,
    targetId: "enemy",
    targetRevision: 1,
  };
  const martial = make(
    3,
    [
      { menu: "a", ability: "trip" },
      { menu: "a", ability: "power-attack" },
    ],
    true,
  );
  expect(
    resolveAstralAttack(
      martial,
      target,
      { ...action, astralPowerAttack: 2, astralTrip: true },
      2,
      (n) => (n === 20 ? 15 : n),
    ),
  ).toMatchObject({
    damage: 15,
    targetSheet: { details: { conditions: [{ conditionId: "prone" }] } },
  });
  expect(
    resolveAstralAttack(martial, target, { ...action, astralPowerAttack: 4 }, 2, (n) => n),
  ).toBeNull();
  const poison = make(4, [{ menu: "b", ability: "poison-touch" }]);
  let n = 0;
  const hit = resolveAstralAttack(poison, target, action, 2, (sides) =>
    sides === 20 ? (++n === 1 ? 15 : 1) : sides,
  );
  expect(hit).toMatchObject({
    targetSheet: {
      details: {
        abilities: { damage: { con: 1 } },
        combat: { afflictions: [{ profile: { kind: "poison", dc: 12 }, nextTick: 12 }] },
      },
    },
  });
});
it("supports a construct's once-per-turn Concussion action and bounded Dimension Slide", async () => {
  const { resolveAstralAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const s = level(15),
    enc = crypto.randomUUID(),
    id = crypto.randomUUID();
  const victim = {
    ...base,
    details: { combat: { armorClass: {}, hitPoints: { current: 100, maximum: 100 } } },
  };
  const owner = {
    ...s,
    details: {
      ...s.details,
      summonedCreatures: [
        {
          summonId: id,
          creatureId: "astral",
          creatureRevision: 1,
          spellId: "srd35-power-astral-construct",
          encounterId: enc,
          expiresRound: 20,
          hitPoints: 101,
          maximumHitPoints: 101,
          quantity: 1,
          astral: {
            level: 7,
            choices: [
              { menu: "c", ability: "concussion" },
              { menu: "c", ability: "dimension-slide" },
            ],
            boosted: true,
            position: { x: 0, y: 0 },
          },
        },
      ],
    },
  };
  const clock = {
    status: "active",
    encounterId: enc,
    version: 3,
    round: 2,
    order: [{ characterId: "one" }, { characterId: "two" }],
    turn: 0,
  };
  const action = {
    ...cmd,
    action: "astral-slide",
    confirmed: true,
    astralId: id,
    encounterId: enc,
    encounterVersion: 3,
    astralDestinationVisible: true,
    position: { x: 10, y: 0 },
  };
  const slid = updatePsion(owner, action, clock);
  expect(slid).toMatchObject({
    details: { summonedCreatures: [{ astral: { position: { x: 10, y: 0 } } }] },
  });
  expect(updatePsion(owner, { ...action, position: { x: 20, y: 0 } }, clock)).toBeNull();
  const command = {
    summonId: id,
    encounterId: enc,
    encounterVersion: 3,
    astralConcussion: true as const,
    astralVisible: true as const,
    astralDistanceFeet: 100,
  };
  const hit = resolveAstralAttack(slid, victim, command, 2, (n) => n);
  expect(hit).toMatchObject({ damage: 6, remainingHp: 94 });
  expect(resolveAstralAttack(hit?.casterSheet, victim, command, 2, (n) => n)).toBeNull();
  expect(
    resolveAstralAttack(slid, victim, { ...command, astralDistanceFeet: 175 }, 2, (n) => n),
  ).toBeNull();
});
it("resolves a confirmed single-target construct Energy Bolt with independent save and resistance", async () => {
  const { resolveAstralAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const s = level(15),
    enc = crypto.randomUUID(),
    id = crypto.randomUUID();
  const owner = {
    ...s,
    details: {
      ...s.details,
      summonedCreatures: [
        {
          summonId: id,
          creatureId: "astral",
          creatureRevision: 1,
          spellId: "srd35-power-astral-construct",
          encounterId: enc,
          expiresRound: 20,
          hitPoints: 101,
          maximumHitPoints: 101,
          quantity: 1,
          astral: {
            level: 7,
            choices: [{ menu: "c", ability: "energy-bolt-fire" }],
            boosted: false,
          },
        },
      ],
    },
  };
  const victim = {
    ...base,
    details: {
      combat: {
        armorClass: {},
        hitPoints: { current: 100, maximum: 100 },
        savingThrows: { reflex: { base: 0 } },
        energyResistance: [{ typeId: "fire", amount: 2 }],
      },
    },
  };
  const command = {
    summonId: id,
    encounterId: enc,
    encounterVersion: 3,
    astralEnergyBolt: true as const,
    astralSoleLineTarget: true as const,
    astralVisible: true as const,
    astralDistanceFeet: 100,
  };
  expect(resolveAstralAttack(owner, victim, command, 2, (n) => n)).toMatchObject({
    damage: 15,
    remainingHp: 85,
  });
  expect(resolveAstralAttack(owner, victim, command, 2, (n) => (n === 20 ? 1 : n))).toMatchObject({
    damage: 33,
  });
  expect(
    resolveAstralAttack(
      owner,
      victim,
      { ...command, astralSoleLineTarget: undefined },
      2,
      (n) => n,
    ),
  ).toBeNull();
});
it("rejects invalid astral special actions and respects energy resistance", async () => {
  const { resolveAstralAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const { astralConstructProfile } = await import("@/shared/rules-engine/dnd35-astral-construct");
  const s = level(15),
    enc = crypto.randomUUID(),
    id = crypto.randomUUID();
  const make = (choices: { menu: string; ability: string }[], extra: object = {}) => ({
    ...s,
    details: {
      ...s.details,
      summonedCreatures: [
        {
          summonId: id,
          creatureId: "astral",
          creatureRevision: 1,
          spellId: "srd35-power-astral-construct",
          encounterId: enc,
          expiresRound: 20,
          hitPoints: 101,
          maximumHitPoints: 101,
          quantity: 1,
          astral: { level: 7, choices, boosted: false, ...extra },
        },
      ],
    },
  });
  const victim = {
    ...base,
    details: {
      combat: {
        armorClass: {},
        hitPoints: { current: 100, maximum: 100 },
        savingThrows: { fortitude: { base: 0 }, reflex: { base: 0 } },
        powerResistance: 100,
      },
    },
  };
  const command = {
    summonId: id,
    encounterId: enc,
    encounterVersion: 3,
    astralEnergyBolt: true as const,
    astralSoleLineTarget: true as const,
    astralVisible: true as const,
    astralDistanceFeet: 100,
  };
  const owner = make([{ menu: "c", ability: "energy-bolt-electricity" }]);
  expect(resolveAstralAttack(owner, victim, command, 2, (n) => n)).toMatchObject({
    damage: 0,
    hit: false,
  });
  for (const options of [
    { astralVisible: undefined },
    { astralDistanceFeet: undefined },
    { astralDistanceFeet: 121 },
    { astralTrip: true },
    { astralConcussion: true },
    { fullNaturalAttack: true },
  ])
    expect(
      resolveAstralAttack(owner, victim, { ...command, ...options } as typeof command, 2, (n) => n),
    ).toBeNull();
  expect(
    resolveAstralAttack(
      make([{ menu: "c", ability: "energy-bolt-cold" }]),
      {
        ...victim,
        details: { combat: { ...victim.details.combat, powerResistance: 0, immunities: ["cold"] } },
      },
      command,
      2,
      (n) => n,
    ),
  ).toMatchObject({ damage: 0, hit: true });
  expect(
    resolveAstralAttack(
      make([{ menu: "c", ability: "concussion" }]),
      victim,
      {
        summonId: id,
        encounterId: enc,
        encounterVersion: 3,
        astralConcussion: true,
        astralVisible: true,
        astralDistanceFeet: 10,
      },
      2,
      (n) => n,
    ),
  ).toMatchObject({ damage: 0, hit: false });
  expect(astralConstructProfile(10, [{ menu: "c", ability: "rend" }], false)).toBeNull();
  expect(astralConstructProfile(1, [{ menu: "c", ability: "rend" }], false)).toBeNull();
});

it("resolves atomic astral cleave, whirlwind and a shared-dice energy line", async () => {
  const { resolveAstralMultiAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const encounterId = crypto.randomUUID(),
    summonId = crypto.randomUUID(),
    s = level(15);
  const make = (ability: string, menu: string, rank: number) => ({
    ...s,
    details: {
      ...s.details,
      summonedCreatures: [
        {
          summonId,
          creatureId: "astral",
          creatureRevision: 1,
          spellId: "srd35-power-astral-construct",
          encounterId,
          expiresRound: 20,
          hitPoints: 100,
          maximumHitPoints: 100,
          quantity: 1,
          astral: {
            level: rank,
            choices: [{ menu, ability }],
            boosted: false,
            position: { x: 0, y: 0 },
          },
        },
      ],
    },
  });
  const victim = (x: number, y: number, hp = 100) => ({
    ...base,
    details: {
      featContext: { tacticalPosition: { encounterId, x, y } },
      combat: {
        armorClass: {},
        hitPoints: { current: hp, maximum: 100 },
        savingThrows: { reflex: { base: 0 } },
      },
    },
  });
  const target = (id: string, x: number, y: number, hp = 100) => ({
    characterId: id,
    revision: 1,
    sheet: victim(x, y, hp),
  });
  const cmd = { summonId, encounterId, encounterVersion: 3, astralVisible: true as const };
  const line = [target("first", 2, 0), target("second", 4, 0)];
  let dice = 0;
  const bolt = resolveAstralMultiAttack(
    make("energy-bolt-fire", "c", 7),
    line,
    { ...cmd, astralMultiMode: "energy-bolt" },
    2,
    (n) => {
      if (n === 6) dice++;
      return n === 20 ? 1 : n;
    },
  );
  expect(bolt).toMatchObject({ damage: 35, secondary: [{ damage: 35, remainingHp: 65 }] });
  expect(dice).toBe(5);
  expect(
    resolveAstralMultiAttack(
      make("energy-bolt-fire", "c", 7),
      [line[0], target("second", 4, 1)],
      { ...cmd, astralMultiMode: "energy-bolt" },
      2,
      (n) => n,
    ),
  ).toBeNull();
  expect(
    resolveAstralMultiAttack(
      make("whirlwind-attack", "c", 7),
      [target("first", 1, 0), target("second", 0, 1)],
      { ...cmd, astralMultiMode: "whirlwind" },
      2,
      (n) => (n === 20 ? 15 : n),
    ),
  ).toMatchObject({ hit: true, secondary: [{ hit: true }] });
  const cleave = { ...cmd, astralMultiMode: "cleave" as const };
  expect(
    resolveAstralMultiAttack(
      make("cleave", "a", 3),
      [target("first", 1, 0, 1), target("second", 0, 1)],
      cleave,
      2,
      (n) => (n === 20 ? 15 : n),
    ),
  ).toMatchObject({ hit: true, secondary: [{ hit: true }] });
  expect(
    resolveAstralMultiAttack(
      make("cleave", "a", 3),
      [target("first", 1, 0), target("second", 0, 1)],
      cleave,
      2,
      (n) => (n === 20 ? 15 : n),
    ),
  ).toMatchObject({ hit: true, secondary: [] });
  expect(
    resolveAstralMultiAttack(
      make("buff", "a", 3),
      [target("first", 1, 0), target("second", 0, 1)],
      cleave,
      2,
      (n) => n,
    ),
  ).toBeNull();
  expect(
    resolveAstralMultiAttack(
      make("cleave", "a", 3),
      [target("first", 1, 0), target("first", 0, 1)],
      cleave,
      2,
      (n) => n,
    ),
  ).toBeNull();
  expect(
    resolveAstralMultiAttack(
      make("cleave", "a", 3),
      [target("first", 1, 0), target("second", 2, 0)],
      cleave,
      2,
      (n) => n,
    ),
  ).toBeNull();
  expect(
    resolveAstralMultiAttack(
      make("cleave", "a", 3),
      [target("first", 1, 0), { characterId: "second", revision: 1, sheet: base }],
      cleave,
      2,
      (n) => n,
    ),
  ).toBeNull();
});

it("persists grapple holds, resolves release and constrict, and enforces traversed trample and spring paths", async () => {
  const { resolveAstralAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const encounterId = crypto.randomUUID(),
    summonId = crypto.randomUUID(),
    s = level(15);
  const make = (ability: string, menu: string, rank: number) => ({
    ...s,
    details: {
      ...s.details,
      summonedCreatures: [
        {
          summonId,
          creatureId: "astral",
          creatureRevision: 1,
          spellId: "srd35-power-astral-construct",
          encounterId,
          expiresRound: 20,
          hitPoints: 100,
          maximumHitPoints: 100,
          quantity: 1,
          astral: {
            level: rank,
            choices: [{ menu, ability }],
            boosted: false,
            position: { x: 0, y: 0 },
          },
        },
      ],
    },
  });
  const victim = {
    ...base,
    details: {
      featContext: { tacticalPosition: { encounterId, x: 1, y: 0 } },
      combat: {
        armorClass: {},
        hitPoints: { current: 100, maximum: 100 },
        savingThrows: { reflex: { base: 0 } },
      },
    },
  };
  const q = { summonId, encounterId, encounterVersion: 3, targetId: "enemy" };
  const dice = (n: number) => (n === 20 ? 15 : n);
  const hold = resolveAstralAttack(
    make("constrict", "c", 7),
    victim,
    { ...q, astralGrab: true },
    2,
    dice,
  );
  expect(hold).toMatchObject({
    hit: true,
    damage: 40,
    casterSheet: { details: { summonedCreatures: [{ astral: { grappleTargetId: "enemy" } }] } },
    targetSheet: { details: { conditions: [{ conditionId: "grappling" }] } },
  });
  expect(
    resolveAstralAttack(
      hold?.casterSheet,
      hold?.targetSheet,
      { ...q, encounterVersion: 4 },
      2,
      dice,
    ),
  ).toBeNull();
  expect(
    resolveAstralAttack(
      hold?.casterSheet,
      hold?.targetSheet,
      { ...q, encounterVersion: 4, astralGrapple: "damage" },
      2,
      dice,
    ),
  ).toMatchObject({ damage: 40 });
  expect(
    resolveAstralAttack(
      hold?.casterSheet,
      hold?.targetSheet,
      { ...q, astralGrapple: "release" },
      2,
      dice,
    ),
  ).toMatchObject({ targetSheet: { details: { conditions: [] } } });
  const fail = resolveAstralAttack(
    hold?.casterSheet,
    hold?.targetSheet,
    { ...q, encounterVersion: 4, astralGrapple: "escape" },
    2,
    dice,
  );
  expect(fail).toMatchObject({ hit: false });
  expect(
    resolveAstralAttack(
      fail?.casterSheet,
      hold?.targetSheet,
      { ...q, encounterVersion: 4, astralGrapple: "escape" },
      2,
      dice,
    ),
  ).toBeNull();
  expect(
    resolveAstralAttack(make("improved-grab", "b", 4), victim, { ...q, astralGrab: true }, 2, dice),
  ).toBeNull();
  const path = [
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ];
  expect(
    resolveAstralAttack(make("trample", "b", 5), victim, { ...q, astralTrample: path }, 2, (n) =>
      n === 20 ? 1 : n,
    ),
  ).toMatchObject({
    damage: 17,
    casterSheet: { details: { summonedCreatures: [{ astral: { position: { x: 2, y: 0 } } }] } },
  });
  expect(
    resolveAstralAttack(
      make("trample", "b", 5),
      victim,
      { ...q, astralTrample: path },
      2,
      (n) => n,
    ),
  ).toMatchObject({ damage: 0 });
  expect(
    resolveAstralAttack(
      make("trample", "b", 5),
      victim,
      { ...q, astralTrample: [{ x: 2, y: 0 }] },
      2,
      dice,
    ),
  ).toBeNull();
  const farther = {
    ...victim,
    details: { ...victim.details, featContext: { tacticalPosition: { encounterId, x: 3, y: 0 } } },
  };
  expect(
    resolveAstralAttack(
      make("spring-attack", "c", 7),
      farther,
      { ...q, astralSpring: { approach: [{ x: 1, y: 0 }], retreat: [{ x: 0, y: 0 }] } },
      2,
      dice,
    ),
  ).toMatchObject({
    hit: true,
    casterSheet: { details: { summonedCreatures: [{ astral: { position: { x: 0, y: 0 } } }] } },
  });
  expect(
    resolveAstralAttack(
      make("spring-attack", "c", 7),
      farther,
      { ...q, astralSpring: { approach: [{ x: 2, y: 0 }], retreat: [{ x: 0, y: 0 }] } },
      2,
      dice,
    ),
  ).toBeNull();

  const free = make("constrict", "c", 7);
  expect(resolveAstralAttack(free, victim, { ...q, astralGrapple: "escape" }, 2, dice)).toBeNull();
  expect(
    resolveAstralAttack(free, victim, { ...q, astralGrab: true, astralTrip: true }, 2, dice),
  ).toBeNull();
  let count = 0;
  expect(
    resolveAstralAttack(free, victim, { ...q, astralGrab: true }, 2, (n) =>
      n === 20 && ++count === 2 ? 0 : dice(n),
    ),
  ).toBeNull();
  const weak = make("constrict", "c", 7);
  const strong = {
    ...victim,
    details: { ...victim.details, combat: { ...victim.details.combat, grappleModifier: 100 } },
  };
  expect(resolveAstralAttack(weak, strong, { ...q, astralGrab: true }, 2, dice)).toMatchObject({
    hit: true,
    damage: 20,
  });
  const heldStrong = {
    ...hold?.targetSheet,
    details: {
      ...(hold?.targetSheet.system === CampaignSystem.Dnd35 ? hold.targetSheet.details : {}),
      combat: { ...victim.details.combat, grappleModifier: 100 },
    },
  };
  expect(
    resolveAstralAttack(
      hold?.casterSheet,
      heldStrong,
      { ...q, encounterVersion: 4, astralGrapple: "escape" },
      2,
      dice,
    ),
  ).toMatchObject({ hit: true });
  const trample = make("trample", "b", 5);
  const reactor = {
    ...victim,
    details: {
      ...victim.details,
      combat: {
        ...victim.details.combat,
        attacks: [
          {
            id: "club",
            label: "Club",
            mode: "melee",
            attackBonuses: [30],
            damage: "1d6+1",
            damageType: ["bludgeoning"],
          },
        ],
      },
    },
  };
  expect(
    resolveAstralAttack(
      trample,
      reactor,
      { ...q, astralTrample: path, astralTrampleReactionAttackId: "club" },
      2,
      dice,
    ),
  ).toMatchObject({ damage: 17 });
  expect(
    resolveAstralAttack(
      trample,
      reactor,
      { ...q, astralTrample: path, astralTrampleReactionAttackId: "absent" },
      2,
      dice,
    ),
  ).toBeNull();
  expect(
    resolveAstralAttack(trample, victim, { ...q, astralTrample: path }, 2, () => 0),
  ).toBeNull();
  expect(
    resolveAstralAttack(trample, victim, { ...q, astralTrample: path }, 2, (n) =>
      n === 20 ? 1 : 0,
    ),
  ).toBeNull();
  expect(
    resolveAstralAttack(
      make("improved-grab", "b", 5),
      victim,
      { ...q, astralTrample: path },
      2,
      dice,
    ),
  ).toBeNull();
  const { resolveAstralMultiAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const second = {
    ...victim,
    details: { ...victim.details, featContext: { tacticalPosition: { encounterId, x: 2, y: 0 } } },
  };
  expect(
    resolveAstralMultiAttack(
      trample,
      [
        { characterId: "enemy", revision: 1, sheet: victim },
        { characterId: "second", revision: 1, sheet: second },
      ],
      { ...q, astralMultiMode: "trample", astralTrample: path },
      2,
      (n) => (n === 20 ? 1 : n),
    ),
  ).toMatchObject({ damage: 17, secondary: [{ damage: 17 }] });
});

it("uses improved bull rush strength and Mobility against confirmed opportunity attacks", async () => {
  const { resolveAstralAttack } = await import("@/shared/rules-engine/dnd35-astral-attack");
  const encounterId = crypto.randomUUID(),
    summonId = crypto.randomUUID(),
    s = level(15);
  const make = (ability: string) => ({
    ...s,
    details: {
      ...s.details,
      summonedCreatures: [
        {
          summonId,
          creatureId: "astral",
          creatureRevision: 1,
          spellId: "srd35-power-astral-construct",
          encounterId,
          expiresRound: 20,
          hitPoints: 36,
          maximumHitPoints: 36,
          quantity: 1,
          astral: {
            level: 3,
            choices: [{ menu: "a", ability }],
            boosted: false,
            position: { x: 0, y: 0 },
          },
        },
      ],
    },
  });
  const victim = {
    ...base,
    details: {
      featContext: { tacticalPosition: { encounterId, x: 1, y: 0 } },
      combat: { armorClass: {}, hitPoints: { current: 100, maximum: 100 } },
    },
  };
  const q = { summonId, encounterId, encounterVersion: 3, targetId: "enemy" };
  expect(
    resolveAstralAttack(
      make("improved-bull-rush"),
      victim,
      { ...q, astralBullRush: { pushFeet: 10 } },
      2,
      (n) => (n === 20 ? 15 : n),
    ),
  ).toMatchObject({
    hit: true,
    targetSheet: { details: { featContext: { tacticalPosition: { x: 3, y: 0 } } } },
  });
  expect(
    resolveAstralAttack(
      make("buff"),
      victim,
      { ...q, astralBullRush: { pushFeet: 5 } },
      2,
      (n) => n,
    ),
  ).toBeNull();
  const blocked = {
    ...victim,
    details: {
      ...victim.details,
      featContext: {
        ...victim.details.featContext,
        tacticalObstacles: [{ id: "rock", x: 2, y: 0, hardness: 5, hitPoints: 10 }],
      },
    },
  };
  expect(
    resolveAstralAttack(
      make("improved-bull-rush"),
      blocked,
      { ...q, astralBullRush: { pushFeet: 5 } },
      2,
      (n) => n,
    ),
  ).toBeNull();
  const clock = {
    status: "active",
    encounterId,
    version: 3,
    round: 2,
    order: [{ characterId: "one" }],
    turn: 0,
  };
  const move = {
    ...cmd,
    action: "astral-move",
    confirmed: true,
    astralId: summonId,
    encounterId,
    encounterVersion: 3,
    movementMode: "walk",
    path: [{ x: 1, y: 0 }],
  };
  const injury = {
    ...cmd,
    action: "astral-injury",
    confirmed: true,
    astralId: summonId,
    encounterId,
    encounterVersion: 3,
    damage: 8,
    damageType: "slashing",
    astralOpportunityAttack: { attackRoll: 15, attackBonus: 6, damage: 8 },
  };
  const mobility = updatePsion(make("mobility"), move, clock);
  expect(updatePsion(mobility, injury, clock)).toMatchObject({
    details: { summonedCreatures: [{ hitPoints: 36 }] },
  });
  const plain = updatePsion(make("buff"), move, clock);
  expect(updatePsion(plain, injury, clock)).toMatchObject({
    details: { summonedCreatures: [{ hitPoints: 28 }] },
  });
  expect(updatePsion(make("mobility"), injury, clock)).toBeNull();

  expect(
    resolveAstralAttack(
      make("improved-bull-rush"),
      victim,
      { ...q, astralBullRush: { pushFeet: 5 } },
      2,
      () => 0,
    ),
  ).toBeNull();
  let rolls = 0;
  expect(
    resolveAstralAttack(
      make("improved-bull-rush"),
      victim,
      { ...q, astralBullRush: { pushFeet: 5 } },
      2,
      () => (++rolls === 1 ? 1 : 20),
    ),
  ).toMatchObject({ hit: false });
  const far = {
    ...victim,
    details: { ...victim.details, featContext: { tacticalPosition: { encounterId, x: 3, y: 0 } } },
  };
  expect(
    resolveAstralAttack(
      make("improved-bull-rush"),
      far,
      { ...q, astralBullRush: { pushFeet: 5 } },
      2,
      (n) => n,
    ),
  ).toBeNull();
  expect(updatePsion(mobility, { ...injury, damage: 7 }, clock)).toBeNull();
  expect(
    updatePsion(
      mobility,
      { ...injury, astralOpportunityAttack: { attackRoll: 20, attackBonus: 0, damage: 8 } },
      clock,
    ),
  ).toMatchObject({ details: { summonedCreatures: [{ hitPoints: 28 }] } });
});

it("enforces every astral menu profile, power resistance, immunity and actual saves", async () => {
  const { astralConstructProfile, astralMenus } =
    await import("@/shared/rules-engine/dnd35-astral-construct");
  for (const [menu, abilities] of Object.entries(astralMenus)) {
    const rank = menu === "a" ? 3 : menu === "b" ? 5 : 7;
    for (const ability of abilities)
      expect(
        astralConstructProfile(rank, [{ menu: menu as "a" | "b" | "c", ability }], false),
      ).not.toBeNull();
  }
  const encounterId = crypto.randomUUID(),
    summonId = crypto.randomUUID(),
    s = level(15);
  const owner = {
    ...s,
    details: {
      ...s.details,
      summonedCreatures: [
        {
          summonId,
          creatureId: "astral",
          creatureRevision: 1,
          spellId: "srd35-power-astral-construct",
          encounterId,
          expiresRound: 20,
          hitPoints: 101,
          maximumHitPoints: 101,
          quantity: 1,
          astral: {
            level: 7,
            choices: [{ menu: "c", ability: "power-resistance" }],
            boosted: false,
          },
        },
      ],
    },
  };
  const clock = {
    status: "active",
    encounterId,
    version: 3,
    round: 2,
    order: [{ characterId: "one" }],
    turn: 0,
  };
  const injury = {
    ...cmd,
    action: "astral-injury",
    confirmed: true,
    astralId: summonId,
    encounterId,
    encounterVersion: 3,
    damage: 20,
    damageType: "fire",
  };
  const retained = (extra: Record<string, unknown>, n = 1) =>
    updatePsion(owner, { ...injury, ...extra }, clock, () => n);
  expect(retained({ manifesterLevel: 10 })).toMatchObject({
    details: { summonedCreatures: [{ hitPoints: 101 }] },
  });
  expect(retained({ manifesterLevel: 10 }, 20)).toMatchObject({
    details: { summonedCreatures: [{ hitPoints: 81 }] },
  });
  expect(retained({ effect: "poison" })).toMatchObject({
    details: { summonedCreatures: [{ hitPoints: 101 }] },
  });
  expect(retained({ saveKind: "fortitude", dc: 20 })).toMatchObject({
    details: { summonedCreatures: [{ hitPoints: 101 }] },
  });
  expect(retained({ saveKind: "reflex", saveForHalf: true, dc: 10 }, 10)).toMatchObject({
    details: { summonedCreatures: [{ hitPoints: 91 }] },
  });
  expect(retained({ saveKind: "reflex", dc: 10 }, 1)).toMatchObject({
    details: { summonedCreatures: [{ hitPoints: 81 }] },
  });
  expect(retained({ saveKind: "reflex" })).toBeNull();
  expect(retained({ saveKind: "reflex", dc: 10 }, 0)).toBeNull();
  expect(retained({ manifesterLevel: 10 }, 0)).toBeNull();
});

it("uses an owned Vigor dorje for temporary HP with its own charge and duration", async () => {
  const { expireEncounterSpellEffects } = await import("@/shared/rules-engine/spell-expiration");
  const a = level(5);
  const s = {
    ...a,
    details: {
      ...a.details,
      equipment: { equipped: [{ slot: "hand", inventoryEntryId: "vigor" }] },
      psionicItems: [
        {
          inventoryEntryId: "vigor",
          itemId: "fixture-vigor",
          category: "dorje",
          capacity: 50,
          remaining: 1,
        },
      ],
    },
  };
  const def = {
    schemaVersion: 1,
    kind: "magic-item",
    id: "fixture-vigor",
    name: "Vigor Dorje",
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
    data: { category: "dorje", price: { amount: 2250, denomination: "gp" }, maximumCharges: 50 },
    extension: {
      dnd35PsionicCraftRecipe: {
        category: "dorje",
        marketCopper: 225000,
        minimumManifester: 3,
        capacity: 50,
        powers: [{ id: "srd35-power-vigor", level: 1, points: 3 }],
      },
    },
  };
  const clock = {
    status: "active",
    encounterId: crypto.randomUUID(),
    round: 1,
    version: 1,
    order: [{ characterId: "one" }, { characterId: "two" }],
    turn: 0,
  };
  const action = {
    ...cmd,
    action: "item-vigor",
    confirmed: true,
    storedInventoryEntryId: "vigor",
    encounterId: clock.encounterId,
    encounterVersion: 1,
  };
  const got = updatePsion(s, action, clock, () => 1, def);
  expect(got).toMatchObject({
    details: {
      psionicItems: [{ remaining: 0 }],
      psionics: { currentPowerPoints: a.details!.psionics!.currentPowerPoints },
      combat: { hitPoints: { temporary: 15 }, temporarySpellHp: { expiresRound: 31 } },
    },
  });
  // The item uses its own manifester level; neither knowing Vigor nor a high
  // manifesting ability is required for a verified class with Vigor on its list.
  for (const kind of ["wilder", "psychic-warrior"] as const) {
    const user = {
      ...s,
      abilityScores: { ...s.abilityScores, wis: 10, cha: 10 },
      details: {
        ...s.details,
        psion: undefined,
        advancement: { classLevels: [{ classId: kind, level: 1 }] },
        ...(kind === "wilder"
          ? { wilder: { level: 1 } }
          : { psychicWarrior: { level: 1, bonusChoices: [] } }),
        psionics: {
          manifesterLevel: 1,
          ability: kind === "wilder" ? "cha" : "wis",
          currentPowerPoints: 0,
          maximumPowerPoints: 0,
        },
      },
    };
    expect(updatePsion(user, action, clock, () => 1, def)).toMatchObject({
      details: {
        psionics: { currentPowerPoints: 0 },
        psionicItems: [{ remaining: 0 }],
        combat: { hitPoints: { temporary: 15 } },
      },
    });
  }
  const trained = {
    ...s,
    skillRankHalves: [{ skillId: "use-psionic-device", halves: 8 }],
    abilityScores: { ...s.abilityScores, cha: 12 },
    details: { ...s.details, psion: undefined, psionics: undefined, advancement: undefined },
  };
  const attempt = { ...action, usePsionicDevice: true, gameMinute: 30 };
  expect(updatePsion(trained, attempt, clock, () => 20, def)).toMatchObject({
    details: { psionicItems: [{ remaining: 0 }], combat: { hitPoints: { temporary: 15 } } },
  });
  const failed = updatePsion(trained, attempt, clock, () => 1, def);
  expect(failed).toMatchObject({
    details: { psionicItems: [{ remaining: 1, deviceLockedUntilMinute: 1470 }] },
  });
  expect(updatePsion(failed, attempt, clock, () => 20, def)).toBeNull();
  expect(updatePsion(got, action, clock, () => 1, def)).toBeNull();
  expect(updatePsion(s, action, clock)).toBeNull();
  expect(updatePsion(s, { ...action, points: 5 }, clock, () => 1, def)).toBeNull();
  expect(expireEncounterSpellEffects(got, clock.encounterId, 31, false)).toMatchObject({
    details: { combat: { hitPoints: { temporary: 0 } } },
  });
});

it("Delay Power pays focus and points at manifestation, releases a personal power once on command or fifth round", async () => {
  const { releaseDelayedPersonal } =
    await import("@/shared/rules-engine/dnd35-feat-seventh-eighth");
  const s = run(level(10), "learn", {
    powerIds: ["srd35-power-body-adjustment", "srd35-power-body-purification"],
  }) as ReturnType<typeof level>;
  const enc = crypto.randomUUID(),
    op = crypto.randomUUID();
  const sheet = {
    ...s,
    details: {
      ...s.details,
      feats: [...(s.details?.feats ?? []), { featId: "delay-power" }],
      psionics: { ...s.details?.psionics, psionicFocus: true },
      combat: { ...s.details?.combat, hitPoints: { current: 10, maximum: 60 } },
    },
  };
  const clock = {
    status: "active",
    encounterId: enc,
    version: 1,
    round: 1,
    order: [{ characterId: "one" }],
    turn: 0,
  };
  const d = {
    ...cmd,
    operationId: op,
    action: "delay-personal-power",
    encounterId: enc,
    encounterVersion: 1,
    confirmed: true,
    powerId: "srd35-power-body-adjustment",
    points: 7,
    delayTrigger: "manual",
  };
  const staged = updatePsion(sheet, d, clock, () => 12);
  expect(staged).toMatchObject({
    details: {
      combat: { hitPoints: { current: 10 } },
      psionics: {
        currentPowerPoints: (s.details?.psionics?.currentPowerPoints ?? 0) - 7,
        psionicFocus: false,
        delayedPowers: [{ id: op, amount: 12, releaseRound: 6 }],
      },
    },
  });
  expect(releaseDelayedPersonal(staged, enc, 5)).toBeNull();
  const automatic = releaseDelayedPersonal(staged, enc, 6);
  expect(automatic).toMatchObject({
    details: { combat: { hitPoints: { current: 22 } }, psionics: { delayedPowers: [] } },
  });
  expect(releaseDelayedPersonal(automatic, enc, 6)).toBeNull();
  const manual = updatePsion(
    staged,
    {
      ...cmd,
      action: "release-delayed-power",
      confirmed: true,
      delayedPowerId: op,
      encounterId: enc,
      encounterVersion: 2,
    },
    { ...clock, version: 2, round: 2 },
    () => {
      throw Error("already rolled");
    },
  );
  expect(manual).toMatchObject({
    details: { combat: { hitPoints: { current: 22 } }, psionics: { delayedPowers: [] } },
  });
  expect(updatePsion(sheet, { ...d, points: 6 }, clock, () => 12)).toBeNull();
});
