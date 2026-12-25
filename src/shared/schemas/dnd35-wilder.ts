import { z } from "zod";
const timed = z.strictObject({
  encounterId: z.uuid(),
  expiresVersion: z.number().int().positive(),
});
export const wilderStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  lastRecoveryDay: z.number().int().nonnegative().optional(),
  euphoria: timed.extend({ bonus: z.number().int().min(1).max(3) }).optional(),
  enervation: timed.optional(),
  volatileLowered: timed.optional(),
  lastSurge: z
    .strictObject({
      intensity: z.number().int().min(1).max(6),
      roll: z.number().int().min(1).max(100),
      enervated: z.boolean(),
      pointsLost: z.number().int().nonnegative(),
    })
    .optional(),
});
