import { z } from "zod";
export const barbarianStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  literacy: z.boolean(),
  usedRages: z.number().int().min(0).max(6),
  lastRecoveryDay: z.number().int().nonnegative().optional(),
  lastRageEncounter: z.uuid().optional(),
  rage: z
    .strictObject({
      encounterId: z.uuid(),
      expiresRound: z.number().int().positive(),
      abilityBonus: z.union([z.literal(4), z.literal(6), z.literal(8)]),
      willBonus: z.number().int().min(2).max(4),
      hpBonus: z.number().int().positive(),
    })
    .optional(),
  load: z.enum(["light", "medium", "heavy", "overloaded"]).default("light"),
  armor: z.enum(["none", "light", "medium", "heavy"]).default("none"),
});
