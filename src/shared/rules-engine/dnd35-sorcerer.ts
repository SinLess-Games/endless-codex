import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { familiarKinds } from "@/shared/schemas/dnd35-sorcerer";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicCastingProfile } from "./dnd35-casting";
import { druidForms } from "./dnd35-druid";
import { spendCraftCopper, type CraftingWallet } from "./dnd35-wallet";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const knownRows = [
  "42",
  "52",
  "53",
  "631",
  "642",
  "7421",
  "7532",
  "85321",
  "85432",
  "954321",
  "955432",
  "9554321",
  "9554432",
  "95544321",
  "95544432",
  "955444321",
  "955444332",
  "9554443321",
  "9554443332",
  "9554443333",
];
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
export function sorcererProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    hitDie: 4,
    baseAttack: Math.floor(level / 2),
    fortitude: Math.floor(level / 3),
    reflex: Math.floor(level / 3),
    will: 2 + Math.floor(level / 2),
    known: [...knownRows[level - 1]].map(Number),
  };
}
export function verifiedSorcerer(s: Classic) {
  const b = s.details?.sorcerer,
    rows = s.details?.advancement?.classLevels?.filter((c) => c.classId === "sorcerer") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
export function sorcererFamiliar(s: Classic) {
  const f = verifiedSorcerer(s)?.familiar;
  return f && f.currentHp > 0 ? f : null;
}
export function familiarProfile(
  level: number,
  kind: string,
  masterHp: number,
  masterBab: number,
  baseSaves: { fortitude: number; reflex: number; will: number },
) {
  const form = druidForms[kind],
    p = sorcererProfile(level);
  if (!p || !form || !(familiarKinds as readonly string[]).includes(kind) || masterHp < 1)
    return null;
  const tier = Math.ceil(level / 2),
    mod = (n: number) => Math.floor((n - 10) / 2),
    score = form.abilities;
  return {
    naturalArmor: tier,
    int: 5 + tier,
    str: score.str.score,
    dex: score.dex.score,
    con: score.con.score,
    wis: score.wis.score,
    cha: score.cha.score,
    maximumHp: Math.max(1, Math.floor(masterHp / 2)),
    armorClass: form.armorClass + tier,
    hitDice: Math.max(level, form.hitDice),
    baseAttack: masterBab,
    saves: {
      fortitude: Math.max(2, baseSaves.fortitude) + mod(score.con.score),
      reflex: Math.max(2, baseSaves.reflex) + mod(score.dex.score),
      will: Math.max(0, baseSaves.will) + mod(score.wis.score),
    },
    improvedEvasion: true,
    shareSpells: true,
    empathicLink: true,
    deliverTouch: level >= 3,
    speakMaster: level >= 5,
    speakKind: level >= 7,
    spellResistance: level >= 11 ? level + 5 : 0,
    scry: level >= 13,
    attack: form.attack
      ? {
          ...form.attack,
          bonus:
            masterBab +
            Math.max(mod(score.str.score), mod(score.dex.score)) +
            ({ fine: 8, diminutive: 4, tiny: 2, small: 1, medium: 0 }[form.size] ?? 0),
        }
      : null,
  };
}
export function sorcererFamiliarProfile(s: Classic, kind: string) {
  const b = verifiedSorcerer(s),
    c = s.details?.combat;
  if (!b || !c?.hitPoints?.maximum) return null;
  return familiarProfile(
    b.level,
    kind,
    c.hitPoints.maximum -
      (s.details?.sorcerer?.familiar?.creatureId === "toad" &&
      s.details.sorcerer.familiar.distanceFeet <= 5280
        ? 3
        : 0),
    c.baseAttackBonus ?? 0,
    {
      fortitude: c.savingThrows?.fortitude?.base ?? 0,
      reflex: c.savingThrows?.reflex?.base ?? 0,
      will: c.savingThrows?.will?.base ?? 0,
    },
  );
}
export function familiarMasterBonus(s: Classic, statistic: string, light?: "bright" | "shadow") {
  const f = sorcererFamiliar(s);
  if (!f || f.distanceFeet > 5280) return 0;
  const bonuses: Record<string, string> = {
    bat: "skill.listen",
    cat: "skill.move-silently",
    lizard: "skill.climb",
    rat: "save.fortitude",
    raven: "skill.appraise",
    "snake-tiny-viper": "skill.bluff",
    weasel: "save.reflex",
  };
  const own =
    bonuses[f.creatureId] === statistic
      ? statistic.startsWith("save.")
        ? 2
        : 3
      : statistic === "skill.spot" &&
          ((f.creatureId === "hawk" && light === "bright") ||
            (f.creatureId === "owl" && light === "shadow"))
        ? 3
        : 0;
  const alertness =
    f.distanceFeet <= 5 &&
    ["skill.listen", "skill.spot"].includes(statistic) &&
    !s.details?.feats?.some((x) => ["alertness", "srd35-feat-alertness"].includes(x.featId))
      ? 2
      : 0;
  return own + alertness;
}
const id = z.string().min(1).max(128);
export const sorcererCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "advance",
    "gear",
    "familiar",
    "dismiss-familiar",
    "lose-familiar",
    "raise-familiar",
    "familiar-distance",
    "familiar-injury",
    "familiar-heal",
    "familiar-scry",
    "familiar-save",
  ]),
  familiarKind: z.enum(familiarKinds).optional(),
  gameDay: z.number().int().positive().optional(),
  ceremonyHours: z.number().int().min(0).max(1000).optional(),
  confirmed: z.literal(true).optional(),
  language: id.optional(),
  armorFailure: z.number().int().min(0).max(100).optional(),
  shieldFailure: z.number().int().min(0).max(100).optional(),
  distanceFeet: z.number().int().min(0).max(100000).optional(),
  amount: z.number().int().positive().optional(),
  saveKind: z.enum(["fortitude", "reflex", "will"]).optional(),
  saveDc: z.number().int().min(1).max(1000).optional(),
  saveForHalf: z.boolean().optional(),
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
export function updateSorcerer(
  raw: unknown,
  command: unknown,
  clock?: Clock,
  roll?: (sides: number) => number,
  fortitude?: number,
  wallet?: CraftingWallet,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = sorcererCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    b = verifiedSorcerer(s),
    c = q.data;
  if (!d || (d.sorcerer && !b)) return null;
  if (
    clock?.status === "active"
      ? !["familiar-distance", "familiar-injury", "familiar-save", "lose-familiar"].includes(
          c.action,
        ) ||
        c.encounterId !== clock.encounterId ||
        c.encounterVersion !== clock.version ||
        clock.order[clock.turn]?.characterId !== c.characterId
      : !!c.encounterId || !!c.encounterVersion
  )
    return null;
  if (c.action === "advance") {
    if (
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
      p = sorcererProfile(level),
      old = b ? sorcererProfile(b.level) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || xp === null || s.experience < xp) return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 4 : 3) + Math.floor((s.abilityScores.con - 10) / 2)),
      source = d.spellcasting?.find((x) => x.sourceId === "sorcerer"),
      cast = classicCastingProfile(
        "sorcerer",
        level,
        s.abilityScores.cha + (d.abilities?.inherent?.cha ?? 0) - (d.abilities?.drain?.cha ?? 0),
      );
    if (!cast) return null;
    const familiar = b?.familiar,
      newMax = Math.max(
        1,
        Math.floor(
          ((hp?.maximum ?? 0) +
            gain -
            (familiar?.creatureId === "toad" && familiar.distanceFeet <= 5280 ? 3 : 0)) /
            2,
        ),
      );
    const r = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        sorcerer: {
          ...b,
          level,
          ...(familiar
            ? {
                familiar: {
                  ...familiar,
                  maximumHp: newMax,
                  currentHp: familiar.currentHp
                    ? Math.max(0, familiar.currentHp + newMax - familiar.maximumHp)
                    : 0,
                },
              }
            : {}),
        },
        skillRulesMode: "core-class",
        spellRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "sorcerer", level, hitDie: 4 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "sorcerer",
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
          baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + p.baseAttack - (old?.baseAttack ?? 0),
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
        proficiencies: { ...d.proficiencies, weaponIds: ["simple"], armorIds: [], shieldIds: [] },
        features: [
          ...(d.features ?? []),
          ...(level === 1
            ? ["spontaneous-casting", "familiar"].map((f) => ({
                featureId: "srd35-sorcerer-" + f,
                sourceId: "sorcerer",
                category: "class",
              }))
            : []),
        ],
        spellcasting: [
          {
            ...source,
            sourceId: "sorcerer",
            tradition: "arcane",
            castingMode: "spontaneous",
            ability: "cha",
            casterLevel: level,
            slots: cast.slots.map((x) => ({
              ...x,
              used: source?.slots?.find((y) => y.level === x.level)?.used ?? 0,
            })),
            spells: source?.spells ?? [],
          },
        ],
      },
    });
    return r.success ? { sheet: r.data, wallet } : null;
  }
  if (!b) return null;
  let next = { ...b },
    details = { ...d },
    experience = s.experience,
    paid = wallet;
  const f = b.familiar;
  const loss = () => {
    if (!f || !c.gameDay || !roll || fortitude === undefined) return false;
    const n = roll(20);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("Invalid game die");
    const success = n === 20 || (n !== 1 && n + fortitude >= 15),
      experienceLost = Math.min(experience, b.level * (success ? 100 : 200));
    experience -= experienceLost;
    next = {
      ...b,
      familiar: undefined,
      lostFamiliar: { ...f, currentHp: 0, sharedEffects: [], temporaryHp: 0 },
      replacementAfterDay: c.gameDay + 366,
      lastFamiliarLoss: { roll: n, modifier: fortitude, success, experienceLost },
    };
    return true;
  };
  const hpBonus = (n: number) => {
    const hp = details.combat?.hitPoints;
    if (!hp || hp.maximum === undefined || hp.current === undefined) return false;
    details = {
      ...details,
      combat: {
        ...details.combat,
        hitPoints: { ...hp, maximum: Math.max(1, hp.maximum + n), current: hp.current + n },
      },
    };
    return true;
  };
  if (c.action === "gear" && c.armorFailure !== undefined && c.shieldFailure !== undefined) {
    next = { ...b, armorFailure: c.armorFailure, shieldFailure: c.shieldFailure };
    details = {
      ...d,
      spellcasting: d.spellcasting?.map((x) =>
        x.sourceId === "sorcerer"
          ? { ...x, arcaneSpellFailurePercent: Math.min(100, c.armorFailure! + c.shieldFailure!) }
          : x,
      ),
    };
  } else if (c.action === "familiar") {
    if (
      f ||
      !c.confirmed ||
      !c.gameDay ||
      c.gameDay < b.replacementAfterDay ||
      !c.familiarKind ||
      !c.ceremonyHours ||
      c.ceremonyHours < 24 ||
      !wallet ||
      !!c.language !== (c.familiarKind === "raven")
    )
      return null;
    if (c.language && !d.identity?.languages?.some((x) => x === c.language)) return null;
    const p = sorcererFamiliarProfile(s, c.familiarKind);
    if (!p) return null;
    const w = spendCraftCopper(wallet, 10000);
    if (!w) return null;
    paid = w;
    next = {
      ...b,
      familiar: {
        id: c.operationId,
        creatureId: c.familiarKind,
        currentHp: p.maximumHp,
        maximumHp: p.maximumHp,
        distanceFeet: 0,
        temporaryHp: 0,
        sharedEffects: [],
        lastScryDay: 0,
        language: c.language,
      },
      lostFamiliar: undefined,
    };
    if (c.familiarKind === "toad" && !hpBonus(3)) return null;
  } else if (
    (c.action === "dismiss-familiar" || c.action === "lose-familiar") &&
    c.confirmed &&
    f
  ) {
    if (!loss()) return null;
    if (f.creatureId === "toad" && f.distanceFeet <= 5280 && !hpBonus(-3)) return null;
    if (c.action === "dismiss-familiar") next.lostFamiliar = undefined;
  } else if (c.action === "raise-familiar" && c.confirmed && !f && b.lostFamiliar) {
    const p = sorcererFamiliarProfile(s, b.lostFamiliar.creatureId);
    if (!p) return null;
    next = {
      ...b,
      familiar: {
        ...b.lostFamiliar,
        currentHp: p.maximumHp,
        maximumHp: p.maximumHp,
        distanceFeet: 0,
      },
      lostFamiliar: undefined,
      replacementAfterDay: 0,
    };
    if (next.familiar?.creatureId === "toad" && !hpBonus(3)) return null;
  } else if (f && f.currentHp && c.confirmed) {
    if (c.action === "familiar-distance" && c.distanceFeet !== undefined) {
      next = {
        ...b,
        familiar: {
          ...f,
          distanceFeet: c.distanceFeet,
          ...(c.distanceFeet > 5 ? { temporaryHp: 0, sharedEffects: [] } : {}),
        },
      };
      if (
        f.creatureId === "toad" &&
        f.distanceFeet <= 5280 !== c.distanceFeet <= 5280 &&
        !hpBonus(c.distanceFeet <= 5280 ? 3 : -3)
      )
        return null;
    } else if (
      c.action === "familiar-scry" &&
      b.level >= 13 &&
      c.gameDay &&
      c.gameDay > f.lastScryDay
    ) {
      next = { ...b, familiar: { ...f, lastScryDay: c.gameDay } };
    } else if (c.action === "familiar-heal" && c.amount && c.amount <= f.maximumHp - f.currentHp)
      next = { ...b, familiar: { ...f, currentHp: f.currentHp + c.amount } };
    else if ((c.action === "familiar-injury" || c.action === "familiar-save") && c.amount) {
      let damage = c.amount;
      if (c.action === "familiar-save") {
        const p = sorcererFamiliarProfile(s, f.creatureId);
        if (!p || !c.saveKind || !c.saveDc || !roll) return null;
        const n = roll(20);
        if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("Invalid game die");
        const success = n === 20 || (n !== 1 && n + p.saves[c.saveKind] >= c.saveDc);
        damage = success
          ? c.saveForHalf && c.saveKind !== "reflex"
            ? Math.floor(damage / 2)
            : 0
          : c.saveForHalf && c.saveKind === "reflex"
            ? Math.floor(damage / 2)
            : damage;
      }
      const currentHp = Math.max(0, f.currentHp - Math.max(0, damage - f.temporaryHp));
      if (currentHp === 0) {
        if (!loss()) return null;
        if (f.creatureId === "toad" && f.distanceFeet <= 5280 && !hpBonus(-3)) return null;
      } else
        next = {
          ...b,
          familiar: { ...f, currentHp, temporaryHp: Math.max(0, f.temporaryHp - damage) },
        };
    } else return null;
  } else return null;
  const out = characterSheetSchema.safeParse({
    ...s,
    experience,
    details: { ...details, sorcerer: next },
  });
  return out.success ? { sheet: out.data, wallet: paid } : null;
}
export function learnSorcererSpells(
  raw: unknown,
  request: {
    sourceId: string;
    preparations: {
      spellId: string;
      level: number;
      slotLevel: number;
      count: number;
      metamagicFeatIds?: string[];
      domainId?: string;
      specialistSlot?: boolean;
    }[];
    replaceSpellId?: string;
  },
  definitions: readonly unknown[],
) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
  const s = a.data,
    d = s.details,
    b = verifiedSorcerer(s),
    p = b && sorcererProfile(b.level),
    source = d?.spellcasting?.find((x) => x.sourceId === "sorcerer");
  if (!d || !b || !p || !source || request.sourceId !== "sorcerer" || !request.preparations.length)
    return null;
  const spells = (source.spells ?? []).filter((x) => x.known),
    cha = s.abilityScores.cha + (d.abilities?.inherent?.cha ?? 0) - (d.abilities?.drain?.cha ?? 0);
  let swapped = false;
  if (request.replaceSpellId) {
    const old = spells.find((x) => x.spellId === request.replaceSpellId),
      max = Math.min(p.known.length - 1, cha - 10);
    if (
      !old ||
      b.level < 4 ||
      b.level % 2 !== 0 ||
      b.lastSwapLevel === b.level ||
      b.lastLearningLevel === b.level ||
      old.level > max - 2 ||
      !request.preparations.some((x) => x.level === old.level && x.spellId !== old.spellId)
    )
      return null;
    spells.splice(spells.indexOf(old), 1);
    swapped = true;
  }
  for (const e of request.preparations) {
    const defs = definitions
      .map((x) => d20EntitySchema.safeParse(x))
      .filter((x) => x.success && x.data.id === e.spellId);
    const def = defs[0];
    if (
      defs.length !== 1 ||
      !def.success ||
      def.data.kind !== "spell" ||
      def.data.metadata.visibility !== "catalog" ||
      def.data.ruleset.system !== s.system ||
      def.data.ruleset.rulesetVersion !== 1 ||
      def.data.ruleset.sheetVersion !== 1 ||
      !def.data.data.traditions?.includes("arcane") ||
      !def.data.data.spellLists?.some(
        (x) => x.source.kind === "class" && x.source.id === "sorcerer" && x.level === e.level,
      ) ||
      e.count !== 1 ||
      e.slotLevel !== e.level ||
      e.metamagicFeatIds?.length ||
      e.domainId ||
      e.specialistSlot ||
      cha < 10 + e.level ||
      spells.some((x) => x.spellId === e.spellId) ||
      e.spellId === request.replaceSpellId ||
      spells.filter((x) => x.level === e.level).length >= (p.known[e.level] ?? 0)
    )
      return null;
    spells.push({ spellId: e.spellId, level: e.level, known: true });
  }
  const out = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      sorcerer: {
        ...b,
        lastLearningLevel: b.level,
        ...(swapped ? { lastSwapLevel: b.level } : {}),
      },
      spellcasting: d.spellcasting?.map((x) => (x === source ? { ...x, spells } : x)),
    },
  });
  return out.success ? out.data : null;
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes II: Sorcerer and Familiars",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
export const sorcererCatalog = [
  ...["spontaneous-casting", "familiar"].map((id) =>
    d20EntitySchema.parse({
      schemaVersion: 1,
      kind: "feature",
      id: "srd35-sorcerer-" + id,
      revision: 1,
      ruleset: pin,
      name: id.replace(/-/g, " "),
      metadata: { visibility: "catalog", tags: ["sorcerer", id, "srd35"], source },
      data: {},
    }),
  ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "sorcerer",
    revision: 1,
    ruleset: pin,
    name: "Sorcerer",
    summary:
      "Charisma-based spontaneous arcane caster, limited known spells and familiar companion.",
    metadata: {
      visibility: "catalog",
      tags: ["sorcerer", "arcane", "spontaneous", "familiar", "srd35"],
      source,
    },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 4,
      keyAbilities: ["cha", "con"],
      skillPoints: { perLevel: 2, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = sorcererProfile(i + 1)!;
        return {
          level: p.level,
          grants:
            i === 0
              ? ["spontaneous-casting", "familiar"].map((id) => ({
                  kind: "feature",
                  id: "srd35-sorcerer-" + id,
                  revision: 1,
                  ruleset: pin,
                }))
              : [],
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            ...Object.fromEntries(p.known.map((n, k) => ["known-" + k, n])),
          },
        };
      }),
    },
  }),
];

export function expireFamiliarEffects(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
) {
  const q = characterSheetSchema.safeParse(raw);
  if (!q.success || q.data.system !== CampaignSystem.Dnd35) return null;
  const b = verifiedSorcerer(q.data),
    f = b?.familiar;
  if (!b || !f) return null;
  const keep = f.sharedEffects.filter(
    (e) =>
      (encounterId !== null && e.encounterId !== encounterId) || (!ended && e.expiresRound > round),
  );
  if (keep.length === f.sharedEffects.length) return null;
  const removed = f.sharedEffects
    .filter((e) => !keep.includes(e))
    .reduce((n, e) => n + (e.temporaryHp ?? 0), 0);
  return characterSheetSchema.parse({
    ...q.data,
    details: {
      ...q.data.details,
      sorcerer: {
        ...b,
        familiar: { ...f, sharedEffects: keep, temporaryHp: Math.max(0, f.temporaryHp - removed) },
      },
    },
  });
}
