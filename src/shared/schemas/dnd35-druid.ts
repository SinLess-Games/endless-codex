import { z } from "zod";
const id = z.string().min(1).max(128),
  score = z.number().int().min(1).max(1000);
export const druidStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  shapeUsed: z.number().int().nonnegative(),
  elementalUsed: z.number().int().nonnegative(),
  exDruid: z.boolean().default(false),
  lastRecoveryDay: z.number().int().positive().optional(),
  prohibitedArmor: z.boolean().default(false),
  blockedUntilHour: z.number().int().nonnegative().default(0),
  gameHour: z.number().int().nonnegative().default(0),
  appearance: z.string().max(256).optional(),
  shape: z
    .strictObject({
      formId: id,
      expiresHour: z.number().int().positive(),
      originalPhysical: z.strictObject({ str: score, dex: score, con: score }),
      originalSize: z
        .enum([
          "fine",
          "diminutive",
          "tiny",
          "small",
          "medium",
          "large",
          "huge",
          "gargantuan",
          "colossal",
        ])
        .optional(),
      originalArmor: z.string().max(5000).optional(),
      originalAttacks: z.string().max(12000).optional(),
      originalSpeed: z.string().max(5000).optional(),
    })
    .optional(),
  companion: z
    .strictObject({
      id: z.uuid(),
      creatureId: id,
      adjustment: z.number().int().nonnegative(),
      currentHp: z.number().int().nonnegative(),
      maximumHp: z.number().int().positive(),
      tricks: z.array(id).max(20).default([]),
      temporaryHp: z.number().int().nonnegative().default(0),
      sharedEffects: z
        .array(
          z.strictObject({
            spellId: id,
            encounterId: z.uuid(),
            expiresRound: z.number().int().positive(),
            conditionId: id.optional(),
            modifier: z
              .strictObject({ statistic: id, type: id, amount: z.number().int() })
              .optional(),
            temporaryHp: z.number().int().nonnegative().optional(),
          }),
        )
        .max(64)
        .default([]),
      distanceFeet: z.number().int().min(0).max(10000).optional(),
      lastCareDay: z.number().int().positive().optional(),
      lastEncounterId: z.uuid().optional(),
      lastActedVersion: z.number().int().positive().optional(),
    })
    .optional(),
});
