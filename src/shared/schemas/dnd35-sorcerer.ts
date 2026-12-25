import { z } from "zod";
export const familiarKinds = [
  "bat",
  "cat",
  "hawk",
  "lizard",
  "owl",
  "rat",
  "raven",
  "snake-tiny-viper",
  "toad",
  "weasel",
] as const;
const whole = z.number().int().nonnegative();
export const familiarStateSchema = z.strictObject({
  id: z.uuid(),
  creatureId: z.enum(familiarKinds),
  currentHp: whole,
  maximumHp: z.number().int().positive(),
  temporaryHp: whole.default(0),
  distanceFeet: z.number().int().min(0).max(100000).default(0),
  language: z.string().min(1).max(128).optional(),
  lastScryDay: whole.default(0),
  sharedEffects: z
    .array(
      z.strictObject({
        spellId: z.string().min(1).max(128),
        encounterId: z.uuid(),
        expiresRound: whole,
        modifier: z
          .strictObject({ statistic: z.string(), type: z.string(), amount: z.number().int() })
          .optional(),
        temporaryHp: whole.optional(),
      }),
    )
    .max(64)
    .default([]),
  lastEncounterId: z.uuid().optional(),
  lastActedVersion: whole.optional(),
});
export const sorcererStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  lastSwapLevel: whole.optional(),
  lastLearningLevel: whole.optional(),
  armorFailure: whole.default(0),
  shieldFailure: whole.default(0),
  familiar: familiarStateSchema.optional(),
  lostFamiliar: familiarStateSchema.optional(),
  replacementAfterDay: whole.default(0),
  lastFamiliarLoss: z
    .strictObject({
      roll: z.number().int().min(1).max(20),
      modifier: z.number().int(),
      success: z.boolean(),
      experienceLost: whole,
    })
    .optional(),
});
