import { z } from "zod";
import { characterSheetSchema, CampaignSystem } from "@/shared/schemas/campaign-persistence";
import { classicConditionState } from "./dnd35-conditions";
import { campaignRulesEngine } from "./index";
import { campaignCombatEngine } from "./combat-engine";
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const sizes = [
  "fine",
  "diminutive",
  "tiny",
  "small",
  "medium",
  "large",
  "huge",
  "gargantuan",
  "colossal",
] as const;
export const classicManeuverSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  targetId: z.string().min(1).max(128),
  targetRevision: z.number().int().positive(),
  encounterId: z.uuid(),
  encounterVersion: z.number().int().positive(),
  maneuver: z.literal("improved-trip"),
  followUpAttackId: z.string().min(1).max(128).optional(),
});
export function resolveClassicTrip(
  actor: unknown,
  victim: unknown,
  roll: (sides: number) => number,
  followUpAttackId?: string,
) {
  const a = characterSheetSchema.safeParse(actor),
    t = characterSheetSchema.safeParse(victim);
  if (
    !a.success ||
    !t.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    t.data.system !== CampaignSystem.Dnd35
  )
    return null;
  const ac = a.data.details?.combat,
    tc = t.data.details?.combat;
  const as = classicConditionState(a.data),
    ts = classicConditionState(t.data);
  if (
    !ac ||
    !tc ||
    !as.canAttack ||
    as.manualCombat ||
    as.prone ||
    ac.concentration ||
    ts.manualCombat ||
    ts.prone ||
    ts.helpless ||
    as.concealment > 0 ||
    ts.targetConcealment > 0 ||
    (ac.hitPoints?.current ?? 0) <= 0 ||
    (tc.hitPoints?.current ?? 0) <= 0 ||
    !a.data.details?.feats?.some((f) => f.featId.replace(/^srd35-feat-/, "") === "improved-trip")
  )
    return null;
  if (
    followUpAttackId &&
    !ac.attacks?.some((a) => a.id === followUpAttackId && ["melee", "natural"].includes(a.mode))
  )
    return null;
  const ai = sizes.indexOf(a.data.details?.identity?.size ?? "medium"),
    ti = sizes.indexOf(t.data.details?.identity?.size ?? "medium");
  if (ti > ai + 1) return null;
  const av = campaignRulesEngine.evaluate(pin, a.data),
    tv = campaignRulesEngine.evaluate(pin, t.data);
  const stat = (v: typeof av, k: string) => v?.statistics.find((s) => s.key === k)?.value;
  const astr = stat(av, "ability.str.modifier"),
    tstr = stat(tv, "ability.str.modifier"),
    tdex = stat(tv, "ability.dex.modifier"),
    touch = stat(tv, "armorClass.touch");
  if (
    astr === undefined ||
    tstr === undefined ||
    tdex === undefined ||
    touch === undefined ||
    ac.baseAttackBonus === undefined
  )
    return null;
  const die = () => {
    const n = roll(20);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new Error("Invalid die");
    return n;
  };
  const sizeAttack = [8, 4, 2, 1, 0, -1, -2, -4, -8][ai];
  const contact = die(),
    touchBonus = ac.baseAttackBonus + astr + sizeAttack + as.attackPenalty;
  const hit = contact === 20 || (contact !== 1 && contact + touchBonus >= touch);
  if (!hit)
    return {
      hit,
      contact,
      touchBonus,
      touch,
      success: false,
      counterRequired: false,
      opposed: null,
      targetSheet: t.data,
    };
  const actorRoll = die(),
    targetRoll = die(),
    actorMod = astr + (ai - 4) * 4 + 4 - as.penalty,
    targetMod = Math.max(tstr, tdex) + (ti - 4) * 4 - ts.penalty;
  const actorTotal = actorRoll + actorMod,
    targetTotal = targetRoll + targetMod;
  // Opposed ties use higher modifier, otherwise leave the tie for DM adjudication.
  const success = actorTotal > targetTotal || (actorTotal === targetTotal && actorMod > targetMod);
  const opposed = { actorRoll, targetRoll, actorMod, targetMod, actorTotal, targetTotal };
  let targetSheet = success
    ? characterSheetSchema.parse({
        ...t.data,
        details: {
          ...t.data.details,
          conditions: [
            ...(t.data.details?.conditions ?? []),
            {
              conditionId: "prone",
              sourceId: "improved-trip",
              managedCondition: true,
              permanent: true,
            },
          ],
        },
      })
    : t.data;
  const followUp =
    success && followUpAttackId
      ? campaignCombatEngine.attack(
          pin,
          { attacker: a.data, target: targetSheet, attackId: followUpAttackId, attackIndex: 0 },
          roll,
        )
      : null;
  if (success && followUpAttackId && !followUp) return null;
  if (followUp) targetSheet = followUp.targetSheet;
  return {
    hit,
    contact,
    touchBonus,
    touch,
    success,
    ...(followUp
      ? {
          followUp: {
            hit: followUp.hit,
            damage: followUp.damage,
            attackRoll: followUp.attackRoll,
            remainingHp: followUp.remainingHp,
          },
        }
      : {}),
    counterRequired: !success,
    followUpAttackDeclined: success && !followUpAttackId,
    opposed,
    targetSheet,
  };
}
