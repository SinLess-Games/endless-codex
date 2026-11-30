import { describe, it, expect } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import {
  defaultSettings,
  loadSettings,
  settingsSchema,
  mediaPreset,
  effectiveVisual,
  effectiveVolume,
} from "@/ui/settings/settings-model";
import {
  privateResourceKey,
  resourceStart,
  resourceReady,
  resourceFail,
  resourceCancel,
  previousData,
  type ResourceState,
} from "@/ui/data/resource-model";
import { clearPrivateCache } from "@/ui/data/private-cache";
import { resultCount, formatNumber, formatDate, resolveLocale, t } from "@/ui/i18n/locale";
describe("settings and localization", () => {
  it("migrates an actual v1 payload without dropping existing values", () => {
    const legacy = {
      version: 1,
      direction: "rtl",
      locale: "en",
      audio: {
        master: 80,
        music: 23,
        ambience: 20,
        interface: 10,
        combat: 40,
        narration: 50,
        micGain: 7,
      },
      media: "balanced",
      images: true,
      animations: false,
      narration: false,
      graphics: "ultra",
      notifications: true,
      boundaries: {
        violence: "avoid",
        horror: "fade",
        language: "standard",
        romance: "fade",
        characterDeath: "standard",
        psychologicalThemes: "standard",
      },
    };
    const result = loadSettings({ getItem: () => JSON.stringify(legacy) });
    expect(result.warning).toBe("");
    expect(result.value).toMatchObject({
      version: 2,
      direction: "rtl",
      audio: legacy.audio,
      mediaOptions: { scenes: true, portraits: true },
      mutes: { master: false },
      boundaries: { violence: "avoid", graphicDescription: "fade" },
    });
    expect(settingsSchema.safeParse(result.value).success).toBe(true);
  });
  it("rejects unsupported locales, invalid controls and consent keys", () => {
    const value = defaultSettings();
    expect(settingsSchema.safeParse({ ...value, locale: "fr" }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...value, trainingConsent: true }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...value, narrationRate: 201 }).success).toBe(false);
    expect(mediaPreset(value, "cinematic").mediaOptions).toEqual({
      scenes: true,
      portraits: true,
      items: true,
      soundscapes: true,
    });
    expect(mediaPreset(mediaPreset(value, "cinematic"), "text").mediaOptions).toEqual(
      value.mediaOptions,
    );
  });
  it("keeps master mute, independent mute and accessibility precedence", () => {
    const value = defaultSettings();
    const enabled = {
      ...value,
      audio: { ...value.audio, master: 80 },
      mutes: { ...value.mutes, master: false },
    };
    expect(effectiveVolume(value, "music")).toBe(0);
    expect(effectiveVolume(enabled, "music")).toBe(40);
    expect(effectiveVolume({ ...enabled, mutes: { ...enabled.mutes, music: true } }, "music")).toBe(
      0,
    );
    expect(effectiveVisual({ ...value, graphics: "ultra" }, true, true)).toMatchObject({
      particles: false,
      glow: false,
      blur: false,
      diceMotion: false,
      celebrations: false,
    });
    expect(effectiveVisual({ ...value, graphics: "adaptive" }, false, false, true)).toMatchObject({
      particles: false,
      glow: false,
      blur: false,
    });
  });
  it("supports typed English labels, plurals, dates and locale fallback", () => {
    expect(t("nav.settings")).toBe("Settings");
    expect(resultCount(1)).toBe("1 result");
    expect(resultCount(1234)).toBe("1,234 results");
    expect(formatNumber(1234)).toBe("1,234");
    expect(formatDate(new Date("2026-11-30T12:00:00Z"))).toContain("2026");
    expect(resolveLocale("fr")).toBe("en");
  });
});
describe("private UI data contracts", () => {
  const scope = {
    accountId: "11111111-1111-4111-8111-111111111111",
    sessionEpoch: "22222222-2222-4222-8222-222222222222",
    campaignId: null,
  };
  it("uses isolated query keys and validates scopes", () => {
    const key = privateResourceKey(scope, "campaigns");
    expect(key).not.toEqual(
      privateResourceKey({ ...scope, sessionEpoch: scope.accountId }, "campaigns"),
    );
    expect(key).not.toEqual(
      privateResourceKey({ ...scope, campaignId: scope.accountId }, "campaigns"),
    );
    expect(() => privateResourceKey(null, "campaigns")).toThrow();
    expect(() => privateResourceKey(scope, "https://example.com")).toThrow();
  });
  it("retains last confirmed data during failure and cancellation without reporting success", () => {
    const idle: ResourceState<string> = { kind: "idle" };
    const ready = resourceReady("confirmed", 10);
    expect(resourceStart(idle).kind).toBe("loading");
    expect(resourceFail(resourceStart(ready), true)).toEqual({
      kind: "error",
      previous: "confirmed",
      retryable: true,
    });
    expect(resourceCancel(resourceStart(ready))).toEqual({
      kind: "cancelled",
      previous: "confirmed",
    });
    expect(previousData(ready)).toBe("confirmed");
  });
  it("cancels and removes private queries while retaining public keys", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = privateResourceKey(scope, "campaigns");
    client.setQueryData(key, ["private"]);
    client.setQueryData(["public", "system"], "ok");
    let aborted = false;
    const pending = client
      .fetchQuery({
        queryKey: privateResourceKey(scope, "pending"),
        queryFn: ({ signal }) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener(
              "abort",
              () => {
                aborted = true;
                reject(new Error("aborted"));
              },
              { once: true },
            ),
          ),
      })
      .catch(() => undefined);
    await clearPrivateCache(client);
    await pending;
    expect(aborted).toBe(true);
    expect(client.getQueryData(key)).toBeUndefined();
    expect(client.getQueryData(["public", "system"])).toBe("ok");
    client.clear();
  });
});
