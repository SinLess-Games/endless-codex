import { z } from "zod";

export const previewSystem = "original-preview" as const;
export const gmModes = ["human", "ai", "assisted"] as const;
export const controlModes = ["solo", "party", "hybrid"] as const;
export const combatModes = ["narrative", "tactical", "hybrid"] as const;
export const creationModes = ["guided", "manual", "ai"] as const;
const name = z.string().trim().min(1).max(80);
export const campaignTopics = [
  "violence",
  "horror",
  "language",
  "romance",
  "characterDeath",
  "psychologicalThemes",
] as const;
const boundary = z.enum(["inherit", "avoid", "fade", "standard"]);
export const defaultOverrides = () =>
  ({
    violence: "inherit",
    horror: "inherit",
    language: "inherit",
    romance: "inherit",
    characterDeath: "inherit",
    psychologicalThemes: "inherit",
  }) as const;

export const campaignDraftSchema = z.strictObject({
  name,
  system: z.literal(previewSystem),
  mode: z.enum(["quick", "advanced"]),
  gm: z.enum(gmModes),
  control: z.enum(controlModes),
  combat: z.enum(combatModes),
  world: z.string().max(1000),
  boundaries: z.string().max(500),
  story: z.string().max(1000),
  difficulty: z.enum(["relaxed", "standard", "challenging"]),
  houseRules: z.string().max(1500),
  gmInstructions: z.string().max(1000),
  contentOverrides: z.strictObject({
    violence: boundary,
    horror: boundary,
    language: boundary,
    romance: boundary,
    characterDeath: boundary,
    psychologicalThemes: boundary,
  }),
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
  story: "",
  difficulty: "standard",
  houseRules: "",
  gmInstructions: "",
  contentOverrides: defaultOverrides(),
});
export const attributeKeys = ["Strength", "Agility", "Mind", "Spirit"] as const;
// Original interface vocabulary only; this definition is not a game engine.
export const sheetDefinition = {
  id: previewSystem,
  version: 1,
  name: "Original interface fixture",
  attributes: attributeKeys,
  sections: [
    "attributes",
    "biography",
    "skills",
    "abilities",
    "combat",
    "equipment",
    "spells",
    "relationships",
    "progression",
    "conditions",
  ],
} as const;
export function resolveSheetDefinition(system: string) {
  return system === sheetDefinition.id ? sheetDefinition : null;
}
export const skillKeys = [
  "Athletics",
  "Awareness",
  "Craft",
  "Influence",
  "Lore",
  "Stealth",
] as const;
const skillValue = z.number().int().min(0).max(10);
const notes = z.string().max(1000);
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
  concept: z.string().max(120),
  skills: z.strictObject({
    Athletics: skillValue,
    Awareness: skillValue,
    Craft: skillValue,
    Influence: skillValue,
    Lore: skillValue,
    Stealth: skillValue,
  }),
  abilities: notes,
  equipment: notes,
  spells: notes,
  relationships: notes,
  progression: notes,
  conditions: notes,
  combatNotes: notes,
});
export type CharacterDraft = z.infer<typeof characterDraftSchema>;
export type Character = CharacterDraft & { id: string; archived: boolean };
export const defaultCharacter = (campaignId: string): CharacterDraft => ({
  name: "",
  campaignId,
  mode: "guided",
  attributes: { Strength: 10, Agility: 10, Mind: 10, Spirit: 10 },
  biography: "",
  concept: "",
  skills: { Athletics: 0, Awareness: 0, Craft: 0, Influence: 0, Lore: 0, Stealth: 0 },
  abilities: "",
  equipment: "",
  spells: "",
  relationships: "",
  progression: "",
  conditions: "",
  combatNotes: "",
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

export function campaignDraft(record: Campaign): CampaignDraft {
  const { id, archived, ...draft } = record;
  void id;
  void archived;
  return campaignDraftSchema.parse(draft);
}
export function characterDraft(record: Character): CharacterDraft {
  const { id, archived, ...draft } = record;
  void id;
  void archived;
  return characterDraftSchema.parse(draft);
}
export function updateCampaign(
  state: AdventurePreview,
  id: string,
  input: unknown,
): AdventurePreview {
  const current = state.campaigns.find((c) => c.id === id && !c.archived);
  if (!current) throw new Error("Choose an active campaign");
  const draft = campaignDraftSchema.parse(input);
  if (draft.system !== current.system) throw new Error("System changes require migration");
  return {
    ...state,
    campaigns: state.campaigns.map((c) => (c.id === id ? { ...draft, id, archived: false } : c)),
  };
}
export function updateCharacter(
  state: AdventurePreview,
  id: string,
  input: unknown,
): AdventurePreview {
  const current = state.characters.find((c) => c.id === id && isCharacterActive(state, c));
  if (!current) throw new Error("Choose an active character");
  const draft = characterDraftSchema.parse(input);
  if (draft.campaignId !== current.campaignId || draft.mode === "ai")
    throw new Error("Cannot transfer or generate this character");
  return {
    ...state,
    characters: state.characters.map((c) => (c.id === id ? { ...draft, id, archived: false } : c)),
  };
}
export const guidedConcepts = ["explorer", "scholar", "guardian"] as const;
export function applyGuidedConcept(
  draft: CharacterDraft,
  concept: (typeof guidedConcepts)[number],
): CharacterDraft {
  const examples = {
    explorer: { Strength: 10, Agility: 14, Mind: 10, Spirit: 8 },
    scholar: { Strength: 8, Agility: 10, Mind: 14, Spirit: 10 },
    guardian: { Strength: 14, Agility: 8, Mind: 10, Spirit: 10 },
  };
  if (!Object.hasOwn(examples, concept)) throw new Error("Unknown guided example");
  return { ...draft, attributes: { ...examples[concept] }, concept };
}
export function exportCharacterSheet(character: Character, campaign: Campaign): string {
  if (character.campaignId !== campaign.id || !resolveSheetDefinition(campaign.system))
    throw new Error("Campaign or system mismatch");
  return JSON.stringify(
    {
      version: 1,
      kind: "non-playable-character-preview",
      system: { id: sheetDefinition.id, version: sheetDefinition.version },
      campaign: campaign.name,
      character: characterDraft(character),
    },
    null,
    2,
  );
}
