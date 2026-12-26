import { z } from "zod";
const whole = z.number().int().nonnegative();
export const paladinStateSchema = z.strictObject({
  level: z.number().int().min(1).max(20),
  fallen: z.boolean().default(false),
  smiteUsed: whole.default(0),
  healingUsed: whole.default(0),
  turningUsed: whole.default(0),
  diseaseUsed: whole.default(0),
  diseaseWeek: whole.default(0),
  lastRecoveryDay: whole.default(0),
  gameHour: whole.default(0),
  mountIdentity: z.uuid().optional(),
  scan: z
    .strictObject({
      areaId: z.string(),
      encounterId: z.uuid(),
      round: whole,
      stage: z.number().int().min(1).max(3),
    })
    .optional(),
  lastMountSave: z
    .strictObject({
      roll: z.number().int().min(1).max(20),
      modifier: z.number().int(),
      sharedBase: whole,
      success: z.boolean(),
      damage: whole,
    })
    .optional(),
  mountCommandUsed: whole.default(0),
  mountCalledDay: whole.default(0),
  mountLossDay: whole.optional(),
  mountLossLevel: whole.optional(),
  mount: z
    .strictObject({
      id: z.uuid(),
      kind: z.enum(["heavy-warhorse", "warpony"]),
      expiresHour: whole,
      currentHp: whole,
      maximumHp: z.number().int().positive(),
      temporaryHp: whole.default(0),
      distanceFeet: whole.default(0),
      mounted: z.boolean().default(false),
      position: z
        .strictObject({
          x: z.number().int().min(-10000).max(10000),
          y: z.number().int().min(-10000).max(10000),
        })
        .optional(),
      lastMove: z.strictObject({ encounterId: z.uuid(), version: whole, feet: whole }).optional(),
      lastCommand: z.strictObject({ encounterId: z.uuid(), version: whole }).optional(),
      lastEncounterId: z.uuid().optional(),
      lastActedVersion: whole.optional(),
      sharedEffects: z
        .array(
          z.strictObject({
            spellId: z.string().min(1).max(128),
            encounterId: z.uuid(),
            expiresRound: whole,
            modifier: z
              .strictObject({ statistic: z.string(), type: z.string(), amount: z.number().int() })
              .optional(),
            temporaryHp: whole.optional(),
          }),
        )
        .max(64)
        .default([]),
    })
    .optional(),
});
