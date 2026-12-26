import { z } from "zod";
export const bardSongIds = [
  "countersong",
  "fascinate",
  "inspire-courage",
  "inspire-competence",
  "suggestion",
  "inspire-greatness",
  "song-of-freedom",
  "inspire-heroics",
  "mass-suggestion",
  "deafening-song",
] as const;
const id = z.string().min(1).max(128);
export const bardStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  musicUsed: z.number().int().min(0).max(20),
  lastRecoveryDay: z.number().int().nonnegative().optional(),
  lastSwapLevel: z.number().int().positive().optional(),
  armor: z.enum(["none", "light", "medium", "heavy"]).default("none"),
  shieldFailure: z.number().int().min(0).max(100).default(0),
  armorFailure: z.number().int().min(0).max(100).default(0),
  active: z
    .strictObject({
      id: z.uuid(),
      song: z.enum(bardSongIds),
      encounterId: z.uuid().optional(),
      startRound: z.number().int().nonnegative(),
      expiresRound: z.number().int().positive(),
      performSkill: id,
      targetIds: z.array(id).max(20),
      lastRound: z.number().int().nonnegative(),
      check: z.number().int().optional(),
      skillId: id.optional(),
    })
    .optional(),
});
export const bardEffectSchema = z.strictObject({
  id: z.uuid(),
  sourceCharacterId: id,
  song: z.enum(bardSongIds),
  encounterId: z.uuid().optional(),
  expiresRound: z.number().int().positive(),
  amount: z.number().int().min(0).max(100),
  skillId: id.optional(),
  check: z.number().int().optional(),
  bonusHitDice: z.number().int().min(0).max(2).optional(),
  temporaryHp: z.number().int().nonnegative().optional(),
});
