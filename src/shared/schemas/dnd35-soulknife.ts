import { z } from "zod";
export const mindBladeShapes = ["shortsword", "longsword", "bastard-sword", "split"] as const;
export const mindBladeProperties = [
  "defending",
  "keen",
  "lucky",
  "mighty-cleaving",
  "psychokinetic",
  "sundering",
  "vicious",
  "collision",
  "mindcrusher",
  "psychokinetic-burst",
  "suppression",
  "wounding",
  "bodyfeeder",
  "mindfeeder",
  "soulbreaker",
] as const;
const turn = z.strictObject({
  encounterId: z.uuid(),
  round: z.number().int().positive(),
  version: z.number().int().positive(),
});
export const soulknifeStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  armor: z.enum(["none", "light", "medium", "heavy"]).default("none"),
  shape: z.enum(mindBladeShapes).default("shortsword"),
  manifested: z.boolean().default(false),
  properties: z.array(z.enum(mindBladeProperties)).max(4).default([]),
  charge: z
    .strictObject({
      dice: z.number().int().min(0).max(5),
      ability: z.enum(["int", "wis", "cha"]).optional(),
      abilityDamage: z.number().int().min(0).max(5),
    })
    .optional(),
  lastDraw: turn.optional(),
  lastMoveAction: turn.optional(),
  nullField: z
    .strictObject({
      encounterId: z.uuid(),
      expiresRound: z.number().int().positive(),
      success: z.boolean(),
    })
    .optional(),
});
