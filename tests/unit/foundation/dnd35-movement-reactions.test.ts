import { expect, it } from "vitest";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import {
  resolveConstructMovementReactions,
  resolveCharacterMovement,
  resolveActionReactions,
  movementProvokes,
  tacticalGridFeet,
} from "@/shared/rules-engine/dnd35-movement-reactions";
const encounterId = "00000000-0000-4000-8000-000000000010",
  summonId = "00000000-0000-4000-8000-000000000011";
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
};
const actor = (side: string, x: number, y: number, extra: object = {}) => ({
  ...base,
  details: {
    featContext: { tacticalPosition: { encounterId, side, x, y } },
    combat: {
      armorClass: {},
      hitPoints: { current: 100, maximum: 100 },
      attacks: [
        {
          id: "claw",
          label: "Claw",
          mode: "natural",
          attackBonuses: [10],
          damage: "1d6",
          damageType: ["slashing"],
        },
      ],
    },
    ...extra,
  },
});
const owner = (mobility: boolean) => ({
  ...actor("party", 0, -2),
  details: {
    ...actor("party", 0, -2).details,
    summonedCreatures: [
      {
        summonId,
        creatureId: "astral",
        creatureRevision: 1,
        spellId: "srd35-power-astral-construct",
        encounterId,
        expiresRound: 10,
        hitPoints: 36,
        maximumHitPoints: 36,
        quantity: 1,
        astral: {
          level: 3,
          choices: [{ menu: "a", ability: mobility ? "mobility" : "buff" }],
          boosted: false,
          position: { x: 0, y: 0 },
        },
      },
    ],
  },
});
const participants = [
  { characterId: "target", sheet: actor("enemy", 0, 1) },
  { characterId: "other", sheet: actor("enemy", 1, -1) },
  { characterId: "ally", sheet: actor("party", 0, -1) },
];
const clock = {
  encounterId,
  round: 2,
  turn: 0,
  order: [{ characterId: "owner" }, ...participants.map((x) => ({ characterId: x.characterId }))],
};
const path = [
  { x: 1, y: 0 },
  { x: 2, y: 0 },
  { x: 3, y: 0 },
];
const dice = (n: number) => (n === 20 ? 12 : n);
const run = (
  s: unknown,
  p = participants,
  opts: Parameters<typeof resolveConstructMovementReactions>[6] = {},
  steps = path,
  c = clock,
  roll = dice,
) => resolveConstructMovementReactions(s, summonId, "owner", p, steps, c, roll, opts);
it("derives threats, suppresses spring target, preserves mobility and spends one reaction per enemy", () => {
  expect(tacticalGridFeet({ x: 0, y: 0 }, { x: 2, y: 2 })).toBe(15);
  expect(movementProvokes({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 3, y: 0 }, 5)).toBe(false);
  expect(movementProvokes({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }, 5)).toBe(false);
  const normal = run(owner(false), participants, { springTarget: "target" });
  expect(normal).toMatchObject({
    mapped: true,
    reactions: [{ characterId: "other", hit: true, damage: 6 }],
    sheet: {
      details: { summonedCreatures: [{ hitPoints: 30, astral: { position: { x: 3, y: 0 } } }] },
    },
  });
  const mobile = run(owner(true), participants, { springTarget: "target" });
  expect(mobile).toMatchObject({
    reactions: [{ characterId: "other", hit: false, damage: 0 }],
    sheet: { details: { summonedCreatures: [{ hitPoints: 36 }] } },
    updates: [
      {
        characterId: "other",
        sheet: { details: { featContext: { movementReactions: { used: 1, round: 2 } } } },
      },
    ],
  });
  expect(
    run(owner(false), participants, { springTarget: "target", alreadyReacted: ["other"] })
      ?.reactions,
  ).toEqual([]);
  const updated = participants.map((x) =>
    x.characterId === "other" ? { ...x, sheet: normal!.updates[0].sheet as typeof x.sheet } : x,
  );
  expect(run(owner(false), updated, { springTarget: "target" })?.reactions).toEqual([]);
  expect(
    run(owner(false), participants, { fiveFootStep: true }, [{ x: 1, y: 0 }])?.reactions,
  ).toEqual([]);
  expect(run(owner(false), participants, { fiveFootStep: true })).toBeNull();
  expect(run(owner(false), participants, {}, [{ x: 0, y: 1 }])).toBeNull();
  expect(run(owner(false), participants, {}, [{ x: 2, y: 0 }])).toBeNull();
  expect(run({}, participants)).toBeNull();
});
it("enforces mapped sides and avoids attacks by flat-footed or incapacitated foes", () => {
  const missing = participants.map((x) =>
    x.characterId === "other"
      ? {
          ...x,
          sheet: {
            ...x.sheet,
            details: {
              ...x.sheet.details,
              featContext: { tacticalPosition: { encounterId, x: 1, y: -1 } },
            },
          } as typeof x.sheet,
        }
      : x,
  );
  expect(run(owner(false), missing)).toBeNull();
  expect(
    run(owner(false), participants, { springTarget: "target" }, path, { ...clock, round: 1 })
      ?.reactions,
  ).toEqual([]);
  const reflex = participants.map((x) =>
    x.characterId === "other"
      ? {
          ...x,
          sheet: {
            ...x.sheet,
            details: { ...x.sheet.details, feats: [{ featId: "combat-reflexes" }] },
          },
        }
      : x,
  );
  expect(
    run(owner(false), reflex, { springTarget: "target" }, path, { ...clock, round: 1 })?.reactions,
  ).toHaveLength(1);
  const blocked = participants.map((x) =>
    x.characterId === "other"
      ? {
          ...x,
          sheet: {
            ...x.sheet,
            details: {
              ...x.sheet.details,
              conditions: [{ conditionId: "stunned", permanent: true }],
            },
          },
        }
      : x,
  );
  expect(run(owner(false), blocked, { springTarget: "target" })?.reactions).toEqual([]);
});

it("moves ordinary characters with a shared reaction budget and one move per turn", () => {
  const mover = actor("party", 0, 0);
  const raw = {
    ...mover,
    details: { ...mover.details, combat: { ...mover.details.combat, speed: { land: 30 } } },
  };
  const runMove = (s: unknown = raw, ps = participants, points = path, step = false) =>
    resolveCharacterMovement(s, "owner", ps, points, { ...clock, version: 5 }, dice, step);
  const result = runMove();
  expect(result).toMatchObject({
    reactions: [
      { characterId: "target", hit: true, damage: 6 },
      { characterId: "other", hit: true, damage: 6 },
    ],
    sheet: {
      details: {
        combat: { hitPoints: { current: 88 } },
        featContext: {
          tacticalPosition: { x: 3, y: 0 },
          tacticalMove: { feet: 15, version: 5, fiveFootStep: false },
        },
      },
    },
  });
  expect(runMove(result!.sheet)).toBeNull();
  expect(runMove(raw, participants, [{ x: 1, y: 0 }], true)?.reactions).toEqual([]);
  expect(runMove(raw, participants, path, true)).toBeNull();
  expect(runMove(raw, participants, [{ x: 0, y: 1 }])).toBeNull();
  expect(runMove(raw, participants, [{ x: 4, y: 0 }])).toBeNull();
  expect(
    runMove({
      ...raw,
      details: { ...raw.details, conditions: [{ conditionId: "prone", permanent: true }] },
    }),
  ).toBeNull();
  const used = participants.map((x) => ({
    characterId: x.characterId,
    sheet: result!.updates.find((y) => y.characterId === x.characterId)?.sheet ?? x.sheet,
  })) as typeof participants;
  expect(runMove(raw, used)?.reactions).toEqual([]);
  const dying = {
    ...raw,
    details: {
      ...raw.details,
      combat: { ...raw.details.combat, hitPoints: { current: 1, maximum: 100 } },
    },
  };
  expect(runMove(dying)).toMatchObject({
    stopped: true,
    sheet: { details: { featContext: { tacticalPosition: { x: 0, y: 0 } } } },
  });
});
it.each([2, 3, 4])("honors a x%i critical multiplier during a movement reaction", (multiplier) => {
  const mover = actor("party", 0, 0);
  const raw = {
    ...mover,
    details: { ...mover.details, combat: { ...mover.details.combat, speed: { land: 30 } } },
  };
  const enemy = actor("enemy", 0, 1);
  const ps = [
    {
      characterId: "target",
      sheet: {
        ...enemy,
        details: {
          ...enemy.details,
          combat: {
            ...enemy.details.combat,
            attacks: enemy.details.combat.attacks.map((a) => ({
              ...a,
              criticalMultiplier: multiplier,
            })),
          },
        },
      },
    },
  ];
  expect(
    resolveCharacterMovement(
      raw,
      "owner",
      ps,
      [{ x: 1, y: 0 }],
      { ...clock, version: 5 },
      (n) => n,
    ),
  ).toMatchObject({
    reactions: [{ hit: true, damage: 6 * multiplier }],
    sheet: { details: { combat: { hitPoints: { current: 100 - 6 * multiplier } } } },
  });
});

it.each([
  ["longsword", 2],
  ["greataxe", 3],
  ["scythe", 4],
] as const)(
  "uses the trusted %s critical multiplier x%i rather than a sheet override",
  (weapon, multiplier) => {
    const mover = actor("party", 0, 0);
    const raw = {
      ...mover,
      details: { ...mover.details, combat: { ...mover.details.combat, speed: { land: 30 } } },
    };
    const enemy = actor("enemy", 0, 1);
    const ps = [
      {
        characterId: "target",
        sheet: {
          ...enemy,
          details: {
            ...enemy.details,
            combat: {
              ...enemy.details.combat,
              attacks: enemy.details.combat.attacks.map((a) => ({
                ...a,
                mode: "melee",
                weaponDefinitionId: "srd35-weapon-" + weapon,
                criticalMultiplier: 1,
                criticalThreatMinimum: 20,
              })),
            },
          },
        },
      },
    ];
    expect(
      resolveCharacterMovement(
        raw,
        "owner",
        ps,
        [{ x: 1, y: 0 }],
        { ...clock, version: 5 },
        (n) => n,
      ),
    ).toMatchObject({
      reactions: [{ hit: true, damage: 6 * multiplier }],
    });
  },
);

it("provoking a stationary action spends the shared reaction budget without using movement or Mobility", () => {
  const mover = actor("party", 0, 0);
  const raw = { ...mover, details: { ...mover.details, feats: [{ featId: "mobility" }] } };
  const result = resolveActionReactions(raw, "owner", participants, { ...clock, version: 5 }, dice);
  expect(result).toMatchObject({
    reactions: [
      { characterId: "target", damage: 6 },
      { characterId: "other", damage: 6 },
    ],
    sheet: {
      details: {
        combat: { hitPoints: { current: 88 } },
        featContext: { tacticalPosition: { x: 0, y: 0 } },
      },
    },
  });
  expect(result?.sheet.details?.featContext?.tacticalMove).toBeUndefined();
  const spent = participants.map((p) => ({
    characterId: p.characterId,
    sheet: result?.updates.find((x) => x.characterId === p.characterId)?.sheet ?? p.sheet,
  }));
  expect(
    resolveActionReactions(raw, "owner", spent, { ...clock, version: 5 }, dice)?.reactions,
  ).toEqual([]);
});
