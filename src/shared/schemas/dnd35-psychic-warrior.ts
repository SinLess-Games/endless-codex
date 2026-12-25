import { z } from "zod";
const id = z.string().min(1).max(128);
export const psychicWarriorStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  bonusChoices: z
    .array(
      z.strictObject({ level: z.number().int().min(1).max(20), featId: id, choice: id.optional() }),
    )
    .max(8)
    .default([]),
  lastRecoveryDay: z.number().int().nonnegative().optional(),
});
