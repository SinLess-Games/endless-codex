import { z } from "zod";
import { sorcererStateSchema } from "./dnd35-sorcerer";
export const wizardSchools = [
  "abjuration",
  "conjuration",
  "divination",
  "enchantment",
  "evocation",
  "illusion",
  "necromancy",
  "transmutation",
] as const;
export const wizardStateSchema = sorcererStateSchema.extend({
  variant: z.literal("school-savant").optional(),
  unboundEntries: z
    .array(
      z.strictObject({
        spellId: z.string().min(1).max(128),
        level: z.number().int().min(0).max(9),
      }),
    )
    .max(512)
    .optional(),
  books: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(128),
        entries: z
          .array(
            z.strictObject({
              spellId: z.string().min(1).max(128),
              level: z.number().int().min(0).max(9),
            }),
          )
          .max(100),
      }),
    )
    .max(64)
    .optional(),
  specialization: z.enum(wizardSchools).optional(),
  prohibitedSchools: z.array(z.enum(wizardSchools)).max(2).default([]),
  freeSpells: z
    .array(
      z.strictObject({
        level: z.number().int().min(1).max(20),
        remaining: z.number().int().nonnegative(),
        maximumRank: z.number().int().min(1).max(9),
      }),
    )
    .max(20)
    .default([]),
  bonusChoices: z
    .array(
      z.strictObject({
        level: z.number().int().positive(),
        featId: z.string().min(1).max(128),
        mastered: z.array(z.string().min(1).max(128)).max(100).optional(),
      }),
    )
    .max(4)
    .default([]),
  spellMastery: z.array(z.string().min(1).max(128)).max(100).default([]),
  lastCopy: z
    .strictObject({
      spellId: z.string().min(1).max(128),
      roll: z.number().int().min(1).max(20),
      modifier: z.number().int(),
      dc: z.number().int(),
      success: z.boolean(),
      gameDay: z.number().int().positive(),
    })
    .optional(),
  copyFailures: z
    .array(
      z.strictObject({
        spellId: z.string().min(1).max(128),
        rankHalves: z.number().int().nonnegative(),
      }),
    )
    .max(512)
    .default([]),
});
