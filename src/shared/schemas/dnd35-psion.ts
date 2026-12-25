import { z } from "zod";
export const psionDisciplines = [
  "clairsentience",
  "metacreativity",
  "psychokinesis",
  "psychometabolism",
  "psychoportation",
  "telepathy",
] as const;
export const psicrystalPersonalities = [
  "artiste",
  "bully",
  "coward",
  "friendly",
  "hero",
  "liar",
  "meticulous",
  "nimble",
  "observant",
  "poised",
  "resolved",
  "sage",
  "single-minded",
  "sneaky",
  "sympathetic",
] as const;
const id = z.string().min(1).max(128);
export const crystalPointSchema = z.strictObject({
  x: z.number().int().min(-10000).max(10000),
  y: z.number().int().min(-10000).max(10000),
});
const die = z.number().int().min(1).max(20);
export const psionStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  discipline: z.enum(psionDisciplines),
  bonusChoices: z
    .array(
      z.strictObject({ level: z.number().int().min(1).max(20), featId: id, choice: id.optional() }),
    )
    .max(5)
    .default([]),
  lastRecoveryDay: z.number().int().nonnegative().optional(),
  psicrystal: z
    .strictObject({
      personality: z.enum(psicrystalPersonalities),
      knowledgeSkill: id.optional(),
      language: id,
      distanceFeet: z.number().int().min(0).max(1000000),
      currentHp: z.number().int().min(0).max(1000000),
      propulsionDay: z.number().int().nonnegative().optional(),
      flightDay: z.number().int().nonnegative().optional(),
      lastSightDay: z.number().int().nonnegative().optional(),
      location: id.optional(),
      focus: z.boolean().optional(),
      position: crystalPointSchema.optional(),
      masterPosition: crystalPointSchema.optional(),
      move: z
        .strictObject({
          encounterId: z.uuid(),
          version: z.number().int().positive(),
          feet: z.number().int().min(0).max(100),
        })
        .optional(),
      lastActed: z
        .strictObject({ encounterId: z.uuid(), version: z.number().int().positive() })
        .optional(),
      lastSkill: z
        .strictObject({
          skillId: id,
          roll: die,
          modifier: z.number().int(),
          dc: z.number().int(),
          success: z.boolean(),
        })
        .optional(),
      lastSave: z
        .strictObject({
          kind: z.enum(["fortitude", "reflex", "will"]),
          roll: die.optional(),
          modifier: z.number().int(),
          success: z.boolean(),
          immune: z.boolean(),
          damage: z.number().int().nonnegative(),
        })
        .optional(),
      lastResistance: z
        .strictObject({
          roll: die,
          manifesterLevel: z.number().int().positive(),
          resisted: z.boolean(),
        })
        .optional(),
      lastCommunication: z
        .strictObject({
          mode: z.enum(["link", "speech"]),
          message: z.string().min(1).max(500),
          target: id.optional(),
        })
        .optional(),
      temporaryHp: z.number().int().nonnegative().optional(),
      vigor: z
        .strictObject({
          encounterId: z.uuid(),
          expiresRound: z.number().int().positive(),
          shared: z.boolean(),
        })
        .optional(),
      heldTouch: z
        .strictObject({
          powerId: z.literal("srd35-power-dissipating-touch"),
          points: z.number().int().min(1).max(20),
        })
        .optional(),
      lastPower: z.strictObject({ powerId: id, amount: z.number().int().nonnegative() }).optional(),
    })
    .optional(),
});
