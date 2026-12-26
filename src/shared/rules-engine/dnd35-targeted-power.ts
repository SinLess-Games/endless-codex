import { z } from "zod";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "./index";
import { classicConditionState } from "./dnd35-conditions";
import { psionPowerLevel, verifiedPsion } from "./dnd35-psion";
import {
  verifiedWilder,
  wilderPowerLevel,
  wilderVolatileCost,
  payVolatileMind,
} from "./dnd35-wilder";
import { psychicWarriorPowerLevel, verifiedPsychicWarrior } from "./dnd35-psychic-warrior";
import { psionicContextBonus, psionicResistanceSave } from "./dnd35-psionic-feats";
import {
  burrowingPowerCheck,
  chainPowerTargets,
  withoutOpposedPsionicInsight,
} from "./dnd35-feat-fourth-ten";
import { psionicCraftRecipeSchema, psionicDeviceEquipped } from "./dnd35-psionic-item-recipe";
import { d20EntitySchema } from "@/shared/d20/entities";
import { monkSpellResistance } from "./dnd35-monk";
const id = z.string().min(1).max(128);
export const targetedPowerSchema = z.strictObject({
  operationId: z.uuid(),
  characterId: id,
  targetId: id,
  expectedRevision: z.number().int().positive(),
  targetRevision: z.number().int().positive(),
  expectedBranch: z.number().int().nonnegative(),
  encounterId: z.uuid(),
  encounterVersion: z.number().int().positive(),
  confirmed: z.literal(true),
  defensively: z.literal(true).optional(),
  usePsionicDevice: z.literal(true).optional(),
  storedInventoryEntryId: id.optional(),
  gameMinute: z.number().int().nonnegative().optional(),
  powerId: z.enum(["srd35-power-mind-thrust", "srd35-power-energy-ray"]),
  energy: z.enum(["cold", "electricity", "fire", "sonic"]).optional(),
  metalArmor: z.literal(true).optional(),
  chain: z
    .array(
      z.strictObject({
        characterId: id,
        revision: z.number().int().positive(),
        distanceFeet: z.number().int().min(0).max(30),
      }),
    )
    .min(1)
    .max(20)
    .optional(),
  points: z.number().int().min(1).max(20),
  distanceFeet: z.number().int().min(0).max(1000),
  lineOfSight: z.literal(true),
  barrier: z
    .strictObject({
      hardness: z.number().int().min(0).max(100).optional(),
      thicknessFeet: z.number().min(0).max(100),
    })
    .optional(),
});
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
type Classic = Extract<
  ReturnType<typeof characterSheetSchema.parse>,
  { system: CampaignSystem.Dnd35 }
>;
export function grappleManifestation(s: Classic) {
  const grappled =
    s.details?.conditions?.some((x) => ["grappling", "pinned"].includes(x.conditionId)) ?? false;
  if (!grappled) return null;
  const freed = {
    ...s,
    details: {
      ...s.details,
      conditions: s.details?.conditions?.filter(
        (x) => !["grappling", "pinned"].includes(x.conditionId),
      ),
    },
  };
  if (!classicConditionState(freed).canCast) return null;
  const stat = campaignRulesEngine
    .evaluate(pin, freed)
    ?.statistics.find((x) => x.key === "skill.concentration");
  if (!stat) return null;
  return { modifier: stat.value + psionicContextBonus(s, "manifest-grappled"), dc: 21 };
}
export function resolveTargetedPower(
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
  secondaryRaw: readonly { characterId: string; sheet: unknown }[] = [],
  interrupted = false,
  itemDefinition?: unknown,
  verifiedGrappleCheck = false,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(targetRaw),
    q = targetedPowerSchema.safeParse(command);
  if (
    !a.success ||
    !t.success ||
    !q.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    t.data.system !== CampaignSystem.Dnd35
  )
    return null;
  const s = a.data,
    target = t.data,
    d = s.details,
    td = target.details,
    c = q.data,
    psi = d?.psionics;
  const personalLevel =
    verifiedPsion(s)?.level ?? verifiedWilder(s)?.level ?? verifiedPsychicWarrior(s)?.level;
  const stored = c.storedInventoryEntryId
    ? d?.psionicItems?.find((x) => x.inventoryEntryId === c.storedInventoryEntryId)
    : undefined;
  const item = d20EntitySchema.safeParse(itemDefinition);
  const itemRecipe = psionicCraftRecipeSchema.safeParse(
    item.success ? item.data.extension?.dnd35PsionicCraftRecipe : undefined,
  );
  const trigger =
    stored?.category === "dorje" &&
    psionicDeviceEquipped(s, stored.inventoryEntryId, "dorje") &&
    item.success &&
    item.data.kind === "magic-item" &&
    item.data.id === stored.itemId &&
    item.data.metadata.visibility === "catalog" &&
    itemRecipe.success &&
    itemRecipe.data.category === "dorje" &&
    itemRecipe.data.powers.length === 1 &&
    itemRecipe.data.powers[0].id === c.powerId &&
    itemRecipe.data.powers[0].points === c.points
      ? itemRecipe.data
      : undefined;
  const psion = verifiedPsion(s);
  const classList =
    (psion && psionPowerLevel(c.powerId, psion.discipline) !== null) ||
    (verifiedWilder(s) && wilderPowerLevel(c.powerId) !== null) ||
    (verifiedPsychicWarrior(s) && psychicWarriorPowerLevel(c.powerId) !== null) ||
    psi?.powers?.some((x) => x.powerId === c.powerId);
  const level = trigger?.minimumManifester ?? personalLevel;
  const hp = td?.combat?.hitPoints;
  if (
    !d ||
    !td ||
    !level ||
    (!trigger && (!psi?.ability || !personalLevel)) ||
    !hp ||
    hp.current === undefined ||
    hp.current <= -10 ||
    c.characterId === c.targetId ||
    clock.status !== "active" ||
    c.encounterId !== clock.encounterId ||
    c.encounterVersion !== clock.version ||
    clock.order[clock.turn]?.characterId !== c.characterId ||
    !clock.order.some((x) => x.characterId === c.targetId) ||
    c.distanceFeet > 25 + 5 * Math.floor(level / 2) ||
    (!classicConditionState(s).canCast && !(verifiedGrappleCheck && grappleManifestation(s))) ||
    (!trigger && !psi?.powers?.some((x) => x.powerId === c.powerId && x.level === 1)) ||
    (trigger && !classList && !c.usePsionicDevice) ||
    (c.usePsionicDevice &&
      (!trigger ||
        classList ||
        c.gameMinute === undefined ||
        c.gameMinute < (stored?.deviceLockedUntilMinute ?? 0))) ||
    (trigger && (c.chain || c.barrier || c.defensively))
  )
    return null;
  const ray = c.powerId === "srd35-power-energy-ray";
  if (
    ray !== !!c.energy ||
    (c.metalArmor && c.energy !== "electricity") ||
    (c.chain && (!ray || c.barrier))
  )
    return null;
  const chain = c.chain?.map((x) => ({ id: x.characterId, distanceFeet: x.distanceFeet }));
  const chainPlan =
    chain &&
    chainPowerTargets(s, c.points, level, { id: c.targetId, damage: 0, energy: c.energy! }, chain);
  if (
    chain &&
    (!chainPlan ||
      secondaryRaw.length !== chain.length ||
      chain.some(
        (x) =>
          x.id === c.characterId ||
          !clock.order.some((y) => y.characterId === x.id) ||
          !secondaryRaw.some((y) => y.characterId === x.id),
      ))
  )
    return null;
  if (!chain && secondaryRaw.length) return null;
  const stats = campaignRulesEngine.evaluate(
      pin,
      withoutOpposedPsionicInsight(s, target),
    )?.statistics,
    targetStats = campaignRulesEngine.evaluate(
      pin,
      withoutOpposedPsionicInsight(target, s),
    )?.statistics;
  const ability = stats?.find((x) => x.key === "ability." + psi?.ability + ".effective")?.value;
  const modifier = targetStats?.find((x) => x.key === "save.will")?.value;
  const touch = targetStats?.find((x) => x.key === "armorClass.touch")?.value;
  const attackBonus = stats?.find((x) => x.key === "attack.ranged")?.value;
  if (
    (!trigger && (ability === undefined || ability < 11)) ||
    (ray ? touch === undefined || attackBonus === undefined : modifier === undefined)
  )
    return null;
  const checked = (n: number) => {
    const v = roll(n);
    if (!Number.isInteger(v) || v < 1 || v > n) throw Error("Invalid die");
    return v;
  };
  const skill = stats?.find((x) => x.key === "skill.psicraft")?.value;
  const bypass =
    c.barrier && skill !== undefined
      ? burrowingPowerCheck(
          s,
          c.points,
          level,
          c.barrier.hardness ?? 20,
          c.barrier.thicknessFeet,
          skill,
          checked,
        )
      : null;
  if (c.barrier && !bypass) return null;
  const cost = bypass?.cost ?? chainPlan?.cost ?? c.points;
  if (cost > level) return null;
  if (
    c.storedInventoryEntryId &&
    (!stored ||
      (!trigger &&
        (stored.category !== "cognizance-crystal" ||
          stored.attunedMinute === undefined ||
          c.gameMinute === undefined ||
          c.gameMinute < stored.attunedMinute)))
  )
    return null;
  const deviceSkill = c.usePsionicDevice
    ? stats?.find((x) => x.key === "skill.use-psionic-device")
    : undefined;
  if (
    c.usePsionicDevice &&
    (!deviceSkill || deviceSkill.components.some((x) => x.key === "conditionCheckBlocked"))
  )
    return null;
  const deviceRoll = deviceSkill ? checked(20) : undefined;
  const device =
    deviceRoll === undefined || !deviceSkill
      ? undefined
      : {
          roll: deviceRoll,
          modifier: deviceSkill.value,
          dc: 20,
          success: deviceRoll + deviceSkill.value >= 20,
        };
  const failedDevice = device?.success === false;
  const surcharge = wilderVolatileCost(target, c.powerId);
  const storedCost = trigger ? Number(!failedDevice) : cost + surcharge;
  const payment = stored
    ? stored.remaining < (trigger ? 1 : cost)
      ? null
      : { psionics: psi, failed: trigger ? surcharge > 0 : stored.remaining < storedCost }
    : psi
      ? payVolatileMind(psi, cost, surcharge)
      : null;
  if (!payment) return null;
  const next = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      ...(stored
        ? {
            psionicItems: d.psionicItems?.map((x) =>
              x === stored
                ? {
                    ...x,
                    remaining: Math.max(0, x.remaining - storedCost),
                    ...(failedDevice && device?.roll === 1
                      ? { deviceLockedUntilMinute: c.gameMinute! + 1440 }
                      : {}),
                  }
                : x,
            ),
          }
        : {}),
      ...(payment.psionics
        ? {
            psionics: {
              ...payment.psionics,
              ...(bypass || chainPlan ? { psionicFocus: false } : {}),
            },
          }
        : {}),
      ...(d.psion?.psicrystal
        ? { psion: { ...d.psion, psicrystal: { ...d.psion.psicrystal, heldTouch: undefined } } }
        : {}),
    },
  });
  if (!next.success) return null;
  const immune =
    !ray &&
    (["undead", "construct", "ooze", "vermin", "plant"].includes(
      td.identity?.creatureTypeId?.replace(/^srd35-creature-type-/, "") ?? "",
    ) ||
      !!td.combat?.immunities?.some((x) => x.includes("mind-affecting")));
  const resistance = Math.max(
    td.combat?.spellResistance ?? 0,
    td.combat?.powerResistance ?? 0,
    monkSpellResistance(target),
  );
  const blocked =
    failedDevice || interrupted || payment.failed || bypass?.success === false || immune;
  const attackRoll = !blocked && ray ? checked(20) : null;
  const attack = (attackBonus ?? 0) + (c.metalArmor ? 3 : 0);
  const hit =
    !ray ||
    (attackRoll !== null &&
      (attackRoll === 20 || (attackRoll !== 1 && attackRoll + attack >= (touch ?? 0))));
  const resisted =
    !blocked &&
    hit &&
    resistance > 0 &&
    checked(20) + level + (c.energy === "electricity" ? 2 : 0) < resistance;
  const dc =
    11 + (trigger ? 0 : Math.floor(((ability ?? 10) - 10) / 2)) + Math.floor((c.points - 1) / 2);
  const saveBonus = (modifier ?? 0) + psionicResistanceSave(target, true);
  const saveRoll = blocked || resisted || ray ? null : checked(20);
  const saved =
    saveRoll !== null && (saveRoll === 20 || (saveRoll !== 1 && saveRoll + saveBonus >= dc));
  const mitigate = (sheet: typeof target, damage: number) => {
    if (!ray) return damage;
    const combat = sheet.details?.combat;
    if (combat?.immunities?.some((x) => x === c.energy || x === c.energy + "-damage")) return 0;
    return Math.max(
      0,
      damage -
        Math.max(
          0,
          ...(combat?.energyResistance ?? [])
            .filter((x) => x.typeId === c.energy)
            .map((x) => x.amount),
        ),
    );
  };
  let rawDamage = 0;
  if (!blocked && hit && !resisted && !saved)
    for (let i = 0; i < c.points; i++)
      rawDamage += ray
        ? checked(6) + (c.energy === "sonic" ? -1 : c.energy === "electricity" ? 0 : 1)
        : checked(10);
  const damage = mitigate(target, rawDamage);
  const secondary: { characterId: string; damage: number; sheet: typeof target }[] = [];
  if (chainPlan && hit && !blocked && !resisted) {
    for (const row of secondaryRaw) {
      const parsed = characterSheetSchema.safeParse(row.sheet);
      if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35) return null;
      const victim = parsed.data,
        h = victim.details?.combat?.hitPoints;
      if (!h || h.current === undefined || h.current <= -10) return null;
      const pr = Math.max(
        victim.details?.combat?.spellResistance ?? 0,
        victim.details?.combat?.powerResistance ?? 0,
        monkSpellResistance(victim),
      );
      const arc =
        pr > 0 && checked(20) + level + (c.energy === "electricity" ? 2 : 0) < pr
          ? 0
          : mitigate(victim, Math.floor(rawDamage / 2));
      const temp = h.temporary ?? 0,
        current = h.current - Math.max(0, arc - temp);
      const nextVictim = characterSheetSchema.safeParse({
        ...victim,
        details: {
          ...victim.details,
          combat: {
            ...victim.details?.combat,
            hitPoints: {
              ...h,
              current,
              temporary: Math.max(0, temp - arc),
              stable: current < 0 && arc > 0 ? false : h.stable,
            },
          },
        },
      });
      if (!nextVictim.success || nextVictim.data.system !== CampaignSystem.Dnd35) return null;
      secondary.push({ characterId: row.characterId, damage: arc, sheet: nextVictim.data });
    }
  }
  const temporary = hp.temporary ?? 0,
    remaining = hp.current - Math.max(0, damage - temporary);
  const changed = characterSheetSchema.safeParse({
    ...target,
    details: {
      ...td,
      combat: {
        ...td.combat,
        hitPoints: {
          ...hp,
          current: remaining,
          temporary: Math.max(0, temporary - damage),
          stable: remaining < 0 && damage > 0 ? false : hp.stable,
        },
      },
    },
  });
  return changed.success
    ? {
        sheet: next.data,
        targetSheet: changed.data,
        damage,
        attackRoll,
        hit,
        secondary,
        pointsSpent: trigger ? 0 : cost,
        ...(trigger ? { itemChargesSpent: storedCost } : {}),
        ...(device ? { deviceCheck: device } : {}),
        bypass,
        immune,
        resisted,
        volatileFailed: payment.failed,
        save:
          saveRoll === null ? null : { roll: saveRoll, modifier: saveBonus, dc, success: saved },
      }
    : null;
}
