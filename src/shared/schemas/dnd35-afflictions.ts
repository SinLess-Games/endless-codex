import { z } from "zod";

// Fictional game mechanics only. The GM supplies a reviewed game stat profile,
// never a real substance, exposure protocol or diagnosis.
export const abilityDamageProfileSchema = z.strictObject({
  ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]),
  dice: z.number().int().min(1).max(8),
  sides: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(6),
    z.literal(8),
    z.literal(10),
    z.literal(12),
  ]),
});
export const afflictionProfileSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("poison"),
    dc: z.number().int().min(1).max(100),
    initial: abilityDamageProfileSchema.optional(),
    secondary: abilityDamageProfileSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal("disease"),
    magical: z.boolean().optional(),
    dc: z.number().int().min(1).max(100),
    incubationDays: z.number().int().min(1).max(30),
    damage: abilityDamageProfileSchema,
  }),
]);
export const afflictionStateSchema = z.strictObject({
  id: z.uuid(),
  profile: afflictionProfileSchema,
  nextTick: z.number().int().min(0).max(1000000),
  encounterId: z.uuid().optional(),
  consecutiveSuccesses: z.number().int().min(0).max(1),
});
export const classicAfflictionCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  action: z.enum(["expose", "advance", "cure", "resolve-soulbreaker"]),
  afflictionId: z.uuid(),
  profile: afflictionProfileSchema.optional(),
  elapsedRounds: z.number().int().min(1).max(10000).optional(),
  gameDay: z.number().int().min(0).max(999900).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
