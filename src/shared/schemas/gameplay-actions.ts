import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
export const checkStatisticSchema = z
  .string()
  .max(128)
  .regex(
    /^(ability\.(str|dex|con|int|wis|cha)\.modifier|skill\.[a-z0-9][a-z0-9._-]*|save\.(fortitude|reflex|will|reflex-trap))$/,
  );
export const gameplayActionDraftSchema = z.strictObject({
  operationId: z.uuid(),
  characterId: id,
  expectedBranch: z.number().int().nonnegative(),
  expectedRevision: z.number().int().positive(),
  statistic: checkStatisticSchema,
  action: z.string().trim().min(1).max(500),
});
export const gameplayApprovalSchema = z.strictObject({
  operationId: z.uuid(),
  difficulty: z.number().int().min(0).max(1000),
});
export const gameplayRollSchema = z.strictObject({ operationId: z.uuid() });

export const gameplayResultSchema = z
  .strictObject({
    operationId: z.uuid(),
    characterId: id,
    branch: z.number().int().nonnegative(),
    sheetRevision: z.number().int().positive(),
    statistic: checkStatisticSchema,
    roll: z.number().int().min(1).max(20),
    modifier: z.number().int(),
    total: z.number().int(),
    difficulty: z.number().int().min(0).max(1000),
    outcome: z.enum(["success", "failure", "critical-success", "critical-failure"]),
  })
  .refine((r) => r.total === r.roll + r.modifier, "Invalid result total");
