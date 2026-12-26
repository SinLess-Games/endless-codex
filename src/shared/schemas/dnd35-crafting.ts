import { z } from "zod";
const integer = z.number().int().min(0).max(99_999_999);
const identifier = z.string().min(1).max(128);
export const magicCraftProjectSchema = z.strictObject({
  id: z.uuid(),
  itemId: identifier,
  itemRevision: z.number().int().positive(),
  sourceId: identifier,
  totalDays: integer.min(1),
  workedDays: integer,
  lastDay: integer,
  craftExperience: integer,
  charges: z.number().int().min(1).max(50),
  upgradeEntryId: identifier.optional(),
  upgradeItemId: identifier.optional(),
  addEnchantment: z.boolean().optional(),
  mend: z.literal(true).optional(),
});
export const mundaneCraftProjectSchema = z.strictObject({
  id: z.uuid(),
  itemId: identifier,
  itemRevision: z.number().int().positive(),
  skillId: identifier,
  priceCopper: integer.min(1),
  difficulty: z.number().int().min(1).max(100),
  progressCopper: integer,
  qualityProgressCopper: integer.optional(),
  augmentedAlchemy: z.literal(true).optional(),
  materialsOwed: integer,
  lastDay: integer,
});
export const wondrousEnchantmentSchema = z.strictObject({
  id: z.uuid(),
  inventoryEntryId: identifier,
  baseItemId: identifier,
  recipeId: identifier,
  recipeRevision: z.number().int().positive(),
  priceCopper: integer.min(1),
  craftExperience: integer,
  effects: z.array(
    z.strictObject({
      statistic: identifier,
      type: identifier,
      amount: z.number().int().min(1).max(100),
    }),
  ),
});
