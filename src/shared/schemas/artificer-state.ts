import { z } from "zod";
export const artificerStateSchema = z.strictObject({
  discipline: z.enum(["arcane", "alchemy"]),
  specialty: z.enum(["runesmith", "construct-engineer", "alchemist"]),
  level: z.number().int().min(1).max(20),
  craftExperience: z.number().int().min(0).max(5000),
  workshopDay: z.number().int().nonnegative().optional(),
  sockets: z
    .array(
      z.strictObject({
        inventoryEntryId: z.string().min(1).max(128),
        statistic: z.enum([
          "armorClass.normal",
          "armorClass.touch",
          "save.fortitude",
          "save.reflex",
          "save.will",
        ]),
        expiresDay: z.number().int().positive(),
      }),
    )
    .max(4)
    .optional(),
  appraisalAttempts: z
    .array(
      z.strictObject({
        inventoryEntryId: z.string().min(1).max(128),
        day: z.number().int().positive(),
      }),
    )
    .max(128)
    .optional(),
  appraisals: z.array(z.string().min(1).max(128)).max(128).optional(),
  movedSocketDay: z.number().int().nonnegative().optional(),
  repairedDay: z.number().int().nonnegative().optional(),
  masterworkFamily: z.enum(["potion", "wand"]).optional(),
  crafted: z
    .array(
      z.strictObject({
        inventoryEntryId: z.string().min(1).max(128),
        craftExperience: z.number().int().nonnegative(),
        itemId: z.string().min(1).max(128),
        maximumCharges: z.number().int().positive(),
      }),
    )
    .max(500),
});
