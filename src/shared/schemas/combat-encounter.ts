import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
const revision = z.number().int().min(0).max(2147483646);
const participant = z.strictObject({ characterId: id, sheetRevision: z.number().int().positive() });
export const encounterStartSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: revision,
  expectedVersion: revision,
  participants: z.array(participant).min(2).max(20),
});
export const encounterTransitionSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: revision,
  expectedVersion: revision,
  action: z.enum(["advance", "end"]),
});
export const initiativeEntrySchema = participant.extend({
  roll: z.number().int().min(1).max(20),
  modifier: z.number().int(),
  total: z.number().int(),
});
export const encounterStateSchema = z.strictObject({
  operationId: z.uuid(),
  transitionNonce: z.uuid().optional(),
  encounterId: z.uuid(),
  branch: revision,
  version: revision,
  round: z.number().int().positive(),
  turn: z.number().int().nonnegative(),
  status: z.enum(["active", "ended"]),
  order: z.array(initiativeEntrySchema).min(2).max(20),
});
export type EncounterState = z.infer<typeof encounterStateSchema>;
