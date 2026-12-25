import { z } from "zod";
export const monkStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  armor: z.enum(["none", "light", "medium", "heavy"]).default("none"),
  shield: z.boolean().default(false),
  load: z.enum(["light", "medium", "heavy"]).default("light"),
  healingUsed: z.number().int().nonnegative().default(0),
  stepUsed: z.boolean().default(false),
  emptyRoundsUsed: z.number().int().nonnegative().default(0),
  lastRecoveryDay: z.number().int().positive().optional(),
  bonusChoices: z.array(z.number().int().min(1).max(6)).max(3).default([]),
  originalCreatureType: z.string().min(1).max(128).optional(),
  emptyBody: z
    .strictObject({ encounterId: z.uuid(), expiresRound: z.number().int().positive() })
    .optional(),
});
