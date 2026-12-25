import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  artificerDraftProfile,
  artificerDraftSpellRank,
  artificerDraftReserve,
  artificerDraftSalvage,
} from "./artificer-design";
import { classicMinimumExperience } from "@/shared/rules-engine/dnd35-progression";
import type { D20Entity } from "@/shared/d20/entities";
type Sheet = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
export const artificerSource = "ec-artificer";
export const artificerAdvanceSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  discipline: z.enum(["arcane", "alchemy"]),
  specialty: z.enum(["runesmith", "construct-engineer", "alchemist"]),
  workshopFeat: z
    .enum([
      "brew-potion",
      "scribe-scroll",
      "craft-wand",
      "craft-wondrous-item",
      "craft-magic-arms-and-armor",
      "craft-rod",
      "craft-staff",
      "forge-ring",
    ])
    .optional(),
});
export const artificerSalvageSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  inventoryEntryId: z.string().min(1).max(128),
  confirmedWorkshop: z.literal(true),
});
export function verifiedArtificer(sheet: Sheet) {
  const a = sheet.details?.artificer;
  const rows =
    sheet.details?.advancement?.classLevels?.filter((c) => c.classId === artificerSource) ?? [];
  const p = a ? artificerDraftProfile(a.level) : null;
  return a &&
    p &&
    rows.length === 1 &&
    rows[0].level === a.level &&
    a.craftExperience <= p.reserveMaximum
    ? a
    : null;
}
export function advanceArtificer(raw: unknown, request: unknown) {
  const s = characterSheetSchema.safeParse(raw),
    q = artificerAdvanceSchema.safeParse(request);
  if (!s.success || s.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const sheet = s.data,
    d = sheet.details,
    old = verifiedArtificer(sheet),
    cmd = q.data;
  if (
    (d?.artificer && !old) ||
    (old && (old.discipline !== cmd.discipline || old.specialty !== cmd.specialty))
  )
    return null;
  const classes = d?.advancement?.classLevels ?? [];
  if (
    !old &&
    (classes.length ||
      d?.advancement?.racialHitDice ||
      sheet.experience !== 0 ||
      (d?.advancement?.unspentSkillPoints ?? 0) > 0)
  )
    return null;
  const level = (old?.level ?? 0) + 1,
    p = artificerDraftProfile(level);
  const ecl =
    classes.reduce((n, c) => n + c.level, 0) +
    (d?.advancement?.racialHitDice ?? 0) +
    (d?.advancement?.levelAdjustment ?? 0) +
    1;
  const xp = classicMinimumExperience(ecl);
  if (
    !p ||
    xp === null ||
    sheet.experience < xp ||
    d?.conditions?.length ||
    d?.combat?.concentration
  )
    return null;
  // Existing legacy spell pools cannot be silently switched to strict mode.
  if (!old && (d?.spellcasting?.length ?? 0) > 0) return null;
  const featMinimum: Record<string, number> = {
    "scribe-scroll": 1,
    "brew-potion": 3,
    "craft-wondrous-item": 3,
    "craft-magic-arms-and-armor": 5,
    "craft-wand": 5,
    "craft-rod": 9,
    "craft-staff": 12,
    "forge-ring": 12,
  };
  if (
    cmd.workshopFeat &&
    (!p.workshopFeatChoice ||
      level < featMinimum[cmd.workshopFeat] ||
      d?.feats?.some((f) => f.featId.replace(/^srd35-feat-/, "") === cmd.workshopFeat))
  )
    return null;
  const reserve = artificerDraftReserve(level, old?.craftExperience ?? 0, p.reserveAward);
  if (reserve === null) return null;
  const prior = d?.spellcasting?.find((s) => s.sourceId === artificerSource);
  if (old && !prior) return null;
  const priorProfile = old ? artificerDraftProfile(old.level) : null;
  const hp = d?.combat?.hitPoints;
  const hpGain = level === 1 ? 8 : 5; // fixed average policy for initial runtime slice
  const conMod = Math.floor((sheet.abilityScores.con - 10) / 2);
  const gained = Math.max(1, hpGain + conMod);
  const result = characterSheetSchema.safeParse({
    ...sheet,
    details: {
      ...d,
      artificer: {
        ...old,
        discipline: cmd.discipline,
        specialty: cmd.specialty,
        level,
        craftExperience: reserve,
        crafted: old?.crafted ?? [],
      },
      skillRulesMode: "core-class",
      advancement: {
        ...d?.advancement,
        skillAllocationLevel: level,
        skillAllocationClassId: artificerSource,
        unspentSkillPoints:
          (d?.advancement?.unspentSkillPoints ?? 0) +
          Math.max(1, 4 + Math.floor((sheet.abilityScores.int - 10) / 2)) * (level === 1 ? 4 : 1),
        classLevels: [
          ...classes.filter((c) => c.classId !== artificerSource),
          { classId: artificerSource, level, hitDie: 8 },
        ],
      },
      combat: {
        ...d?.combat,
        hitPoints: {
          ...hp,
          maximum: (hp?.maximum ?? 0) + gained,
          current: (hp?.current ?? 0) + gained,
        },
        baseAttackBonus:
          (d?.combat?.baseAttackBonus ?? 0) + p.baseAttack - (priorProfile?.baseAttack ?? 0),
        savingThrows: {
          ...d?.combat?.savingThrows,
          fortitude: {
            ...d?.combat?.savingThrows?.fortitude,
            base:
              (d?.combat?.savingThrows?.fortitude?.base ?? 0) +
              p.fortitude -
              (priorProfile?.fortitude ?? 0),
          },
          reflex: {
            ...d?.combat?.savingThrows?.reflex,
            base:
              (d?.combat?.savingThrows?.reflex?.base ?? 0) + p.reflex - (priorProfile?.reflex ?? 0),
          },
          will: {
            ...d?.combat?.savingThrows?.will,
            base: (d?.combat?.savingThrows?.will?.base ?? 0) + p.will - (priorProfile?.will ?? 0),
          },
        },
      },
      ...(cmd.workshopFeat
        ? { feats: [...(d?.feats ?? []), { featId: cmd.workshopFeat, sourceId: artificerSource }] }
        : {}),
      features: [
        ...(d?.features ?? []),
        ...p.features.map((featureId) => ({
          featureId: "ec-artificer-" + featureId,
          sourceId: artificerSource,
          category: "class",
        })),
      ],
      proficiencies: {
        ...d?.proficiencies,
        weaponIds: [...new Set([...(d?.proficiencies?.weaponIds ?? []), "simple"])],
        armorIds: [...new Set([...(d?.proficiencies?.armorIds ?? []), "light"])],
      },
      spellRulesMode: "core-class",
      spellcasting: [
        ...(d?.spellcasting ?? []).filter((s) => s.sourceId !== artificerSource),
        {
          ...prior,
          sourceId: artificerSource,
          tradition: cmd.discipline === "arcane" ? "arcane" : "other",
          ability: "int",
          castingMode: "prepared",
          casterLevel: level,
        },
      ],
    },
  });
  return result.success ? result.data : null;
}
export function artificerSpellRank(definition: D20Entity) {
  if (
    definition.kind !== "spell" ||
    definition.ruleset.system !== CampaignSystem.Dnd35 ||
    definition.ruleset.rulesetVersion !== 1 ||
    definition.ruleset.sheetVersion !== 1 ||
    definition.metadata.visibility !== "catalog"
  )
    return null;
  if (
    !["ogl-1.0a", "original"].includes(definition.metadata.source.license) ||
    !definition.data.traditions?.some((t) => t === "arcane" || t === "divine")
  )
    return null;
  const lists = definition.data.spellLists?.filter((x) => x.source.kind === "class") ?? [];
  if (!lists.length) return null;
  return artificerDraftSpellRank(lists.map((x) => ({ tradition: "arcane", rank: x.level })));
}
export function salvageArtificer(
  raw: unknown,
  inventoryEntryId: string,
  itemId: string,
  quantity: number,
) {
  const parsed = characterSheetSchema.safeParse(raw);
  if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35 || quantity !== 1) return null;
  const sheet = parsed.data,
    a = verifiedArtificer(sheet);
  if (!a || sheet.details?.conditions?.length || sheet.details?.combat?.concentration) return null;
  const entry = a.crafted.find(
    (x) => x.inventoryEntryId === inventoryEntryId && x.itemId === itemId,
  );
  if (
    !entry ||
    sheet.details?.equipment?.equipped?.some((x) => x.inventoryEntryId === inventoryEntryId)
  )
    return null;
  const uses = sheet.details?.equipment?.itemUses ?? [];
  const charge =
    uses.find((x) => x.inventoryEntryId === inventoryEntryId)?.charges ?? entry.maximumCharges;
  const result = artificerDraftSalvage(
    a.level,
    a.craftExperience,
    entry.craftExperience,
    charge,
    entry.maximumCharges,
  );
  if (!result) return null;
  const updated = characterSheetSchema.safeParse({
    ...sheet,
    details: {
      ...sheet.details,
      artificer: {
        ...a,
        craftExperience: result.reserve,
        crafted: a.crafted.filter((x) => x !== entry),
      },
      equipment: {
        ...sheet.details?.equipment,
        itemUses: uses.filter((x) => x.inventoryEntryId !== inventoryEntryId),
      },
    },
  });
  return updated.success ? { sheet: updated.data, ...result } : null;
}

export const artificerReagentId = "ec-artificer-reagent";
export function isArtificerAlchemy(raw: unknown, sourceId: string) {
  const s = characterSheetSchema.safeParse(raw);
  return (
    sourceId === artificerSource &&
    s.success &&
    s.data.system === CampaignSystem.Dnd35 &&
    verifiedArtificer(s.data)?.discipline === "alchemy"
  );
}

export const artificerWorkshopSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  action: z.enum(["appraise", "socket", "masterwork", "advance-day", "move-socket"]),
  gameDay: z.number().int().positive().max(99999999),
  inventoryEntryId: z.string().min(1).max(128).optional(),
  fromInventoryEntryId: z.string().min(1).max(128).optional(),
  statistic: z
    .enum(["armorClass.normal", "armorClass.touch", "save.fortitude", "save.reflex", "save.will"])
    .optional(),
  slotRank: z.number().int().min(1).max(9).optional(),
  family: z.enum(["potion", "wand"]).optional(),
  workshopConfirmed: z.literal(true),
});
export function artificerWorkshop(
  raw: unknown,
  command: unknown,
  owned: { id: string; itemId: string }[],
  casterLevel: number | undefined,
  roll: (sides: number) => number,
) {
  const q = artificerWorkshopSchema.safeParse(command),
    s = characterSheetSchema.safeParse(raw);
  if (!q.success || !s.success || s.data.system !== CampaignSystem.Dnd35) return null;
  const d = q.data,
    sheet = s.data,
    a = verifiedArtificer(sheet);
  if (
    !a ||
    d.gameDay < (a.workshopDay ?? 0) ||
    sheet.details?.conditions?.length ||
    sheet.details?.combat?.concentration
  )
    return null;
  if (d.action !== "advance-day" && d.gameDay !== (a.workshopDay ?? d.gameDay)) return null;
  let state = {
    ...a,
    workshopDay: d.gameDay,
    sockets: (a.sockets ?? []).filter((x) => x.expiresDay > d.gameDay),
  };
  let details = sheet.details;
  const inventory = owned.find((x) => x.id === d.inventoryEntryId);
  let result: Record<string, unknown> = { action: d.action };
  if (d.action === "advance-day") {
    if (d.gameDay <= (a.workshopDay ?? 0)) return null;
  } else if (d.action === "appraise") {
    if (
      !inventory ||
      casterLevel === undefined ||
      (a.appraisals ?? []).includes(inventory.id) ||
      (a.appraisals ?? []).length >= 128 ||
      (a.appraisalAttempts ?? []).some(
        (x) => x.inventoryEntryId === inventory.id && x.day === d.gameDay,
      )
    )
      return null;
    const ranks = Math.floor(
      (sheet.skillRankHalves.find((x) =>
        ["spellcraft", "srd35-skill-spellcraft"].includes(x.skillId),
      )?.halves ?? 0) / 2,
    );
    if (ranks < 1) return null;
    const die = roll(20);
    if (!Number.isInteger(die) || die < 1 || die > 20) return null;
    const total = die + ranks + Math.floor((sheet.abilityScores.int - 10) / 2),
      dc = 15 + casterLevel,
      success = total >= dc;
    state = {
      ...state,
      appraisalAttempts: [
        ...(a.appraisalAttempts ?? []).filter((x) => x.day === d.gameDay),
        { inventoryEntryId: inventory.id, day: d.gameDay },
      ],
    };
    if (success) state = { ...state, appraisals: [...(a.appraisals ?? []), inventory.id] };
    result = { ...result, die, total, dc, success };
  } else if (d.action === "masterwork") {
    if (a.level < 15 || !d.family || a.masterworkFamily) return null;
    state = { ...state, masterworkFamily: d.family };
  } else if (d.action === "move-socket") {
    if (
      a.specialty !== "runesmith" ||
      a.level < 20 ||
      a.movedSocketDay === d.gameDay ||
      !inventory ||
      !details?.equipment?.equipped?.some((e) => e.inventoryEntryId === inventory.id) ||
      !d.fromInventoryEntryId ||
      inventory.id === d.fromInventoryEntryId ||
      state.sockets.some((x) => x.inventoryEntryId === inventory.id)
    )
      return null;
    const prior = state.sockets.find((x) => x.inventoryEntryId === d.fromInventoryEntryId);
    if (!prior) return null;
    // Moving consumes the remaining original duration; no additional socket.
    state = {
      ...state,
      movedSocketDay: d.gameDay,
      sockets: state.sockets.map((x) =>
        x === prior ? { ...x, inventoryEntryId: inventory.id } : x,
      ),
    };
  } else {
    if (
      !inventory ||
      !details?.equipment?.equipped?.some((e) => e.inventoryEntryId === inventory.id) ||
      a.level < 4 ||
      !d.statistic ||
      !d.slotRank ||
      state.sockets.some((x) => x.inventoryEntryId === inventory.id)
    )
      return null;
    const max =
      1 +
      (a.level >= 9 ? 1 : 0) +
      (a.level >= 15 ? 1 : 0) +
      (a.specialty === "runesmith" && a.level >= 8 ? 1 : 0);
    if (
      state.sockets.length >= max ||
      (d.statistic.startsWith("save.") && (a.specialty !== "runesmith" || a.level < 14))
    )
      return null;
    const source = details?.spellcasting?.find((x) => x.sourceId === artificerSource);
    const slot = source?.slots?.find((x) => x.level === d.slotRank),
      sp = source?.spells?.find(
        (x) => (x.slotLevel ?? x.level) === d.slotRank && (x.prepared ?? 0) > (x.expended ?? 0),
      );
    if (!source || !slot || !sp || (slot.used ?? 0) >= (slot.base ?? 0) + (slot.bonus ?? 0))
      return null;
    state = {
      ...state,
      sockets: [
        ...state.sockets,
        {
          inventoryEntryId: inventory.id,
          statistic: d.statistic,
          expiresDay: d.gameDay + (a.specialty === "runesmith" ? 2 : 1),
        },
      ],
    };
    details = {
      ...details,
      spellcasting: details?.spellcasting?.map((x) =>
        x === source
          ? {
              ...source,
              slots: source.slots?.map((y) => (y === slot ? { ...y, used: (y.used ?? 0) + 1 } : y)),
              spells: source.spells?.map((y) =>
                y === sp ? { ...y, expended: (y.expended ?? 0) + 1 } : y,
              ),
            }
          : x,
      ),
    };
  }
  const next = characterSheetSchema.safeParse({
    ...sheet,
    details: { ...details, artificer: state },
  });
  return next.success ? { sheet: next.data, result } : null;
}
