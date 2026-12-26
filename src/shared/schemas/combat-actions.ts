import { monkStrikeSchema } from "@/shared/rules-engine/dnd35-monk";
import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
export const combatAttackSchema = z
  .strictObject({
    operationId: z.uuid(),
    expectedBranch: z.number().int().nonnegative(),
    attackerId: id,
    targetId: id,
    attackerRevision: z.number().int().positive(),
    targetRevision: z.number().int().positive(),
    encounterId: z.uuid().optional(),
    encounterVersion: z.number().int().positive().optional(),
    attackId: z.string().min(1).max(128),
    targetConstructEntryId: id.optional(),
    attackIndex: z.number().int().min(0).max(19).default(0),
    distanceFeet: z.number().int().min(1).max(10000).optional(),
    fullAttack: z.literal(true).optional(),
    cleaveFrom: z.uuid().optional(),
    awesomeBlow: z.literal(true).optional(),
    awesomeDirection: z
      .strictObject({ x: z.number().int().min(-1).max(1), y: z.number().int().min(-1).max(1) })
      .optional(),
    sneakAttackConfirmed: z.literal(true).optional(),
    deepImpact: z.literal(true).optional(),
    alignedAttack: z.enum(["chaos", "law", "good", "evil", "chaotic", "lawful"]).optional(),
    sunderTargetAttackId: id.optional(),
    gameDay: z.number().int().min(1).max(999999).optional(),
    lucky: z.strictObject({ gameDay: z.number().int().min(1).max(99999999) }).optional(),
    defending: z.number().int().min(0).max(5).optional(),
    monkStrike: monkStrikeSchema.optional(),
    paladinSmite: z.literal(true).optional(),
    rangerStyle: z.enum(["rapid-shot", "manyshot", "two-weapon"]).optional(),
    rangerOffhandId: id.optional(),
    rangerArrowCount: z.number().int().min(2).max(4).optional(),
    targetEngagedInMelee: z.boolean().optional(),
    coverBonus: z.union([z.literal(0), z.literal(4), z.literal(8)]).optional(),
    concealmentPercent: z.union([z.literal(0), z.literal(20), z.literal(50)]).optional(),
    monkFlurryWeapons: z.array(id).min(2).max(5).optional(),
    deflect: z
      .strictObject({ aware: z.boolean(), freeHand: z.boolean(), ordinaryProjectile: z.boolean() })
      .optional(),
    coupDeGrace: z.literal(true).optional(),
    powerAttack: z.number().int().min(1).max(20).optional(),
    combatExpertise: z.number().int().min(1).max(5).optional(),
  })
  .refine((v) => v.attackerId !== v.targetId, "Self attack unsupported");
const attackOutcome = z.strictObject({
  sneakAttackDamage: z.number().int().nonnegative().optional(),
  awesomeBlow: z
    .strictObject({
      roll: z.number().int(),
      dc: z.number().int(),
      success: z.boolean(),
      pushFeet: z.number().int(),
      collision: z
        .strictObject({
          obstacleId: id,
          damage: z.number().int().nonnegative(),
          obstacleHp: z.number().int().nonnegative(),
        })
        .optional(),
      position: z.strictObject({ x: z.number().int(), y: z.number().int() }).optional(),
    })
    .optional(),
  alignedAttack: z
    .strictObject({ tag: z.string(), extraDamage: z.number().int().nonnegative() })
    .optional(),
  sunder: z
    .strictObject({
      targetAttackId: id,
      opposedRoll: z.number().int(),
      opposedBonus: z.number().int(),
      hardness: z.number().int(),
      objectMaximum: z.number().int(),
      objectRemaining: z.number().int(),
      destroyed: z.boolean(),
    })
    .optional(),
  luckyRerolled: z.literal(true).optional(),
  weaponImpact: z
    .strictObject({
      extraDamage: z.number().int().nonnegative(),
      electricityDamage: z.number().int().positive().optional(),
      selfDamage: z.number().int().nonnegative(),
      constitutionDamage: z.number().int().nonnegative(),
      wisdomDamage: z.number().int().nonnegative(),
      powerPointsLost: z.number().int().nonnegative(),
      negativeLevels: z.number().int().nonnegative(),
      bodyfeeder: z.number().int().nonnegative(),
      mindfeeder: z.number().int().nonnegative(),
      dispelled: z.array(z.string()),
      save: z
        .strictObject({ roll: z.number().int(), dc: z.number().int(), success: z.boolean() })
        .optional(),
    })
    .optional(),
  psychicStrike: z
    .strictObject({
      dice: z.number().int().min(0).max(5),
      damage: z.number().int().nonnegative(),
      ability: z.enum(["int", "wis", "cha"]).optional(),
      abilityDamage: z.number().int().min(0).max(5),
    })
    .optional(),
  attackRoll: z.number().int().min(1).max(20),
  attackBonus: z.number().int(),
  armorClass: z.number().int(),
  hit: z.boolean(),
  confirmation: z.number().int().min(1).max(20).nullable(),
  critical: z.boolean(),
  damage: z.number().int().nonnegative(),
  damageReduced: z.number().int().nonnegative().optional(),
  nonlethalDamage: z.number().int().nonnegative().optional(),
  remainingNonlethal: z.number().int().nonnegative().optional(),
  temporaryAbsorbed: z.number().int().nonnegative(),
  previousHp: z.number().int(),
  remainingHp: z.number().int(),
  remainingTemporary: z.number().int().nonnegative(),
  deathCriticalSaves: z
    .array(
      z.strictObject({
        feat: id,
        roll: z.number().int().min(1).max(20),
        dc: z.number().int(),
        modifier: z.number().int(),
        success: z.boolean(),
      }),
    )
    .max(2)
    .optional(),
  coupDeGraceSave: z
    .strictObject({
      roll: z.number().int().min(1).max(20),
      dc: z.number().int(),
      modifier: z.number().int(),
      success: z.boolean(),
    })
    .optional(),
  concentrationCheck: z
    .strictObject({
      roll: z.number().int().min(1).max(20),
      dc: z.number().int(),
      success: z.boolean(),
    })
    .optional(),
});

export const combatAttackResultSchema = attackOutcome.extend({
  operationId: z.uuid(),
  branch: z.number().int().nonnegative(),
  attackerId: id,
  targetId: id,
  attackId: z.string(),
  targetRevision: z.number().int().positive(),
  attackerRevision: z.number().int().positive().optional(),
  monkStrike: z
    .strictObject({
      marked: z.boolean(),
      save: z
        .strictObject({
          roll: z.number().int(),
          modifier: z.number().int(),
          dc: z.number().int(),
          success: z.boolean(),
        })
        .optional(),
    })
    .optional(),
  deflected: z.literal(true).optional(),
  targetConstructEntryId: id.optional(),
  provoked: z
    .array(
      z.strictObject({
        characterId: id,
        attackId: z.string(),
        roll: z.number().int().min(1).max(20),
        hit: z.boolean(),
        damage: z.number().int().nonnegative(),
      }),
    )
    .optional(),
  interrupted: z.literal(true).optional(),
  fullAttack: z.array(attackOutcome).min(1).max(20).optional(),
});
