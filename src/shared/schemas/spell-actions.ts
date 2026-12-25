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
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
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
  healing: z.number().int().nonnegative(),
  previousHp: z.number().int(),
  remainingHp: z.number().int(),
});
