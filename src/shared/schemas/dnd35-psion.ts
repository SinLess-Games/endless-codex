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
    })
    .optional(),
});
