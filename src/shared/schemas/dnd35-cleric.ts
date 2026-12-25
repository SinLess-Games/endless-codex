import { z } from "zod";
export const clericDomains = [
  "air",
  "animal",
  "chaos",
  "death",
  "destruction",
  "earth",
  "evil",
  "fire",
  "good",
  "healing",
  "knowledge",
  "law",
  "luck",
  "magic",
  "plant",
  "protection",
  "strength",
  "sun",
  "travel",
  "trickery",
  "war",
  "water",
] as const;
export const clericAlignment = z.enum(["lg", "ng", "cg", "ln", "n", "cn", "le", "ne", "ce"]);
export const clericStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  domains: z.tuple([z.enum(clericDomains), z.enum(clericDomains)]),
  patronAlignment: clericAlignment.optional(),
  patronDomains: z.array(z.enum(clericDomains)).max(22).optional(),
  conversion: z.enum(["cure", "inflict"]),
  turningUsed: z.number().int().nonnegative(),
  lastRecoveryDay: z.number().int().positive().optional(),
  exCleric: z.boolean().default(false),
  prayerHour: z.number().int().min(0).max(23),
  domainUses: z.partialRecord(z.enum(clericDomains), z.number().int().nonnegative()).default({}),
  command: z
    .array(
      z.strictObject({
        characterId: z.string().min(1).max(128),
        channel: z.enum(["undead", "air", "earth", "fire", "water", "plant"]),
        hitDice: z.number().int().positive(),
      }),
    )
    .max(64)
    .default([]),
  strength: z
    .strictObject({ encounterId: z.uuid(), expiresRound: z.number().int().positive() })
    .optional(),
  travel: z
    .strictObject({ encounterId: z.uuid(), expiresRound: z.number().int().positive() })
    .optional(),
  animalSpeechThroughMinute: z.number().int().nonnegative().optional(),
  destructionReady: z.boolean().default(false),
  luckReady: z.boolean().default(false),
  favoredWeapon: z.string().min(1).max(128).optional(),
});
