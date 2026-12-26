import { z } from "zod";
const integer = z.number().int().min(0).max(99_999_999);
const identifier = z.string().min(1).max(128);
export const psionicCraftRecipeSchema = z.strictObject({
  category: z.enum(["cognizance-crystal", "dorje", "psicrown", "arms-and-armor", "construct"]),
  marketCopper: integer.min(1),
  basePriceCopper: integer.min(1).optional(),
  constructHp: integer.min(1).optional(),
  baseItemId: identifier.optional(),
  minimumManifester: z.number().int().min(1).max(200),
  capacity: z.number().int().min(1).max(2000).optional(),
  powers: z
    .array(
      z.strictObject({
        id: identifier,
        level: z.number().int().min(1).max(9),
        points: z.number().int().min(1).max(200),
        xp: integer.default(0),
      }),
    )
    .max(16),
  extraMaterialCopper: integer.default(0),
  extraExperience: integer.default(0),
});
