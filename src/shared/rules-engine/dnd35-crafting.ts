import { psionicCraftRecipeSchema } from "./dnd35-psionic-item-recipe";
import { spendPowerPoints } from "./dnd35-weapon-properties";
import {
  activeFifthSixth,
  constructRepairQuote,
  epicCraftQuote,
  psionicCraftQuote,
} from "./dnd35-feat-fifth-sixth";
import { augmentedAlchemy, reviewedAlchemyProfile } from "./dnd35-feat-next-ten";
import { spendCraftCopper, weights, type CraftingWallet } from "./dnd35-wallet";
import { barbarianRage } from "./dnd35-barbarian";
import { resolveClassicSkillAction } from "./dnd35-skill-actions";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import {
  artificerSource,
  verifiedArtificer,
} from "@/shared/rules-engine/original/artificer-runtime";
import { classicCanSpendExperience } from "./dnd35-progression";
import { validateClassicCasting } from "./dnd35-casting";

export const creationCategories = [
  "armor",
  "shield",
  "weapon",
  "potion",
  "oil",
  "scroll",
  "wand",
  "ring",
  "rod",
  "staff",
  "wondrous",
  "intelligent",
  "construct",
] as const;
export type CreationCategory = (typeof creationCategories)[number];
export const creationFeats: Record<CreationCategory, [string, number]> = {
  armor: ["craft-magic-arms-and-armor", 5],
  shield: ["craft-magic-arms-and-armor", 5],
  weapon: ["craft-magic-arms-and-armor", 5],
  potion: ["brew-potion", 3],
  oil: ["brew-potion", 3],
  scroll: ["scribe-scroll", 1],
  wand: ["craft-wand", 5],
  ring: ["forge-ring", 12],
  rod: ["craft-rod", 9],
  staff: ["craft-staff", 12],
  wondrous: ["craft-wondrous-item", 3],
  intelligent: ["craft-wondrous-item", 15],
  construct: ["craft-construct", 1],
};
const integer = z.number().int().min(0).max(99_999_999);
const identifier = z.string().min(1).max(128);
export const magicCraftRecipeSchema = z.strictObject({
  family: z.enum(creationCategories),
  basePriceCopper: integer.min(1),
  mundaneCostCopper: integer.default(0),
  extraMaterialCopper: integer.default(0),
  extraExperience: integer.default(0),
  minimumCasterLevel: z.number().int().min(1).max(200),
  charges: z.number().int().min(1).max(50).default(1),
  prerequisites: z
    .array(
      z.strictObject({
        spellId: identifier,
        ranks: z
          .array(z.strictObject({ sourceId: identifier, level: z.number().int().min(0).max(9) }))
          .min(1)
          .max(16),
      }),
    )
    .max(16),
  extraFeats: z.array(identifier).max(8).default([]),
  minimumStrength: z.number().int().min(1).max(100).optional(),
  tradition: z.enum(["arcane", "divine"]).optional(),
  constructHp: integer.min(1).optional(),
  constructMaterialCopper: integer.min(1).optional(),
  constructExperience: integer.min(1).optional(),
});
export {
  craftingWalletSchema,
  walletCopper,
  spendCraftCopper,
  type CraftingWallet,
} from "./dnd35-wallet";
export function standardMagicCraftCosts(raw: unknown) {
  const p = magicCraftRecipeSchema.safeParse(raw);
  if (!p.success) return null;
  const r = p.data;
  return {
    copper: Math.ceil(r.basePriceCopper / 2) + r.mundaneCostCopper + r.extraMaterialCopper,
    experience: Math.max(1, Math.floor(r.basePriceCopper / 2500)) + r.extraExperience,
    days: ["potion", "oil"].includes(r.family)
      ? 1
      : Math.max(1, Math.ceil(r.basePriceCopper / 100000)),
  };
}
// SRD price guidelines, not automatic authorization to add arbitrary powers.
export function equipmentEnchantPrice(
  family: "weapon" | "armor" | "shield",
  enhancement: number,
  equivalent: number,
  flatCopper = 0,
) {
  if (
    ![enhancement, equivalent, flatCopper].every(Number.isSafeInteger) ||
    enhancement < 1 ||
    enhancement > 5 ||
    equivalent < 0 ||
    enhancement + equivalent > 10 ||
    flatCopper < 0
  )
    return null;
  return (family === "weapon" ? 200000 : 100000) * (enhancement + equivalent) ** 2 + flatCopper;
}
export function mundaneCraftCosts(
  priceCopper: number,
  masterwork: "weapon" | "armor" | "shield" | null = null,
) {
  if (!Number.isSafeInteger(priceCopper) || priceCopper < 1 || priceCopper > 99_999_999)
    return null;
  const quality = masterwork === "weapon" ? 30000 : masterwork ? 15000 : 0;
  return {
    materialsCopper: Math.ceil(priceCopper / 3),
    replacementCopper: Math.ceil(priceCopper / 6),
    repairCopper: Math.ceil(priceCopper / 5),
    masterwork: quality
      ? { priceCopper: quality, materialsCopper: quality / 3, difficulty: 20 }
      : null,
  };
}
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Source = NonNullable<NonNullable<Classic["details"]>["spellcasting"]>[number];
type Recipe = z.infer<typeof magicCraftRecipeSchema>;
function spendDaily(sheet: Classic, source: Source, recipe: Recipe): Source | null {
  const slots = (source.slots ?? []).map((s) => ({ ...s })),
    spells = (source.spells ?? []).map((s) => ({ ...s }));
  for (const requirement of recipe.prerequisites) {
    const rank = requirement.ranks.find((x) => x.sourceId === source.sourceId)?.level;
    if (rank === undefined || !validateClassicCasting(sheet, source, rank)) return null;
    const candidates = spells.filter(
      (s) =>
        s.spellId === requirement.spellId &&
        s.level === rank &&
        (s.slotLevel ?? rank) === rank &&
        !s.domainId &&
        !s.specialistSlot &&
        !s.metamagicFeatIds?.length,
    );
    const groups = slots.filter((s) => s.level === rank);
    if (candidates.length !== 1 || groups.length !== 1) return null;
    const s = candidates[0],
      pool = groups[0];
    if ((pool.used ?? 0) >= (pool.base ?? 0) + (pool.bonus ?? 0)) return null;
    if (source.sourceId === artificerSource && !s.known) return null;
    if (source.castingMode === "prepared") {
      if ((s.expended ?? 0) >= (s.prepared ?? 0)) return null;
      s.expended = (s.expended ?? 0) + 1;
    } else if (source.castingMode !== "spontaneous" || !s.known) return null;
    pool.used = (pool.used ?? 0) + 1;
  }
  return { ...source, slots, spells };
}
function preservesMagicProperties(old: unknown, next: unknown) {
  const propertyIds = z.array(identifier).max(8);
  const a = propertyIds.safeParse(old ?? []),
    b = propertyIds.safeParse(next ?? []);
  return a.success && b.success && a.data.every((id) => b.data.includes(id));
}
export { psionicCraftRecipeSchema } from "./dnd35-psionic-item-recipe";
type BodyCraft = {
  skillId: string;
  toolQuality: "ordinary" | "masterwork" | "improvised";
  take10: boolean;
};
export function constructBodyCheck(
  sheet: Classic,
  itemId: string,
  command: { operationId: string; bodyCraft?: BodyCraft; stage: string },
  roll?: () => number,
) {
  const requirement =
    itemId === "srd35-crafted-clay-golem"
      ? { dc: 15, skills: ["craft-sculpting", "craft-pottery"] }
      : itemId === "srd35-crafted-psion-killer"
        ? { dc: 20, skills: ["craft-sculpting", "craft-stonemasonry"] }
        : undefined;
  if (!requirement || command.stage !== "start")
    return command.bodyCraft ? null : { success: true };
  const m = command.bodyCraft;
  if (!m || !roll || !requirement.skills.includes(m.skillId)) return null;
  const check = resolveClassicSkillAction(
    sheet,
    {
      operationId: command.operationId,
      expectedBranch: 0,
      characterId: "construct-builder",
      expectedRevision: 1,
      skillId: m.skillId,
      task: "produce-item",
      mode: m.take10 ? "take-10" : "roll",
      safe: m.take10,
      context: { toolQuality: m.toolQuality },
    },
    null,
    roll,
    requirement.dc,
  );
  return check && check.success ? check : null;
}

function canMendEquipment(
  sheet: Classic,
  itemId: string,
  command: { upgradeEntryId?: string; mend?: true; addEnchantment?: boolean; stage: string },
  owned?: { id: string; definition: unknown },
) {
  const old = d20EntitySchema.safeParse(owned?.definition);
  const damaged = sheet.details?.weaponDamage?.find((x) => x.key === command.upgradeEntryId);
  return (
    !!command.mend &&
    !command.addEnchantment &&
    !!command.upgradeEntryId &&
    owned?.id === command.upgradeEntryId &&
    old.success &&
    old.data.id === itemId &&
    old.data.kind === "magic-item" &&
    !!damaged &&
    damaged.damage > 0 &&
    damaged.damage < 1000000 &&
    !sheet.details?.equipment?.equipped?.some((x) => x.inventoryEntryId === owned.id)
  );
}
export function advancePsionicCraft(
  raw: unknown,
  entity: unknown,
  command: {
    operationId: string;
    itemId: string;
    itemRevision: number;
    sourceId: string;
    stage: z.infer<typeof craftingStages>;
    workDay: number;
    projectId?: string;
    upgradeEntryId?: string;
    addEnchantment?: boolean;
    bodyCraft?: BodyCraft;
    mend?: true;
  },
  wallet: CraftingWallet,
  ownedUpgrade?: { id: string; definition: unknown },
  bodyRoll?: () => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(entity);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    e.data.kind !== "magic-item"
  )
    return null;
  const s = a.data,
    d = s.details,
    p = d?.psionics,
    item = e.data,
    rp = psionicCraftRecipeSchema.safeParse(item.extension?.dnd35PsionicCraftRecipe);
  if (
    !d ||
    !p ||
    !rp.success ||
    item.id !== command.itemId ||
    item.revision !== command.itemRevision ||
    item.metadata.visibility !== "catalog" ||
    item.ruleset.system !== s.system ||
    item.ruleset.rulesetVersion !== 1 ||
    item.ruleset.sheetVersion !== 1 ||
    item.data.artifactRank ||
    item.data.unique ||
    command.addEnchantment
  )
    return null;
  const r = rp.data,
    cat =
      r.category === "arms-and-armor"
        ? "psionic-arms-and-armor"
        : r.category === "construct"
          ? "psionic-construct"
          : r.category;
  if (
    item.data.category !== cat ||
    !item.data.price ||
    !Object.prototype.hasOwnProperty.call(weights, item.data.price.denomination) ||
    item.data.price.amount * weights[item.data.price.denomination as keyof typeof weights] !==
      r.marketCopper ||
    command.sourceId !== "psionic"
  )
    return null;
  const psionicEquipment = r.category === "arms-and-armor";
  if (
    (psionicEquipment || (r.category === "universal" && !!command.mend)) !==
    !!command.upgradeEntryId
  )
    return null;
  if (command.mend && !psionicEquipment && r.category !== "universal") return null;
  if (command.mend && command.stage !== "cancel") {
    if (!canMendEquipment(s, item.id, command, ownedUpgrade)) return null;
  } else if (psionicEquipment && command.stage !== "cancel") {
    const old = d20EntitySchema.safeParse(ownedUpgrade?.definition);
    if (
      !r.baseItemId ||
      !old.success ||
      ownedUpgrade?.id !== command.upgradeEntryId ||
      old.data.id !== r.baseItemId ||
      old.data.metadata.visibility !== "catalog" ||
      !old.data.id.startsWith("srd35-masterwork-") ||
      (old.data.kind !== "weapon" && old.data.kind !== "armor") ||
      !old.data.data.price ||
      r.basePriceCopper === undefined ||
      r.marketCopper !==
        r.basePriceCopper +
          old.data.data.price.amount *
            weights[old.data.data.price.denomination as keyof typeof weights]
    )
      return null;
  }
  if (r.category === "construct" && !r.constructHp) return null;
  const projects = d.magicCraftProjects ?? [],
    project = projects.find((x) => x.id === command.projectId);
  if (project && !!project.mend !== !!command.mend) return null;
  if (command.stage === "cancel") {
    if (
      !project ||
      project.sourceId !== "psionic" ||
      project.itemId !== item.id ||
      project.itemRevision !== item.revision
    )
      return null;
    return {
      sheet: characterSheetSchema.parse({
        ...s,
        details: { ...d, magicCraftProjects: projects.filter((x) => x !== project) },
      }),
      wallet,
      goldRemaining: wallet.gp,
      goldSpent: 0,
      copperSpent: 0,
      experienceSpent: 0,
      craftReserveSpent: 0,
      days: 0,
      quantity: 0,
      projectId: project.id,
      verifiedCraftExperience: undefined,
      maximumCharges: undefined,
    };
  }
  const quote = psionicCraftQuote(s, r.category, r.basePriceCopper ?? r.marketCopper),
    ml = p.manifesterLevel ?? 0;
  if (
    !quote ||
    !Number.isSafeInteger(command.workDay) ||
    command.workDay < 1 ||
    command.workDay <= (d.magicCraftLastDay ?? 0) ||
    ml < r.minimumManifester ||
    r.skillPrerequisites.some(
      (x) =>
        !s.skillRankHalves.some(
          (y) => y.skillId.replace(/^srd35-skill-/, "") === x.skillId && y.halves >= 2 * x.ranks,
        ),
    ) ||
    d.conditions?.length ||
    d.combat?.concentration ||
    d.mundaneCraftProjects?.length ||
    new Set(r.powers.map((x) => x.id)).size !== r.powers.length ||
    r.powers.some(
      (x) =>
        x.points > ml ||
        x.points < 2 * x.level - 1 ||
        !p.powers?.some((y) => y.powerId === x.id && y.level === x.level),
    )
  )
    return null;
  const capacity = r.capacity ?? 1;
  if (
    r.category === "cognizance-crystal" &&
    (capacity < 1 ||
      capacity > 17 ||
      capacity % 2 === 0 ||
      r.powers.length ||
      r.minimumManifester < capacity ||
      r.marketCopper !== 100000 * ((capacity + 1) / 2) ** 2)
  )
    return null;
  if (
    r.category === "dorje" &&
    (capacity !== 50 ||
      r.powers.length !== 1 ||
      item.data.maximumCharges !== 50 ||
      r.marketCopper !== 75000 * r.minimumManifester * r.powers[0].level ||
      r.powers[0].id === "srd35-power-bestow-power")
  )
    return null;
  if (
    r.category === "psicrown" &&
    (capacity !== 50 * r.minimumManifester || !r.powers.length || r.minimumManifester < 8)
  )
    return null;
  if (command.stage === "start" && (command.projectId || projects.length)) return null;
  if (
    command.stage === "work" &&
    (!project ||
      project.sourceId !== command.sourceId ||
      project.itemId !== item.id ||
      project.itemRevision !== item.revision ||
      project.lastDay >= command.workDay ||
      project.upgradeEntryId !== command.upgradeEntryId)
  )
    return null;
  const daily = r.powers.reduce((n, x) => n + x.points, 0),
    extraXp =
      r.extraExperience +
      r.powers.reduce(
        (n, x) => n + x.xp * (["dorje", "psicrown"].includes(r.category) ? 50 : 1),
        0,
      );
  if (daily > (p.currentPowerPoints ?? 0)) return null;
  const xp =
      command.stage === "start"
        ? Math.ceil((quote.experience + extraXp) / (command.mend ? 2 : 1))
        : 0,
    copper =
      command.stage === "start"
        ? Math.ceil((quote.materialCopper + r.extraMaterialCopper) / (command.mend ? 2 : 1))
        : 0;
  const nextWallet = spendCraftCopper(wallet, copper);
  if (!nextWallet || !classicCanSpendExperience(s, xp)) return null;
  const bodyCheck = constructBodyCheck(s, item.id, command, bodyRoll);
  if (!bodyCheck) return null;
  const current = {
    id: project?.id ?? command.operationId,
    itemId: item.id,
    itemRevision: item.revision,
    sourceId: "psionic",
    totalDays: project?.totalDays ?? Math.max(1, Math.ceil(quote.days / (command.mend ? 2 : 1))),
    ...(command.mend ? { mend: true as const } : {}),
    workedDays: (project?.workedDays ?? 0) + 1,
    lastDay: command.workDay,
    craftExperience: project?.craftExperience ?? xp,
    charges: r.category === "dorje" ? 50 : 1,
    ...(psionicEquipment || command.mend
      ? {
          upgradeEntryId: command.upgradeEntryId,
          upgradeItemId: command.mend ? item.id : r.baseItemId,
        }
      : {}),
  };
  const done = current.workedDays >= current.totalDays;
  const next = characterSheetSchema.safeParse({
    ...s,
    experience: s.experience - xp,
    details: {
      ...d,
      psionics: {
        ...spendPowerPoints({ ...p, temporaryPowerPoints: 0 }, daily),
        temporaryPowerPoints: p.temporaryPowerPoints,
      },
      ...(done && command.mend
        ? { weaponDamage: d.weaponDamage?.filter((x) => x.key !== command.upgradeEntryId) }
        : {}),
      magicCraftLastDay: command.workDay,
      magicCraftProjects: [...projects.filter((x) => x !== project), ...(done ? [] : [current])],
    },
  });
  if (!next.success) return null;
  return {
    sheet: next.data,
    wallet: nextWallet,
    goldRemaining: nextWallet.gp,
    goldSpent: wallet.gp - nextWallet.gp,
    copperSpent: copper,
    experienceSpent: xp,
    craftReserveSpent: 0,
    days: current.totalDays,
    quantity: done && !command.mend ? 1 : 0,
    ...(command.mend ? { mended: done } : {}),
    projectId: current.id,
    verifiedCraftExperience: undefined,
    maximumCharges: undefined,
    ...(done && !command.mend
      ? {
          psionicItem: {
            category: r.category,
            capacity,
            remaining: r.category === "cognizance-crystal" ? 0 : capacity,
            ...(r.constructHp ? { constructHp: r.constructHp } : {}),
          },
        }
      : {}),
  };
}

export const craftingStages = z.enum(["start", "work", "cancel"]);
export function reviewedWondrousEffects(id: string) {
  const match =
    /^srd35-wondrous-(cloak-of-resistance|bracers-of-armor|amulet-of-natural-armor)-plus-([1-8])$/.exec(
      id,
    );
  if (id === "ec-epic-resistance-cloak-plus-six")
    return ["fortitude", "reflex", "will"].map((save) => ({
      statistic: "save." + save,
      type: "resistance",
      amount: 6,
    }));
  if (!match) return [];
  const n = Number(match[2]);
  if (match[1] === "cloak-of-resistance" && n <= 5)
    return ["fortitude", "reflex", "will"].map((save) => ({
      statistic: "save." + save,
      type: "resistance",
      amount: n,
    }));
  if (match[1] === "bracers-of-armor")
    return ["normal", "flatFooted"].map((ac) => ({
      statistic: "armorClass." + ac,
      type: "armor",
      amount: n,
    }));
  if (match[1] === "amulet-of-natural-armor" && n <= 5)
    return ["normal", "flatFooted"].map((ac) => ({
      statistic: "armorClass." + ac,
      type: "enhancement-natural",
      amount: n,
    }));
  return [];
}
export function advanceMagicCraft(
  raw: unknown,
  entity: unknown,
  command: {
    operationId: string;
    itemId: string;
    itemRevision: number;
    sourceId: string;
    stage: z.infer<typeof craftingStages>;
    workDay: number;
    projectId?: string;
    upgradeEntryId?: string;
    addEnchantment?: boolean;
    bodyCraft?: BodyCraft;
    mend?: true;
  },
  wallet: CraftingWallet,
  ownedUpgrade?: { id: string; definition: unknown },
  bodyRoll?: () => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(entity);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !e.success) return null;
  const sheet = a.data,
    d = sheet.details,
    item = e.data;
  if (
    !d ||
    (item.kind !== "magic-item" && item.kind !== "consumable") ||
    item.id !== command.itemId ||
    item.revision !== command.itemRevision ||
    item.metadata.visibility !== "catalog" ||
    item.ruleset.system !== sheet.system ||
    item.ruleset.rulesetVersion !== 1 ||
    item.ruleset.sheetVersion !== 1
  )
    return null;
  const p = magicCraftRecipeSchema.safeParse(item.extension?.dnd35CraftRecipe);
  if (
    !p.success ||
    p.data.family !== item.data.category ||
    item.data.artifactRank ||
    item.data.unique
  )
    return null;
  const r = p.data;
  let cost = standardMagicCraftCosts(r);
  const price = item.data.price;
  if (
    !cost ||
    !price ||
    !Object.prototype.hasOwnProperty.call(weights, price.denomination) ||
    price.amount * weights[price.denomination as keyof typeof weights] !==
      r.basePriceCopper + r.mundaneCostCopper + r.extraMaterialCopper + 500 * r.extraExperience
  )
    return null;
  if (r.family === "construct") {
    if (
      !r.constructHp ||
      !r.constructMaterialCopper ||
      !r.constructExperience ||
      command.upgradeEntryId ||
      command.addEnchantment ||
      !activeFifthSixth(sheet, "craft-construct")
    )
      return null;
    cost = {
      copper: r.constructMaterialCopper,
      experience: r.constructExperience,
      days: Math.max(1, Math.ceil(r.basePriceCopper / 100000)),
    };
  }
  if (command.mend && !["weapon", "armor", "shield", "wondrous"].includes(r.family)) return null;
  if (item.extension?.dnd35EpicRecipe === true) {
    if ((command.upgradeEntryId && !command.mend) || command.addEnchantment) return null;
    const family = r.family === "shield" ? "armor" : r.family;
    if (!(
      family === "armor" ||
      family === "weapon" ||
      family === "rod" ||
      family === "staff" ||
      family === "wondrous"
    ))
      return null;
    const quote = epicCraftQuote(sheet, family, r.basePriceCopper);
    if (!quote) return null;
    cost = {
      copper: quote.materialCopper + r.mundaneCostCopper + r.extraMaterialCopper,
      experience: quote.experience + r.extraExperience,
      days: quote.days,
    };
  }
  const { stage, workDay } = command;
  if (
    !Number.isSafeInteger(workDay) ||
    workDay < 1 ||
    (stage !== "cancel" && workDay <= (d.magicCraftLastDay ?? 0))
  )
    return null;
  const projects = d.magicCraftProjects ?? [],
    project = projects.find((x) => x.id === command.projectId);
  if (
    project &&
    (project.upgradeEntryId !== command.upgradeEntryId ||
      Boolean(project.addEnchantment) !== Boolean(command.addEnchantment))
  )
    return null;
  if (command.addEnchantment && !command.upgradeEntryId) return null;
  if (
    stage === "start" &&
    command.upgradeEntryId &&
    projects.some((x) => x.upgradeEntryId === command.upgradeEntryId)
  )
    return null;
  let enchantEffects: { statistic: string; type: string; amount: number }[] = [];
  let enchantBasePrice = 0;
  if (command.mend && stage !== "cancel") {
    if (!canMendEquipment(sheet, item.id, command, ownedUpgrade) || (project && !project.mend))
      return null;
    cost = {
      copper: Math.ceil((cost.copper - r.mundaneCostCopper) / 2),
      experience: Math.ceil(cost.experience / 2),
      days: Math.max(1, Math.ceil(cost.days / 2)),
    };
  } else if (command.addEnchantment && stage !== "cancel") {
    const old = d20EntitySchema.safeParse(ownedUpgrade?.definition);
    if (
      !old.success ||
      old.data.kind !== "magic-item" ||
      !["wondrous", "armor", "shield", "weapon", "ring", "rod", "staff", "wand"].includes(
        old.data.data.category ?? "",
      ) ||
      old.data.data.artifactRank ||
      old.data.data.unique ||
      !ownedUpgrade ||
      ownedUpgrade.id !== command.upgradeEntryId ||
      r.family !== "wondrous" ||
      old.data.ruleset.system !== sheet.system ||
      old.data.ruleset.rulesetVersion !== 1 ||
      old.data.ruleset.sheetVersion !== 1 ||
      old.data.metadata.visibility !== "catalog" ||
      d.equipment?.equipped?.some((x) => x.inventoryEntryId === ownedUpgrade.id) ||
      (project && project.upgradeItemId !== old.data.id)
    )
      return null;
    // Reviewed continuous abilities; all instances use exact catalog identity.
    enchantEffects = reviewedWondrousEffects(item.id);
    if (!enchantEffects.length) return null;
    // Existing item is not repurchased. Additional slotted magical powers are priced at 150%.
    // No cap on count; a receipt and the storage limit are operational, not a game rule.
    enchantBasePrice = Math.ceil(r.basePriceCopper * 1.5);
    cost = standardMagicCraftCosts({
      ...r,
      basePriceCopper: enchantBasePrice,
      mundaneCostCopper: 0,
    });
    if (!cost) return null;
  } else if (command.upgradeEntryId && stage !== "cancel") {
    const old = d20EntitySchema.safeParse(ownedUpgrade?.definition);
    if (
      !old.success ||
      !ownedUpgrade ||
      ownedUpgrade.id !== command.upgradeEntryId ||
      !item.data.baseItem ||
      !["weapon", "armor", "shield"].includes(r.family) ||
      old.data.metadata.visibility !== "catalog" ||
      old.data.ruleset.system !== sheet.system ||
      old.data.ruleset.rulesetVersion !== 1 ||
      old.data.ruleset.sheetVersion !== 1 ||
      d.equipment?.equipped?.some((x) => x.inventoryEntryId === ownedUpgrade.id) ||
      d.equipment?.itemUses?.some((x) => x.inventoryEntryId === ownedUpgrade.id) ||
      (project && project.upgradeItemId !== old.data.id)
    )
      return null;
    const previous = old.data;
    let oldMagic = 0;
    if (previous.kind === "magic-item") {
      const prior = magicCraftRecipeSchema.safeParse(previous.extension?.dnd35CraftRecipe);
      if (
        !prior.success ||
        prior.data.family !== r.family ||
        !previous.data.baseItem ||
        JSON.stringify(previous.data.baseItem) !== JSON.stringify(item.data.baseItem) ||
        prior.data.basePriceCopper >= r.basePriceCopper ||
        typeof previous.extension?.enhancement !== "number" ||
        typeof item.extension?.enhancement !== "number" ||
        previous.extension.enhancement > item.extension.enhancement ||
        !preservesMagicProperties(previous.extension?.properties, item.extension?.properties) ||
        prior.data.extraExperience ||
        prior.data.extraMaterialCopper ||
        r.extraExperience ||
        r.extraMaterialCopper
      )
        return null;
      oldMagic = prior.data.basePriceCopper;
    } else {
      if (
        (previous.kind !== "weapon" && previous.kind !== "armor") ||
        !previous.extension?.dnd35Masterwork ||
        previous.id !== "srd35-masterwork-" + item.data.baseItem.id.slice(6)
      )
        return null;
    }
    cost = standardMagicCraftCosts({
      ...r,
      basePriceCopper: r.basePriceCopper - oldMagic,
      mundaneCostCopper: 0,
    });
    if (!cost) return null;
  } else if (ownedUpgrade && stage !== "cancel") return null;
  if (project && !!project.mend !== !!command.mend) return null;
  if (stage === "cancel") {
    if (
      !project ||
      project.itemId !== item.id ||
      project.itemRevision !== item.revision ||
      project.sourceId !== command.sourceId
    )
      return null;
    const next = characterSheetSchema.safeParse({
      ...sheet,
      details: { ...d, magicCraftProjects: projects.filter((x) => x !== project) },
    });
    return next.success
      ? {
          sheet: next.data,
          wallet,
          goldRemaining: wallet.gp,
          goldSpent: 0,
          copperSpent: 0,
          experienceSpent: 0,
          days: 0,
          quantity: 0,
          projectId: project.id,
          verifiedCraftExperience: undefined,
          maximumCharges: undefined,
        }
      : null;
  }
  if (barbarianRage(sheet) || d.conditions?.length || d.combat?.concentration) return null;
  const makers = d.spellcasting?.filter((s) => s.sourceId === command.sourceId) ?? [];
  if (makers.length !== 1) return null;
  const source = makers[0],
    [feat, minimum] = creationFeats[r.family];
  const art = source.sourceId === artificerSource ? verifiedArtificer(sheet) : null;
  if (source.sourceId === artificerSource && !art) return null;
  if (art && art.projectHoursDay === workDay && (art.projectHoursUsed ?? 0) > 0) return null;
  const feats = new Set(d.feats?.map((f) => f.featId.replace(/^srd35-feat-/, "")));
  if (
    !feats.has(feat) ||
    r.extraFeats.some((f) => !feats.has(f)) ||
    !source.casterLevel ||
    source.casterLevel < Math.max(minimum, r.minimumCasterLevel) ||
    (r.minimumStrength !== undefined && sheet.abilityScores.str < r.minimumStrength) ||
    (r.tradition && source.tradition !== r.tradition) ||
    ((r.family === "wand" || r.family === "staff") &&
      (r.charges !== 50 || item.data.maximumCharges !== 50))
  )
    return null;
  if (
    stage === "start" &&
    (command.projectId ||
      d.mundaneCraftProjects?.length ||
      projects.length >= (art && art.level >= 18 ? 2 : 1))
  )
    return null;
  if (
    stage === "work" &&
    (!project ||
      project.itemId !== item.id ||
      project.itemRevision !== item.revision ||
      project.sourceId !== source.sourceId)
  )
    return null;
  if (
    (sheet.details?.spellRulesMode === "core-class" || source.lastPreparationDay !== undefined) &&
    r.prerequisites.length &&
    source.lastPreparationDay !== workDay
  )
    return null;
  const spentSource = spendDaily(sheet, source, r);
  if (!spentSource) return null;
  const xp = stage === "start" ? cost.experience : 0,
    reserve = Math.min(art?.craftExperience ?? 0, xp),
    actual = xp - reserve;
  const eligibleVoucher = Boolean(
    art?.specialty === "alchemist" &&
    art.discipline === "arcane" &&
    r.family === "potion" &&
    art.workshopDay === workDay &&
    art.voucherDay !== workDay &&
    r.prerequisites[0]?.ranks.some(
      (x) => x.sourceId === artificerSource && (x.level === 1 || (x.level <= 3 && art.level >= 8)),
    ),
  );
  const thrift =
    art && feats.has("ec-thrifty-enchantment")
      ? Math.max(
          0,
          Math.floor(
            (cost.copper -
              (command.upgradeEntryId ? 0 : r.mundaneCostCopper) -
              r.extraMaterialCopper) *
              0.05,
          ),
        )
      : 0;
  const discounted =
    art?.specialty === "alchemist" && art.level >= 14 && r.family === "potion"
      ? Math.floor((cost.copper - thrift) * 0.9)
      : cost.copper - thrift;
  const copper = stage === "start" ? Math.max(0, discounted - (eligibleVoucher ? 500 : 0)) : 0,
    nextWallet = spendCraftCopper(wallet, copper);
  if (!nextWallet || !classicCanSpendExperience(sheet, actual)) return null;
  const totalDays =
    project?.totalDays ??
    (art?.masterworkFamily === r.family ? Math.max(1, Math.ceil(cost.days * 0.8)) : cost.days);
  const bodyCheck = constructBodyCheck(sheet, item.id, command, bodyRoll);
  if (!bodyCheck) return null;
  const current = {
    id: project?.id ?? command.operationId,
    itemId: item.id,
    itemRevision: item.revision,
    sourceId: source.sourceId,
    totalDays,
    workedDays: (project?.workedDays ?? 0) + 1,
    lastDay: workDay,
    craftExperience: project?.craftExperience ?? cost.experience,
    charges: r.charges,
    ...(command.addEnchantment ? { addEnchantment: true } : {}),
    ...(command.mend ? { mend: true as const } : {}),
    ...(command.upgradeEntryId
      ? {
          upgradeEntryId: command.upgradeEntryId,
          upgradeItemId: ownedUpgrade && d20EntitySchema.parse(ownedUpgrade.definition).id,
        }
      : {}),
  };
  const finished = current.workedDays >= totalDays;
  const next = characterSheetSchema.safeParse({
    ...sheet,
    experience: sheet.experience - actual,
    details: {
      ...d,
      ...(art
        ? {
            artificer: {
              ...art,
              craftExperience: art.craftExperience - reserve,
              ...(stage === "start" && eligibleVoucher ? { voucherDay: workDay } : {}),
            },
          }
        : {}),
      ...(finished && command.addEnchantment
        ? {
            wondrousEnchantments: [
              ...(d.wondrousEnchantments ?? []),
              {
                id: current.id,
                inventoryEntryId: command.upgradeEntryId,
                baseItemId: current.upgradeItemId,
                recipeId: item.id,
                recipeRevision: item.revision,
                priceCopper: enchantBasePrice,
                craftExperience: current.craftExperience,
                effects: enchantEffects,
              },
            ],
          }
        : {}),
      ...(finished && command.mend
        ? { weaponDamage: d.weaponDamage?.filter((x) => x.key !== command.upgradeEntryId) }
        : {}),
      magicCraftLastDay: workDay,
      magicCraftProjects: [
        ...projects.filter((x) => x !== project),
        ...(finished ? [] : [current]),
      ],
      spellcasting: d.spellcasting?.map((s) => (s === source ? spentSource : s)),
    },
  });
  return next.success
    ? {
        sheet: next.data,
        wallet: nextWallet,
        goldRemaining: nextWallet.gp,
        goldSpent: wallet.gp - nextWallet.gp,
        copperSpent: copper,
        experienceSpent: actual,
        craftReserveSpent: reserve,
        days: totalDays,
        quantity: finished && !command.addEnchantment && !command.mend ? 1 : 0,
        ...(command.mend ? { mended: finished } : {}),
        ...(command.addEnchantment
          ? { enchantmentApplied: finished, enchantedInventoryEntryId: command.upgradeEntryId }
          : {}),
        projectId: current.id,
        ...(finished && r.family === "construct"
          ? { craftedConstruct: { currentHp: r.constructHp!, maximumHp: r.constructHp! } }
          : {}),
        verifiedCraftExperience:
          finished && art && !command.mend
            ? current.craftExperience +
              (art.crafted.find((x) => x.inventoryEntryId === command.upgradeEntryId)
                ?.craftExperience ?? 0)
            : undefined,
        maximumCharges: finished && art && !command.mend ? r.charges : undefined,
      }
    : null;
}

// The contextual DC for ordinary gear is confirmed by the DM. Weapons and
// armor use their edition-defined Craft specialization and fixed DC.
export function mundaneCraftDifficulty(raw: unknown, skillId: string, confirmed?: number) {
  const e = d20EntitySchema.safeParse(raw);
  if (!e.success) return null;
  const item = e.data;
  if (item.kind === "armor") {
    if (skillId !== "craft-armorsmithing" || item.data.armorBonus === undefined) return null;
    return 10 + item.data.armorBonus;
  }
  if (item.kind === "weapon") {
    if (/composite.*bow/i.test(item.name))
      return skillId === "craft-bowmaking" && confirmed !== undefined && confirmed >= 15
        ? confirmed
        : null;
    if (/longbow|shortbow/i.test(item.name)) return skillId === "craft-bowmaking" ? 12 : null;
    if (skillId !== "craft-weaponsmithing") return null;
    if (/crossbow/i.test(item.name)) return 15;
    const levels: Record<string, number> = {
      "simple-weapons": 12,
      "martial-weapons": 15,
      "exotic-weapons": 18,
    };
    const dc = levels[item.data.category ?? ""];
    return dc ?? null;
  }
  if (
    item.kind !== "equipment" ||
    !skillId.startsWith("craft-") ||
    item.metadata.tags.some((t) => ["trade-good", "service", "mount"].includes(t))
  )
    return null;
  const alchemy: Record<string, number> = {
    acid: 15,
    "alchemist-s-fire": 20,
    smokestick: 20,
    tindertwig: 20,
    antitoxin: 25,
    sunrod: 25,
    "tanglefoot-bag": 25,
    thunderstone: 25,
  };
  const key = item.id.replace(/^srd35-equipment-/, "");
  if (Object.prototype.hasOwnProperty.call(alchemy, key))
    return skillId === "craft-alchemy" ? alchemy[key] : null;
  return confirmed ?? null;
}

// Mundane skill projects pay materials at procurement, work only once per
// in-game period, and pay replacement materials after a severe failure.
export function advanceMundaneCraft(
  raw: unknown,
  entity: unknown,
  command: {
    operationId: string;
    itemId: string;
    itemRevision: number;
    sourceId: string;
    stage: z.infer<typeof craftingStages>;
    workDay: number;
    projectId?: string;
    mundane: {
      skillId: string;
      period: "day" | "week";
      toolQuality: "ordinary" | "masterwork" | "improvised";
      take10: boolean;
      difficulty?: number;
      augmentedAlchemy?: true;
    };
  },
  wallet: CraftingWallet,
  roll: () => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(entity);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !e.success) return null;
  const sheet = a.data,
    d = sheet.details,
    item = e.data,
    m = command.mundane;
  if (
    !d ||
    !["equipment", "weapon", "armor"].includes(item.kind) ||
    item.id !== command.itemId ||
    item.revision !== command.itemRevision ||
    item.metadata.visibility !== "catalog" ||
    item.ruleset.system !== sheet.system ||
    item.ruleset.rulesetVersion !== 1 ||
    item.ruleset.sheetVersion !== 1
  )
    return null;
  if (item.kind !== "equipment" && item.kind !== "weapon" && item.kind !== "armor") return null;
  const price = item.data.price,
    baseDc = mundaneCraftDifficulty(item, m.skillId, m.difficulty);
  if (!price || !baseDc || !Object.prototype.hasOwnProperty.call(weights, price.denomination))
    return null;
  const originalPrice = price.amount * weights[price.denomination as keyof typeof weights];
  const alchemyProfile =
    m.augmentedAlchemy && m.skillId === "craft-alchemy"
      ? reviewedAlchemyProfile(item.id)
      : undefined;
  const augmented = alchemyProfile
    ? augmentedAlchemy(sheet, { priceCopper: originalPrice, difficulty: baseDc, ...alchemyProfile })
    : null;
  if (m.augmentedAlchemy && !augmented) return null;
  const priceCopper = augmented?.priceCopper ?? originalPrice,
    dc = augmented?.difficulty ?? baseDc,
    costs = mundaneCraftCosts(priceCopper);
  const quality = z
    .strictObject({ basePriceCopper: integer.min(1), componentPriceCopper: integer.min(1) })
    .safeParse(item.extension?.dnd35Masterwork);
  if (
    item.extension?.dnd35Masterwork &&
    (!quality.success ||
      quality.data.basePriceCopper + quality.data.componentPriceCopper !== priceCopper)
  )
    return null;
  const ordinaryPrice = quality.success ? quality.data.basePriceCopper : priceCopper;
  const qualityPrice = quality.success ? quality.data.componentPriceCopper : 0;
  if (!costs || !Number.isSafeInteger(command.workDay) || command.workDay < 1) return null;
  const projects = d.mundaneCraftProjects ?? [],
    project = projects.find((p) => p.id === command.projectId);
  if (
    command.stage !== "start" &&
    (!project ||
      project.itemId !== item.id ||
      project.itemRevision !== item.revision ||
      project.skillId !== m.skillId ||
      project.difficulty !== dc ||
      project.priceCopper !== priceCopper ||
      !!project.augmentedAlchemy !== !!m.augmentedAlchemy)
  )
    return null;
  const makeResult = (
    remaining: typeof projects,
    nextWallet: CraftingWallet,
    quantity: number,
    spent: number,
    projectId: string,
    workDay?: number,
    progressCopper?: number,
    materialsRuined?: boolean,
  ) => {
    const next = characterSheetSchema.safeParse({
      ...sheet,
      details: {
        ...d,
        mundaneCraftProjects: remaining,
        ...(workDay === undefined ? {} : { magicCraftLastDay: workDay }),
      },
    });
    return next.success
      ? {
          sheet: next.data,
          wallet: nextWallet,
          goldRemaining: nextWallet.gp,
          goldSpent: wallet.gp - nextWallet.gp,
          copperSpent: spent,
          experienceSpent: 0,
          days: 0,
          quantity,
          projectId,
          progressCopper,
          materialsRuined,
          verifiedCraftExperience: undefined,
          maximumCharges: undefined,
          ...(quantity && augmented ? { augmentedAlchemy: augmented } : {}),
        }
      : null;
  };
  if (command.stage === "cancel")
    return makeResult(
      projects.filter((p) => p !== project),
      wallet,
      0,
      0,
      project!.id,
    );
  if (d.conditions?.length || d.combat?.concentration || d.skillRulesMode !== "core-class")
    return null;
  if (m.skillId === "craft-alchemy" && !d.spellcasting?.some((s) => s.casterLevel)) return null;
  if (
    command.stage === "start" &&
    (command.projectId || projects.length || d.magicCraftProjects?.length)
  )
    return null;
  const days = m.period === "week" ? 7 : 1,
    day = command.workDay;
  if (day < (d.magicCraftLastDay ?? 0) + days || day < (project?.lastDay ?? 0) + days) return null;
  const check = resolveClassicSkillAction(
    sheet,
    {
      operationId: command.operationId,
      expectedBranch: 0,
      characterId: "craft-actor",
      expectedRevision: 1,
      skillId: m.skillId,
      task: "produce-item",
      mode: m.take10 ? "take-10" : "roll",
      safe: m.take10,
      context: { toolQuality: m.toolQuality },
    },
    null,
    roll,
    (project?.progressCopper ?? 0) >= ordinaryPrice && qualityPrice > 0 ? 20 : dc,
  );
  if (!check) return null;
  const payment = command.stage === "start" ? costs.materialsCopper : project!.materialsOwed;
  const nextWallet = spendCraftCopper(wallet, payment);
  if (!nextWallet) return null;
  const workingQuality = (project?.progressCopper ?? 0) >= ordinaryPrice && qualityPrice > 0;
  const workValue = check.success
    ? check.total * check.difficulty * (m.period === "week" ? 10 : 1)
    : 0;
  const progressCopper = Math.min(
    ordinaryPrice,
    (project?.progressCopper ?? 0) + (workingQuality ? 0 : workValue),
  );
  const qualityProgressCopper = Math.min(
    qualityPrice,
    (project?.qualityProgressCopper ?? 0) + (workingQuality ? workValue : 0),
  );
  const ruined = !check.success && check.difficulty - check.total >= 5;
  const finished = progressCopper >= ordinaryPrice && qualityProgressCopper >= qualityPrice;
  const next = {
    id: project?.id ?? command.operationId,
    itemId: item.id,
    itemRevision: item.revision,
    skillId: m.skillId,
    priceCopper,
    difficulty: dc,
    progressCopper,
    ...(qualityPrice ? { qualityProgressCopper } : {}),
    ...(m.augmentedAlchemy ? { augmentedAlchemy: true as const } : {}),
    materialsOwed: ruined ? Math.ceil((workingQuality ? qualityPrice : ordinaryPrice) / 6) : 0,
    lastDay: day,
  };
  return makeResult(
    [...projects.filter((p) => p !== project), ...(finished ? [] : [next])],
    nextWallet,
    finished ? 1 : 0,
    payment,
    next.id,
    day,
    progressCopper + qualityProgressCopper,
    ruined,
  );
}

export const enchantmentQuoteSchema = z.strictObject({
  family: z.enum(["weapon", "armor", "shield"]),
  currentEnhancement: z.number().int().min(0).max(5),
  currentEquivalent: z.number().int().min(0).max(9),
  desiredEnhancement: z.number().int().min(1).max(5),
  desiredEquivalent: z.number().int().min(0).max(9),
  currentFlatCopper: integer.default(0),
  desiredFlatCopper: integer.default(0),
});
export function quoteClassicEnchantment(raw: unknown) {
  const p = enchantmentQuoteSchema.safeParse(raw);
  if (!p.success) return null;
  const q = p.data;
  if (
    q.desiredEnhancement < q.currentEnhancement ||
    q.desiredEquivalent < q.currentEquivalent ||
    q.desiredFlatCopper < q.currentFlatCopper ||
    (!q.currentEnhancement && (q.currentEquivalent || q.currentFlatCopper))
  )
    return null;
  const old = q.currentEnhancement
    ? equipmentEnchantPrice(
        q.family,
        q.currentEnhancement,
        q.currentEquivalent,
        q.currentFlatCopper,
      )
    : 0;
  const next = equipmentEnchantPrice(
    q.family,
    q.desiredEnhancement,
    q.desiredEquivalent,
    q.desiredFlatCopper,
  );
  if (old === null || next === null || next <= old) return null;
  const baseCopper = next - old;
  return {
    baseCopper,
    copper: Math.ceil(baseCopper / 2),
    experience: Math.max(1, Math.floor(baseCopper / 2500)),
    days: Math.max(1, Math.ceil(baseCopper / 100000)),
    minimumCasterLevel: Math.max(5, 3 * q.desiredEnhancement),
    resultingPriceCopper: next,
  };
}

export function activateCraftedPsionicItem(
  raw: unknown,
  entity: unknown,
  cmd: {
    inventoryEntryId: string;
    rechargePoints?: number;
    attuneMinute?: number;
    gameMinute?: number;
    powerId?: string;
  },
  quantity: number,
  roll: (n: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(entity);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    e.data.kind !== "magic-item" ||
    quantity !== 1
  )
    return null;
  const s = a.data,
    d = s.details,
    p = d?.psionics,
    r = psionicCraftRecipeSchema.safeParse(e.data.extension?.dnd35PsionicCraftRecipe);
  const i = d?.psionicItems?.find(
    (x) => x.inventoryEntryId === cmd.inventoryEntryId && x.itemId === e.data.id,
  );
  if (!d || !p || !i || !r.success || i.category !== r.data.category) return null;
  let next = { ...i },
    psi = p,
    healing = 0;
  if (i.category === "cognizance-crystal") {
    if (cmd.powerId) return null;
    if (cmd.rechargePoints !== undefined) {
      if (
        !Number.isSafeInteger(cmd.rechargePoints) ||
        cmd.rechargePoints < 1 ||
        cmd.attuneMinute !== undefined ||
        i.attunedMinute === undefined ||
        cmd.gameMinute === undefined ||
        cmd.gameMinute < i.attunedMinute ||
        cmd.rechargePoints + i.remaining > i.capacity ||
        cmd.rechargePoints > (p.currentPowerPoints ?? 0)
      )
        return null;
      psi = { ...p, currentPowerPoints: (p.currentPowerPoints ?? 0) - cmd.rechargePoints };
      next = { ...i, remaining: i.remaining + cmd.rechargePoints };
    } else if (cmd.attuneMinute !== undefined) {
      if (
        !Number.isSafeInteger(cmd.attuneMinute) ||
        cmd.attuneMinute < 0 ||
        i.attunedMinute !== undefined
      )
        return null;
      next = { ...i, attunedMinute: cmd.attuneMinute + 10 };
    } else return null;
  } else if (i.category === "dorje" || i.category === "psicrown") {
    if (cmd.rechargePoints !== undefined || cmd.attuneMinute !== undefined || !cmd.powerId)
      return null;
    const power = r.data.powers.find((x) => x.id === cmd.powerId);
    if (!power || !p.powers?.some((x) => x.powerId === power.id)) return null;
    // Only reviewed personal Vigor/body adjustment powers use this non-combat route.
    // Targeted powers use the existing encounter manifestation path.
    const hp = d.combat?.hitPoints;
    const spend = i.category === "dorje" ? 1 : power.points;
    if (
      i.remaining < spend ||
      !hp ||
      hp.current === undefined ||
      hp.maximum === undefined ||
      hp.current <= 0
    )
      return null;
    if (power.id === "srd35-power-body-adjustment") {
      for (let n = 0; n < 1 + Math.floor((power.points - 5) / 2); n++) {
        const die = roll(12);
        if (!Number.isInteger(die) || die < 1 || die > 12) return null;
        healing += die;
      }
      healing = Math.min(hp.maximum - hp.current, healing);
    } else return null;
    next = { ...i, remaining: i.remaining - spend };
  } else return null;
  return {
    sheet: characterSheetSchema.parse({
      ...s,
      details: {
        ...d,
        psionics: psi,
        psionicItems: d.psionicItems?.map((x) => (x === i ? next : x)),
        ...(healing && d.combat?.hitPoints
          ? {
              combat: {
                ...d.combat,
                hitPoints: {
                  ...d.combat.hitPoints,
                  current: (d.combat.hitPoints.current ?? 0) + healing,
                },
              },
            }
          : {}),
      },
    }),
    consumed: false,
    healing,
    remaining: next.remaining,
    attunedMinute: next.attunedMinute,
  };
}

export function repairCraftedConstruct(
  raw: unknown,
  entity: unknown,
  command: { inventoryEntryId: string; repairHp: number; workDay: number },
  wallet: CraftingWallet,
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(entity);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    e.data.kind !== "magic-item"
  )
    return null;
  const s = a.data,
    d = s.details,
    i = d?.craftedConstructs?.find(
      (x) => x.inventoryEntryId === command.inventoryEntryId && x.itemId === e.data.id,
    );
  if (
    !d ||
    !i ||
    i.currentHp <= 0 ||
    command.repairHp > i.maximumHp - i.currentHp ||
    command.workDay < 1 ||
    command.workDay <= (d.magicCraftLastDay ?? 0) ||
    d.magicCraftProjects?.length ||
    d.mundaneCraftProjects?.length ||
    d.conditions?.length
  )
    return null;
  const psionic = e.data.data.category === "psionic-construct";
  if (!psionic && e.data.data.category !== "construct") return null;
  const quote =
    psionic &&
    activeFifthSixth(s, "craft-psionic-construct") &&
    command.repairHp > 0 &&
    command.repairHp <= 20
      ? { repairHp: command.repairHp, copper: command.repairHp * 5000, days: 1 }
      : !psionic
        ? constructRepairQuote(s, command.repairHp)
        : null;
  if (!quote) return null;
  const nextWallet = spendCraftCopper(wallet, quote.copper);
  if (!nextWallet) return null;
  return {
    sheet: characterSheetSchema.parse({
      ...s,
      details: {
        ...d,
        magicCraftLastDay: command.workDay,
        craftedConstructs: d.craftedConstructs?.map((x) =>
          x === i ? { ...x, currentHp: x.currentHp + quote.repairHp } : x,
        ),
      },
    }),
    wallet: nextWallet,
    consumed: false,
    healing: 0,
    repaired: quote.repairHp,
    copperSpent: quote.copper,
  };
}

export function applyCraftedConstructInjury(
  raw: unknown,
  definition: unknown,
  entryId: string,
  injury: {
    amount: number;
    type: string;
    adamantine?: true;
    resistanceApplies?: true;
    source: string;
    confirmed: true;
  },
  roll: (n: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(definition);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    e.data.kind !== "magic-item"
  )
    return null;
  const s = a.data,
    d = s.details,
    c = d?.craftedConstructs?.find((x) => x.inventoryEntryId === entryId && x.itemId === e.data.id);
  const clay = e.data.id === "srd35-crafted-clay-golem",
    killer = e.data.id === "srd35-crafted-psion-killer";
  if (
    !d ||
    !c ||
    (!clay && !killer) ||
    c.currentHp <= 0 ||
    !injury.confirmed ||
    !Number.isSafeInteger(injury.amount) ||
    injury.amount < 1 ||
    e.data.metadata.visibility !== "catalog"
  )
    return null;
  let damage = injury.amount,
    healed = 0,
    temporaryHp = c.temporaryHp ?? 0,
    slowedRounds = c.slowedRounds,
    immobilizedRounds = c.immobilizedRounds;
  if (clay && injury.source === "magic" && injury.type === "acid") {
    healed = Math.floor(damage / 3);
    damage = 0;
    temporaryHp += Math.max(0, c.currentHp + healed - c.maximumHp);
  } else if (clay && ["move-earth", "disintegrate", "earthquake"].includes(injury.source)) {
    damage = 0;
    const n = injury.source === "move-earth" ? 3 : injury.source === "disintegrate" ? 1 : 5,
      sides = injury.source === "earthquake" ? 10 : 12;
    for (let i = 0; i < n; i++) {
      const die = roll(sides);
      if (!Number.isInteger(die) || die < 1 || die > sides) return null;
      damage += die;
    }
    if (injury.source === "disintegrate") slowedRounds = roll(6);
    if (injury.source === "earthquake") immobilizedRounds = 1;
  } else if ((clay || killer) && injury.resistanceApplies && injury.source !== "ordinary")
    damage = 0;
  else if (
    ["bludgeoning", "slashing", "piercing"].includes(injury.type) &&
    !(injury.adamantine && (!clay || injury.type === "bludgeoning"))
  )
    damage = Math.max(0, damage - 10);
  const absorbed = Math.min(temporaryHp, damage),
    currentHp = Math.max(0, Math.min(c.maximumHp, c.currentHp + healed) - (damage - absorbed));
  temporaryHp -= absorbed;
  return {
    sheet: characterSheetSchema.parse({
      ...s,
      details: {
        ...d,
        craftedConstructs: d.craftedConstructs?.map((x) =>
          x === c ? { ...x, currentHp, temporaryHp, slowedRounds, immobilizedRounds } : x,
        ),
      },
    }),
    consumed: false,
    damage,
    healed: Math.min(healed, c.maximumHp - c.currentHp),
    currentHp,
    temporaryHp,
    destroyed: currentHp === 0,
  };
}

export function craftedConstructCombatTarget(raw: unknown, definition: unknown, entryId: string) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(definition);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    e.data.kind !== "magic-item" ||
    e.data.metadata.visibility !== "catalog"
  )
    return null;
  const c = a.data.details?.craftedConstructs?.find(
    (x) => x.inventoryEntryId === entryId && x.itemId === e.data.id,
  );
  const clay = e.data.id === "srd35-crafted-clay-golem",
    killer = e.data.id === "srd35-crafted-psion-killer";
  if (!c || (!clay && !killer) || c.currentHp <= 0 || c.maximumHp !== (clay ? 90 : 112))
    return null;
  return characterSheetSchema.parse({
    system: CampaignSystem.Dnd35,
    sheetVersion: 1,
    experience: 0,
    abilityScores: { str: clay ? 25 : 31, dex: clay ? 9 : 10, con: 10, int: 1, wis: 11, cha: 1 },
    skillRankHalves: [],
    details: {
      identity: { creatureTypeId: "construct", size: "large" },
      combat: {
        armorClass: { natural: clay ? 14 : 19 },
        hitPoints: { current: c.currentHp, maximum: c.maximumHp, temporary: c.temporaryHp ?? 0 },
        savingThrows: {
          fortitude: { base: clay ? 3 : 5 },
          reflex: { base: clay ? 2 : 5 },
          will: { base: clay ? 3 : 5 },
        },
        physicalDamageReduction: [
          {
            amount: 10,
            bypass: clay ? ["adamantine", "bludgeoning"] : ["adamantine"],
            match: "all",
          },
        ],
      },
    },
  });
}
export function persistCraftedConstructTarget(raw: unknown, entryId: string, target: unknown) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(target);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !t.success ||
    t.data.system !== CampaignSystem.Dnd35
  )
    return null;
  const c = a.data.details?.craftedConstructs?.find((x) => x.inventoryEntryId === entryId),
    hp = t.data.details?.combat?.hitPoints;
  if (!c || hp?.current === undefined || hp.maximum !== c.maximumHp || hp.current > hp.maximum)
    return null;
  return characterSheetSchema.parse({
    ...a.data,
    details: {
      ...a.data.details,
      craftedConstructs: a.data.details?.craftedConstructs?.map((x) =>
        x === c ? { ...x, currentHp: Math.max(0, hp.current!), temporaryHp: hp.temporary ?? 0 } : x,
      ),
    },
  });
}
