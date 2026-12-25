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
});
