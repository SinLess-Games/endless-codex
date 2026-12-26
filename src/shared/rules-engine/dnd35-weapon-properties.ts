import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { z } from "zod";
import { classicConditionState } from "./dnd35-conditions";
import { verifiedSoulknife } from "./dnd35-soulknife";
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
    !["weapon", "psionic-arms-and-armor"].includes(a.data.data.category ?? "") ||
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
    enhancement > (a.data.extension?.dnd35EpicRecipe === true ? 20 : 5)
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
  electricityDamage?: number;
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
    if (!target.details?.combat?.immunities?.some((x) => x === kind || x === kind + "-damage")) {
      const applied = Math.max(0, n - (r[0]?.amount ?? 0));
      out.extraDamage += applied;
      if (kind === "electricity" && applied) out.electricityDamage = applied;
    }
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
export function applyWeaponTarget(
  s: Classic,
  impact: WeaponImpact,
  gameDay?: number,
): Classic | null {
  const d = s.details;
  if (!d) return null;
  const psi = d.psionics;
  if (impact.negativeLevels && gameDay !== undefined && gameDay < (d.combat?.soulbreakerDay ?? 0))
    return null;
  const drains = d.combat?.soulbreakerDrains ?? [];
  const dueDay = (gameDay ?? d.combat?.soulbreakerDay ?? 0) + 1;
  const existing = drains.find((x) => x.dueDay === dueDay);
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
              soulbreakerDay: dueDay - 1,
              soulbreakerDrains: [
                ...drains.filter((x) => x.dueDay !== dueDay),
                { dueDay, count: (existing?.count ?? 0) + impact.negativeLevels },
              ],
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

// An extra attack is earned by dropping an opponent, not by declaring the feat.
export function cleaveAllowance(s: Classic, properties?: WeaponProperties) {
  const feats = (s.details?.feats ?? []).map((f) => f.featId.replace(/^srd35-feat-/, ""));
  if (feats.includes("great-cleave") && feats.includes("cleave")) return 1000;
  return feats.includes("cleave") ? 1 + weaponManeuverBenefits(properties).extraCleave : 0;
}
export function qualifyingCleave(outcome: {
  hit: boolean;
  previousHp: number;
  remainingHp: number;
  remainingNonlethal?: number;
  damage: number;
}) {
  return (
    outcome.hit &&
    outcome.damage > 0 &&
    outcome.previousHp > 0 &&
    (outcome.remainingHp <= 0 || (outcome.remainingNonlethal ?? 0) > outcome.remainingHp)
  );
}

// Reviewed ordinary steel blade/axe profiles for medium-size weapons, and
// the separately specified mind blade. Other materials need catalog review.
const steelWeapons: Record<string, number> = {
  dagger: 2,
  shortsword: 2,
  "sword-short": 2,
  longsword: 5,
  "sword-long": 5,
  rapier: 5,
  scimitar: 5,
  battleaxe: 5,
  handaxe: 2,
  greatsword: 10,
  greataxe: 10,
  falchion: 10,
  "sword-bastard": 5,
  "bastard-sword": 5,
};
export function reviewedSunderDurability(baseId: string, enhancement: number) {
  const hp = steelWeapons[baseId.replace(/^srd35-weapon-/, "")];
  return hp && Number.isInteger(enhancement) && enhancement >= 0 && enhancement <= 5
    ? { hardness: 10 + 2 * enhancement, maximum: hp + 10 * enhancement }
    : null;
}
export function resolveSunder(
  actor: Classic,
  target: Classic,
  attack: Attack,
  defended: Attack,
  properties: WeaponProperties | undefined,
  object: { key: string; hardness: number; maximum: number; mindBlade: boolean },
  roll: (sides: number) => number,
) {
  const has = (actor.details?.feats ?? []).some(
    (f) => f.featId.replace(/^srd35-feat-/, "") === "improved-sunder",
  );
  const as = classicConditionState(actor),
    ts = classicConditionState(target);
  if (
    (!has && !weaponManeuverBenefits(properties).improvedSunder) ||
    !as.canAttack ||
    as.manualCombat ||
    ts.manualCombat ||
    as.prone ||
    as.concealment ||
    ts.targetConcealment ||
    attack.mode !== "melee" ||
    defended.mode !== "melee" ||
    !attack.damageType?.some((x) => x === "slashing" || x === "bludgeoning") ||
    !attack.wielding ||
    !defended.wielding ||
    attack.attackBonuses?.[0] === undefined ||
    defended.attackBonuses?.[0] === undefined ||
    (actor.details?.combat?.hitPoints?.current ?? 0) <= 0 ||
    (target.details?.combat?.hitPoints?.current ?? 0) <= 0
  )
    return null;
  const match = /^(\d{1,2})d(\d{1,3})([+-]\d{1,4})?$/.exec(attack.damage ?? "");
  if (!match || +match[1] < 1 || +match[1] > 20 || +match[2] < 2 || +match[2] > 100) return null;
  const die = (sides: number) => {
    const n = roll(sides);
    if (!Number.isInteger(n) || n < 1 || n > sides) throw Error("Invalid sunder die");
    return n;
  };
  const size = [
    "fine",
    "diminutive",
    "tiny",
    "small",
    "medium",
    "large",
    "huge",
    "gargantuan",
    "colossal",
  ];
  const wield = (x: Attack) => (x.wielding === "two-handed" ? 4 : x.wielding === "light" ? -4 : 0);
  const ab =
    attack.attackBonuses[0] +
    4 +
    wield(attack) +
    as.attackPenalty +
    4 * (size.indexOf(actor.details?.identity?.size ?? "medium") - 4);
  const tb =
    defended.attackBonuses[0] +
    wield(defended) +
    ts.attackPenalty +
    4 * (size.indexOf(target.details?.identity?.size ?? "medium") - 4);
  const ar = die(20),
    tr = die(20);
  const hit = ar + ab > tr + tb || (ar + ab === tr + tb && ab > tb);
  const old = target.details?.weaponDamage ?? [];
  const already = old.find((x) => x.key === object.key)?.damage ?? 0;
  if (already >= object.maximum) return null;
  const damage = hit
    ? Math.max(
        0,
        Array.from({ length: +match[1] }, () => die(+match[2])).reduce(
          (a, b) => a + b,
          +(match[3] ?? 0),
        ) - object.hardness,
      )
    : 0;
  const remaining = Math.max(0, object.maximum - already - damage);
  const sk = object.mindBlade ? verifiedSoulknife(target) : null;
  if (object.mindBlade && !sk) return null;
  const updated = characterSheetSchema.parse({
    ...target,
    details: {
      ...target.details,
      weaponDamage: [
        ...old.filter((x) => x.key !== object.key),
        {
          key: object.key,
          damage:
            remaining === 0 && !object.mindBlade
              ? 1000000
              : Math.min(object.maximum, already + damage),
        },
      ],
      ...(sk && remaining === 0 ? { soulknife: { ...sk, manifested: false } } : {}),
    },
  });
  return {
    targetSheet: updated,
    attackRoll: ar,
    attackBonus: ab,
    armorClass: tr + tb,
    hit,
    confirmation: null,
    critical: false,
    damage,
    temporaryAbsorbed: 0,
    previousHp: target.details!.combat!.hitPoints!.current!,
    remainingHp: target.details!.combat!.hitPoints!.current!,
    remainingTemporary: target.details?.combat?.hitPoints?.temporary ?? 0,
    sunder: {
      targetAttackId: defended.id,
      opposedRoll: tr,
      opposedBonus: tb,
      hardness: object.hardness,
      objectMaximum: object.maximum,
      objectRemaining: remaining,
      destroyed: remaining === 0,
    },
  };
}
export function isBrokenWeapon(s: Classic, attack: Attack) {
  const key = attack.inventoryEntryId;
  // Persist a destroyed item's state independently of sheet attack claims.
  return !!key && (s.details?.weaponDamage ?? []).some((x) => x.key === key && x.damage >= 1000000);
}
