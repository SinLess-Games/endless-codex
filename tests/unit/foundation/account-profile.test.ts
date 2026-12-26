import { describe, expect, it } from "vitest";
import {
  applyAccountPreferencePatch,
  accountPreferencePatchSchema,
  accountPreferencesResponseSchema,
  accountUsernameSchema,
  defaultAccountPreferences,
  profileFieldsSchema,
  profileVisibilitySchema,
  projectPublicProfile,
} from "../../../src/shared/schemas/account-profile";

describe("account preference foundation", () => {
  it("merges different fields without letting a stale client overwrite them", () => {
    const first = applyAccountPreferencePatch(defaultAccountPreferences, { textScale: 150 });
    const next = applyAccountPreferencePatch(first, { reducedMotion: true, preferCaptions: false });
    expect(next).toMatchObject({ textScale: 150, reducedMotion: true, preferCaptions: false });
    expect(defaultAccountPreferences).toMatchObject({ textScale: 100, reducedMotion: false });
  });

  it("lets the later accepted change win for a single field", () => {
    const first = applyAccountPreferencePatch(defaultAccountPreferences, { textScale: 150 });
    expect(applyAccountPreferencePatch(first, { textScale: 120 }).textScale).toBe(120);
  });

  it("fills new presentation defaults for old clients without defaulting any PATCH fields", () => {
    const oldResponse = accountPreferencesResponseSchema.parse({ readingSpacing: "relaxed" });
    expect(oldResponse).toMatchObject({
      readingSpacing: "relaxed",
      readingFont: "theme",
      readingDirection: "auto",
      displayLanguage: "en",
      regionalFormat: "en-US",
      themePreset: "device",
    });
    expect(accountPreferencePatchSchema.parse({ displayLanguage: "es" })).toEqual({
      displayLanguage: "es",
    });
    const saved = applyAccountPreferencePatch(oldResponse, {
      displayLanguage: "es",
      regionalFormat: "es-MX",
      readingWidth: "narrow",
      themePreset: "celestial-light",
      readingFont: "serif",
    });
    expect(applyAccountPreferencePatch(saved, { regionalFormat: "en-GB" })).toMatchObject({
      regionalFormat: "en-GB",
      readingWidth: "narrow",
      readingSpacing: "relaxed",
      displayLanguage: "es",
      themePreset: "celestial-light",
      readingFont: "serif",
    });
    for (const bad of [
      { displayLanguage: "xx" },
      { regionalFormat: "fake" },
      { themePreset: "url(https://test.invalid)" },
      { readingFont: "Unknown custom font" },
      { readingDirection: 2 },
    ]) {
      expect(accountPreferencePatchSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("rejects invalid preferences, empty updates and client timestamps", () => {
    for (const patch of [{ textScale: 999 }, {}, { reducedMotion: undefined }, { updatedAt: 1 }]) {
      expect(() => applyAccountPreferencePatch(defaultAccountPreferences, patch)).toThrow();
    }
  });
});

describe("public profile privacy foundation", () => {
  const fields = { displayName: "Ari", biography: "Private bio", pronouns: "they/them" };
  const visibility = profileVisibilitySchema.parse({ displayName: "public" });
  const access = { publicProfilesEnabled: true, profileIsPublic: true, blocked: false };

  it("keeps every field private until it is explicitly published", () => {
    expect(projectPublicProfile(fields, profileVisibilitySchema.parse({}), access)).toEqual({});
    expect(projectPublicProfile(fields, visibility, access)).toEqual({ displayName: "Ari" });
  });

  it("fails closed for disabled release, private profiles or blocking", () => {
    expect(
      projectPublicProfile(fields, visibility, { ...access, publicProfilesEnabled: false }),
    ).toBeNull();
    expect(
      projectPublicProfile(fields, visibility, { ...access, profileIsPublic: false }),
    ).toBeNull();
    expect(projectPublicProfile(fields, visibility, { ...access, blocked: true })).toBeNull();
  });

  it("rejects private account details and arbitrary asset URLs", () => {
    expect(profileFieldsSchema.safeParse({ email: "person@example.test" }).success).toBe(false);
    expect(profileFieldsSchema.safeParse({ avatar: "https://example.test/asset" }).success).toBe(
      false,
    );
  });
});

describe("private usernames", () => {
  it("normalizes a case-insensitive name and rejects reserved, malformed and oversized names", () => {
    expect(accountUsernameSchema.parse(" Arcane_Player ")).toBe("arcane_player");
    for (const value of ["ADMIN", "my name", "s", "0player", "p".repeat(25), "éclair"]) {
      expect(accountUsernameSchema.safeParse(value).success).toBe(false);
    }
  });
});
