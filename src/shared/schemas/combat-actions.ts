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
    attackIndex: z.number().int().min(0).max(19).default(0),
    distanceFeet: z.number().int().min(1).max(10000).optional(),
  })
  .refine((v) => v.attackerId !== v.targetId, "Self attack unsupported");
export const combatAttackResultSchema = z.strictObject({
  operationId: z.uuid(),
  branch: z.number().int().nonnegative(),
  attackerId: id,
  targetId: id,
  attackId: z.string(),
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
  targetRevision: z.number().int().positive(),
  concentrationCheck: z
    .strictObject({
      roll: z.number().int().min(1).max(20),
      dc: z.number().int(),
      success: z.boolean(),
    })
    .optional(),
});
