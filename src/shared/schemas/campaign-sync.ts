import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);

/** A marker is only a refresh hint, never an authorization or a write revision. */
export const campaignSyncScopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("campaign"), campaignId: id }),
  z.strictObject({ kind: z.literal("character"), campaignId: id, characterId: id }),
]);
export const campaignSyncStateSchema = z.strictObject({
  version: z.literal(1),
  marker: z.string().regex(/^[0-9a-f]{64}$/),
});
export type CampaignSyncScope = z.infer<typeof campaignSyncScopeSchema>;

const nativeClient = z.enum(["endless-codex-android", "endless-codex-desktop"]);
const nativeRequest = z.union([
  z.strictObject({ kind: z.literal("list-campaigns") }),
  z.strictObject({ kind: z.literal("list-characters"), campaignId: id }),
  campaignSyncScopeSchema,
]);
export const nativeCampaignSyncRequestSchema = z.strictObject({
  clientId: nativeClient,
  request: nativeRequest,
});
export type NativeCampaignSyncRequest = z.infer<typeof nativeCampaignSyncRequestSchema>["request"];
export const nativeCampaignSyncListSchema = z.strictObject({
  items: z.array(z.strictObject({ id, name: z.string() })).max(50),
  hasMore: z.boolean(),
});
