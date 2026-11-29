import { z } from "zod";

export const previewSystem = "original-preview" as const;
export const gmModes = ["human", "ai", "assisted"] as const;
export const controlModes = ["solo", "party", "hybrid"] as const;
export const combatModes = ["narrative", "tactical", "hybrid"] as const;
export const creationModes = ["guided", "manual", "ai"] as const;
const name = z.string().trim().min(1).max(80);
export const campaignDraftSchema = z.strictObject({
  name,
  system: z.literal(previewSystem),
  mode: z.enum(["quick", "advanced"]),
  gm: z.enum(gmModes),
  control: z.enum(controlModes),
  combat: z.enum(combatModes),
  world: z.string().max(1000),
  boundaries: z.string().max(500),
});
export type CampaignDraft = z.infer<typeof campaignDraftSchema>;
export type Campaign = CampaignDraft & { id: string; archived: boolean };
export const defaultCampaign = (): CampaignDraft => ({
  name: "",
  system: previewSystem,
  mode: "quick",
  gm: "human",
  control: "solo",
  combat: "narrative",
  world: "",
  boundaries: "",
});
export const attributeKeys = ["Strength", "Agility", "Mind", "Spirit"] as const;
export const characterDraftSchema = z.strictObject({
  name,
  campaignId: z.string().uuid(),
  mode: z.enum(creationModes),
  attributes: z.strictObject({
    Strength: z.number().int().min(1).max(20),
    Agility: z.number().int().min(1).max(20),
    Mind: z.number().int().min(1).max(20),
    Spirit: z.number().int().min(1).max(20),
  }),
  biography: z.string().max(2000),
});
export type CharacterDraft = z.infer<typeof characterDraftSchema>;
export type Character = CharacterDraft & { id: string; archived: boolean };
export const defaultCharacter = (campaignId: string): CharacterDraft => ({
  name: "",
  campaignId,
  mode: "guided",
  attributes: { Strength: 10, Agility: 10, Mind: 10, Spirit: 10 },
  biography: "",
});
export type AdventurePreview = { campaigns: Campaign[]; characters: Character[] };
export const emptyAdventure = (): AdventurePreview => ({ campaigns: [], characters: [] });
export function addCampaign(state: AdventurePreview, id: string, input: unknown): AdventurePreview {
  const draft = campaignDraftSchema.parse(input);
  if (state.campaigns.length >= 30 || state.campaigns.some((c) => c.id === id))
    throw new Error("Preview campaign limit");
  z.string().uuid().parse(id);
  return { ...state, campaigns: [...state.campaigns, { ...draft, id, archived: false }] };
}
export function addCharacter(
  state: AdventurePreview,
  id: string,
  input: unknown,
): AdventurePreview {
  const draft = characterDraftSchema.parse(input);
  if (draft.mode === "ai") throw new Error("AI generation is unavailable");
  if (!state.campaigns.some((c) => c.id === draft.campaignId && !c.archived))
    throw new Error("Choose an active campaign");
  if (state.characters.length >= 60 || state.characters.some((c) => c.id === id))
    throw new Error("Preview character limit");
  z.string().uuid().parse(id);
  return { ...state, characters: [...state.characters, { ...draft, id, archived: false }] };
}
export function archiveCampaign(
  state: AdventurePreview,
  id: string,
  archived: boolean,
): AdventurePreview {
  return {
    ...state,
    campaigns: state.campaigns.map((c) => (c.id === id ? { ...c, archived } : c)),
  };
}
export function archiveCharacter(
  state: AdventurePreview,
  id: string,
  archived: boolean,
): AdventurePreview {
  const c = state.characters.find((c) => c.id === id);
  if (!c || (!archived && !state.campaigns.some((p) => p.id === c.campaignId && !p.archived)))
    throw new Error("Restore the campaign first");
  return {
    ...state,
    characters: state.characters.map((c) => (c.id === id ? { ...c, archived } : c)),
  };
}
export function isCharacterActive(state: AdventurePreview, c: Character): boolean {
  return !c.archived && state.campaigns.some((p) => p.id === c.campaignId && !p.archived);
}
export function searchNamed<T extends { name: string }>(
  items: readonly T[],
  query: string,
  descending = false,
): T[] {
  return items
    .filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (descending ? -1 : 1) * a.name.localeCompare(b.name, "en"));
}
