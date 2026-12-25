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
  portableWorkshop: z.boolean().optional(),
  projectHoursDay: z.number().int().nonnegative().optional(),
  projectHoursUsed: z.number().int().min(0).max(8).optional(),
  projects: z
    .array(
      z.strictObject({
        id: z.uuid(),
        family: z.enum(["potion", "wand"]),
        requiredHours: z.number().int().min(8).max(8000),
        hours: z.number().int().nonnegative(),
        calibrated: z.boolean().optional(),
        status: z.enum(["active", "completed", "failed", "claimed"]),
      }),
    )
    .max(32)
    .optional(),
  construct: z
    .strictObject({
      id: z.uuid(),
      currentHp: z.number().int().nonnegative(),
      maximumHp: z.number().int().positive(),
      modules: z.array(z.enum(["scout", "porter", "ward"])).max(2),
      lastActedVersion: z.number().int().positive().optional(),
      lastEncounterId: z.uuid().optional(),
      lastUtilityDay: z.number().int().nonnegative().optional(),
      active: z.boolean(),
    })
    .optional(),
  objectHealth: z
    .array(
      z.strictObject({
        inventoryEntryId: z.string().min(1).max(128),
        currentHp: z.number().int().nonnegative(),
        maximumHp: z.number().int().positive(),
      }),
    )
    .max(128)
    .optional(),
  voucherDay: z.number().int().nonnegative().optional(),
  alchemyConvertedDay: z.number().int().nonnegative().optional(),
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
