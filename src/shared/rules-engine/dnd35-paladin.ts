import { druidForms } from "./dnd35-druid";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicCastingProfile } from "./dnd35-casting";
import { classicConditionState } from "./dnd35-conditions";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const milestones: Record<number, string[]> = {
  1: ["aura-of-good", "detect-evil", "smite-evil"],
  2: ["divine-grace", "lay-on-hands"],
  3: ["aura-of-courage", "divine-health"],
  4: ["turn-undead", "divine-casting"],
  5: ["special-mount"],
  6: ["remove-disease"],
};
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
export function paladinProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    hitDie: 10,
    baseAttack: level,
    fortitude: 2 + Math.floor(level / 2),
    reflex: Math.floor(level / 3),
    will: Math.floor(level / 3),
    smite: 1 + Math.floor(level / 5),
    disease: level >= 6 ? 1 + Math.floor((level - 6) / 3) : 0,
    turningLevel: Math.max(0, level - 3),
  };
}
export function verifiedPaladin(s: Classic) {
  const b = s.details?.paladin,
    rows = s.details?.advancement?.classLevels?.filter((c) => c.classId === "paladin") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
export function activePaladin(s: Classic) {
  const b = verifiedPaladin(s);
  return b && !b.fallen && s.details?.identity?.alignment === "lg" ? b : null;
}
export function paladinCharisma(s: Classic) {
  const a = s.details?.abilities;
  return Math.floor(
    (s.abilityScores.cha +
      (a?.inherent?.cha ?? 0) +
      (a?.temporary?.cha ?? 0) -
      (a?.damage?.cha ?? 0) -
      (a?.drain?.cha ?? 0) -
      10) /
      2,
  );
}
export function paladinGrace(s: Classic) {
  return (activePaladin(s)?.level ?? 0) >= 2 ? Math.max(0, paladinCharisma(s)) : 0;
}
export function paladinFearDiseaseImmune(s: Classic) {
  return (activePaladin(s)?.level ?? 0) >= 3;
}
export function paladinMountProfile(level: number) {
  if (!paladinProfile(level) || level < 5) return null;
  const band = level >= 15 ? 4 : level >= 11 ? 3 : level >= 8 ? 2 : 1;
  return {
    bonusHitDice: 2 * band,
    naturalArmor: 2 + 2 * band,
    strength: band,
    intelligence: 5 + band,
    improvedEvasion: true,
    sharedSpells: true,
    sharedSaves: true,
    speedBonus: band >= 2 ? 10 : 0,
    commandKind: band >= 3,
    spellResistance: band === 4 ? level + 5 : 0,
  };
}
export function paladinMountStats(level: number, kind: "heavy-warhorse" | "warpony") {
  const p = paladinMountProfile(level),
    f = druidForms[kind === "warpony" ? "pony-war" : "warhorse-heavy"];
  if (!p || !f || !f.attack) return null;
  const con = f.abilities.con.score,
    str = f.abilities.str.score + p.strength,
    delta = Math.floor((str - 10) / 2) - Math.floor((f.abilities.str.score - 10) / 2),
    hd = f.hitDice + p.bonusHitDice;
  return {
    ...p,
    hd,
    maximumHp: f.hitPoints + p.bonusHitDice * (5 + Math.floor((con - 10) / 2)),
    str,
    dex: f.abilities.dex.score,
    con,
    wis: f.abilities.wis.score,
    cha: f.abilities.cha.score,
    armorClass: f.armorClass + p.naturalArmor,
    attack: {
      ...f.attack,
      bonus: f.attack.bonus + Math.floor((hd * 3) / 4) - Math.floor((f.hitDice * 3) / 4) + delta,
      damage: f.attack.damage.replace(/[+-]\d+$/, (m) => {
        const n = Number(m) + delta;
        return (n >= 0 ? "+" : "") + n;
      }),
    },
  };
}
export function paladinMountActive(s: Classic) {
  const b = activePaladin(s);
  return b?.mount && b.mount.currentHp > 0 && b.gameHour < b.mount.expiresHour ? b.mount : null;
}
export function expirePaladinSharedEffects(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
) {
  const q = characterSheetSchema.safeParse(raw);
  if (!q.success || q.data.system !== CampaignSystem.Dnd35) return null;
  const b = verifiedPaladin(q.data),
    m = b?.mount;
  const courage = q.data.details?.paladinCourage,
    remaining = courage?.filter(
      (e) =>
        (encounterId !== null && e.encounterId !== encounterId) ||
        (!ended && e.expiresRound > round),
    );
  const changed = remaining?.length !== courage?.length;
  if (!b || !m)
    return changed
      ? characterSheetSchema.parse({
          ...q.data,
          details: { ...q.data.details, paladinCourage: remaining },
        })
      : null;
  const keep = m.sharedEffects.filter(
    (e) =>
      (encounterId !== null && e.encounterId !== encounterId) || (!ended && e.expiresRound > round),
  );
  if (keep.length === m.sharedEffects.length && !changed) return null;
  const removed = m.sharedEffects
    .filter((e) => !keep.includes(e))
    .reduce((n, e) => n + (e.temporaryHp ?? 0), 0);
  return characterSheetSchema.parse({
    ...q.data,
    details: {
      ...q.data.details,
      paladinCourage: remaining,
      paladin: {
        ...b,
        mount: { ...m, sharedEffects: keep, temporaryHp: Math.max(0, m.temporaryHp - removed) },
      },
    },
  });
}
export function paladinMountPenalty(s: Classic, gameDay: number) {
  const b = activePaladin(s);
  return b &&
    b.mountLossDay !== undefined &&
    b.level === b.mountLossLevel &&
    gameDay < b.mountLossDay + 30
    ? 1
    : 0;
}
const id = z.string().min(1).max(128);
export const paladinCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "advance",
    "recover",
    "fall",
    "atone",
    "call-mount",
    "dismiss-mount",
    "lose-mount",
    "mount-distance",
    "mount-ride",
    "mount-injury",
    "mount-time",
  ]),
  gameDay: z.number().int().positive().optional(),
  gameHour: z.number().int().nonnegative().optional(),
  confirmed: z.literal(true).optional(),
  mountId: z.uuid().optional(),
  distanceFeet: z.number().int().min(0).max(10000).optional(),
  mounted: z.boolean().optional(),
  amount: z.number().int().positive().optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
type Clock = {
  status: string;
  encounterId: string;
  version: number;
  round: number;
  order: { characterId: string }[];
  turn: number;
};
export function updatePaladin(raw: unknown, command: unknown, clock?: Clock) {
  const a = characterSheetSchema.safeParse(raw),
    q = paladinCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    b = verifiedPaladin(s),
    c = q.data;
  if (!d || !d.identity?.alignment || (d.paladin && !b)) return null;
  if (
    clock?.status === "active"
      ? ![
          "call-mount",
          "mount-distance",
          "mount-ride",
          "mount-injury",
          "mount-time",
          "dismiss-mount",
        ].includes(c.action) ||
        c.encounterId !== clock.encounterId ||
        c.encounterVersion !== clock.version ||
        clock.order[clock.turn]?.characterId !== c.characterId
      : !!c.encounterId || !!c.encounterVersion
  )
    return null;
  if (c.action === "advance") {
    if (
      d.identity.alignment !== "lg" ||
      b?.fallen ||
      d.conditions?.length ||
      d.combat?.concentration ||
      (!b &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length)) ||
      (b && d.advancement?.classLevels?.length !== 1)
    )
      return null;
    const level = (b?.level ?? 0) + 1,
      p = paladinProfile(level),
      old = b ? paladinProfile(b.level) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || xp === null || s.experience < xp) return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 10 : 6) + Math.floor((s.abilityScores.con - 10) / 2)),
      source = d.spellcasting?.find((x) => x.sourceId === "paladin");
    const cast = classicCastingProfile(
      "paladin",
      level,
      s.abilityScores.wis + (d.abilities?.inherent?.wis ?? 0) - (d.abilities?.drain?.wis ?? 0),
    );
    if (!cast) return null;
    const result = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        paladin: {
          ...b,
          level,
          ...(b?.mount
            ? {
                mount: {
                  ...b.mount,
                  maximumHp: paladinMountStats(level, b.mount.kind)?.maximumHp ?? b.mount.maximumHp,
                  currentHp:
                    b.mount.currentHp +
                    (paladinMountStats(level, b.mount.kind)?.maximumHp ?? b.mount.maximumHp) -
                    b.mount.maximumHp,
                },
              }
            : {}),
        },
        skillRulesMode: "core-class",
        spellRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "paladin", level, hitDie: 10 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "paladin",
          unspentSkillPoints:
            (d.advancement?.unspentSkillPoints ?? 0) +
            Math.max(1, 2 + Math.floor((s.abilityScores.int - 10) / 2)) * (level === 1 ? 4 : 1),
        },
        combat: {
          ...d.combat,
          armorClass: d.combat?.armorClass ?? {},
          hitPoints: {
            ...hp,
            maximum: (hp?.maximum ?? 0) + gain,
            current: (hp?.current ?? 0) + gain,
          },
          baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + 1,
          savingThrows: Object.fromEntries(
            (["fortitude", "reflex", "will"] as const).map((k) => [
              k,
              {
                ...d.combat?.savingThrows?.[k],
                base: (d.combat?.savingThrows?.[k]?.base ?? 0) + p[k] - (old?.[k] ?? 0),
              },
            ]),
          ),
        },
        proficiencies: {
          ...d.proficiencies,
          weaponIds: ["simple", "martial"],
          armorIds: ["light", "medium", "heavy"],
          shieldIds: ["buckler", "light-shield", "heavy-shield"],
        },
        features: [
          ...(d.features ?? []),
          ...(milestones[level] ?? []).map((f) => ({
            featureId: "srd35-paladin-" + f,
            sourceId: "paladin",
            category: "class",
          })),
        ],
        spellcasting:
          level < 4
            ? []
            : [
                {
                  ...source,
                  sourceId: "paladin",
                  tradition: "divine",
                  castingMode: "prepared",
                  ability: "wis",
                  casterLevel: cast.casterLevel,
                  slots: cast.slots.map((x) => ({
                    ...x,
                    used: source?.slots?.find((y) => y.level === x.level)?.used ?? 0,
                  })),
                  spells: source?.spells ?? [],
                },
              ],
      },
    });
    return result.success ? result.data : null;
  }
  if (!b) return null;
  let next = { ...b };
  if (c.action === "fall" && !b.fallen && c.confirmed)
    next = { ...b, fallen: true, mount: undefined };
  else if (c.action === "atone" && b.fallen && d.identity.alignment === "lg" && c.confirmed)
    next = { ...b, fallen: false };
  else {
    if (!activePaladin(s)) return null;
    if (c.action === "recover" && c.confirmed && c.gameDay && c.gameDay > b.lastRecoveryDay)
      next = { ...b, lastRecoveryDay: c.gameDay, smiteUsed: 0, healingUsed: 0, turningUsed: 0 };
    else if (
      c.action === "call-mount" &&
      b.level >= 5 &&
      c.confirmed &&
      c.gameDay &&
      c.gameHour !== undefined &&
      c.gameHour >= b.gameHour &&
      Math.floor(c.gameHour / 24) + 1 === c.gameDay &&
      c.gameDay >= b.lastRecoveryDay &&
      c.gameDay > b.mountCalledDay &&
      c.mountId &&
      (!b.mountIdentity ||
        b.mountIdentity === c.mountId ||
        (b.mountLossDay !== undefined && b.mountLossLevel !== b.level) ||
        (b.mountLossDay !== undefined && c.gameDay >= b.mountLossDay + 30)) &&
      !paladinMountPenalty(s, c.gameDay) &&
      (!b.mount || c.gameHour >= b.mount.expiresHour) &&
      classicConditionState(s).canAttack
    )
      next = {
        ...b,
        gameHour: c.gameHour,
        mountCalledDay: c.gameDay,
        mountIdentity: c.mountId,
        mount: {
          id: c.mountId,
          kind: d.identity.size === "small" ? "warpony" : "heavy-warhorse",
          expiresHour: c.gameHour + 2 * b.level,
          currentHp: paladinMountStats(
            b.level,
            d.identity.size === "small" ? "warpony" : "heavy-warhorse",
          )!.maximumHp,
          maximumHp: paladinMountStats(
            b.level,
            d.identity.size === "small" ? "warpony" : "heavy-warhorse",
          )!.maximumHp,
          temporaryHp: 0,
          distanceFeet: 0,
          mounted: false,
          sharedEffects: [],
        },
      };
    else if (
      c.action === "mount-time" &&
      c.confirmed &&
      c.gameHour !== undefined &&
      c.gameHour >= b.gameHour
    )
      next = {
        ...b,
        gameHour: c.gameHour,
        mount: b.mount && c.gameHour < b.mount.expiresHour ? b.mount : undefined,
      };
    else if (
      c.action === "mount-distance" &&
      c.confirmed &&
      paladinMountActive(s) &&
      b.mount &&
      c.distanceFeet !== undefined
    )
      next = {
        ...b,
        mount: {
          ...b.mount,
          distanceFeet: c.distanceFeet,
          mounted: c.distanceFeet === 0 && b.mount.mounted,
          ...(c.distanceFeet > 5 ? { temporaryHp: 0, sharedEffects: [] } : {}),
        },
      };
    else if (
      c.action === "mount-ride" &&
      c.confirmed &&
      paladinMountActive(s) &&
      b.mount &&
      c.mounted !== undefined &&
      b.mount.distanceFeet <= 5
    )
      next = {
        ...b,
        mount: {
          ...b.mount,
          mounted: c.mounted,
          distanceFeet: c.mounted ? 0 : b.mount.distanceFeet,
        },
      };
    else if (
      c.action === "mount-injury" &&
      c.confirmed &&
      paladinMountActive(s) &&
      b.mount &&
      c.amount &&
      c.gameDay &&
      c.gameDay >= b.mountCalledDay
    ) {
      const hp = Math.max(0, b.mount.currentHp - Math.max(0, c.amount - b.mount.temporaryHp));
      next =
        hp > 0
          ? {
              ...b,
              mount: {
                ...b.mount,
                currentHp: hp,
                temporaryHp: Math.max(0, b.mount.temporaryHp - c.amount),
              },
            }
          : {
              ...b,
              mount: undefined,
              mountLossDay: c.gameDay,
              mountLossLevel: b.level,
              mountIdentity: undefined,
            };
    } else if (c.action === "dismiss-mount" && b.mount) next = { ...b, mount: undefined };
    else if (
      c.action === "lose-mount" &&
      b.mount &&
      c.confirmed &&
      c.gameDay &&
      c.gameDay >= b.mountCalledDay
    )
      next = {
        ...b,
        mount: undefined,
        mountLossDay: c.gameDay,
        mountLossLevel: b.level,
        mountIdentity: undefined,
      };
    else return null;
  }
  const result = characterSheetSchema.safeParse({ ...s, details: { ...d, paladin: next } });
  return result.success ? result.data : null;
}
export function paladinSmite(s: Classic, target: Classic, attackId: string) {
  const b = activePaladin(s),
    p = b && paladinProfile(b.level),
    alignment = target.details?.identity?.alignment;
  if (
    !b ||
    !p ||
    b.smiteUsed >= p.smite ||
    !alignment ||
    !s.details?.combat?.attacks?.some((a) => a.id === attackId && a.mode === "melee")
  )
    return null;
  const evil = ["le", "ne", "ce"].includes(alignment);
  return {
    attack: evil ? Math.max(0, paladinCharisma(s)) : 0,
    damage: evil ? b.level : 0,
    sheet: characterSheetSchema.parse({
      ...s,
      details: { ...s.details, paladin: { ...b, smiteUsed: b.smiteUsed + 1 } },
    }),
  };
}
export const paladinPowerSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  power: z.enum([
    "lay-on-hands",
    "lay-on-hands-undead",
    "remove-disease",
    "detect-evil",
    "aura-of-courage",
  ]),
  targetId: id.optional(),
  targetRevision: z.number().int().positive().optional(),
  distanceFeet: z.number().int().min(0).max(10000).optional(),
  scanRounds: z.number().int().min(1).max(3).optional(),
  lineOfEffect: z.literal(true).optional(),
  amount: z.number().int().positive().optional(),
  gameDay: z.number().int().positive().optional(),
  confirmed: z.literal(true),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
export function resolvePaladinPower(
  raw: unknown,
  command: unknown,
  targetRaw: unknown,
  clock?: Clock,
  roll: (sides: number) => number = () => {
    throw Error("Missing server die");
  },
  evaluate?: (sheet: Classic, key: string) => number | undefined,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = paladinPowerSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    b = activePaladin(s),
    c = q.data;
  if (!b || !classicConditionState(s).canAttack || s.details?.combat?.concentration) return null;
  if (
    clock?.status === "active"
      ? c.encounterId !== clock.encounterId ||
        c.encounterVersion !== clock.version ||
        clock.order[clock.turn]?.characterId !== c.characterId
      : !!c.encounterId || !!c.encounterVersion
  )
    return null;
  const t = characterSheetSchema.safeParse(c.targetId ? targetRaw : s);
  if (
    !t.success ||
    t.data.system !== CampaignSystem.Dnd35 ||
    !t.data.details ||
    c.targetId === c.characterId
  )
    return null;
  let target = t.data,
    next = { ...b },
    result: Record<string, unknown> = {};
  const td = t.data.details;
  if (c.power === "detect-evil") {
    if (!td.identity?.alignment) return null;
    const evil = ["le", "ne", "ce"].includes(td.identity.alignment);
    if (c.scanRounds !== undefined) {
      if (!c.targetId || !c.lineOfEffect || c.distanceFeet === undefined || c.distanceFeet > 60)
        return null;
      const hd =
        (td.advancement?.classLevels ?? []).reduce((n, r) => n + r.level, 0) +
        (td.advancement?.racialHitDice ?? 0);
      const type = td.identity.creatureTypeId;
      const evilCleric = td.cleric && !td.cleric.exCleric && evil;
      const auraRank =
        type === "outsider"
          ? hd >= 11
            ? 4
            : hd >= 5
              ? 3
              : hd >= 2
                ? 2
                : 1
          : type === "undead" || evilCleric
            ? hd >= 21
              ? 4
              : hd >= 11
                ? 3
                : hd >= 3
                  ? 2
                  : 1
            : hd >= 51
              ? 4
              : hd >= 26
                ? 3
                : hd >= 11
                  ? 2
                  : hd >= 1
                    ? 1
                    : 0;
      result = {
        evil: evil && auraRank > 0,
        ...(c.scanRounds >= 2
          ? { auraCount: evil && auraRank > 0 ? 1 : 0, strongest: evil ? auraRank : 0 }
          : {}),
        ...(c.scanRounds === 3 && evil && auraRank > 0 ? { location: c.targetId } : {}),
      };
    } else result = { evil };
  } else if (c.power === "aura-of-courage") {
    if (
      b.level < 3 ||
      !c.targetId ||
      c.distanceFeet === undefined ||
      c.distanceFeet > 10 ||
      !clock ||
      clock.status !== "active" ||
      !clock.order.some((x) => x.characterId === c.targetId)
    )
      return null;
    const existing = td.paladinCourage ?? [];
    target = {
      ...target,
      details: {
        ...td,
        paladinCourage: [
          ...existing.filter((x) => x.sourceId !== c.characterId),
          {
            sourceId: c.characterId,
            encounterId: clock.encounterId,
            expiresRound: clock.round + 1,
          },
        ],
      },
    };
    result = { moraleFearSave: 4 };
  } else if (c.power === "lay-on-hands-undead") {
    const hp = td.combat?.hitPoints;
    const max = b.level * Math.max(0, paladinCharisma(s)) - b.healingUsed;
    if (
      b.level < 2 ||
      !c.targetId ||
      !c.amount ||
      c.amount > max ||
      td.identity?.creatureTypeId !== "undead" ||
      classicConditionState(target).has("dead") ||
      hp?.current === undefined ||
      hp.maximum === undefined ||
      c.distanceFeet === undefined ||
      c.distanceFeet > 5 ||
      !c.lineOfEffect ||
      td.combat?.immunities?.includes("positive-energy")
    )
      return null;
    const ac = evaluate?.(target, "armorClass.touch"),
      bonus = evaluate?.(s, "attack.melee");
    if (ac === undefined || bonus === undefined) return null;
    const die = roll(20);
    if (!Number.isInteger(die) || die < 1 || die > 20) throw Error("Invalid die");
    const hit = die === 20 || (die !== 1 && die + bonus >= ac);
    if (hit) {
      next.healingUsed += c.amount;
      const temp = Math.min(hp.temporary ?? 0, c.amount);
      target = {
        ...target,
        details: {
          ...td,
          combat: {
            ...td.combat,
            hitPoints: {
              ...hp,
              current: hp.current - c.amount + temp,
              temporary: (hp.temporary ?? 0) - temp,
              stable: undefined,
            },
          },
        },
      };
    }
    result = { hit, roll: die, damage: hit ? c.amount : 0 };
  } else if (c.power === "lay-on-hands") {
    const hp = td.combat?.hitPoints;
    if (
      b.level < 2 ||
      !c.amount ||
      c.amount > b.level * Math.max(0, paladinCharisma(s)) - b.healingUsed ||
      td.identity?.creatureTypeId === "undead" ||
      classicConditionState(target).has("dead") ||
      hp?.current === undefined ||
      hp.maximum === undefined ||
      c.amount > hp.maximum - hp.current
    )
      return null;
    next.healingUsed += c.amount;
    target = {
      ...target,
      details: {
        ...td,
        combat: {
          ...td.combat,
          hitPoints: {
            ...hp,
            current: hp.current + c.amount,
            stable: hp.current + c.amount < 0 ? true : undefined,
          },
        },
      },
    };
    result = { healed: c.amount };
  } else {
    const week = c.gameDay ? Math.floor((c.gameDay - 1) / 7) : undefined,
      p = paladinProfile(b.level);
    if (
      !p ||
      week === undefined ||
      week < b.diseaseWeek ||
      b.level < 6 ||
      !(td.combat?.afflictions ?? []).some((x) => x.profile.kind === "disease")
    )
      return null;
    const used = week === b.diseaseWeek ? b.diseaseUsed : 0;
    if (used >= p.disease) return null;
    next = { ...b, diseaseWeek: week, diseaseUsed: used + 1 };
    target = {
      ...target,
      details: {
        ...td,
        combat: {
          ...td.combat,
          afflictions: td.combat?.afflictions?.filter((x) => x.profile.kind !== "disease"),
        },
      },
    };
    result = { removedDisease: true };
  }
  const sheet = characterSheetSchema.safeParse({
    ...(!c.targetId ? target : s),
    details: { ...(!c.targetId ? target.details : s.details), paladin: next },
  });
  const victim = characterSheetSchema.safeParse(target);
  if (!sheet.success || !victim.success) return null;
  return {
    sheet: sheet.data,
    targets:
      c.targetId && c.power !== "detect-evil"
        ? [{ characterId: c.targetId, sheet: victim.data }]
        : [],
    results: result,
  };
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes II: Paladin",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
export const paladinCatalog = [
  ...Object.values(milestones)
    .flat()
    .map((id) =>
      d20EntitySchema.parse({
        schemaVersion: 1,
        kind: "feature",
        id: "srd35-paladin-" + id,
        revision: 1,
        ruleset: pin,
        name: id.replace(/-/g, " "),
        metadata: { visibility: "catalog", tags: ["paladin", id, "srd35"], source },
        data: {},
      }),
    ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "paladin",
    revision: 1,
    ruleset: pin,
    name: "Paladin",
    summary: "Lawful good divine warrior with smite, healing, courage and a celestial mount.",
    metadata: {
      visibility: "catalog",
      tags: ["paladin", "divine", "smite", "mount", "srd35"],
      source,
    },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 10,
      keyAbilities: ["str", "wis", "cha"],
      skillPoints: { perLevel: 2, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = paladinProfile(i + 1)!;
        return {
          level: p.level,
          grants: (milestones[p.level] ?? []).map((id) => ({
            kind: "feature",
            id: "srd35-paladin-" + id,
            revision: 1,
            ruleset: pin,
          })),
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
          },
          resources: [
            { id: "smite-evil", maximum: p.smite, reset: "day" },
            { id: "remove-disease", maximum: p.disease, reset: "week" },
          ],
        };
      }),
    },
  }),
];

export function paladinCourageBonus(sheet: Classic, traits: readonly string[]) {
  return traits.includes("fear") && sheet.details?.paladinCourage?.length ? 4 : 0;
}
