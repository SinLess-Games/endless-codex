import { describe, it, expect } from "vitest";
import {
  emptyAdventure,
  defaultCampaign,
  defaultCharacter,
  addCampaign,
  addCharacter,
  archiveCampaign,
  archiveCharacter,
  updateCampaign,
  updateCharacter,
  campaignDraft,
  characterDraft,
  campaignDraftSchema,
  characterDraftSchema,
  applyGuidedConcept,
  resolveSheetDefinition,
  exportCharacterSheet,
} from "@/ui/adventure/preview-model";
const campaignId = "11111111-1111-4111-8111-111111111111";
const otherId = "33333333-3333-4333-8333-333333333333";
const characterId = "22222222-2222-4222-8222-222222222222";
function fixture() {
  let state = addCampaign(emptyAdventure(), campaignId, { ...defaultCampaign(), name: "Lantern" });
  state = addCampaign(state, otherId, { ...defaultCampaign(), name: "Other" });
  return addCharacter(state, characterId, { ...defaultCharacter(campaignId), name: "Traveler" });
}
describe("campaign and character editor", () => {
  it("updates configuration without changing IDs, associations or the original record", () => {
    const original = fixture();
    const state = updateCampaign(original, campaignId, {
      ...campaignDraft(original.campaigns[0]),
      name: "Updated",
      difficulty: "challenging",
      contentOverrides: { ...defaultCampaign().contentOverrides, horror: "avoid" },
    });
    expect(state.campaigns[0]).toMatchObject({
      id: campaignId,
      name: "Updated",
      difficulty: "challenging",
      contentOverrides: { horror: "avoid" },
    });
    expect(original.campaigns[0].name).toBe("Lantern");
    expect(state.characters).toEqual(original.characters);
    expect(() =>
      updateCampaign(state, campaignId, { ...campaignDraft(state.campaigns[0]), system: "other" }),
    ).toThrow();
    expect(() =>
      updateCampaign(
        archiveCampaign(state, campaignId, true),
        campaignId,
        campaignDraft(state.campaigns[0]),
      ),
    ).toThrow();
    expect(() => updateCampaign(state, "missing", campaignDraft(state.campaigns[0]))).toThrow();
  });
  it("edits character sheet fields but refuses transfer, generation, inactive or unknown records", () => {
    const original = fixture();
    const draft = characterDraft(original.characters[0]);
    const state = updateCharacter(original, characterId, {
      ...draft,
      skills: { ...draft.skills, Lore: 7 },
      abilities: "Original note",
    });
    expect(state.characters[0]).toMatchObject({
      id: characterId,
      campaignId,
      skills: { Lore: 7 },
      abilities: "Original note",
    });
    expect(original.characters[0].skills.Lore).toBe(0);
    for (const invalid of [
      { ...draft, campaignId: otherId },
      { ...draft, mode: "ai" },
      { ...draft, skills: { ...draft.skills, Lore: 11 } },
      { ...draft, conditions: "x".repeat(1001) },
    ])
      expect(() => updateCharacter(state, characterId, invalid)).toThrow();
    expect(() =>
      updateCharacter(archiveCampaign(state, campaignId, true), characterId, draft),
    ).toThrow();
    expect(() =>
      updateCharacter(archiveCharacter(state, characterId, true), characterId, draft),
    ).toThrow();
    expect(() => updateCharacter(state, "missing", draft)).toThrow();
  });
  it("provides optional guided examples without changing identity or applying rules", () => {
    const original = { ...defaultCharacter(campaignId), name: "Unfinished" };
    const scholar = applyGuidedConcept(original, "scholar");
    expect(scholar).toMatchObject({
      name: "Unfinished",
      campaignId,
      concept: "scholar",
      attributes: { Mind: 14 },
    });
    expect(characterDraftSchema.safeParse(scholar).success).toBe(true);
    expect(original.attributes.Mind).toBe(10);
    expect(
      campaignDraftSchema.safeParse({
        ...defaultCampaign(),
        name: "Test",
        contentOverrides: { ...defaultCampaign().contentOverrides, horror: "unknown" },
      }).success,
    ).toBe(false);
  });
  it("fails closed for unknown definitions and exports only a labeled versioned preview", () => {
    const state = fixture();
    const c = state.characters[0];
    expect(resolveSheetDefinition("original-preview")?.sections).toHaveLength(10);
    expect(resolveSheetDefinition("unknown")).toBeNull();
    const exported = JSON.parse(exportCharacterSheet(c, state.campaigns[0]));
    expect(exported).toMatchObject({
      kind: "non-playable-character-preview",
      version: 1,
      system: { id: "original-preview", version: 1 },
      character: { name: "Traveler", campaignId },
    });
    expect(exported.character.id).toBeUndefined();
    expect(() => exportCharacterSheet(c, state.campaigns[1])).toThrow();
  });
});
