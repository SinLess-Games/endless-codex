import { fourthTenIds, fourthTenEligibility } from "./dnd35-feat-fourth-ten";
import {
  thirdTenIds,
  thirdTenEligibility,
  extraExposureSpells,
  bodyFuel,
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
  } else
    return (
      nextTenEligibility(s, raw, armorProficient(s, "light")) ??
      thirdTenEligibility(s, raw, choice) ??
      fourthTenEligibility(s, raw)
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
  if (ids.includes(category)) return true;
  const cls = s.details?.advancement?.classLevels ?? [];
  if (cls.some((x) => ["fighter", "cleric", "paladin", "psychic-warrior"].includes(x.classId)))
    return true;
  if (category !== "heavy" && cls.some((x) => x.classId === "barbarian")) return true;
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
    "grant-feat",
    "body-fuel",
    "blinding-speed",
    "cloak-dance",
    "defensive-stance",
  ]),
  confirmed: z.literal(true),
  spell: z.enum([...jauntSpells, ...extraExposureSpells]).optional(),
  fullConcealment: z.boolean().optional(),
  units: z.number().int().min(1).max(20).optional(),
  gameDay: z.number().int().positive().optional(),
  failedSave: z.boolean().optional(),
  saveRequired: z.boolean().optional(),
  featId: z.string().min(1).max(128).optional(),
  choice: z.string().min(1).max(128).optional(),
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
      ? !["blinding-speed", "cloak-dance", "defensive-stance"].includes(q.data.action) ||
        q.data.encounterId !== clock.encounterId ||
        q.data.encounterVersion !== clock.version ||
        clock.order?.[clock.turn ?? -1]?.characterId !== q.data.characterId
      : !!q.data.encounterId ||
        !!q.data.encounterVersion ||
        ["blinding-speed", "cloak-dance", "defensive-stance"].includes(q.data.action))
  )
    return null;
  const s = a.data,
    d = s.details,
    c = q.data,
    context = d?.featContext ?? {};
  if (!d) return null;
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
    const old = context.defensiveStanceActive,
      used = context.defensiveStanceDay === c.gameDay ? (context.defensiveStanceUsed ?? 0) : 0,
      limit = d.features?.find((x) => x.featureId === "defensive-stance")?.uses?.maximum ?? 0;
    if (old || used >= limit || c.gameDay < (context.defensiveStanceDay ?? 0)) return null;
    return {
      sheet: {
        ...s,
        details: {
          ...d,
          featContext: {
            ...context,
            defensiveStanceDay: c.gameDay,
            defensiveStanceUsed: used + 1,
            defensiveStanceActive: {
              encounterId: clock.encounterId,
              expiresVersion: clock.version + clock.order.length,
            },
          },
        },
      },
      result: { stanceUsed: used + 1 },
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
  if (c.action === "travel-roll") {
    if (!c.spell || c.spell === "teleport-greater" || (c.spell === "teleport" && !c.familiarity))
      return null;
    const jaunt = accurateJauntRoll(s, c.spell, roll, 100);
    if (!jaunt) return null;
    return {
      sheet: s,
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
  if (![...firstTenIds, ...nextTenIds, ...thirdTenIds, ...fourthTenIds].some((x) => x === feat))
    return null;
  const repeat =
    feat === "ability-focus" || feat === "additional-magic-item-space" || feat === "bonus-domain";
  const stack = feat === "armor-skin" || feat.startsWith("automatic-") || feat === "blinding-speed";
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
        feats: [
          ...(d.feats ?? []),
          { featId: feat, choice: c.choice, sourceId: "dm-confirmed-feat" },
        ],
      },
    },
    result: { featId: feat, choice: c.choice },
  };
}
