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
export const familiarPointSchema = z.strictObject({
  x: z.number().int().min(-10000).max(10000),
  y: z.number().int().min(-10000).max(10000),
});
export const familiarStateSchema = z.strictObject({
  id: z.uuid(),
  creatureId: z.enum(familiarKinds),
  currentHp: whole,
  maximumHp: z.number().int().positive(),
  temporaryHp: whole.default(0),
  distanceFeet: z.number().int().min(0).max(100000).default(0),
  language: z.string().min(1).max(128).optional(),
  lastScryDay: whole.default(0),
  heldTouch: z
    .strictObject({
      spellId: z.string().min(1).max(128),
      spellRevision: z.number().int().positive(),
      level: z.number().int().min(0).max(9),
      casterLevel: z.number().int().positive(),
      score: z.number().int().min(1),
      resistanceBonus: z.number().int().default(0),
      saveBonus: z.number().int().default(0),
    })
    .optional(),
  lastCommunication: z
    .strictObject({
      mode: z.enum(["empathic", "master-speech", "kind-speech", "raven-speech"]),
      message: z.string().min(1).max(500),
      gameDay: z.number().int().positive(),
    })
    .optional(),
  lastResistance: z
    .strictObject({
      roll: z.number().int().min(1).max(20),
      casterLevel: z.number().int().positive(),
      resistance: whole,
      resisted: z.boolean(),
    })
    .optional(),
  position: familiarPointSchema.optional(),
  masterPosition: familiarPointSchema.optional(),
  lastMove: z.strictObject({ encounterId: z.uuid(), version: whole, feet: whole }).optional(),
  attached: z
    .strictObject({ targetId: z.string().min(1).max(128), encounterId: z.uuid() })
    .optional(),
  locationId: z.string().min(1).max(128).optional(),
  lastSkill: z
    .strictObject({
      skillId: z.string().min(1).max(128),
      roll: z.number().int().min(1).max(20),
      modifier: z.number().int(),
      dc: z.number().int().positive(),
      success: z.boolean(),
    })
    .optional(),
  lastScryLocation: z.string().min(1).max(128).optional(),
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
