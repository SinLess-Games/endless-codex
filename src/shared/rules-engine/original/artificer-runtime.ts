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
  action: z.enum(["advance", "claim-feat"]).optional(),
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
      "craft-construct",
      "ec-thrifty-enchantment",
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
const featMinimum: Record<string, number> = {
  "scribe-scroll": 1,
  "brew-potion": 3,
  "craft-wondrous-item": 3,
  "craft-magic-arms-and-armor": 5,
  "craft-wand": 5,
  "craft-rod": 9,
  "craft-staff": 12,
  "forge-ring": 12,
  "craft-construct": 5,
  "ec-thrifty-enchantment": 6,
};

export function availableArtificerCraftFeats(sheet: Sheet, level: number) {
  const used = (sheet.details?.feats ?? []).filter(
    (f) =>
      f.sourceId === artificerSource &&
      Object.prototype.hasOwnProperty.call(featMinimum, f.featId.replace(/^srd35-feat-/, "")),
  ).length;
  return Math.max(0, Math.floor(level / 2) - used);
}
function canClaimWorkshopFeat(sheet: Sheet, level: number, feat: string) {
  return (
    availableArtificerCraftFeats(sheet, level) > 0 &&
    Object.prototype.hasOwnProperty.call(featMinimum, feat) &&
    level >= featMinimum[feat] &&
    !sheet.details?.feats?.some((f) => f.featId.replace(/^srd35-feat-/, "") === feat) &&
    (feat !== "ec-thrifty-enchantment" ||
      [
        "brew-potion",
        "craft-wondrous-item",
        "craft-magic-arms-and-armor",
        "craft-wand",
        "scribe-scroll",
      ].some((required) =>
        sheet.details?.feats?.some((f) => f.featId.replace(/^srd35-feat-/, "") === required),
      )) &&
    (feat !== "craft-construct" ||
      ["craft-magic-arms-and-armor", "craft-wondrous-item"].every((required) =>
        sheet.details?.feats?.some((f) => f.featId.replace(/^srd35-feat-/, "") === required),
      ))
  );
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
  if (cmd.action === "claim-feat") {
    if (
      !old ||
      !cmd.workshopFeat ||
      !canClaimWorkshopFeat(sheet, old.level, cmd.workshopFeat) ||
      d?.conditions?.length ||
      d?.combat?.concentration
    )
      return null;
    const claimed = characterSheetSchema.safeParse({
      ...sheet,
      details: {
        ...d,
        feats: [...(d?.feats ?? []), { featId: cmd.workshopFeat, sourceId: artificerSource }],
      },
    });
    return claimed.success ? claimed.data : null;
  }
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
  if (cmd.workshopFeat && !canClaimWorkshopFeat(sheet, level, cmd.workshopFeat)) return null;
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
  if (sheet.details?.magicCraftProjects?.some((p) => p.upgradeEntryId === inventoryEntryId))
    return null;
  const enchantments = sheet.details?.wondrousEnchantments ?? [];
  const enchantXp = enchantments
    .filter((e) => e.inventoryEntryId === inventoryEntryId && e.baseItemId === itemId)
    .reduce((sum, e) => sum + e.craftExperience, 0);
  const result = artificerDraftSalvage(
    a.level,
    a.craftExperience,
    entry.craftExperience + enchantXp,
    charge,
    entry.maximumCharges,
  );
  if (!result) return null;
  const updated = characterSheetSchema.safeParse({
    ...sheet,
    details: {
      ...sheet.details,
      ...(enchantments.length
        ? {
            wondrousEnchantments: enchantments.filter(
              (e) => e.inventoryEntryId !== inventoryEntryId,
            ),
          }
        : {}),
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
  action: z.enum([
    "appraise",
    "socket",
    "masterwork",
    "advance-day",
    "move-socket",
    "portable-workshop",
    "construct-create",
    "construct-module",
    "construct-repair",
    "construct-utility",
    "track-damage",
    "field-restoration",
    "relic-restoration",
    "project-start",
    "project-work",
    "calibrate",
    "alchemy-convert",
  ]),
  gameDay: z.number().int().positive().max(99999999),
  inventoryEntryId: z.string().min(1).max(128).optional(),
  fromInventoryEntryId: z.string().min(1).max(128).optional(),
  statistic: z
    .enum(["armorClass.normal", "armorClass.touch", "save.fortitude", "save.reflex", "save.will"])
    .optional(),
  slotRank: z.number().int().min(1).max(9).optional(),
  family: z.enum(["potion", "wand"]).optional(),
  workshopConfirmed: z.literal(true),
  projectId: z.uuid().optional(),
  hours: z.number().int().min(1).max(8).optional(),
  requiredHours: z.number().int().min(8).max(8000).optional(),
  module: z.enum(["scout", "porter", "ward"]).optional(),
  damage: z.number().int().min(1).max(10000).optional(),
  itemMaximumHp: z.number().int().min(1).max(10000).optional(),
  fromSpellId: z.string().min(1).max(128).optional(),
  toSpellId: z.string().min(1).max(128).optional(),
});
export function artificerWorkshop(
  raw: unknown,
  command: unknown,
  owned: { id: string; itemId: string; quantity?: number }[],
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
  let materialSpend = 0;
  const die = (sides: number) => {
    const n = roll(sides);
    if (!Number.isInteger(n) || n < 1 || n > sides) throw Error("Invalid workshop die");
    return n;
  };
  const spendSlot = (rank: number) => {
    const source = details?.spellcasting?.find((x) => x.sourceId === artificerSource);
    const slot = source?.slots?.find((x) => x.level === rank),
      sp = source?.spells?.find(
        (x) => (x.slotLevel ?? x.level) === rank && (x.prepared ?? 0) > (x.expended ?? 0),
      );
    if (!source || !slot || !sp || (slot.used ?? 0) >= (slot.base ?? 0) + (slot.bonus ?? 0))
      return false;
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
    return true;
  };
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
  } else if (d.action === "portable-workshop") {
    if (a.level < 9 || a.portableWorkshop) return null;
    materialSpend = 10;
    state = { ...state, portableWorkshop: true };
  } else if (d.action === "construct-create") {
    if (a.level < 12 || a.construct || a.craftExperience < 200) return null;
    materialSpend = 40;
    state = {
      ...state,
      craftExperience: a.craftExperience - 200,
      construct: { id: d.operationId, currentHp: 30, maximumHp: 30, modules: [], active: true },
    };
  } else if (d.action === "construct-module") {
    const c = a.construct;
    if (
      !c ||
      !c.active ||
      a.specialty !== "construct-engineer" ||
      a.level < 12 ||
      !d.module ||
      c.modules.includes(d.module) ||
      c.modules.length >= (a.level >= 14 ? 2 : 1)
    )
      return null;
    materialSpend = 8;
    state = { ...state, construct: { ...c, modules: [...c.modules, d.module] } };
  } else if (d.action === "construct-utility") {
    const c = a.construct;
    if (
      !c ||
      !c.active ||
      c.currentHp <= 0 ||
      !d.module ||
      !c.modules.includes(d.module) ||
      c.lastUtilityDay === d.gameDay
    )
      return null;
    state = { ...state, construct: { ...c, lastUtilityDay: d.gameDay } };
    result = { ...result, module: d.module, bonus: d.module === "porter" ? 4 : 2 };
  } else if (d.action === "construct-repair") {
    const c = a.construct;
    if (!c || !c.active || c.currentHp >= c.maximumHp || a.repairedDay === d.gameDay) return null;
    if (d.slotRank) {
      if (a.specialty !== "construct-engineer" || a.level < 20 || !spendSlot(d.slotRank))
        return null;
    } else materialSpend = a.specialty === "construct-engineer" ? 9 : 10;
    const restored = Math.min(
      c.maximumHp - c.currentHp,
      d.slotRank ? Array.from({ length: d.slotRank }, () => die(6)).reduce((n, x) => n + x, 0) : 10,
    );
    state = {
      ...state,
      repairedDay: d.gameDay,
      construct: { ...c, currentHp: c.currentHp + restored },
    };
    result = { ...result, restored };
  } else if (d.action === "track-damage") {
    if (!d.damage) return null;
    if (!d.inventoryEntryId && a.construct) {
      state = {
        ...state,
        construct: { ...a.construct, currentHp: Math.max(0, a.construct.currentHp - d.damage) },
      };
    } else {
      if (!inventory || !d.itemMaximumHp) return null;
      const rows = a.objectHealth ?? [],
        prior = rows.find((x) => x.inventoryEntryId === inventory.id);
      if (prior && prior.maximumHp !== d.itemMaximumHp) return null;
      state = {
        ...state,
        objectHealth: [
          ...rows.filter((x) => x !== prior),
          {
            inventoryEntryId: inventory.id,
            maximumHp: d.itemMaximumHp,
            currentHp: Math.max(0, (prior?.currentHp ?? d.itemMaximumHp) - d.damage),
          },
        ],
      };
    }
  } else if (d.action === "field-restoration" || d.action === "relic-restoration") {
    if (
      !inventory ||
      a.level < (d.action === "field-restoration" ? 2 : 20) ||
      a.repairedDay === d.gameDay
    )
      return null;
    const rows = a.objectHealth ?? [],
      prior = rows.find((x) => x.inventoryEntryId === inventory.id);
    if (!prior || prior.currentHp >= prior.maximumHp || prior.currentHp === 0) return null;
    let restored = 0;
    if (d.action === "field-restoration") {
      if (!d.slotRank || !spendSlot(d.slotRank)) return null;
      restored = Array.from({ length: d.slotRank }, () => die(6)).reduce((n, x) => n + x, 0);
    } else {
      materialSpend = 10;
      restored = prior.maximumHp - prior.currentHp;
    }
    restored = Math.min(restored, prior.maximumHp - prior.currentHp);
    state = {
      ...state,
      repairedDay: d.gameDay,
      objectHealth: rows.map((x) =>
        x === prior ? { ...x, currentHp: x.currentHp + restored } : x,
      ),
    };
    result = { ...result, restored };
  } else if (d.action === "project-start") {
    if (!d.family || !d.requiredHours || !d.projectId) return null;
    const rows = a.projects ?? [];
    if (
      rows.length >= 32 ||
      rows.some((x) => x.id === d.projectId) ||
      rows.filter((x) => x.status === "active" || x.status === "failed").length >=
        (a.level >= 18 ? 2 : 1)
    )
      return null;
    state = {
      ...state,
      projects: [
        ...rows,
        {
          id: d.projectId,
          family: d.family,
          requiredHours: d.requiredHours,
          hours: 0,
          status: "active",
        },
      ],
    };
  } else if (d.action === "project-work" || d.action === "calibrate") {
    if (sheet.details?.magicCraftLastDay === d.gameDay) return null;
    const rows = a.projects ?? [],
      project = rows.find((x) => x.id === d.projectId);
    if (!project) return null;
    if (d.action === "calibrate") {
      if (
        a.level < 6 ||
        project.calibrated ||
        project.status !== "failed" ||
        !d.slotRank ||
        !spendSlot(d.slotRank)
      )
        return null;
      const check =
        die(20) +
        Math.floor((sheet.abilityScores.int - 10) / 2) +
        Math.floor(
          (sheet.skillRankHalves.find(
            (x) => x.skillId === "craft" || x.skillId === "srd35-skill-craft",
          )?.halves ?? 0) / 2,
        );
      const success = check >= 15;
      state = {
        ...state,
        projects: rows.map((x) =>
          x === project ? { ...x, calibrated: true, status: success ? "completed" : "failed" } : x,
        ),
      };
      result = { ...result, check, success };
    } else {
      const hours = a.projectHoursDay === d.gameDay ? (a.projectHoursUsed ?? 0) : 0;
      if (
        project.status !== "active" ||
        !d.hours ||
        hours + d.hours > 8 ||
        project.hours + d.hours > project.requiredHours
      )
        return null;
      const worked = project.hours + d.hours;
      const complete = worked === project.requiredHours;
      const check = complete
        ? die(20) +
          Math.floor((sheet.abilityScores.int - 10) / 2) +
          Math.floor(
            (sheet.skillRankHalves.find(
              (x) => x.skillId === "craft" || x.skillId === "srd35-skill-craft",
            )?.halves ?? 0) / 2,
          )
        : null;
      state = {
        ...state,
        projectHoursDay: d.gameDay,
        projectHoursUsed: hours + d.hours,
        projects: rows.map((x) =>
          x === project
            ? {
                ...x,
                hours: worked,
                status: complete ? ((check ?? 0) >= 15 ? "completed" : "failed") : "active",
              }
            : x,
        ),
      };
      result = { ...result, worked, check };
    }
  } else if (d.action === "alchemy-convert") {
    if (
      a.discipline !== "alchemy" ||
      a.specialty !== "alchemist" ||
      a.level < 20 ||
      a.alchemyConvertedDay === d.gameDay ||
      !d.fromSpellId ||
      !d.toSpellId ||
      d.fromSpellId === d.toSpellId
    )
      return null;
    const source = details?.spellcasting?.find((x) => x.sourceId === artificerSource);
    const from = source?.spells?.find(
        (x) => x.spellId === d.fromSpellId && (x.prepared ?? 0) > (x.expended ?? 0),
      ),
      to = source?.spells?.find((x) => x.spellId === d.toSpellId && x.known);
    if (
      !source ||
      !from ||
      !to ||
      from.level !== to.level ||
      (from.slotLevel ?? from.level) !== from.level ||
      from.metamagicFeatIds?.length ||
      to.metamagicFeatIds?.length
    )
      return null;
    details = {
      ...details,
      spellcasting: details?.spellcasting?.map((x) =>
        x === source
          ? {
              ...source,
              spells: source.spells?.map((y) =>
                y === from
                  ? { ...y, prepared: (y.prepared ?? 0) - 1 }
                  : y === to
                    ? {
                        ...y,
                        prepared: (y.prepared ?? 0) + 1,
                        slotLevel: y.level,
                        expended: y.expended ?? 0,
                      }
                    : y,
              ),
            }
          : x,
      ),
    };
    state = { ...state, alchemyConvertedDay: d.gameDay };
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
  const stacks = owned.filter((x) => x.itemId === artificerReagentId);
  if (materialSpend > 0 && (stacks.length !== 1 || (stacks[0].quantity ?? 0) < materialSpend))
    return null;
  const next = characterSheetSchema.safeParse({
    ...sheet,
    details: { ...details, artificer: state },
  });
  return next.success
    ? {
        sheet: next.data,
        result: { ...result, materialSpend },
        materialSpend,
        materialEntryId: materialSpend ? stacks[0].id : undefined,
      }
    : null;
}
