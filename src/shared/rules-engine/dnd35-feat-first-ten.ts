import {
  seventhEighthIds,
  seventhEighthEligibility,
  activeSeventhEighth,
} from "./dnd35-feat-seventh-eighth";
import { availablePowerPoints, spendPowerPoints } from "./dnd35-weapon-properties";
import {
  fifthSixthIds,
  fifthSixthEligibility,
  furtherExposureSpells,
  activeFifthSixth,
  conductivityReaction,
} from "./dnd35-feat-fifth-sixth";
import { fourthTenIds, fourthTenEligibility } from "./dnd35-feat-fourth-ten";
import {
  thirdTenIds,
  thirdTenEligibility,
  extraExposureSpells,
  bodyFuel,
  bodyFuelHitPoints,
  blindingSpeedBudget,
} from "./dnd35-feat-third-ten";
import { nextTenIds, nextTenEligibility } from "./dnd35-feat-next-ten";
import { z } from "zod";
import {
  characterSheetSchema,
  CampaignSystem,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicRecordedLevel } from "./dnd35-progression";
import { psionicFeatEligibility, hasPsionicFeat } from "./dnd35-psionic-feats";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const norm = (id: string) => id.replace(/^srd35-(?:variant-)?feat-/, "");
const has = (s: Classic, id: string, choice?: string) =>
  !!s.details?.feats?.some((x) => norm(x.featId) === id && (!choice || x.choice === choice));
export const wearableSlots = [
  "head",
  "eyes",
  "shoulders",
  "neck",
  "armor",
  "body",
  "torso",
  "wrists",
  "hands",
  "ring",
  "waist",
  "feet",
] as const;
export const jauntSpells = ["teleport", "teleport-greater", "plane-shift", "shadow-walk"] as const;
export function specialAttackAvailable(s: Classic, id: string) {
  const d = s.details;
  if (id === "stunning-fist") return !!d?.monk && has(s, "stunning-fist");
  if (id === "quivering-palm") return (d?.monk?.level ?? 0) >= 15;
  if (id === "suggestion") return (d?.bard?.level ?? 0) >= 6;
  if (id === "mass-suggestion") return (d?.bard?.level ?? 0) >= 18;
  // Explicit special-attack features are separate from spells and ordinary attacks.
  return !!d?.features?.some((x) => x.featureId === id && x.specialAttack === true);
}
export function firstTenEligibility(s: Classic, raw: string, choice?: string) {
  const id = norm(raw),
    missing: string[] = [];
  if (id === "ability-focus") {
    if (!choice || !specialAttackAvailable(s, choice)) missing.push("special-attack-choice");
  } else if (id === "accurate-jaunt") {
    if (!s.details?.featContext?.spelltouchedEnabled) missing.push("spelltouched-variant");
    if (!s.details?.featContext?.spellExposure?.some((x) => jauntSpells.some((y) => x === y)))
      missing.push("qualifying-spell-exposure");
  } else if (id === "additional-magic-item-space") {
    if ((classicRecordedLevel(s)?.characterLevel ?? 0) < 21) missing.push("epic-level:21");
    if (!wearableSlots.some((x) => x === choice)) missing.push("wearable-slot-choice");
  } else if (id === "armor-proficiency-heavy") {
    if (!armorProficient(s, "light")) missing.push("feat:armor-proficiency-light");
    if (!armorProficient(s, "medium")) missing.push("feat:armor-proficiency-medium");
  } else if (id === "gargantuan-wild-shape") {
    if ((classicRecordedLevel(s)?.characterLevel ?? 0) < 21) missing.push("epic-level:21");
    if ((s.details?.druid?.level ?? 0) < 15) missing.push("huge-wild-shape");
  } else
    return (
      nextTenEligibility(s, raw, armorProficient(s, "light")) ??
      thirdTenEligibility(s, raw, choice) ??
      fourthTenEligibility(s, raw) ??
      fifthSixthEligibility(s, raw) ??
      seventhEighthEligibility(s, raw, choice)
    );
  return { status: missing.length ? ("unmet" as const) : ("met" as const), missing };
}
export function abilityFocusBonus(s: Classic, attack: string) {
  return has(s, "ability-focus", attack) && specialAttackAvailable(s, attack) ? 2 : 0;
}
export function wearableCapacity(s: Classic, slot: string) {
  if (!wearableSlots.some((x) => x === slot)) return null;
  return (
    (slot === "ring" ? 2 : 1) +
    Number(
      has(s, "additional-magic-item-space", slot) &&
        firstTenEligibility(s, "additional-magic-item-space", slot)?.status === "met",
    )
  );
}
export function validWearableSlots(s: Classic) {
  const rows = s.details?.equipment?.equipped ?? [],
    ids = new Set<string>();
  for (const r of rows) {
    if (ids.has(r.inventoryEntryId)) return false;
    ids.add(r.inventoryEntryId);
  }
  return wearableSlots.every(
    (slot) => rows.filter((x) => x.slot === slot).length <= (wearableCapacity(s, slot) ?? 0),
  );
}
export function armorProficient(s: Classic, category: "light" | "medium" | "heavy"): boolean {
  const ids = s.details?.proficiencies?.armorIds ?? [];
  if (
    ids.some((x) => {
      const key = x.replace(/^srd35-armor-/, "");
      return key === category || key === "heavy" || (key === "medium" && category === "light");
    })
  )
    return true;
  const cls = s.details?.advancement?.classLevels ?? [];
  if (
    cls.some((x) =>
      ["fighter", "cleric", "paladin", "psychic-warrior"].includes(
        x.classId.replace(/^srd35-class-/, ""),
      ),
    )
  )
    return true;
  if (
    category !== "heavy" &&
    cls.some((x) => ["barbarian", "druid"].includes(x.classId.replace(/^srd35-class-/, "")))
  )
    return true;
  if (
    category === "light" &&
    cls.some((x) => ["bard", "ranger", "wilder", "soulknife", "druid", "rogue"].includes(x.classId))
  )
    return true;
  if (category === "heavy")
    return has(s, "armor-proficiency-heavy") && armorProficient(s, "medium");
  if (category === "medium")
    return has(s, "armor-proficiency-medium") && armorProficient(s, "light");
  return has(s, "armor-proficiency-light");
}
export function nonproficientArmorPenalty(s: Classic) {
  const c =
    s.details?.combat?.armorCategory ??
    s.details?.barbarian?.armor ??
    s.details?.monk?.armor ??
    s.details?.ranger?.armor ??
    s.details?.bard?.armor ??
    s.details?.soulknife?.armor;
  return c && c !== "none" && !armorProficient(s, c)
    ? Math.min(0, s.details?.skills?.armorCheckPenalty ?? 0)
    : 0;
}
export function alignedAttackTag(s: Classic, choice: string) {
  if (
    !hasPsionicFeat(s, "aligned-attack", choice) ||
    psionicFeatEligibility(s, "aligned-attack", choice).status !== "met" ||
    !s.details?.psionics?.psionicFocus
  )
    return null;
  return (
    (
      {
        chaos: "chaotic",
        law: "lawful",
        good: "good",
        evil: "evil",
        chaotic: "chaotic",
        lawful: "lawful",
      } as Record<string, string>
    )[choice] ?? null
  );
}
export function antipsionicMagicBonus(caster: Classic, target: Classic) {
  return (target.details?.combat?.powerResistance ?? 0) > 0 &&
    has(caster, "antipsionic-magic") &&
    psionicFeatEligibility(caster, "antipsionic-magic").status === "met"
    ? 2
    : 0;
}
export function antipsionicDispelDc(caster: Classic, manifestLevel: number) {
  return (
    (has(caster, "antipsionic-magic") &&
    psionicFeatEligibility(caster, "antipsionic-magic").status === "met"
      ? 13
      : 11) + manifestLevel
  );
}
const table = {
  very: [97, 99, 100],
  studied: [94, 97, 99],
  casual: [88, 94, 98],
  once: [76, 88, 96],
} as const;
export type Familiarity = keyof typeof table;
export function teleportOutcome(familiarity: Familiarity, n: number) {
  if (
    !Number.isInteger(n) ||
    n < 1 ||
    n > 100 ||
    !Object.prototype.hasOwnProperty.call(table, familiarity)
  )
    return null;
  const [on, off, similar] = table[familiarity];
  return n <= on ? "on-target" : n <= off ? "off-target" : n <= similar ? "similar-area" : "mishap";
}
// This resolver returns both server-produced rolls; choosing a better outcome is
// independent of the destination workflow and cannot change the travel distance.
export function accurateJauntRoll(
  s: Classic,
  spell: string,
  roll: (sides: number) => number,
  sides = 100,
) {
  if (
    !["teleport", "plane-shift", "shadow-walk"].includes(spell) ||
    !Number.isInteger(sides) ||
    sides < 2 ||
    sides > 100
  )
    return null;
  const count = spell === "plane-shift" ? 5 : 1,
    die = spell === "shadow-walk" ? 10 : sides;
  const attempt = () => {
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const n = roll(die);
      if (!Number.isInteger(n) || n < 1 || n > die) return null;
      sum += n;
    }
    return sum;
  };
  const first = attempt();
  if (first === null) return null;
  const eligible =
    has(s, "accurate-jaunt") && firstTenEligibility(s, "accurate-jaunt")?.status === "met";
  const second = eligible ? attempt() : undefined;
  if (second === null) return null;
  return {
    rolls: second === undefined ? [first] : [first, second],
    preferred: Math.min(first, second ?? first),
  };
}
export const firstTenCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "enable-spelltouched",
    "record-exposure",
    "travel-roll",
    "travel-arrive",
    "travel-mishap",
    "register-special-attack",
    "grant-feat",
    "body-fuel",
    "recover-burn",
    "blinding-speed",
    "cloak-dance",
    "defensive-stance",
    "tactical-position",
    "tactical-move",
    "catch-fire",
    "diehard-choice",
  ]),
  confirmed: z.literal(true),
  spell: z.enum([...jauntSpells, ...extraExposureSpells, ...furtherExposureSpells]).optional(),
  fullConcealment: z.boolean().optional(),
  diehardConscious: z.boolean().optional(),
  environmentalIgnition: z.literal(true).optional(),
  units: z.number().int().min(1).max(20).optional(),
  gameDay: z.number().int().positive().optional(),
  restHours: z.number().int().min(8).max(24).optional(),
  tacticalObstacles: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(128),
        x: z.number().int().min(-10000).max(10000),
        y: z.number().int().min(-10000).max(10000),
        hardness: z.number().int().min(0).max(100),
        hitPoints: z.number().int().min(0).max(100000),
      }),
    )
    .max(32)
    .optional(),
  tacticalPosition: z
    .strictObject({
      side: z.string().min(1).max(128).optional(),
      x: z.number().int().min(-10000).max(10000),
      y: z.number().int().min(-10000).max(10000),
    })
    .optional(),
  path: z
    .array(
      z.strictObject({
        x: z.number().int().min(-10000).max(10000),
        y: z.number().int().min(-10000).max(10000),
      }),
    )
    .min(1)
    .max(64)
    .optional(),
  fiveFootStep: z.boolean().optional(),
  direChargeTargetId: z.string().min(1).max(128).optional(),
  failedSave: z.boolean().optional(),
  saveRequired: z.boolean().optional(),
  featId: z.string().min(1).max(128).optional(),
  choice: z.string().min(1).max(128).optional(),
  destination: z.string().min(1).max(128).optional(),
  travelOperationId: z.uuid().optional(),
  chosenRoll: z.number().int().min(0).max(1).optional(),
  sourceId: z.string().min(1).max(128).optional(),
  specialFeature: z
    .strictObject({
      featureId: z.string().min(1).max(128),
      dc: z.number().int().min(1).max(1000),
      kind: z.enum(["fortitude", "reflex", "will"]),
      effect: z.discriminatedUnion("kind", [
        z.strictObject({
          kind: z.literal("damage"),
          type: z.enum(["acid", "cold", "electricity", "fire", "sonic", "physical", "untyped"]),
          count: z.number().int().min(1).max(40),
          sides: z.number().int().min(2).max(100),
          halfOnSave: z.boolean(),
        }),
        z.strictObject({
          kind: z.literal("condition"),
          condition: z.enum([
            "shaken",
            "frightened",
            "stunned",
            "dazed",
            "blinded",
            "deafened",
            "sickened",
            "entangled",
            "paralyzed",
            "prone",
          ]),
          rounds: z.number().int().min(1).max(100),
        }),
      ]),
      uses: z.number().int().min(1).max(100).optional(),
    })
    .optional(),
  familiarity: z.enum(["very", "studied", "casual", "once"]).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
export const firstTenIds = [
  "ability-focus",
  "accurate-jaunt",
  "acrobatic",
  "additional-magic-item-space",
  "agile",
  "alertness",
  "aligned-attack",
  "animal-affinity",
  "antipsionic-magic",
  "armor-proficiency-heavy",
] as const;
export function updateFirstTen(
  raw: unknown,
  command: unknown,
  clock?: {
    status: string;
    encounterId?: string;
    version?: number;
    order?: { characterId: string }[];
    turn?: number;
  },
  roll: (sides: number) => number = () => 1,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = firstTenCommandSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !q.success ||
    (clock?.status === "active"
      ? ![
          "blinding-speed",
          "cloak-dance",
          "defensive-stance",
          "tactical-position",
          "catch-fire",
          "diehard-choice",
        ].includes(q.data.action) ||
        q.data.encounterId !== clock.encounterId ||
        q.data.encounterVersion !== clock.version ||
        (q.data.action !== "diehard-choice" &&
          clock.order?.[clock.turn ?? -1]?.characterId !== q.data.characterId)
      : !!q.data.encounterId ||
        !!q.data.encounterVersion ||
        [
          "blinding-speed",
          "cloak-dance",
          "defensive-stance",
          "tactical-position",
          "catch-fire",
        ].includes(q.data.action))
  )
    return null;
  const s = a.data,
    d = s.details,
    c = q.data,
    context = d?.featContext ?? {};
  if (!d) return null;
  if (c.action === "diehard-choice") {
    const hp = d.combat?.hitPoints;
    if (
      !activeSeventhEighth(s, "diehard") ||
      c.diehardConscious === undefined ||
      hp?.current === undefined ||
      hp.current <= -10 ||
      context.diehardConscious === c.diehardConscious
    )
      return null;
    return {
      sheet: characterSheetSchema.parse({
        ...s,
        details: {
          ...d,
          featContext: { ...context, diehardConscious: c.diehardConscious },
          combat: {
            ...d.combat,
            hitPoints: { ...hp, ...(hp.current < 0 ? { stable: true } : {}) },
          },
        },
      }),
      result: { diehardConscious: c.diehardConscious },
    };
  }
  if (c.action === "catch-fire") {
    if (
      !activeFifthSixth(s, "controlled-immolation") ||
      !clock?.encounterId ||
      !clock.version ||
      !clock.order?.length ||
      context.immolation ||
      (!c.environmentalIgnition &&
        !d.alchemicalEffects?.some(
          (x) => x.kind === "burning" && x.encounterId === clock.encounterId,
        ))
    )
      return null;
    const n = roll(4);
    if (!Number.isInteger(n) || n < 1 || n > 4) return null;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          alchemicalEffects: d.alchemicalEffects?.filter(
            (x) => x.kind !== "burning" || x.encounterId !== clock.encounterId,
          ),
          featContext: {
            ...context,
            immolation: {
              encounterId: clock.encounterId,
              expiresVersion: clock.version + n * clock.order.length,
            },
          },
        },
      },
      result: { rounds: n, fireDamage: 0 },
    };
  }
  if (c.action === "tactical-position") {
    if (!c.tacticalPosition || !clock?.encounterId || context.defensiveStanceActive) return null;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          featContext: {
            ...context,
            tacticalPosition: { encounterId: clock.encounterId, ...c.tacticalPosition },
            tacticalObstacles: c.tacticalObstacles ?? context.tacticalObstacles,
          },
        },
      },
      result: { tacticalPosition: c.tacticalPosition },
    };
  }
  if (c.action === "cloak-dance") {
    if (
      !has(s, "cloak-dance") ||
      fourthTenEligibility(s, "cloak-dance")?.status !== "met" ||
      !clock?.encounterId ||
      !clock.version ||
      !clock.order?.length ||
      context.cloakDance
    )
      return null;
    const percent = c.fullConcealment ? 50 : 20;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          featContext: {
            ...context,
            cloakDance: {
              encounterId: clock.encounterId,
              expiresVersion: clock.version + clock.order.length,
              percent,
            },
          },
        },
      },
      result: { concealment: percent },
    };
  }
  if (c.action === "defensive-stance") {
    if (
      !has(s, "bulwark-of-defense") ||
      fourthTenEligibility(s, "bulwark-of-defense")?.status !== "met" ||
      !clock?.encounterId ||
      !clock.version ||
      !clock.order?.length ||
      !c.gameDay
    )
      return null;
    const hp = d.combat?.hitPoints,
      hd = classicRecordedLevel(s)?.characterLevel ?? 0;
    if (
      !hp ||
      hp.current === undefined ||
      hp.maximum === undefined ||
      hp.current <= 0 ||
      !hd ||
      d.conditions?.some((x) => ["fatigued", "exhausted"].includes(x.conditionId))
    )
      return null;
    const hpBonus = 3 * hd,
      conMod = Math.floor(
        (s.abilityScores.con +
          (d.abilities?.inherent?.con ?? 0) -
          (d.abilities?.damage?.con ?? 0) -
          (d.abilities?.drain?.con ?? 0) +
          6 -
          10) /
          2,
      );
    const rounds = Math.max(1, 3 + conMod);
    const old = context.defensiveStanceActive,
      used = context.defensiveStanceDay === c.gameDay ? (context.defensiveStanceUsed ?? 0) : 0,
      limit = d.features?.find((x) => x.featureId === "defensive-stance")?.uses?.maximum ?? 0;
    if (old || used >= limit || c.gameDay < (context.defensiveStanceDay ?? 0)) return null;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          combat: {
            ...d.combat,
            hitPoints: { ...hp, current: hp.current + hpBonus, maximum: hp.maximum + hpBonus },
          },
          featContext: {
            ...context,
            defensiveStanceDay: c.gameDay,
            defensiveStanceUsed: used + 1,
            defensiveStanceActive: {
              encounterId: clock.encounterId,
              expiresVersion: clock.version + clock.order.length * rounds,
              hpBonus,
            },
          },
        },
      },
      result: { stanceUsed: used + 1 },
    };
  }
  if (c.action === "recover-burn") {
    const burn = d.abilities?.burn;
    if (
      !c.gameDay ||
      !c.restHours ||
      c.gameDay <= (context.bodyFuelRecoveryDay ?? 0) ||
      !burn ||
      !Object.values(burn).some((n) => n > 0)
    )
      return null;
    const recovery = c.restHours === 24 ? 2 : 1;
    const remaining = Object.fromEntries(
      Object.entries(burn).map(([key, n]) => [key, Math.max(0, n - recovery)]),
    );
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          abilities: { ...d.abilities, burn: remaining },
          ...(d.combat?.hitPoints
            ? { combat: { ...d.combat, hitPoints: bodyFuelHitPoints(s, remaining.con ?? 0) } }
            : {}),
          featContext: { ...context, bodyFuelRecoveryDay: c.gameDay },
        },
      },
      result: { burnRecoveredPerAbility: recovery },
    };
  }
  if (c.action === "body-fuel") {
    const sheet = bodyFuel(s, c.units ?? 0);
    return sheet ? { sheet, result: { powerPointsRecovered: 2 * (c.units ?? 0) } } : null;
  }
  if (c.action === "blinding-speed") {
    const old = context.blindingSpeed,
      day = c.gameDay ?? 0,
      budget = blindingSpeedBudget(s);
    const used = old?.day === day ? old.used : 0;
    if (
      !day ||
      (old && day < old.day) ||
      old?.active ||
      used >= budget ||
      !clock?.encounterId ||
      !clock.version ||
      !clock.order?.length
    )
      return null;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          featContext: {
            ...context,
            blindingSpeed: {
              day,
              used: used + 1,
              active: {
                encounterId: clock.encounterId,
                expiresVersion: clock.version + clock.order.length,
              },
            },
          },
        },
      },
      result: { used: used + 1, remaining: budget - used - 1 },
    };
  }
  if (c.action === "enable-spelltouched") {
    if (context.spelltouchedEnabled) return null;
    return {
      sheet: { ...s, details: { ...d, featContext: { ...context, spelltouchedEnabled: true } } },
      result: { spelltouchedEnabled: true },
    };
  }
  if (c.action === "record-exposure") {
    if (
      !context.spelltouchedEnabled ||
      !c.spell ||
      c.saveRequired === undefined ||
      (c.saveRequired && !c.failedSave) ||
      context.spellExposure?.includes(c.spell)
    )
      return null;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          featContext: { ...context, spellExposure: [...(context.spellExposure ?? []), c.spell] },
        },
      },
      result: { exposure: c.spell },
    };
  }
  if (c.action === "register-special-attack") {
    const f = c.specialFeature;
    if (!f) return null;
    const old = d.features ?? [];
    if (old.length >= 256 || old.some((x) => x.featureId === f.featureId)) return null;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          features: [
            ...old,
            {
              featureId: f.featureId,
              specialAttack: true,
              sourceId: "dm-confirmed-special-attack",
              category: "supernatural" as const,
              specialSave: { dc: f.dc, kind: f.kind, effect: f.effect },
              ...(f.uses
                ? { uses: { id: f.featureId, maximum: f.uses, used: 0, reset: "manual" as const } }
                : {}),
            },
          ],
        },
      },
      result: { featureId: f.featureId },
    };
  }
  if (c.action === "travel-mishap") {
    const t = context.travel;
    if (!t || t.destination || t.operationId !== c.travelOperationId || t.outcome !== "mishap")
      return null;
    const damage = roll(10);
    if (!Number.isInteger(damage) || damage < 1 || damage > 10) return null;
    const hp = d.combat?.hitPoints;
    if (!hp || hp.current === undefined) return null;
    const n = roll(20);
    if (!Number.isInteger(n) || n < 1 || n > 20) return null;
    const reroll = { rolls: [n + 80], preferred: n + 80 };
    const familiarity = t.familiarity;
    if (!familiarity) return null;
    const outcomes = reroll.rolls.map((n) => teleportOutcome(familiarity, n)!);
    const absorbed = Math.min(damage, hp.temporary ?? 0);
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          combat: {
            ...d.combat,
            hitPoints: {
              ...hp,
              current: hp.current - damage + absorbed,
              temporary: (hp.temporary ?? 0) - absorbed,
              stable: undefined,
            },
          },
          featContext: {
            ...context,
            travel: {
              ...t,
              ...reroll,
              outcome: teleportOutcome(familiarity, reroll.preferred)!,
              outcomes,
            },
          },
        },
      },
      result: { damage, rolls: reroll.rolls, outcomes },
    };
  }
  if (c.action === "travel-arrive") {
    const t = context.travel;
    const selected = t?.rolls[c.chosenRoll ?? t.rolls.indexOf(t.preferred)];
    const outcome = t?.outcomes?.[c.chosenRoll ?? t?.rolls.indexOf(t.preferred) ?? 0] ?? t?.outcome;
    if (
      !t ||
      t.destination ||
      t.operationId !== c.travelOperationId ||
      !c.destination ||
      selected === undefined ||
      outcome === "mishap"
    )
      return null;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          featContext: {
            ...context,
            travel: { ...t, preferred: selected, outcome, destination: c.destination },
            locationId: c.destination,
          },
        },
      },
      result: { locationId: c.destination, travelOperationId: t.operationId },
    };
  }
  if (c.action === "travel-roll") {
    if (context.travel && !context.travel.destination) return null;
    if (!c.spell || c.spell === "teleport-greater" || (c.spell === "teleport" && !c.familiarity))
      return null;
    let casting = d.spellcasting;
    if (c.sourceId) {
      const source = casting?.find((x) => x.sourceId === c.sourceId);
      const spell = source?.spells?.find(
        (x) =>
          x.spellId.replace(/^srd35-spell-/, "") === c.spell &&
          !x.specialistSlot &&
          !x.domainId &&
          (x.slotLevel ?? x.level) === x.level,
      );
      const slot = source?.slots?.find((x) => x.level === spell?.level);
      if (
        !source ||
        !spell ||
        !slot ||
        !source.ability ||
        !source.casterLevel ||
        s.abilityScores[source.ability] < 10 + spell.level ||
        (slot.used ?? 0) >= (slot.base ?? 0) + (slot.bonus ?? 0) ||
        (source.castingMode === "prepared"
          ? (spell.prepared ?? 0) <= (spell.expended ?? 0)
          : !spell.known)
      )
        return null;
      casting = casting?.map((x) =>
        x === source
          ? {
              ...source,
              slots: source.slots?.map((y) => (y === slot ? { ...y, used: (y.used ?? 0) + 1 } : y)),
              spells: source.spells?.map((y) =>
                y === spell && source.castingMode === "prepared"
                  ? { ...y, expended: (y.expended ?? 0) + 1 }
                  : y,
              ),
            }
          : x,
      );
    }
    const jaunt = accurateJauntRoll(s, c.spell, roll, 100);
    if (!jaunt) return null;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          spellcasting: casting,
          featContext: {
            ...context,
            travel: {
              familiarity: c.familiarity,
              operationId: c.operationId,
              spell: c.spell,
              rolls: jaunt.rolls,
              preferred: jaunt.preferred,
              ...(c.familiarity && c.spell === "teleport"
                ? {
                    outcome: teleportOutcome(c.familiarity, jaunt.preferred) ?? undefined,
                    outcomes: jaunt.rolls.map((n) => teleportOutcome(c.familiarity!, n)!),
                  }
                : {}),
            },
          },
        },
      },
      result: {
        ...jaunt,
        spell: c.spell,
        ...(c.familiarity && c.spell === "teleport"
          ? { outcomes: jaunt.rolls.map((n) => teleportOutcome(c.familiarity!, n)) }
          : {}),
        ...(c.spell === "plane-shift"
          ? { distanceMiles: jaunt.preferred }
          : c.spell === "shadow-walk"
            ? { distanceFeet: jaunt.preferred * 100 }
            : {}),
        destinationRequiresAdjudication: true,
      },
    };
  }
  const feat = norm(c.featId ?? "");
  if (
    ![
      ...firstTenIds,
      ...nextTenIds,
      ...thirdTenIds,
      ...fourthTenIds,
      ...fifthSixthIds,
      ...seventhEighthIds,
      "gargantuan-wild-shape",
    ].some((x) => x === feat)
  )
    return null;
  const repeat =
    feat === "ability-focus" ||
    feat === "additional-magic-item-space" ||
    feat === "bonus-domain" ||
    feat === "devastating-critical";
  const stack =
    feat === "damage-reduction" ||
    feat === "armor-skin" ||
    feat.startsWith("automatic-") ||
    feat === "blinding-speed";
  if (
    (!stack && has(s, feat, repeat ? c.choice : undefined)) ||
    (!repeat && feat !== "aligned-attack" && c.choice)
  )
    return null;
  const eligibility =
    firstTenEligibility(s, feat, c.choice) ??
    (feat === "aligned-attack" || feat === "antipsionic-magic"
      ? psionicFeatEligibility(s, feat, c.choice)
      : { status: "met" });
  if (
    eligibility.status !== "met" ||
    (feat === "cleave" && (!has(s, "power-attack") || s.abilityScores.str < 13))
  )
    return null;
  return {
    sheet: {
      ...s,
      details: {
        ...d,
        ...(feat === "bonus-domain" && d.cleric && c.choice
          ? {
              cleric: { ...d.cleric, domains: [...d.cleric.domains, c.choice] },
              spellcasting: d.spellcasting?.map((x) =>
                x.sourceId === "cleric" ? { ...x, domains: [...(x.domains ?? []), c.choice!] } : x,
              ),
            }
          : {}),
        ...(feat === "bonus-domain" && c.choice === "war" && d.cleric?.favoredWeapon
          ? {
              proficiencies: {
                ...d.proficiencies,
                weaponIds: [
                  ...new Set([...(d.proficiencies?.weaponIds ?? []), d.cleric.favoredWeapon]),
                ],
              },
            }
          : {}),
        feats: [
          ...(d.feats ?? []),
          ...(feat === "bonus-domain" &&
          c.choice === "war" &&
          d.cleric?.favoredWeapon &&
          !d.feats?.some(
            (x) =>
              x.featId.replace(/^srd35-feat-/, "") === "weapon-focus" &&
              x.choice === d.cleric?.favoredWeapon,
          )
            ? [{ featId: "weapon-focus", choice: d.cleric.favoredWeapon, sourceId: "cleric" }]
            : []),
          { featId: feat, choice: c.choice, sourceId: "dm-confirmed-feat" },
        ],
      },
    },
    result: { featId: feat, choice: c.choice },
  };
}

export const psionicDispelCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  targetId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  targetRevision: z.number().int().positive(),
  encounterId: z.uuid(),
  encounterVersion: z.number().int().positive(),
  confirmed: z.literal(true),
  distanceFeet: z.number().int().nonnegative().max(10000),
  points: z.number().int().min(5).max(20),
});
export function resolvePsionicDispel(
  raw: unknown,
  targetRaw: unknown,
  command: unknown,
  clock: {
    status: string;
    encounterId: string;
    version: number;
    order: { characterId: string }[];
    turn: number;
  },
  roll: (sides: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(targetRaw),
    q = psionicDispelCommandSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !t.success ||
    t.data.system !== CampaignSystem.Dnd35 ||
    !q.success
  )
    return null;
  const s = a.data,
    target = t.data,
    c = q.data,
    d = s.details,
    psi = d?.psionics,
    ml = psi?.manifesterLevel ?? 0;
  const ability = psi?.ability ?? (d?.wilder ? "cha" : d?.psychicWarrior ? "wis" : "int");
  if (
    !psi ||
    !d ||
    c.characterId === c.targetId ||
    clock.status !== "active" ||
    clock.encounterId !== c.encounterId ||
    clock.version !== c.encounterVersion ||
    clock.order[clock.turn]?.characterId !== c.characterId ||
    !clock.order.some((x) => x.characterId === c.targetId) ||
    !psi.powers?.some((x) => x.powerId === "srd35-power-dispel-psionics" && x.level === 3) ||
    s.abilityScores[ability] < 13 ||
    c.points > ml ||
    c.points > 10 ||
    availablePowerPoints(psi) < c.points ||
    c.distanceFeet > 100 + 10 * ml ||
    d.conditions?.length
  )
    return null;
  const checks: { conditionId: string; roll: number; dc: number; success: boolean }[] = [];
  const keep = [];
  for (const effect of target.details?.conditions ?? []) {
    if (
      !effect.spellEncounterId ||
      effect.spellEncounterId !== clock.encounterId ||
      effect.spellCasterLevel === undefined ||
      effect.permanent ||
      !effect.sourceId
    ) {
      keep.push(effect);
      continue;
    }
    const n = roll(20);
    if (!Number.isInteger(n) || n < 1 || n > 20) return null;
    const dc = effect.antipsionicDispel ? 13 + ml : 11 + effect.spellCasterLevel;
    const success = n + Math.min(ml, 10) + 2 * (c.points - 5) >= dc;
    checks.push({ conditionId: effect.conditionId, roll: n, dc, success });
    if (!success) keep.push(effect);
  }
  const delayed = target.details?.psionics?.delayedPowers ?? [],
    keptDelayed = [];
  for (const effect of delayed) {
    if (effect.encounterId !== clock.encounterId) {
      keptDelayed.push(effect);
      continue;
    }
    const n = roll(20);
    if (!Number.isInteger(n) || n < 1 || n > 20) return null;
    const dc = 11 + effect.manifesterLevel,
      success = n + Math.min(ml, 10) + 2 * (c.points - 5) >= dc;
    checks.push({ conditionId: "delayed-power", roll: n, dc, success });
    if (!success) keptDelayed.push(effect);
  }
  const spent = spendPowerPoints(psi, c.points);
  const sheet = characterSheetSchema.parse({
    ...s,
    details: {
      ...d,
      psionics: spent,
      ...(d.psion?.psicrystal
        ? { psion: { ...d.psion, psicrystal: { ...d.psion.psicrystal, heldTouch: undefined } } }
        : {}),
    },
  });
  const targetSheet = characterSheetSchema.parse({
    ...target,
    details: {
      ...target.details,
      conditions: keep,
      ...(delayed.length
        ? { psionics: { ...target.details?.psionics, delayedPowers: keptDelayed } }
        : {}),
    },
  });
  return {
    sheet,
    targetSheet,
    checks,
    removed: checks.filter((x) => x.success).length,
    points: c.points,
  };
}

export function specialAttackSave(
  s: Classic,
  target: Classic,
  id: string,
  modifier: number,
  roll: (n: number) => number,
) {
  const feature = s.details?.features?.find(
    (x) => x.featureId === id && x.specialAttack && x.specialSave,
  );
  if (!feature?.specialSave || !Number.isSafeInteger(modifier)) return null;
  const n = roll(20);
  if (!Number.isSafeInteger(n) || n < 1 || n > 20) return null;
  const dc = feature.specialSave.dc + abilityFocusBonus(s, id);
  const kind = feature.specialSave.kind;
  if (target.details?.combat?.immunities?.includes(id))
    return { roll: n, dc, kind, modifier, success: true, immune: true };
  return {
    roll: n,
    dc,
    kind,
    modifier,
    success: n === 20 || (n !== 1 && n + modifier >= dc),
    immune: false,
  };
}

export const specialAttackCommandSchema = psionicDispelCommandSchema
  .omit({ points: true, distanceFeet: true })
  .extend({
    featureId: z.string().min(1).max(128),
    staffCharm: z
      .strictObject({
        inventoryEntryId: z.string().min(1).max(128),
        itemRevision: z.number().int().positive(),
        spellId: z.enum(["charm-person", "charm-monster"]),
        threatened: z.boolean(),
      })
      .optional(),
  });
export function resolveSpecialAttack(
  raw: unknown,
  targetRaw: unknown,
  command: unknown,
  clock: {
    status: string;
    encounterId: string;
    version: number;
    round?: number;
    order: { characterId: string }[];
    turn: number;
  },
  roll: (n: number) => number,
  saveModifier: (target: Classic, kind: "fortitude" | "reflex" | "will") => number | undefined,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(targetRaw),
    q = specialAttackCommandSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !t.success ||
    t.data.system !== CampaignSystem.Dnd35 ||
    !q.success
  )
    return null;
  const s = a.data,
    c = q.data,
    d = s.details,
    target = t.data;
  if (
    !d ||
    c.characterId === c.targetId ||
    clock.status !== "active" ||
    clock.encounterId !== c.encounterId ||
    clock.version !== c.encounterVersion ||
    (c.featureId !== "conductivity" && clock.order[clock.turn]?.characterId !== c.characterId) ||
    !clock.order.some((x) => x.characterId === c.targetId) ||
    d.conditions?.length
  )
    return null;
  if (c.featureId === "conductivity") {
    const trigger = d.featContext?.conductivity,
      pos = d.featContext?.tacticalPosition,
      other = target.details?.featContext?.tacticalPosition;
    if (
      !trigger ||
      trigger.encounterId !== clock.encounterId ||
      trigger.version !== clock.version ||
      pos?.encounterId !== clock.encounterId ||
      other?.encounterId !== clock.encounterId
    )
      return null;
    const dx = Math.abs(pos.x - other.x),
      dy = Math.abs(pos.y - other.y),
      distance = 5 * Math.max(dx, dy) + 5 * Math.floor(Math.min(dx, dy) / 2);
    const modifier = saveModifier(target, "reflex"),
      combat = target.details?.combat,
      hp = combat?.hitPoints;
    if (
      modifier === undefined ||
      !combat ||
      hp?.current === undefined ||
      hp.current <= -10 ||
      !distance
    )
      return null;
    const result = conductivityReaction(s, trigger.damage, distance, modifier, roll);
    if (!result) return null;
    const resistance = Math.max(
      0,
      ...(combat.energyResistance ?? [])
        .filter((x) => x.typeId === "electricity")
        .map((x) => x.amount),
    );
    const damage = combat.immunities?.some((x) => ["electricity", "electricity-damage"].includes(x))
      ? 0
      : Math.max(0, result.damage - resistance);
    const absorbed = Math.min(hp.temporary ?? 0, damage);
    return {
      sheet: characterSheetSchema.parse({
        ...s,
        details: { ...d, featContext: { ...d.featContext, conductivity: undefined } },
      }),
      targetSheet: characterSheetSchema.parse({
        ...target,
        details: {
          ...target.details,
          combat: {
            ...combat,
            hitPoints: {
              ...hp,
              current: hp.current - damage + absorbed,
              temporary: (hp.temporary ?? 0) - absorbed,
            },
          },
        },
      }),
      result: {
        ...result,
        damage,
        targetChanged: damage > 0,
        sourceOperationId: trigger.operationId,
      },
    };
  }
  const f = d.features?.find(
    (x) => x.featureId === c.featureId && x.specialAttack && x.specialSave,
  );
  if (!f?.specialSave || (f.uses?.maximum !== undefined && (f.uses.used ?? 0) >= f.uses.maximum))
    return null;
  const modifier = saveModifier(target, f.specialSave.kind);
  if (modifier === undefined) return null;
  const result = specialAttackSave(s, target, c.featureId, modifier, roll);
  if (!result) return null;
  const sheet = characterSheetSchema.parse({
    ...s,
    details: {
      ...d,
      features: d.features?.map((x) =>
        x === f && f.uses ? { ...x, uses: { ...f.uses, used: (f.uses.used ?? 0) + 1 } } : x,
      ),
    },
  });
  const effect = f.specialSave.effect;
  let targetSheet: CharacterSheet = target,
    damage = 0,
    condition: string | undefined;
  if (effect && !result.immune) {
    if (effect.kind === "damage" && (!result.success || effect.halfOnSave)) {
      const combat = target.details?.combat,
        hp = combat?.hitPoints;
      if (!combat || hp?.current === undefined) return null;
      let amount = 0;
      for (let i = 0; i < effect.count; i++) {
        const n = roll(effect.sides);
        if (!Number.isInteger(n) || n < 1 || n > effect.sides) return null;
        amount += n;
      }
      if (result.success) amount = Math.floor(amount / 2);
      const resistance = Math.max(
        0,
        ...(combat.energyResistance ?? [])
          .filter((x) => x.typeId === effect.type)
          .map((x) => x.amount),
      );
      damage = combat.immunities?.some((x) => x === effect.type || x === effect.type + "-damage")
        ? 0
        : Math.max(0, amount - resistance);
      const absorbed = Math.min(damage, hp.temporary ?? 0);
      if (damage)
        targetSheet = characterSheetSchema.parse({
          ...target,
          details: {
            ...target.details,
            combat: {
              ...combat,
              hitPoints: {
                ...hp,
                current: hp.current - damage + absorbed,
                temporary: (hp.temporary ?? 0) - absorbed,
                stable: undefined,
              },
            },
          },
        });
    } else if (effect.kind === "condition" && !result.success) {
      if (!clock.round) return null;
      if (target.details?.combat?.immunities?.includes(effect.condition))
        return {
          sheet,
          targetSheet: target,
          result: { ...result, immune: true, damage: 0, targetChanged: false },
        };
      const conditions = target.details?.conditions ?? [];
      if (conditions.length >= 64) return null;
      condition = effect.condition;
      targetSheet = characterSheetSchema.parse({
        ...target,
        details: {
          ...target.details,
          conditions: [
            ...conditions,
            {
              conditionId: condition,
              managedCondition: true,
              sourceId: f.featureId,
              roundsRemaining: effect.rounds,
              spellEncounterId: clock.encounterId,
              spellExpiresRound: clock.round + effect.rounds,
            },
          ],
        },
      });
    }
  }
  return {
    sheet,
    targetSheet,
    result: {
      ...result,
      damage,
      ...(condition ? { condition } : {}),
      targetChanged: targetSheet !== target,
    },
  };
}
