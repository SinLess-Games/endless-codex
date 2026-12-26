import { dnd35Rules } from "./dnd35";
import { monkSpellResistance } from "./dnd35-monk";
import { classicConditionState } from "./dnd35-conditions";
import { clericMagicDeviceLevel } from "./dnd35-cleric";
import { bardMusicActive } from "./dnd35-bard";
import { barbarianRage } from "./dnd35-barbarian";
import { craftingStages } from "./dnd35-crafting";
import {
  artificerSource,
  verifiedArtificer,
} from "@/shared/rules-engine/original/artificer-runtime";
import { classicCanSpendExperience } from "./dnd35-progression";
import { z } from "zod";
import { validateClassicCasting } from "./dnd35-casting";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";

export const magicItemActivationSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  inventoryEntryId: z.string().min(1).max(128),
  itemId: z.string().min(1).max(128),
  itemRevision: z.number().int().positive(),
  rechargePoints: z.number().int().min(1).max(17).optional(),
  immovableRod: z
    .strictObject({
      action: z.enum(["anchor", "release", "push", "load"]),
      heightFeet: z.number().int().min(0).max(10000).optional(),
      loadPounds: z.number().int().min(0).max(1000000).optional(),
      dx: z.number().int().min(-2).max(2).optional(),
      dy: z.number().int().min(-2).max(2).optional(),
      confirmed: z.literal(true),
    })
    .optional(),
  attuneMinute: z.number().int().nonnegative().optional(),
  gameMinute: z.number().int().nonnegative().optional(),
  repairHp: z.number().int().min(1).max(20).optional(),
  repairDay: z.number().int().positive().optional(),
  constructInjury: z
    .strictObject({
      amount: z.number().int().min(1).max(10000),
      type: z.enum([
        "bludgeoning",
        "piercing",
        "slashing",
        "acid",
        "cold",
        "electricity",
        "fire",
        "sonic",
        "untyped",
      ]),
      adamantine: z.literal(true).optional(),
      resistanceApplies: z.literal(true).optional(),
      source: z.enum(["ordinary", "magic", "psionic", "move-earth", "disintegrate", "earthquake"]),
      confirmed: z.literal(true),
    })
    .optional(),
  powerId: z.string().min(1).max(128).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});

const heal = z.strictObject({
  kind: z.literal("heal-living"),
  diceCount: z.number().int().min(1).max(4),
  casterLevel: z.number().int().min(1).max(20),
  spellId: z.string(),
});

// Cure ranks on the seven core class lists (non-domain), light through critical.
const cureClassRanks: Readonly<Record<string, readonly number[]>> = {
  bard: [1, 2, 3, 4],
  cleric: [1, 2, 3, 4],
  druid: [1, 3, 4, 5],
  paladin: [1, 3, 4],
  ranger: [2, 3, 4],
};
// Magic domain access is limited to wizard-compatible spell-trigger definitions.
export { clericMagicDeviceLevel };
// Only explicitly reviewed healing potions and spell-trigger wands. No UMD,
// scroll completion, crafting, or arbitrary catalog text execution.
export function activateClassicMagicItem(
  raw: unknown,
  entity: unknown,
  entryId: string,
  quantity: number,
  roll: (sides: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(entity);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    !["consumable", "magic-item"].includes(e.data.kind) ||
    e.data.ruleset.system !== a.data.system ||
    e.data.ruleset.rulesetVersion !== 1 ||
    e.data.ruleset.sheetVersion !== 1 ||
    e.data.metadata.visibility !== "catalog"
  )
    return null;
  const d = a.data.details,
    item = e.data;
  if (item.kind !== "magic-item" && item.kind !== "consumable") return null;
  const spec = heal.safeParse(item.extension?.dnd35Activation);
  const hp = d?.combat?.hitPoints;
  if (
    !spec.success ||
    !hp ||
    hp.current === undefined ||
    hp.maximum === undefined ||
    hp.current <= 0 ||
    hp.current > hp.maximum ||
    d?.identity?.creatureTypeId !== "humanoid" ||
    d.conditions?.length ||
    d.combat?.concentration ||
    quantity < 1
  )
    return null;
  const potion =
    item.kind === "consumable" &&
    item.data.category === "potion" &&
    item.data.activation === "drink";
  const wand =
    item.kind === "magic-item" &&
    item.data.category === "wand" &&
    item.data.activation === "spell-trigger";
  const uses = d.equipment?.itemUses ?? [];
  const old = uses.filter((x) => x.inventoryEntryId === entryId);
  if (
    !potion &&
    (!wand ||
      quantity !== 1 ||
      item.data.maximumCharges !== 50 ||
      !d.spellcasting?.some(
        (s) => cureClassRanks[s.sourceId]?.[spec.data.diceCount - 1] !== undefined,
      ) ||
      old.length > 1 ||
      (old[0] &&
        (old[0].maximumCharges !== 50 || old[0].charges === undefined || old[0].charges > 50)))
  )
    return null;
  if (wand && (barbarianRage(a.data) || bardMusicActive(a.data))) return null;
  const charges = wand ? (old[0]?.charges ?? 50) : undefined;
  if (charges === 0) return null;
  let amount = spec.data.casterLevel;
  for (let i = 0; i < spec.data.diceCount; i++) {
    const n = roll(8);
    if (!Number.isInteger(n) || n < 1 || n > 8) return null;
    amount += n;
  }
  if (hp.cursedWound) {
    const check = roll(20);
    if (!Number.isInteger(check) || check < 1 || check > 20) return null;
    if (check + spec.data.casterLevel < 26) amount = 0;
  }
  const nextHp = Math.min(hp.maximum, hp.current + amount);
  const next = characterSheetSchema.safeParse({
    ...a.data,
    details: {
      ...d,
      combat: {
        ...d.combat,
        hitPoints: {
          ...hp,
          current: nextHp,
          ...(hp.cursedWound
            ? { cursedWound: Math.max(0, hp.cursedWound - (nextHp - hp.current)) }
            : {}),
          nonlethal: Math.max(0, (hp.nonlethal ?? 0) - amount),
        },
      },
      ...(wand
        ? {
            equipment: {
              ...d.equipment,
              itemUses: [
                ...uses.filter((x) => x.inventoryEntryId !== entryId),
                { inventoryEntryId: entryId, charges: charges! - 1, maximumCharges: 50 },
              ],
            },
          }
        : {}),
    },
  });
  if (!next.success) return null;
  return {
    sheet: next.data,
    consumed: potion,
    ...(wand ? { chargesRemaining: charges! - 1 } : {}),
    healed: nextHp - hp.current,
    remainingHp: nextHp,
  };
}

// Original reviewed epic warding items use the same typed, expiring deflection
// modifiers as a cast spell. Staff use spends a charge, rod use is at will.
export function activateEpicWardingItem(
  raw: unknown,
  entity: unknown,
  command: unknown,
  quantity: number,
  clock: {
    status: string;
    encounterId: string;
    version: number;
    round: number;
    order: { characterId: string }[];
    turn: number;
  },
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(entity),
    q = magicItemActivationSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    e.data.kind !== "magic-item" ||
    !q.success ||
    quantity !== 1
  )
    return null;
  const s = a.data,
    d = s.details,
    c = q.data,
    item = e.data,
    staff = item.id === "ec-epic-warding-staff";
  if (
    !d ||
    (!staff && item.id !== "ec-epic-warding-rod") ||
    item.data.category !== (staff ? "staff" : "rod") ||
    !item.extension?.dnd35EpicRecipe ||
    item.metadata.visibility !== "catalog" ||
    item.id !== c.itemId ||
    item.revision !== c.itemRevision ||
    clock.status !== "active" ||
    c.encounterId !== clock.encounterId ||
    c.encounterVersion !== clock.version ||
    clock.order[clock.turn]?.characterId !== c.characterId ||
    c.repairHp !== undefined ||
    c.rechargePoints !== undefined ||
    c.attuneMinute !== undefined ||
    c.powerId !== undefined ||
    (d.combat?.hitPoints?.current ?? 0) <= 0 ||
    barbarianRage(s) ||
    bardMusicActive(s)
  )
    return null;
  const uses = d.equipment?.itemUses ?? [],
    old = uses.find((x) => x.inventoryEntryId === c.inventoryEntryId);
  if (
    staff &&
    (item.data.maximumCharges !== 50 ||
      !d.spellcasting?.some((x) => x.sourceId === "cleric" || x.sourceId === "artificer") ||
      (old?.charges ?? 50) <= 0)
  )
    return null;
  const remaining = staff ? (old?.charges ?? 50) - 1 : undefined;
  const remainingConditions = (d.conditions ?? []).filter((x) => x.sourceId !== item.id);
  const expiresRound = clock.round + 210;
  const conditions = [
    ...remainingConditions,
    ...(["normal", "touch", "flatFooted"] as const).map((ac) => ({
      conditionId: "magic-modifier",
      sourceId: item.id,
      roundsRemaining: 210,
      spellEncounterId: clock.encounterId,
      spellExpiresRound: expiresRound,
      spellCasterLevel: 21,
      spellModifier: { statistic: "armorClass." + ac, type: "deflection", amount: 5 },
    })),
  ];
  const next = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      conditions,
      ...(staff
        ? {
            equipment: {
              ...d.equipment,
              itemUses: [
                ...uses.filter((x) => x !== old),
                { inventoryEntryId: c.inventoryEntryId, maximumCharges: 50, charges: remaining },
              ],
            },
          }
        : {}),
    },
  });
  return next.success
    ? {
        sheet: next.data,
        consumed: false,
        chargesRemaining: remaining,
        expiresRound,
        deflectionBonus: 5,
      }
    : null;
}

export const magicItemCraftSchema = magicItemActivationSchema
  .omit({
    inventoryEntryId: true,
    rechargePoints: true,
    attuneMinute: true,
    gameMinute: true,
    repairHp: true,
    repairDay: true,
    constructInjury: true,
    powerId: true,
    encounterId: true,
    encounterVersion: true,
  })
  .extend({
    sourceId: z.string().min(1).max(128),
    confirmedCraftingDays: z.number().int().min(1).max(365),
    workshopConfirmed: z.literal(true),
    priorDailyPrerequisitesConfirmed: z.literal(true),
    projectId: z.uuid().optional(),
    stage: craftingStages.optional(),
    workDay: z.number().int().positive().optional(),
    upgradeEntryId: z.string().min(1).max(128).optional(),
    addEnchantment: z.boolean().optional(),
    mend: z.literal(true).optional(),
    bodyCraft: z
      .strictObject({
        skillId: z.string().min(1).max(128),
        toolQuality: z.enum(["ordinary", "masterwork", "improvised"]),
        take10: z.boolean().default(false),
      })
      .optional(),
    mundane: z
      .strictObject({
        skillId: z.string().min(1).max(128),
        period: z.enum(["day", "week"]),
        toolQuality: z.enum(["ordinary", "masterwork", "improvised"]),
        take10: z.boolean().default(false),
        augmentedAlchemy: z.literal(true).optional(),
        difficulty: z.number().int().min(1).max(100).optional(),
      })
      .optional(),
  });
export function craftClassicMagicItem(
  raw: unknown,
  entity: unknown,
  command: unknown,
  gold: number,
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(entity),
    q = magicItemCraftSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !e.success || !q.success) return null;
  const sheet = a.data,
    d = sheet.details,
    item = e.data,
    req = q.data;
  if (
    (item.kind !== "consumable" && item.kind !== "magic-item") ||
    item.id !== req.itemId ||
    item.revision !== req.itemRevision ||
    item.ruleset.system !== sheet.system ||
    item.ruleset.rulesetVersion !== 1 ||
    item.ruleset.sheetVersion !== 1 ||
    item.metadata.visibility !== "catalog"
  )
    return null;
  if (
    req.stage ||
    req.workDay ||
    req.mundane ||
    req.upgradeEntryId ||
    req.addEnchantment ||
    item.extension?.dnd35CraftRecipe
  )
    return null;
  const spec = heal.safeParse(item.extension?.dnd35Activation);
  const potion =
    item.kind === "consumable" &&
    item.data.category === "potion" &&
    item.data.activation === "drink";
  const wand =
    item.kind === "magic-item" &&
    item.data.category === "wand" &&
    item.data.activation === "spell-trigger" &&
    item.data.maximumCharges === 50;
  if (
    !spec.success ||
    (!potion && !wand) ||
    !d ||
    d.conditions?.length ||
    d.combat?.concentration ||
    !Number.isSafeInteger(gold) ||
    gold < 0
  )
    return null;
  const level = spec.data.diceCount;
  const maker = d.spellcasting?.filter((s) => s.sourceId === req.sourceId) ?? [];
  if (maker.length !== 1) return null;
  const source = maker[0],
    featId = potion ? "brew-potion" : "craft-wand",
    minimum = potion ? 3 : 5;
  // This first slice crafts the reviewed minimum-level healing items; actual
  // class spell access and the final day's spell slot must be recorded.
  if (
    !d.feats?.some((f) => f.featId === featId || f.featId === "srd35-feat-" + featId) ||
    !source.casterLevel ||
    source.casterLevel < Math.max(minimum, spec.data.casterLevel) ||
    (source.sourceId === artificerSource
      ? !verifiedArtificer(sheet)
      : cureClassRanks[source.sourceId]?.[level - 1] !== level) ||
    (potion && level > 3) ||
    !validateClassicCasting(sheet, source, level)
  )
    return null;
  const price = level * spec.data.casterLevel * (potion ? 50 : 750);
  if (item.data.price?.denomination !== "gp" || item.data.price.amount !== price) return null;
  const baseDays = potion ? 1 : Math.max(1, Math.ceil(price / 1000));
  const days =
    source.sourceId === artificerSource &&
    verifiedArtificer(sheet)?.masterworkFamily === (potion ? "potion" : "wand")
      ? Math.max(1, Math.ceil(baseDays * 0.8))
      : baseDays;
  const artificer = source.sourceId === artificerSource ? verifiedArtificer(sheet) : null;
  const workshopDay = artificer?.workshopDay ?? 0;
  const voucher = !!(
    artificer?.discipline === "arcane" &&
    artificer.specialty === "alchemist" &&
    potion &&
    workshopDay > 0 &&
    artificer.voucherDay !== workshopDay &&
    (level === 1 || (level <= 3 && artificer.level >= 8))
  );
  const gp = Math.max(
      0,
      Math.floor(
        (price / 2) *
          (artificer?.specialty === "alchemist" && artificer.level >= 14 && potion ? 0.9 : 1),
      ) - (voucher ? Math.min(price / 2, 5) : 0),
    ),
    xp = price / 25;
  const project = req.projectId
    ? artificer?.projects?.find((p) => p.id === req.projectId)
    : undefined;
  if (
    req.projectId &&
    (!artificer ||
      !project ||
      project.status !== "completed" ||
      project.family !== (potion ? "potion" : "wand") ||
      project.hours < days * 8)
  )
    return null;
  const reserveSpent = Math.min(artificer?.craftExperience ?? 0, xp),
    actualXp = xp - reserveSpent;
  if (req.confirmedCraftingDays < days || gold < gp || !classicCanSpendExperience(sheet, actualXp))
    return null;
  const slots = source.slots?.filter((s) => s.level === level) ?? [];
  const spells =
    source.spells?.filter(
      (s) =>
        s.spellId === spec.data.spellId &&
        s.level === level &&
        (s.slotLevel ?? s.level) === level &&
        !s.domainId &&
        !s.specialistSlot &&
        !s.metamagicFeatIds?.length,
    ) ?? [];
  if (slots.length !== 1 || spells.length !== 1 || (artificer && !spells[0].known)) return null;
  const slot = slots[0],
    spell = spells[0];
  if (
    (slot.used ?? 0) >= (slot.base ?? 0) + (slot.bonus ?? 0) ||
    (source.castingMode === "prepared"
      ? (spell.expended ?? 0) >= (spell.prepared ?? 0)
      : source.castingMode !== "spontaneous" || !spell.known)
  )
    return null;
  const next = characterSheetSchema.safeParse({
    ...sheet,
    experience: sheet.experience - actualXp,
    details: {
      ...d,
      ...(artificer
        ? {
            artificer: {
              ...artificer,
              craftExperience: artificer.craftExperience - reserveSpent,
              ...(voucher ? { voucherDay: workshopDay } : {}),
              ...(project
                ? {
                    projects: artificer.projects?.map((p) =>
                      p === project ? { ...p, status: "claimed" } : p,
                    ),
                  }
                : {}),
            },
          }
        : {}),
      spellcasting: d.spellcasting?.map((s) =>
        s === source
          ? {
              ...s,
              slots: s.slots?.map((x) => (x === slot ? { ...x, used: (x.used ?? 0) + 1 } : x)),
              spells: s.spells?.map((x) =>
                x === spell && source.castingMode === "prepared"
                  ? { ...x, expended: (x.expended ?? 0) + 1 }
                  : x,
              ),
            }
          : s,
      ),
    },
  });
  return next.success
    ? {
        sheet: next.data,
        goldRemaining: gold - gp,
        goldSpent: gp,
        experienceSpent: actualXp,
        ...(artificer
          ? {
              craftReserveSpent: reserveSpent,
              verifiedCraftExperience: xp,
              maximumCharges: wand ? 50 : 1,
            }
          : {}),
        days,
        quantity: 1,
      }
    : null;
}

// SRD immovable rod: move-action toggle, persistent anchored location, load and strength checks.
export function activateImmovableRod(
  raw: unknown,
  entity: unknown,
  command: unknown,
  quantity: number,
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
    e = d20EntitySchema.safeParse(entity),
    q = magicItemActivationSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    e.data.kind !== "magic-item" ||
    !q.success ||
    quantity !== 1
  )
    return null;
  const s = a.data,
    d = s.details,
    c = q.data,
    act = c.immovableRod,
    item = e.data;
  const pos = d?.featContext?.tacticalPosition,
    moves = d?.featContext?.tacticalMove,
    uses = d?.equipment?.itemUses ?? [];
  const old = uses.find((x) => x.inventoryEntryId === c.inventoryEntryId),
    rod = old?.immovableRod;
  if (
    !d ||
    !act ||
    item.id !== "srd35-rod-rod-of-immovable" ||
    item.data.category !== "rod" ||
    item.metadata.visibility !== "catalog" ||
    item.id !== c.itemId ||
    item.revision !== c.itemRevision ||
    clock.status !== "active" ||
    c.encounterId !== clock.encounterId ||
    c.encounterVersion !== clock.version ||
    clock.order[clock.turn]?.characterId !== c.characterId ||
    pos?.encounterId !== clock.encounterId ||
    (d.combat?.hitPoints?.current ?? 0) <= 0 ||
    classicConditionState(s).noAction ||
    c.constructInjury ||
    c.rechargePoints !== undefined ||
    c.repairHp !== undefined ||
    c.powerId ||
    c.attuneMinute !== undefined ||
    (moves?.encounterId === clock.encounterId && moves.version === clock.version)
  )
    return null;
  const held = d.equipment?.equipped?.some(
    (x) =>
      x.inventoryEntryId === c.inventoryEntryId &&
      ["hand", "main-hand", "off-hand"].includes(x.slot),
  );
  let next = rod,
    check: { roll: number; modifier: number; dc: number; success: boolean } | undefined;
  if (act.action === "anchor") {
    if (
      rod ||
      !held ||
      act.heightFeet === undefined ||
      act.loadPounds !== undefined ||
      act.dx !== undefined ||
      act.dy !== undefined
    )
      return null;
    next = {
      encounterId: clock.encounterId,
      x: pos.x,
      y: pos.y,
      heightFeet: act.heightFeet,
      loadPounds: 0,
    };
  } else {
    if (
      !rod ||
      rod.encounterId !== clock.encounterId ||
      Math.max(Math.abs(pos.x - rod.x), Math.abs(pos.y - rod.y)) > 1 ||
      act.heightFeet !== undefined
    )
      return null;
    if (act.action === "release") {
      if (act.loadPounds !== undefined || act.dx !== undefined || act.dy !== undefined) return null;
      next = undefined;
    } else if (act.action === "load") {
      if (act.loadPounds === undefined || act.dx !== undefined || act.dy !== undefined) return null;
      next = act.loadPounds > 8000 ? undefined : { ...rod, loadPounds: act.loadPounds };
    } else {
      if (
        act.loadPounds !== undefined ||
        act.dx === undefined ||
        act.dy === undefined ||
        (!act.dx && !act.dy) ||
        5 *
          (Math.max(Math.abs(act.dx), Math.abs(act.dy)) +
            Math.floor(Math.min(Math.abs(act.dx), Math.abs(act.dy)) / 2)) >
          10 ||
        Math.max(Math.abs(rod.x + act.dx), Math.abs(rod.y + act.dy)) > 10000
      )
        return null;
      const state = classicConditionState(s),
        modifier = Math.floor((state.effectiveAbility("str", s.abilityScores.str) - 10) / 2),
        die = roll(20);
      if (!Number.isInteger(die) || die < 1 || die > 20) return null;
      check = { roll: die, modifier, dc: 30, success: die + modifier >= 30 };
      if (check.success) next = { ...rod, x: rod.x + act.dx, y: rod.y + act.dy };
    }
  }
  const updated = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      equipment: {
        ...d.equipment,
        itemUses: [
          ...uses.filter((x) => x !== old),
          { ...old, inventoryEntryId: c.inventoryEntryId, immovableRod: next },
        ],
      },
      featContext: {
        ...d.featContext,
        tacticalMove: {
          encounterId: clock.encounterId,
          version: clock.version,
          feet: 0,
          fiveFootStep: false,
        },
      },
    },
  });
  return updated.success
    ? { sheet: updated.data, consumed: false, anchored: !!next, rod: next, check }
    : null;
}

// Reviewed Staff of Charming: the effect remains a friendly-attitude charm, not domination.
export function resolveCharmingStaff(
  raw: unknown,
  targetRaw: unknown,
  entity: unknown,
  command: {
    characterId: string;
    targetId: string;
    encounterId: string;
    encounterVersion: number;
    staffCharm?: {
      inventoryEntryId: string;
      itemRevision: number;
      spellId: "charm-person" | "charm-monster";
      threatened: boolean;
    };
  },
  clock: {
    status: string;
    encounterId: string;
    version: number;
    round: number;
    turn: number;
    order: { characterId: string }[];
  },
  roll: (n: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(targetRaw),
    e = d20EntitySchema.safeParse(entity),
    c = command.staffCharm;
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !t.success ||
    t.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    e.data.kind !== "magic-item" ||
    !c ||
    e.data.id !== "srd35-staff-staff-of-charming" ||
    e.data.data.category !== "staff" ||
    e.data.metadata.visibility !== "catalog" ||
    e.data.revision !== c.itemRevision ||
    e.data.data.maximumCharges !== 50 ||
    clock.status !== "active" ||
    clock.encounterId !== command.encounterId ||
    clock.version !== command.encounterVersion ||
    clock.order[clock.turn]?.characterId !== command.characterId ||
    !clock.order.some((x) => x.characterId === command.targetId) ||
    command.characterId === command.targetId
  )
    return null;
  const s = a.data,
    target = t.data,
    d = s.details,
    td = target.details;
  if (
    !d ||
    !td ||
    !classicConditionState(s).canCast ||
    !d.equipment?.equipped?.some(
      (x) =>
        x.inventoryEntryId === c.inventoryEntryId &&
        ["hand", "main-hand", "off-hand"].includes(x.slot),
    )
  )
    return null;
  const monster = c.spellId === "charm-monster",
    cost = monster ? 2 : 1;
  const uses = d.equipment.itemUses ?? [],
    old = uses.find((x) => x.inventoryEntryId === c.inventoryEntryId),
    charges = old?.charges ?? 50;
  const source = d.spellcasting?.find(
    (x) =>
      ["wizard", "sorcerer", "bard"].includes(x.sourceId) &&
      !x.prohibitedSchools?.includes("enchantment"),
  );
  const type = td.identity?.creatureTypeId?.replace(/^srd35-creature-type-/, "");
  const ap = d.featContext?.tacticalPosition,
    tp = td.featContext?.tacticalPosition;
  const ml = Math.max(8, source?.casterLevel ?? 0);
  if (
    !source ||
    !source.ability ||
    charges < cost ||
    !type ||
    (td.combat?.hitPoints?.current ?? -10) <= -10 ||
    (!monster && type !== "humanoid") ||
    ["undead", "construct"].includes(type) ||
    ap?.encounterId !== clock.encounterId ||
    tp?.encounterId !== clock.encounterId
  )
    return null;
  const distance =
    5 *
    (Math.max(Math.abs(ap.x - tp.x), Math.abs(ap.y - tp.y)) +
      Math.floor(Math.min(Math.abs(ap.x - tp.x), Math.abs(ap.y - tp.y)) / 2));
  if (distance > 25 + 5 * Math.floor(ml / 2)) return null;
  const attackerStats = dnd35Rules.evaluate(s)?.statistics,
    targetStats = dnd35Rules.evaluate(target)?.statistics;
  const ability = attackerStats?.find(
      (x) => x.key === "ability." + source.ability + ".effective",
    )?.value,
    will = targetStats?.find((x) => x.key === "save.will")?.value;
  if (ability === undefined || will === undefined) return null;
  const feat = (id: string) =>
    d.feats?.some((x) => x.featId.replace(/^srd35-feat-/, "") === id && x.choice === "enchantment");
  const rank = monster ? (source.sourceId === "bard" ? 3 : 4) : 1;
  const dc =
    10 +
    rank +
    Math.floor((ability - 10) / 2) +
    (source.spellSaveDcMisc ?? 0) +
    Number(!!feat("spell-focus")) +
    Number(!!feat("greater-spell-focus"));
  const immune =
    ["ooze", "plant", "vermin"].includes(type) ||
    td.combat?.immunities?.some((x) => x.includes("mind-affecting") || x === "charm") === true;
  const sr = Math.max(td.combat?.spellResistance ?? 0, monkSpellResistance(target));
  const checked = () => {
    const n = roll(20);
    return Number.isInteger(n) && n >= 1 && n <= 20 ? n : null;
  };
  const srRoll = !immune && sr ? checked() : null;
  if (!immune && sr && srRoll === null) return null;
  const resisted = srRoll !== null && srRoll + ml < sr;
  const die = !immune && !resisted ? checked() : null;
  if (!immune && !resisted && die === null) return null;
  const modifier = will + (c.threatened ? 5 : 0),
    saved = die !== null && (die === 20 || (die !== 1 && die + modifier >= dc));
  const changed = !immune && !resisted && !saved;
  const duration = ml * (monster ? 14400 : 600);
  const casterSheet = characterSheetSchema.parse({
    ...s,
    details: {
      ...d,
      equipment: {
        ...d.equipment,
        itemUses: [
          ...uses.filter((x) => x !== old),
          { inventoryEntryId: c.inventoryEntryId, maximumCharges: 50, charges: charges - cost },
        ],
      },
    },
  });
  const targetSheet = changed
    ? characterSheetSchema.parse({
        ...target,
        details: {
          ...td,
          conditions: [
            ...(td.conditions ?? []).filter((x) => x.charmCasterId !== command.characterId),
            {
              conditionId: "charmed-friendly",
              managedCondition: true,
              sourceId: c.spellId,
              spellCasterLevel: ml,
              charmCasterId: command.characterId,
              charmRemainingRounds: duration,
              spellEncounterId: clock.encounterId,
              spellExpiresRound: clock.round + duration,
              roundsRemaining: duration,
            },
          ],
        },
      })
    : target;
  return {
    sheet: casterSheet,
    targetSheet,
    result: {
      targetChanged: changed,
      damage: 0,
      chargesRemaining: charges - cost,
      charmed: changed,
      immune,
      resisted,
      dc,
      save: die === null ? null : { roll: die, modifier, success: saved },
      durationRounds: changed ? duration : 0,
    },
  };
}
