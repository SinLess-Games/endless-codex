import { expect, it } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  thirdTenIds,
  thirdTenEligibility,
  bodyFuel,
  blindingSpeedActive,
  bladeproofSkin,
  breadthOfKnowledge,
  concealmentHit,
  blindsightRange,
  baneEnemy,
  awesomeBlowEligible,
  boostedConstructMenu,
} from "@/shared/rules-engine/dnd35-feat-third-ten";
import {
  fourthTenIds,
  fourthTenEligibility,
  burrowingPowerCheck,
  chainPowerTargets,
  chaoticMindBlocksInsight,
  cloakDanceConcealment,
  colossalWildShape,
  bulwarkDefense,
} from "@/shared/rules-engine/dnd35-feat-fourth-ten";
import { updateFirstTen } from "@/shared/rules-engine/dnd35-feat-first-ten";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  experience: 500000,
  abilityScores: { str: 26, dex: 26, con: 26, int: 22, wis: 22, cha: 18 },
  skillRankHalves: [
    { skillId: "survival", halves: 48 },
    { skillId: "hide", halves: 20 },
    { skillId: "perform-dance", halves: 4 },
  ],
  details: {
    identity: { alignment: "cg", creatureTypeId: "humanoid", size: "large" },
    featRulesMode: "derived",
    skillRulesMode: "core-class",
    advancement: { classLevels: [{ classId: "fighter", level: 30 }] },
    combat: {
      baseAttackBonus: 10,
      armorClass: {},
      hitPoints: { current: 80, maximum: 80 },
      speed: { land: 30 },
      savingThrows: { reflex: { base: 3 } },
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
    feats: [
      { featId: "power-attack" },
      { featId: "improved-bull-rush" },
      { featId: "blind-fight" },
    ],
  },
} as Classic;
const cmd = {
  operationId: crypto.randomUUID(),
  expectedBranch: 0,
  expectedRevision: 1,
  characterId: "hero",
  confirmed: true,
  action: "grant-feat",
};
const grant = (s: Classic, id: string, choice?: string) =>
  updateFirstTen(s, { ...cmd, featId: id, choice })?.sheet as Classic;
const clock = {
  status: "active",
  encounterId: crypto.randomUUID(),
  version: 4,
  order: [{ characterId: "hero" }, { characterId: "enemy" }],
  turn: 0,
};
const mark = { encounterId: clock.encounterId, encounterVersion: clock.version };
it("reviews third and fourth batches, with targeted prereqs and spelltouched eligibility", () => {
  expect(thirdTenIds).toHaveLength(10);
  expect(fourthTenIds).toHaveLength(10);
  expect(thirdTenEligibility(base, "awesome-blow")?.status).toBe("met");
  const a = grant(base, "awesome-blow");
  const t = {
    ...base,
    details: { ...base.details, identity: { ...base.details?.identity, size: "medium" } },
  } as Classic;
  expect(awesomeBlowEligible(a, t)).toBe(true);
  expect(awesomeBlowEligible(a, base)).toBe(false);
  const result = campaignCombatEngine.attack(
    pin,
    { attacker: a, target: t, attackId: "sword", attackIndex: 0, awesomeBlow: true },
    (sides) => (sides === 20 ? 15 : sides),
  );
  expect(result?.awesomeBlow).toMatchObject({ dc: 11 });
  expect(thirdTenEligibility(base, "bane-of-enemies")?.missing).toContain("favored-enemies:5");
  expect(thirdTenEligibility(base, "blindsight-5-ft-radius")?.status).toBe("met");
  expect(blindsightRange(grant(base, "blindsight-5-ft-radius"))).toBe(5);
  expect(grant(base, "bladeproof-skin")).toBeUndefined();
  const variant = {
    ...base,
    details: {
      ...base.details,
      featContext: { spelltouchedEnabled: true, spellExposure: ["stoneskin", "vision"] },
    },
  } as Classic;
  const skin = grant(variant, "bladeproof-skin");
  expect(bladeproofSkin(skin)).toBe(3);
  const knowledge = grant(skin, "breadth-of-knowledge");
  expect(breadthOfKnowledge(knowledge)).toBe(true);
  const ranked = {
    ...knowledge,
    skillRankHalves: [...knowledge.skillRankHalves, { skillId: "knowledge-arcana", halves: 2 }],
  };
  const stat = campaignRulesEngine
    .evaluate(pin, ranked)
    ?.statistics.find((x) => x.key === "skill.knowledge-arcana");
  expect(stat?.components).toContainEqual({ key: "breadthOfKnowledge", value: 1 });

  expect(
    campaignRulesEngine
      .evaluate(pin, knowledge)
      ?.statistics.find((x) => x.key === "skill.knowledge-arcana")
      ?.components.some((x) => x.key === "untrainedDcLimit10"),
  ).toBe(false);
});
it("handles Blind-Fight rerolls, limited haste and cloak concealment", () => {
  let n = 0;
  expect(concealmentHit(base, 50, true, () => (++n === 1 ? 1 : 90))).toBe(true);
  expect(concealmentHit(base, 50, false, () => 1)).toBe(false);
  let a = grant(base, "blinding-speed");
  a = grant(a, "blinding-speed");
  const x = updateFirstTen(a, { ...cmd, ...mark, action: "blinding-speed", gameDay: 1 }, clock)!;
  expect(x.result).toMatchObject({ used: 1, remaining: 9 });
  expect(blindingSpeedActive(x.sheet as Classic)).toBe(true);
  expect(
    blindingSpeedActive(
      expireEncounterSpellEffects(x.sheet, clock.encounterId, 2, false, 6) as Classic,
    ),
  ).toBe(false);
  const dancer = grant(base, "cloak-dance");
  const cl = updateFirstTen(
    dancer,
    { ...cmd, ...mark, action: "cloak-dance", fullConcealment: true },
    clock,
  )!;
  expect(cloakDanceConcealment(cl.sheet as Classic)).toBe(50);
  expect(
    cloakDanceConcealment(
      expireEncounterSpellEffects(cl.sheet, clock.encounterId, 2, false, 6) as Classic,
    ),
  ).toBe(0);
});
it("recovers psionic reserve with persistent burn and validates extra astral construct menu ability", () => {
  const ps = {
    ...base,
    details: {
      ...base.details,
      psionics: {
        maximumPowerPoints: 20,
        currentPowerPoints: 10,
        manifesterLevel: 10,
        psionicFocus: true,
      },
      feats: [
        { featId: "body-fuel" },
        { featId: "boost-construct" },
        { featId: "burrowing-power" },
        { featId: "chain-power" },
      ],
    },
  } as Classic;
  expect(bodyFuel(ps, 2)?.details).toMatchObject({
    abilities: { burn: { str: 2, dex: 2, con: 2 } },
    psionics: { currentPowerPoints: 14 },
  });
  const hpPs = {
    ...ps,
    abilityScores: { ...ps.abilityScores, con: 16 },
    details: {
      ...ps.details,
      combat: { hitPoints: { maximum: 50, current: 45 } },
      advancement: { classLevels: [{ classId: "psion", level: 5 }] },
    },
  } as Classic;
  expect(bodyFuel(hpPs, 2)?.details?.combat?.hitPoints).toEqual({ maximum: 45, current: 40 });
  expect(bodyFuel(ps, 20)).toBeNull();
  expect(bodyFuel(base, 1)).toBeNull();
  expect(
    boostedConstructMenu(ps, [{ menu: "a", ability: "buff" }], { menu: "a", ability: "celerity" }),
  ).toHaveLength(2);
  expect(
    boostedConstructMenu(ps, [{ menu: "a", ability: "buff" }], { menu: "b", ability: "extra" }),
  ).toBeNull();
  expect(burrowingPowerCheck(ps, 2, 10, 8, 1, 5, () => 15)).toMatchObject({
    cost: 4,
    dc: 19,
    success: true,
  });
  expect(
    chainPowerTargets(ps, 2, 10, { id: "a", damage: 11, energy: "fire" }, [
      { id: "b", distanceFeet: 30 },
    ]),
  ).toMatchObject({
    cost: 8,
    targets: [
      { id: "a", damage: 11 },
      { id: "b", damage: 5 },
    ],
  });
  expect(
    chainPowerTargets(ps, 2, 10, { id: "a", damage: 11, energy: "fire" }, [
      { id: "a", distanceFeet: 30 },
    ]),
  ).toBeNull();
});
it("checks epic domain, defensive and wild shape requirements without inventing class access", () => {
  expect(fourthTenEligibility(base, "brew-potion")?.status).toBe("unmet");
  expect(fourthTenEligibility(base, "bulwark-of-defense")?.missing).toContain("defensive-stance:3");
  expect(fourthTenEligibility(base, "chaotic-rage")?.missing).toContain("rage-uses:5");
  expect(fourthTenEligibility(base, "colossal-wild-shape")?.missing).toContain(
    "gargantuan-wild-shape",
  );
  expect(colossalWildShape(base)).toBe(false);
  expect(bulwarkDefense(base)).toBeNull();
  expect(thirdTenEligibility(base, "bonus-domain", "fire")?.status).toBe("unmet");
  expect(baneEnemy(base, base)).toBe(false);
  const mind = grant(base, "chaotic-mind");
  expect(chaoticMindBlocksInsight(mind, "psionic")).toBe(true);
  expect(chaoticMindBlocksInsight(mind, "magic")).toBe(false);
});
it("rejects missing epic, physical, exposure, and resource prerequisites", () => {
  const plain = {
    ...base,
    experience: 0,
    abilityScores: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 },
    skillRankHalves: [],
    details: {
      combat: { baseAttackBonus: 0 },
      identity: { alignment: "lg", size: "small" },
      feats: [],
    },
  } as Classic;
  expect(thirdTenEligibility(plain, "awesome-blow")?.missing).toEqual([
    "str:25",
    "feat:power-attack",
    "feat:improved-bull-rush",
    "size:large",
  ]);
  expect(thirdTenEligibility(plain, "blinding-speed")?.missing).toEqual([
    "epic-level:21",
    "dex:25",
  ]);
  expect(thirdTenEligibility(plain, "blindsight-5-ft-radius")?.missing).toEqual([
    "bab:4",
    "feat:blind-fight",
    "wis:19",
  ]);
  expect(thirdTenEligibility(plain, "bane-of-enemies")?.missing).toHaveLength(3);
  expect(thirdTenEligibility(plain, "bonus-domain", "war")?.missing).toContain("deity-weapon");
  expect(thirdTenEligibility(plain, "bonus-domain", "chaos")?.missing).toContain(
    "alignment-domain",
  );
  expect(thirdTenEligibility(plain, "breadth-of-knowledge")?.missing).toHaveLength(2);
  expect(thirdTenEligibility(plain, "unknown")).toBeNull();
  expect(fourthTenEligibility(plain, "bulwark-of-defense")?.missing).toHaveLength(3);
  expect(fourthTenEligibility(plain, "chaotic-rage")?.missing).toHaveLength(3);
  expect(fourthTenEligibility(plain, "cleave")).toBeNull();
  expect(fourthTenEligibility(plain, "unknown")).toBeNull();
  expect(blindsightRange(plain)).toBe(0);
  expect(concealmentHit(plain, 0, true, () => 0)).toBe(true);
  expect(concealmentHit(plain, 50, true, () => 90)).toBe(true);
  expect(concealmentHit(plain, 50, true, () => 1)).toBe(false);
  expect(() => concealmentHit(base, 50, true, () => 0)).toThrow();
  let n = 0;
  expect(() => concealmentHit(base, 50, true, () => (++n === 1 ? 1 : 101))).toThrow();
  expect(concealmentHit(base, 50, true, () => 1)).toBe(false);
  const psi = {
    ...base,
    details: {
      ...base.details,
      psionics: {
        maximumPowerPoints: 100,
        currentPowerPoints: 20,
        manifesterLevel: 20,
        psionicFocus: true,
      },
      feats: [
        { featId: "body-fuel" },
        { featId: "boost-construct" },
        { featId: "chain-power" },
        { featId: "burrowing-power" },
      ],
    },
  } as Classic;
  expect(bodyFuel(psi, 0)).toBeNull();
  expect(bodyFuel(psi, 1.5)).toBeNull();
  for (const creatureTypeId of ["undead", "construct"])
    expect(
      bodyFuel({ ...psi, details: { ...psi.details, identity: { creatureTypeId } } }, 1),
    ).toBeNull();
  expect(bodyFuel({ ...psi, abilityScores: { ...psi.abilityScores, str: 1 } }, 1)).toBeNull();
  expect(
    bodyFuel(
      {
        ...psi,
        details: { ...psi.details, psionics: { maximumPowerPoints: 20, currentPowerPoints: 20 } },
      },
      1,
    ),
  ).toBeNull();
  expect(boostedConstructMenu(psi, [], { menu: "a", ability: "x" })).toBeNull();
  expect(
    boostedConstructMenu(psi, [{ menu: "a", ability: "x" }], { menu: "a", ability: "x" }),
  ).toBeNull();
  expect(
    boostedConstructMenu(base, [{ menu: "a", ability: "x" }], { menu: "a", ability: "y" }),
  ).toBeNull();
  expect(burrowingPowerCheck(base, 2, 20, 10, 1, 5, () => 20)).toBeNull();
  expect(burrowingPowerCheck(psi, 2, 20, -1, 1, 5, () => 20)).toBeNull();
  expect(burrowingPowerCheck(psi, 2, 20, 10, -1, 5, () => 20)).toBeNull();
  expect(burrowingPowerCheck(psi, 2, 20, 10, 1, NaN, () => 20)).toBeNull();
  expect(burrowingPowerCheck(psi, 2, 20, 10, 1, 5, () => 0)).toBeNull();
  expect(burrowingPowerCheck(psi, 2, 20, 10, 0, 5, () => 1)).toMatchObject({
    success: false,
    dc: 21,
  });
  for (const energy of ["force", "untyped"])
    expect(chainPowerTargets(psi, 2, 20, { id: "a", damage: 10, energy }, [])).toBeNull();
  expect(chainPowerTargets(psi, 2, 20, { id: "a", damage: -1, energy: "fire" }, [])).toBeNull();
  expect(
    chainPowerTargets(psi, 2, 20, { id: "a", damage: 10, energy: "fire" }, [
      { id: "b", distanceFeet: 31 },
    ]),
  ).toBeNull();
  expect(
    chainPowerTargets(psi, 2, 20, { id: "a", damage: 10, energy: "fire" }, [
      { id: "b", distanceFeet: -1 },
    ]),
  ).toBeNull();
  expect(chainPowerTargets(base, 2, 20, { id: "a", damage: 10, energy: "fire" }, [])).toBeNull();
});
it("checks grant action denial paths and repeatable daily resources", () => {
  expect(updateFirstTen(base, { ...cmd, featId: "unknown" })).toBeNull();
  expect(updateFirstTen(base, { ...cmd, featId: "cloak-dance", choice: "bad" })).toBeNull();
  expect(updateFirstTen(base, { ...cmd, action: "body-fuel", units: 1 })).toBeNull();
  expect(updateFirstTen(base, { ...cmd, action: "blinding-speed", gameDay: 1 })).toBeNull();
  expect(
    updateFirstTen(base, { ...cmd, ...mark, action: "blinding-speed", gameDay: 1 }, clock),
  ).toBeNull();
  expect(updateFirstTen(base, { ...cmd, ...mark, action: "cloak-dance" }, clock)).toBeNull();
  expect(
    updateFirstTen(base, { ...cmd, ...mark, action: "defensive-stance", gameDay: 1 }, clock),
  ).toBeNull();
  const haste = grant(base, "blinding-speed");
  expect(updateFirstTen(haste, { ...cmd, ...mark, action: "blinding-speed" }, clock)).toBeNull();
  expect(
    updateFirstTen(
      haste,
      { ...cmd, ...mark, action: "blinding-speed", gameDay: 1, encounterVersion: 5 },
      clock,
    ),
  ).toBeNull();
  expect(
    updateFirstTen(
      haste,
      { ...cmd, ...mark, action: "blinding-speed", gameDay: 1 },
      { ...clock, turn: 1 },
    ),
  ).toBeNull();
  const started = updateFirstTen(
    haste,
    { ...cmd, ...mark, action: "blinding-speed", gameDay: 1 },
    clock,
  )!.sheet as Classic;
  expect(
    updateFirstTen(started, { ...cmd, ...mark, action: "blinding-speed", gameDay: 1 }, clock),
  ).toBeNull();
  const old = expireEncounterSpellEffects(started, clock.encounterId, 2, false, 6) as Classic;
  expect(
    updateFirstTen(old, { ...cmd, ...mark, action: "blinding-speed", gameDay: 2 }, clock)?.result,
  ).toMatchObject({ used: 1 });
  const exhausted = {
    ...old,
    details: { ...old.details, featContext: { blindingSpeed: { day: 1, used: 5 } } },
  } as Classic;
  expect(
    updateFirstTen(exhausted, { ...cmd, ...mark, action: "blinding-speed", gameDay: 1 }, clock),
  ).toBeNull();
  const dancer = grant(base, "cloak-dance");
  const dance = updateFirstTen(dancer, { ...cmd, ...mark, action: "cloak-dance" }, clock)!
    .sheet as Classic;
  expect(cloakDanceConcealment(dance)).toBe(20);
  expect(updateFirstTen(dance, { ...cmd, ...mark, action: "cloak-dance" }, clock)).toBeNull();
});
it("verifies positive epic domain and favored enemy admission and defensive stance", () => {
  const cleric = {
    ...base,
    details: {
      ...base.details,
      cleric: {
        level: 20,
        domains: ["good", "sun"],
        patronDomains: ["good", "sun", "fire", "war"],
        conversion: "cure",
        turningUsed: 0,
        prayerHour: 1,
        domainUses: {},
        command: [],
        exCleric: false,
      },
      spellcasting: [
        {
          sourceId: "cleric",
          tradition: "divine",
          casterLevel: 20,
          slots: [{ level: 9, base: 1 }],
          spells: [],
          domains: ["good", "sun"],
        },
      ],
    },
  } as Classic;
  expect(grant(cleric, "bonus-domain", "fire").details?.cleric?.domains).toContain("fire");
  expect(grant(cleric, "bonus-domain", "war")).toBeUndefined();
  const war = grant(
    {
      ...cleric,
      details: {
        ...cleric.details,
        cleric: { ...cleric.details!.cleric!, favoredWeapon: "longsword" },
      },
    },
    "bonus-domain",
    "war",
  );
  expect(war?.details).toMatchObject({
    proficiencies: { weaponIds: ["longsword"] },
    cleric: { domains: ["good", "sun", "war"] },
  });
  expect(war?.details?.feats).toContainEqual({
    featId: "weapon-focus",
    choice: "longsword",
    sourceId: "cleric",
  });
  const ranger = {
    ...base,
    details: {
      ...base.details,
      ranger: {
        level: 20,
        enemies: ["animal", "dragon", "construct", "plant", "undead"].map((id) => ({
          id,
          bonus: 2,
        })),
        armor: "none",
        trackUsed: 0,
      },
    },
  } as unknown as Classic;
  const enemy = {
    ...base,
    details: { ...base.details, identity: { creatureTypeId: "dragon" } },
  } as Classic;
  const bane = {
    ...ranger,
    details: { ...ranger.details, feats: [{ featId: "bane-of-enemies" }] },
  } as Classic;
  expect(baneEnemy(bane, enemy)).toBe(true);
  expect(baneEnemy(bane, base)).toBe(false);
  const stance = {
    ...base,
    details: {
      ...base.details,
      features: [
        { featureId: "defensive-stance", category: "class", uses: { id: "stance", maximum: 3 } },
      ],
    },
  } as Classic;
  const b = grant(stance, "bulwark-of-defense");
  const action = { ...cmd, ...mark, action: "defensive-stance", gameDay: 1 };
  const started = updateFirstTen(b, action, clock)!.sheet as Classic;
  expect(bulwarkDefense(started)).toMatchObject({ str: 4, con: 6, resistance: 4, dodge: 6 });
  expect(updateFirstTen(started, action, clock)).toBeNull();
  expect(
    bulwarkDefense(
      expireEncounterSpellEffects(started, clock.encounterId, 20, false, 50) as Classic,
    ),
  ).toBeNull();
  const wild = {
    ...base,
    details: { ...base.details, feats: [{ featId: "gargantuan-wild-shape" }] },
  } as Classic;
  expect(colossalWildShape(grant(wild, "colossal-wild-shape"))).toBe(true);
});
it("uses confirmed distance to bypass concealment with Blindsight and rejects excessive melee reach", () => {
  const sensed = grant(base, "blindsight-5-ft-radius");
  const invisible = {
    ...base,
    details: { ...base.details, conditions: [{ conditionId: "invisible" }] },
  } as Classic;
  const input = { attacker: sensed, target: invisible, attackId: "sword", attackIndex: 0 };
  const roll = (sides: number) => (sides === 100 ? 1 : sides === 20 ? 15 : sides);
  expect(campaignCombatEngine.attack(pin, input, roll)?.hit).toBe(false);
  expect(campaignCombatEngine.attack(pin, { ...input, distanceFeet: 5 }, roll)?.hit).toBe(true);
  expect(campaignCombatEngine.attack(pin, { ...input, distanceFeet: 10 }, roll)).toBeNull();
  const attack = { attacker: invisible, target: sensed, attackId: "sword", attackIndex: 0 };
  const nearby = campaignCombatEngine.attack(pin, { ...attack, distanceFeet: 5 }, roll);
  const unknown = campaignCombatEngine.attack(pin, attack, roll);
  // Blind-Fight already protects the defender from invisible melee attacks.
  expect(nearby?.attackBonus).toBe(unknown?.attackBonus);
});
it("persists Awesome Blow displacement from confirmed grid positions and rejects pushing closer", () => {
  const enemy = {
    ...base,
    details: {
      ...base.details,
      identity: { ...base.details?.identity, size: "medium" },
      combat: { ...base.details?.combat, savingThrows: { reflex: { base: 0 } } },
    },
  } as Classic;
  const a = grant(base, "awesome-blow");
  const place = (s: Classic, x: number) =>
    updateFirstTen(
      s,
      { ...cmd, ...mark, action: "tactical-position", tacticalPosition: { x, y: 0 } },
      clock,
    )?.sheet as Classic;
  const attacker = place(a, 0),
    target = place(enemy, 1);
  const input = {
    attacker,
    target,
    attackId: "sword",
    attackIndex: 0,
    awesomeBlow: true as const,
    encounter: { id: clock.encounterId, round: 1 },
  };
  let dice = 0;
  const roll = (n: number) => (n === 20 ? (++dice === 1 ? 15 : 1) : n);
  const resolved = campaignCombatEngine.attack(
    pin,
    { ...input, awesomeDirection: { x: 1, y: 0 } },
    roll,
  );
  expect(resolved).toMatchObject({
    awesomeBlow: { success: false, pushFeet: 10, position: { x: 3, y: 0 } },
    targetSheet: { details: { featContext: { tacticalPosition: { x: 3, y: 0 } } } },
  });
  expect(
    campaignCombatEngine.attack(pin, { ...input, awesomeDirection: { x: -1, y: 0 } }, roll),
  ).toBeNull();
  const obstacleTarget = {
    ...target,
    details: {
      ...target.details,
      featContext: {
        ...target.details?.featContext,
        tacticalObstacles: [{ id: "wall", x: 2, y: 0, hardness: 2, hitPoints: 20 }],
      },
    },
  };
  dice = 0;
  const collision = campaignCombatEngine.attack(
    pin,
    { ...input, target: obstacleTarget, awesomeDirection: { x: 1, y: 0 } },
    roll,
  );
  expect(collision).toMatchObject({
    damage: 17,
    awesomeBlow: {
      dc: 11,
      pushFeet: 0,
      position: { x: 1, y: 0 },
      collision: { obstacleId: "wall", damage: 6, obstacleHp: 16 },
    },
    targetSheet: {
      details: { featContext: { tacticalObstacles: [{ id: "wall", hitPoints: 16 }] } },
    },
  });
});
it("recovers ability burn naturally once per confirmed rest day", () => {
  const a = {
    ...base,
    details: { ...base.details, abilities: { burn: { str: 3, dex: 2, con: 1 } } },
  };
  const action = { ...cmd, action: "recover-burn", gameDay: 1, restHours: 8 };
  const rest = updateFirstTen(a, action);
  expect(rest).toMatchObject({
    sheet: { details: { abilities: { burn: { str: 2, dex: 1, con: 0 } } } },
  });
  expect(updateFirstTen(rest?.sheet, action)).toBeNull();
  expect(updateFirstTen(rest?.sheet, { ...action, gameDay: 2, restHours: 24 })).toMatchObject({
    sheet: { details: { abilities: { burn: { str: 0, dex: 0, con: 0 } } } },
  });
});
