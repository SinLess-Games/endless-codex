import { describe, it, expect } from "vitest";
import {
  emptyAdventure,
  defaultCampaign,
  defaultCharacter,
  addCampaign,
  addCharacter,
  archiveCampaign,
  archiveCharacter,
  isCharacterActive,
  searchNamed,
  campaignDraftSchema,
  characterDraftSchema,
} from "@/ui/adventure/preview-model";
import {
  previewRoll,
  appendEntry,
  chooseDemo,
  entrySchema,
  type PreviewEntry,
} from "@/ui/adventure/gameplay-model";
import {
  defaultSettings,
  settingsSchema,
  mediaPreset,
  loadSettings,
  saveSettings,
  settingsKey,
  translate,
  formatCount,
} from "@/ui/settings/settings-model";
import { findHelp } from "@/ui/support/help-topics";

const campaignId = "11111111-1111-4111-8111-111111111111";
const characterId = "22222222-2222-4222-8222-222222222222";
describe("campaign and character preview boundaries", () => {
  it("validates campaign modes and refuses unsupported systems and extra data", () => {
    const draft = { ...defaultCampaign(), name: "First campaign" };
    expect(campaignDraftSchema.safeParse(draft).success).toBe(true);
    for (const bad of [
      { ...draft, system: "systemless" },
      { ...draft, name: " " },
      { ...draft, gm: "untrusted" },
      { ...draft, ownerId: "private" },
    ])
      expect(campaignDraftSchema.safeParse(bad).success).toBe(false);
    const state = addCampaign(emptyAdventure(), campaignId, draft);
    expect(() => addCampaign(state, campaignId, draft)).toThrow();
    expect(() => addCampaign(state, "not-a-uuid", draft)).toThrow();
  });
  it("requires exactly one active campaign and rejects AI generation", () => {
    const draft = { ...defaultCharacter(campaignId), name: "Lantern" };
    expect(() => addCharacter(emptyAdventure(), characterId, draft)).toThrow();
    const state = addCampaign(emptyAdventure(), campaignId, {
      ...defaultCampaign(),
      name: "First campaign",
    });
    expect(() => addCharacter(state, characterId, { ...draft, mode: "ai" })).toThrow();
    expect(
      characterDraftSchema.safeParse({ ...draft, attributes: { ...draft.attributes, Mind: 21 } })
        .success,
    ).toBe(false);
    const both = addCharacter(state, characterId, draft);
    expect(both.characters[0].campaignId).toBe(campaignId);
    expect(() => addCharacter(both, characterId, draft)).toThrow();
    expect(state.characters).toHaveLength(0);
  });
  it("keeps archived campaign characters inactive and restores independently archived characters only explicitly", () => {
    let state = addCampaign(emptyAdventure(), campaignId, {
      ...defaultCampaign(),
      name: "First campaign",
    });
    state = addCharacter(state, characterId, { ...defaultCharacter(campaignId), name: "Lantern" });
    state = archiveCampaign(state, campaignId, true);
    expect(isCharacterActive(state, state.characters[0])).toBe(false);
    expect(() => archiveCharacter(state, characterId, false)).toThrow();
    state = archiveCharacter(state, characterId, true);
    state = archiveCampaign(state, campaignId, false);
    expect(isCharacterActive(state, state.characters[0])).toBe(false);
    state = archiveCharacter(state, characterId, false);
    expect(isCharacterActive(state, state.characters[0])).toBe(true);
  });
  it("filters and sorts names without modifying the input", () => {
    const rows = [{ name: "Zebra" }, { name: "Atlas" }, { name: "Azure" }];
    expect(searchNamed(rows, " a ").map((x) => x.name)).toEqual(["Atlas", "Azure", "Zebra"]);
    expect(searchNamed(rows, "a", true)[0].name).toBe("Zebra");
    expect(rows[0].name).toBe("Zebra");
  });
});
describe("non-authoritative gameplay", () => {
  it("validates and bounds dice results", () => {
    expect(previewRoll({ count: 2, sides: 20 }, () => 0)).toEqual([1, 1]);
    expect(previewRoll({ count: 1, sides: 20 }, () => 0.9999)).toEqual([20]);
    for (const input of [
      { count: 11, sides: 20 },
      { count: 1, sides: 7 },
      { count: 0, sides: 6 },
    ])
      expect(() => previewRoll(input, () => 0)).toThrow();
    expect(() => previewRoll({ count: 1, sides: 6 }, () => 1)).toThrow();
  });
  it("accepts only bounded structured text and dice entries", () => {
    let entries: PreviewEntry[] = [];
    for (let i = 0; i < 35; i++) entries = appendEntry(entries, { kind: "text", text: String(i) });
    expect(entries).toHaveLength(30);
    expect(entries[0]).toEqual({ kind: "text", text: "5" });
    expect(entrySchema.safeParse({ kind: "dice", sides: 6, values: [7] }).success).toBe(false);
    expect(entrySchema.safeParse({ kind: "html", text: "<script>" }).success).toBe(false);
  });
  it("restricts the scripted demo to its defined branches", () => {
    expect(chooseDemo(0, 0)).toBe(1);
    expect(chooseDemo(0, 1)).toBe(2);
    expect(chooseDemo(2, 0)).toBe(3);
    expect(() => chooseDemo(3, 0)).toThrow();
    expect(() => chooseDemo(-1, 0)).toThrow();
  });
});
describe("device preferences and help", () => {
  it("defaults to text and silent output and validates all imported settings", () => {
    const initial = defaultSettings();
    expect(initial.media).toBe("text");
    expect(initial.audio.master).toBe(0);
    expect(mediaPreset(initial, "cinematic")).toMatchObject({
      images: true,
      animations: true,
      narration: true,
    });
    expect(mediaPreset(initial, "custom")).toMatchObject({
      images: false,
      animations: false,
      narration: false,
    });
    expect(
      settingsSchema.safeParse({ ...initial, audio: { ...initial.audio, micGain: 101 } }).success,
    ).toBe(false);
    expect(settingsSchema.safeParse({ ...initial, providerKey: "secret" }).success).toBe(false);
  });
  it("saves and recovers local preferences", () => {
    let raw: string | null = null;
    const storage = {
      getItem: (key: string) => (key === settingsKey ? raw : null),
      setItem: (key: string, value: string) => {
        expect(key).toBe(settingsKey);
        raw = value;
      },
    };
    const value = { ...defaultSettings(), direction: "rtl" as const };
    saveSettings(storage, value);
    expect(loadSettings(storage).value).toEqual(value);
    raw = "{broken";
    expect(loadSettings(storage).warning).toBeTruthy();
    expect(loadSettings(storage).value).toEqual(defaultSettings());
    expect(() =>
      saveSettings(
        {
          setItem: () => {
            throw Error("quota");
          },
        },
        value,
      ),
    ).toThrow();
  });
  it("provides English formatting and searchable static help", () => {
    expect(translate("audio")).toBe("Audio");
    expect(formatCount(1234)).toBe("1,234");
    expect(findHelp("discord").map((t) => t.title)).toContain("Community and feedback");
    expect(findHelp("nonexistent topic")).toEqual([]);
  });
});
