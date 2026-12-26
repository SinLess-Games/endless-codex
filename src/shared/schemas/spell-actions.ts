import { familiarPointSchema } from "./dnd35-sorcerer";
import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
export const spellCastSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  casterId: id,
  targetId: id,
  casterRevision: z.number().int().positive(),
  targetRevision: z.number().int().positive(),
  sourceId: id,
  spellId: id,
  spellRevision: z.number().int().positive(),
  level: z.number().int().min(0).max(9),
  slotLevel: z.number().int().min(0).max(9).optional(),
  specialistSlot: z.literal(true).optional(),
  metamagicFeatIds: z.array(id).max(6).optional(),
  conversionSpellId: id.optional(),
  quickened: z.boolean().optional(),
  defensively: z.literal(true).optional(),
  dexterousSave: z.enum(["fortitude", "will"]).optional(),
  gameMinute: z.number().int().nonnegative().optional(),
  familiarTouch: z
    .strictObject({
      mode: z.enum(["charge", "deliver"]),
      familiarId: z.uuid(),
      contactConfirmed: z.literal(true),
      targetPosition: familiarPointSchema.optional(),
    })
    .optional(),
  shareCompanion: z
    .strictObject({
      companionId: z.uuid(),
      mode: z.enum(["both", "companion-only"]),
      distanceFeet: z.number().int().min(0).max(5),
    })
    .optional(),
  confirmedDistanceFeet: z.number().int().min(0).max(10000).optional(),
  confirmedAreaRadiusFeet: z.number().int().min(0).max(10000).optional(),
  summonChoice: z
    .strictObject({
      creatureId: id,
      quantity: z.enum(["one", "lower-d3", "lower-d4-plus-one"]),
      aquaticConfirmed: z.boolean().optional(),
      focusId: id.optional(),
    })
    .optional(),
  counterspell: z
    .strictObject({
      characterId: id,
      revision: z.number().int().positive(),
      sourceId: id,
      spellId: id,
      spellRevision: z.number().int().positive(),
      level: z.number().int().min(0).max(9),
    })
    .optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
export const spellAreaCastSchema = spellCastSchema
  .omit({
    targetId: true,
    targetRevision: true,
    shareCompanion: true,
    familiarTouch: true,
    dexterousSave: true,
  })
  .extend({
    targets: z
      .array(
        z.strictObject({
          targetId: id,
          targetRevision: z.number().int().positive(),
          dexterousSave: z.enum(["fortitude", "will"]).optional(),
        }),
      )
      .min(1)
      .max(20),
  });
export const spellCastResultSchema = z.strictObject({
  operationId: z.uuid(),
  branch: z.number().int().nonnegative(),
  casterId: id,
  targetId: id,
  sourceId: id,
  spellId: id,
  spellRevision: z.number().int().positive(),
  level: z.number().int().min(0).max(9),
  casterRevision: z.number().int().positive(),
  targetRevision: z.number().int().positive(),
  slotsUsed: z.number().int().nonnegative(),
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
  interrupted: z.boolean().optional(),
  castingConcentration: z
    .array(
      z.strictObject({
        roll: z.number().int().min(1).max(20),
        dc: z.number().int(),
        modifier: z.number().int(),
        success: z.boolean(),
      }),
    )
    .optional(),
  familiarTouch: z
    .strictObject({
      familiarId: z.uuid(),
      mode: z.enum(["charge", "deliver"]),
      holding: z.boolean(),
      hit: z.boolean().optional(),
    })
    .optional(),
  sharedCompanion: z
    .strictObject({
      companionId: z.uuid(),
      mode: z.enum(["both", "companion-only"]),
      healing: z.number().int().nonnegative(),
      remainingHp: z.number().int().nonnegative(),
      temporaryHp: z.number().int().nonnegative(),
      effects: z.array(id),
    })
    .optional(),
  slotLevel: z.number().int().min(0).max(9).optional(),
  domainSlotUsed: z.boolean().optional(),
  specialistSlotUsed: z.boolean().optional(),
  counterspell: z
    .strictObject({
      characterId: id,
      revision: z.number().int().positive(),
      success: z.boolean(),
      spent: z.boolean(),
      identification: z
        .strictObject({
          roll: z.number().int().min(1).max(20),
          dc: z.number().int(),
          modifier: z.number().int(),
          success: z.boolean(),
        })
        .optional(),
      check: z
        .strictObject({
          roll: z.number().int().min(1).max(20),
          dc: z.number().int(),
          modifier: z.number().int(),
          success: z.boolean(),
        })
        .optional(),
    })
    .optional(),
  healing: z.number().int().nonnegative(),
  nonlethalHealed: z.number().int().nonnegative().optional(),
  damage: z.number().int().nonnegative().optional(),
  temporaryAbsorbed: z.number().int().nonnegative().optional(),
  temporaryGranted: z.number().int().nonnegative().optional(),
  attackRoll: z.number().int().min(1).max(20).optional(),
  attackHit: z.boolean().optional(),
  critical: z.boolean().optional(),
  confirmationRoll: z.number().int().min(1).max(20).optional(),
  resistanceRoll: z.number().int().min(1).max(20).optional(),
  resisted: z.boolean().optional(),
  disguised: z.literal(true).optional(),
  dexterousSave: z.enum(["fortitude", "will"]).optional(),
  conditionFailure: z
    .strictObject({
      condition: z.enum(["deafened", "entangled"]),
      roll: z.number().int().min(1).max(100),
      difficulty: z.number().int(),
      failed: z.boolean(),
    })
    .optional(),
  arcaneFailure: z
    .strictObject({
      roll: z.number().int().min(1).max(100),
      chance: z.number().int().min(1).max(100),
      failed: z.boolean(),
    })
    .optional(),
  save: z
    .strictObject({
      roll: z.number().int().min(1).max(20),
      modifier: z.number().int(),
      dc: z.number().int(),
      success: z.boolean(),
    })
    .optional(),
  summoned: z
    .strictObject({
      summonId: z.uuid(),
      creatureId: id,
      creatureRevision: z.number().int().positive(),
      quantity: z.number().int().min(1).max(10),
      expiresRound: z.number().int().positive(),
      readyVersion: z.number().int().positive().optional(),
    })
    .optional(),
  appliedConditions: z.array(id).max(64).optional(),
  dispelledConditions: z.array(id).max(64).optional(),
  dispelChecks: z
    .array(
      z.strictObject({
        conditionId: id,
        roll: z.number().int().min(1).max(20),
        dc: z.number().int(),
        success: z.boolean(),
      }),
    )
    .max(64)
    .optional(),
  concentrationCheck: z
    .strictObject({
      roll: z.number().int().min(1).max(20),
      dc: z.number().int(),
      success: z.boolean(),
    })
    .optional(),
  previousHp: z.number().int(),
  remainingHp: z.number().int(),
});

export const spellAreaCastResultSchema = z.strictObject({
  operationId: z.uuid(),
  branch: z.number().int().nonnegative(),
  casterId: id,
  casterRevision: z.number().int().positive(),
  sourceId: id,
  spellId: id,
  spellRevision: z.number().int().positive(),
  level: z.number().int().min(0).max(9),
  slotsUsed: z.number().int().positive(),
  provoked: spellCastResultSchema.shape.provoked,
  interrupted: spellCastResultSchema.shape.interrupted,
  castingConcentration: spellCastResultSchema.shape.castingConcentration,
  targets: z
    .array(
      spellCastResultSchema.omit({
        operationId: true,
        branch: true,
        casterId: true,
        sourceId: true,
        spellId: true,
        spellRevision: true,
        level: true,
        casterRevision: true,
        slotsUsed: true,
      }),
    )
    .min(1)
    .max(20),
});

export const concentrationCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  encounterId: z.uuid(),
  encounterVersion: z.number().int().positive(),
  action: z.enum(["maintain", "end", "ready-counterspell"]),
  counterTargetId: id.optional(),
});
export const concentrationResultSchema = z.strictObject({
  operationId: z.uuid(),
  branch: z.number().int().nonnegative(),
  characterId: id,
  revision: z.number().int().positive(),
  maintained: z.boolean(),
  counterspellReadied: z.boolean().optional(),
  round: z.number().int().positive(),
});
