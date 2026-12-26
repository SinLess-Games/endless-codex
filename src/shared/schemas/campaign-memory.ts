import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
export const memoryKindSchema = z.enum([
  "story-event",
  "decision",
  "quest",
  "conversation",
  "location",
  "npc",
  "faction",
  "relationship",
  "achievement",
  "promise",
  "character-history",
  "world-fact",
]);
export const campaignMemoryDraftSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  key: id,
  kind: memoryKindSchema,
  audience: z.enum(["party", "owner"]),
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(1000),
  characterId: id.optional(),
});
export type CampaignMemoryDraft = z.infer<typeof campaignMemoryDraftSchema>;
export const campaignMemorySchema = campaignMemoryDraftSchema.extend({
  campaignId: id,
  sequence: z.number().int().positive(),
  branch: z.number().int().nonnegative(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  recordedAt: z.number().int().positive(),
});
export type CampaignMemory = z.infer<typeof campaignMemorySchema>;
