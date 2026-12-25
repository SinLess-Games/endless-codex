import { z } from "zod";
import { animalCompanionStateSchema } from "./dnd35-druid";
export const rangerEnemies = [
  "aberration",
  "animal",
  "construct",
  "dragon",
  "elemental",
  "fey",
  "giant",
  "magical-beast",
  "monstrous-humanoid",
  "ooze",
  "plant",
  "undead",
  "vermin",
  ...[
    "aquatic",
    "dwarf",
    "elf",
    "goblinoid",
    "gnoll",
    "gnome",
    "halfling",
    "human",
    "orc",
    "reptilian",
  ].map((x) => "humanoid-" + x),
  ...["air", "chaotic", "earth", "evil", "fire", "good", "lawful", "native", "water"].map(
    (x) => "outsider-" + x,
  ),
] as const;
export const rangerStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  enemies: z
    .array(z.strictObject({ id: z.enum(rangerEnemies), bonus: z.number().int().min(2).max(10) }))
    .max(5),
  style: z.enum(["archery", "two-weapon"]).optional(),
  armor: z.enum(["none", "light", "medium", "heavy"]).default("none"),
  companion: animalCompanionStateSchema.optional(),
  lastCompanionSave: z
    .strictObject({
      roll: z.number().int().min(1).max(20),
      modifier: z.number().int(),
      success: z.boolean(),
      damage: z.number().int().nonnegative(),
    })
    .optional(),
  position: z
    .strictObject({
      x: z.number().int().min(-10000).max(10000),
      y: z.number().int().min(-10000).max(10000),
    })
    .optional(),
  lastMove: z
    .strictObject({
      encounterId: z.uuid(),
      version: z.number().int().positive(),
      feet: z.number().int().nonnegative(),
    })
    .optional(),
});
