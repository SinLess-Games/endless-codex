import { z } from "zod";
export const fighterStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  bonusChoices: z
    .array(
      z.strictObject({
        level: z.number().int().min(1).max(20),
        featId: z.string().min(1).max(128),
        choice: z.string().min(1).max(128).optional(),
      }),
    )
    .max(11)
    .default([]),
  stance: z
    .strictObject({
      encounterId: z.uuid(),
      version: z.number().int().positive(),
      round: z.number().int().positive(),
      expertise: z.number().int().min(1).max(5),
    })
    .optional(),
  dodgeTarget: z
    .strictObject({
      characterId: z.string().min(1).max(128),
      encounterId: z.uuid(),
      round: z.number().int().positive(),
    })
    .optional(),
});
