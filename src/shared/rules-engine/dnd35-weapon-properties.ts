import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { z } from "zod";
import { d20EntitySchema } from "@/shared/d20/entities";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Attack = NonNullable<
  NonNullable<NonNullable<Classic["details"]>["combat"]>["attacks"]
>[number];
export const weaponPropertyIds = [
  "defending",
  "keen",
  "lucky",
  "mighty-cleaving",
  "psychokinetic",
  "sundering",
  "vicious",
  "collision",
  "mindcrusher",
  "psychokinetic-burst",
  "suppression",
  "wounding",
  "bodyfeeder",
  "mindfeeder",
  "soulbreaker",
  "flaming",
  "frost",
  "shock",
] as const;
export type WeaponProperty = (typeof weaponPropertyIds)[number];
export const weaponPropertySchema = z.enum(weaponPropertyIds);
export type WeaponProperties = {
  key: string;
  properties: WeaponProperty[];
  manifesterLevel: number;
  enhancement: number;
};
export function reviewedWeaponProperties(raw: unknown, baseId: string): WeaponProperties | null {
  const a = d20EntitySchema.safeParse(raw);
  if (
    !a.success ||
    a.data.kind !== "magic-item" ||
    a.data.data.category !== "weapon" ||
    a.data.ruleset.system !== "dnd-3.5" ||
    a.data.ruleset.rulesetVersion !== 1 ||
    a.data.ruleset.sheetVersion !== 1 ||
    a.data.metadata.visibility !== "catalog" ||
    a.data.data.baseItem?.id !== baseId
  )
    return null;
  const properties = z
    .array(weaponPropertySchema)
    .max(16)
    .safeParse(a.data.extension?.properties ?? []);
  const enhancement = a.data.extension?.enhancement;
  if (
    !properties.success ||
    new Set(properties.data).size !== properties.data.length ||
    typeof enhancement !== "number" ||
    !Number.isInteger(enhancement) ||
    enhancement < 1 ||
    enhancement > 5
  )
    return null;
  return {
    key: a.data.id,
    properties: properties.data,
    manifesterLevel: a.data.data.casterLevel ?? 0,
    enhancement,
  };
}
export function weaponPropertyProfile(attack: Attack, properties: WeaponProperties): Attack | null {
  if (
    (properties.properties.includes("vicious") && attack.mode !== "melee") ||
    (properties.properties.includes("keen") &&
      !attack.damageType?.some((x) => ["piercing", "slashing"].includes(x)))
  )
    return null;
  return { ...attack, enhancement: properties.enhancement };
}
const types = (s: Classic) =>
  s.details?.identity?.creatureTypeId?.replace(/^srd35-creature-type-/, "");
export function criticalImmune(s: Classic) {
  return (
    ["undead", "construct", "ooze", "plant", "elemental", "swarm"].includes(types(s) ?? "") ||
    !!s.details?.combat?.immunities?.some((x) => x.includes("critical"))
  );
}
export type WeaponImpact = {
  extraDamage: number;
  selfDamage: number;
  constitutionDamage: number;
  wisdomDamage: number;
  powerPointsLost: number;
  negativeLevels: number;
  bodyfeeder: number;
  mindfeeder: number;
  dispelled: string[];
  save?: { roll: number; dc: number; success: boolean };
};
export function weaponImpact(
  input: {
    properties: WeaponProperties;
    attacker: Classic;
    target: Classic;
    hit: boolean;
    critical: boolean;
    multiplier: number;
    physicalDamage: number;
    baseWeaponDamage: number;
    mode: string;
    willModifier?: number;
  },
  roll: (sides: number) => number,
): WeaponImpact | null {
  const { properties, attacker, target } = input,
    has = (x: WeaponProperty) => properties.properties.includes(x);
  const out: WeaponImpact = {
    extraDamage: 0,
    selfDamage: 0,
    constitutionDamage: 0,
    wisdomDamage: 0,
    powerPointsLost: 0,
    negativeLevels: 0,
    bodyfeeder: 0,
    mindfeeder: 0,
    dispelled: [],
  };
  if (!input.hit) return out;
  const die = (sides: number) => {
    const n = roll(sides);
    if (!Number.isInteger(n) || n < 1 || n > sides) throw Error("Invalid property die");
    return n;
  };
  if (has("psychokinetic") || has("psychokinetic-burst")) out.extraDamage += die(4);
  if (has("psychokinetic-burst") && input.critical)
    for (let i = 1; i < input.multiplier; i++) out.extraDamage += die(6);
  if (has("vicious")) {
    if (input.mode !== "melee") return null;
    out.extraDamage += die(6) + die(6);
    out.selfDamage = die(6);
  }
  for (const [p, kind] of [
    ["flaming", "fire"],
    ["frost", "cold"],
    ["shock", "electricity"],
  ] as const) {
    if (!has(p)) continue;
    const n = die(6),
      r = target.details?.combat?.energyResistance?.filter((x) => x.typeId === kind) ?? [];
    if (r.length > 1) return null;
    if (!target.details?.combat?.immunities?.some((x) => x === kind || x === kind + "-damage"))
      out.extraDamage += Math.max(0, n - (r[0]?.amount ?? 0));
  }
  const immune = criticalImmune(target),
    targetType = types(target);
  if (
    has("wounding") &&
    !immune &&
    !target.details?.combat?.immunities?.some((x) => x.includes("ability-damage"))
  )
    out.constitutionDamage = 1;
  if (has("mindcrusher") && target.details?.psionics) {
    const pp = availablePowerPoints(target.details.psionics);
    if (pp > 0) out.powerPointsLost = Math.min(pp, Math.floor(input.baseWeaponDamage / 2));
    else if (!["undead", "construct"].includes(targetType ?? "")) {
      if (input.willModifier === undefined) return null;
      const n = die(20),
        success = n === 20 || (n !== 1 && n + input.willModifier >= 17);
      out.save = { roll: n, dc: 17, success };
      if (!success) out.wisdomDamage = die(2);
    }
  }
  const done = input.physicalDamage + out.extraDamage;
  if (input.critical && !immune) {
    if (has("bodyfeeder")) out.bodyfeeder = done;
    if (
      has("mindfeeder") &&
      !["undead", "construct"].includes(targetType ?? "") &&
      attacker.details?.psionics
    )
      out.mindfeeder = done;
    if (
      has("soulbreaker") &&
      !target.details?.combat?.immunities?.some((x) => x.includes("energy-drain"))
    )
      out.negativeLevels = 1;
  }
  if (has("suppression")) {
    const bonus = Math.min(15, 5 + properties.manifesterLevel);
    for (const c of target.details?.conditions ?? [])
      if (c.spellCasterLevel !== undefined && die(20) + bonus >= 11 + c.spellCasterLevel)
        out.dispelled.push(c.conditionId);
  }
  return out;
}
export function applyWeaponTarget(s: Classic, impact: WeaponImpact): Classic | null {
  const d = s.details;
  if (!d) return null;
  const psi = d.psionics;
  const parsed = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      ...(impact.constitutionDamage || impact.wisdomDamage
        ? {
            abilities: {
              ...d.abilities,
              damage: {
                ...d.abilities?.damage,
                ...(impact.constitutionDamage
                  ? { con: (d.abilities?.damage?.con ?? 0) + impact.constitutionDamage }
                  : {}),
                ...(impact.wisdomDamage
                  ? { wis: (d.abilities?.damage?.wis ?? 0) + impact.wisdomDamage }
                  : {}),
              },
            },
          }
        : {}),
      ...(impact.powerPointsLost && psi
        ? {
            psionics: spendPowerPoints(psi, impact.powerPointsLost),
          }
        : {}),
      ...(impact.negativeLevels
        ? {
            combat: {
              ...d.combat,
              negativeLevels: (d.combat?.negativeLevels ?? 0) + impact.negativeLevels,
            },
          }
        : {}),
      ...(impact.dispelled.length
        ? { conditions: d.conditions?.filter((x) => !impact.dispelled.includes(x.conditionId)) }
        : {}),
    },
  });
  return parsed.success && parsed.data.system === CampaignSystem.Dnd35 ? parsed.data : null;
}
export function applyWeaponAttacker(
  s: Classic,
  impact: WeaponImpact,
  encounter?: { id: string; round: number },
): Classic | null {
  const d = s.details,
    hp = d?.combat?.hitPoints;
  if (!d || !hp || hp.current === undefined) return null;
  if (!impact.selfDamage && !impact.bodyfeeder && !impact.mindfeeder) return s;
  if ((impact.bodyfeeder || impact.mindfeeder) && !encounter) return null;
  const absorbed = Math.min(hp.temporary ?? 0, impact.selfDamage),
    remaining = Math.max(0, (hp.temporary ?? 0) - absorbed),
    body = Math.max(remaining, impact.bodyfeeder);
  const oldMind = d.psionics?.temporaryPowerPoints ?? 0,
    mind = Math.max(oldMind, impact.mindfeeder);
  const r = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      combat: {
        ...d.combat,
        hitPoints: { ...hp, current: hp.current - (impact.selfDamage - absorbed), temporary: body },
        ...(encounter && impact.bodyfeeder > remaining
          ? { temporarySpellHp: { encounterId: encounter.id, expiresRound: encounter.round + 100 } }
          : {}),
      },
      ...(d.psionics && encounter && impact.mindfeeder > oldMind
        ? {
            psionics: {
              ...d.psionics,
              temporaryPowerPoints: mind,
              temporaryPowerExpiry: {
                encounterId: encounter.id,
                expiresRound: encounter.round + 100,
              },
            },
          }
        : {}),
    },
  });
  return r.success && r.data.system === CampaignSystem.Dnd35 ? r.data : null;
}

export function availablePowerPoints(psi: NonNullable<Classic["details"]>["psionics"]) {
  return (psi?.currentPowerPoints ?? 0) + (psi?.temporaryPowerPoints ?? 0);
}
export function spendPowerPoints(
  psi: NonNullable<NonNullable<Classic["details"]>["psionics"]>,
  cost: number,
) {
  const temp = psi.temporaryPowerPoints ?? 0,
    remaining = Math.max(0, temp - cost),
    current = Math.max(0, (psi.currentPowerPoints ?? 0) - Math.max(0, cost - temp));
  return {
    ...psi,
    currentPowerPoints: current,
    temporaryPowerPoints: remaining,
    psionicFocus: current + remaining > 0 && !!psi.psionicFocus,
  };
}

export function weaponManeuverBenefits(properties: WeaponProperties | undefined) {
  return {
    improvedSunder: !!properties?.properties.includes("sundering"),
    extraCleave: properties?.properties.includes("mighty-cleaving") ? 1 : 0,
  };
}
