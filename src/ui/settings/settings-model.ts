import { z } from "zod";
export const audioChannels = [
  "master",
  "music",
  "ambience",
  "interface",
  "combat",
  "narration",
  "micGain",
] as const;
const volume = z.number().int().min(0).max(100);
const media = z.enum(["text", "balanced", "cinematic", "custom"]);
export const contentTopics = [
  "violence",
  "horror",
  "language",
  "romance",
  "characterDeath",
  "psychologicalThemes",
] as const;
const intensity = z.enum(["avoid", "fade", "standard"]);
export const settingsSchema = z.strictObject({
  version: z.literal(1),
  direction: z.enum(["ltr", "rtl"]),
  locale: z.literal("en"),
  audio: z.strictObject({
    master: volume,
    music: volume,
    ambience: volume,
    interface: volume,
    combat: volume,
    narration: volume,
    micGain: volume,
  }),
  media,
  images: z.boolean(),
  animations: z.boolean(),
  narration: z.boolean(),
  graphics: z.enum(["adaptive", "performance", "balanced", "ultra", "custom"]),
  notifications: z.boolean(),
  boundaries: z.strictObject({
    violence: intensity,
    horror: intensity,
    language: intensity,
    romance: intensity,
    characterDeath: intensity,
    psychologicalThemes: intensity,
  }),
});
export type PlayerSettings = z.infer<typeof settingsSchema>;
export const settingsKey = "endless-codex.settings.v1";
export const defaultSettings = (): PlayerSettings => ({
  version: 1,
  direction: "ltr",
  locale: "en",
  audio: {
    master: 0,
    music: 50,
    ambience: 50,
    interface: 50,
    combat: 50,
    narration: 50,
    micGain: 0,
  },
  media: "text",
  images: false,
  animations: false,
  narration: false,
  graphics: "adaptive",
  notifications: false,
  boundaries: {
    violence: "standard",
    horror: "standard",
    language: "standard",
    romance: "fade",
    characterDeath: "standard",
    psychologicalThemes: "standard",
  },
});
export function mediaPreset(
  settings: PlayerSettings,
  mode: PlayerSettings["media"],
): PlayerSettings {
  return mode === "custom"
    ? { ...settings, media: mode }
    : {
        ...settings,
        media: mode,
        images: mode !== "text",
        animations: mode === "cinematic",
        narration: mode === "cinematic",
      };
}
export function loadSettings(storage: Pick<Storage, "getItem">): {
  value: PlayerSettings;
  warning: string;
} {
  try {
    const raw = storage.getItem(settingsKey);
    if (!raw) return { value: defaultSettings(), warning: "" };
    if (raw.length > 8192) throw new Error();
    return { value: settingsSchema.parse(JSON.parse(raw)), warning: "" };
  } catch {
    return {
      value: defaultSettings(),
      warning: "Invalid or unavailable preferences; restored defaults.",
    };
  }
}
export function saveSettings(storage: Pick<Storage, "setItem">, value: PlayerSettings) {
  storage.setItem(settingsKey, JSON.stringify(settingsSchema.parse(value)));
}
export const english = {
  settings: "Settings",
  search: "Search settings",
  general: "General",
  appearance: "Appearance",
  workspace: "Workspace",
  accessibility: "Accessibility",
  audio: "Audio",
  media: "Media and graphics",
  ai: "AI and gameplay",
  account: "Account and subscription",
  privacy: "Privacy and security",
  notifications: "Notifications",
  about: "About",
} as const;
export function translate(key: keyof typeof english) {
  return english[key];
}
export const formatCount = (n: number) => new Intl.NumberFormat("en").format(n);
