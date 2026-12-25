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
  metamagicFeatIds: z.array(id).max(6).optional(),
  conversionSpellId: id.optional(),
  confirmedDistanceFeet: z.number().int().min(0).max(10000).optional(),
  confirmedAreaRadiusFeet: z.number().int().min(0).max(10000).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
export const spellAreaCastSchema = spellCastSchema
  .omit({ targetId: true, targetRevision: true })
  .extend({
    targets: z
      .array(z.strictObject({ targetId: id, targetRevision: z.number().int().positive() }))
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
  slotsUsed: z.number().int().positive(),
  slotLevel: z.number().int().min(0).max(9).optional(),
  domainSlotUsed: z.boolean().optional(),
  specialistSlotUsed: z.boolean().optional(),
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
  action: z.enum(["maintain", "end"]),
});
export const concentrationResultSchema = z.strictObject({
  operationId: z.uuid(),
  branch: z.number().int().nonnegative(),
  characterId: id,
  revision: z.number().int().positive(),
  maintained: z.boolean(),
  round: z.number().int().positive(),
});
