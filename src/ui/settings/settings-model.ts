import { z } from "zod";
import { t, formatNumber, type MessageKey } from "@/ui/i18n/locale";
export const audioChannels = [
  "master",
  "music",
  "ambience",
  "interface",
  "combat",
  "narration",
  "micGain",
] as const;
export const outputChannels = audioChannels.filter((c) => c !== "micGain");
const volume = z.number().int().min(0).max(100);
const media = z.enum(["text", "balanced", "cinematic", "custom"]);
export const contentTopics = [
  "violence",
  "horror",
  "language",
  "romance",
  "characterDeath",
  "psychologicalThemes",
  "graphicDescription",
  "intrigue",
  "moralDilemmas",
  "religiousThemes",
] as const;
const intensity = z.enum(["avoid", "fade", "standard"]);
const legacySchema = z.strictObject({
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
const muteSchema = z.strictObject({
  master: z.boolean(),
  music: z.boolean(),
  ambience: z.boolean(),
  interface: z.boolean(),
  combat: z.boolean(),
  narration: z.boolean(),
});
const visualSchema = z.strictObject({
  particles: z.boolean(),
  glow: z.boolean(),
  blur: z.boolean(),
  diceMotion: z.boolean(),
  preload: z.boolean(),
  batterySaver: z.boolean(),
});
const mediaOptions = z.strictObject({
  scenes: z.boolean(),
  portraits: z.boolean(),
  items: z.boolean(),
  soundscapes: z.boolean(),
});
const readingSchema = z.strictObject({
  width: z.enum(["standard", "narrow", "wide"]),
  spacing: z.enum(["standard", "relaxed"]),
  font: z.enum(["theme", "system", "serif", "mono"]),
  captions: z.boolean(),
  celebrations: z.boolean(),
});
const aiBehaviorSchema = z.strictObject({
  style: z.enum(["balanced", "descriptive", "concise"]),
  pacing: z.enum(["slow", "balanced", "fast"]),
  guidance: z.enum(["minimal", "balanced", "frequent"]),
  responseLength: z.enum(["short", "medium", "long"]),
  instructions: z.string().max(1000),
});
export const settingsSchema = legacySchema.extend({
  version: z.literal(2),
  narrativeLocale: z.literal("en"),
  voiceLocale: z.literal("en"),
  mutes: muteSchema,
  narrationRate: z.number().int().min(50).max(200),
  ducking: z.boolean(),
  voiceMode: z.enum(["off", "pushToTalk", "activity"]),
  mediaOptions,
  visual: visualSchema,
  reading: readingSchema,
  aiBehavior: aiBehaviorSchema,
  boundaries: legacySchema.shape.boundaries.extend({
    graphicDescription: intensity,
    intrigue: intensity,
    moralDilemmas: intensity,
    religiousThemes: intensity,
  }),
  customBoundary: z.string().max(500),
  contentWarnings: z.boolean(),
});
export type PlayerSettings = z.infer<typeof settingsSchema>;
export const settingsKey = "endless-codex.settings.v1"; // stable key; payload version governs migration
export const defaultSettings = (): PlayerSettings => ({
  version: 2,
  narrativeLocale: "en",
  voiceLocale: "en",
  mutes: {
    master: true,
    music: false,
    ambience: false,
    interface: false,
    combat: false,
    narration: false,
  },
  narrationRate: 100,
  ducking: true,
  voiceMode: "off",
  mediaOptions: { scenes: false, portraits: false, items: false, soundscapes: false },
  visual: {
    particles: true,
    glow: true,
    blur: true,
    diceMotion: true,
    preload: false,
    batterySaver: false,
  },
  reading: {
    width: "standard",
    spacing: "standard",
    font: "theme",
    captions: true,
    celebrations: false,
  },
  aiBehavior: {
    style: "balanced",
    pacing: "balanced",
    guidance: "balanced",
    responseLength: "medium",
    instructions: "",
  },
  customBoundary: "",
  contentWarnings: true,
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
    graphicDescription: "fade",
    intrigue: "standard",
    moralDilemmas: "standard",
    religiousThemes: "standard",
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
        mediaOptions: {
          scenes: mode !== "text",
          portraits: mode !== "text",
          items: mode !== "text",
          soundscapes: mode === "cinematic",
        },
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
    const parsed: unknown = JSON.parse(raw);
    const current = settingsSchema.safeParse(parsed);
    if (current.success) return { value: current.data, warning: "" };
    const legacy = legacySchema.parse(parsed);
    const defaults = defaultSettings();
    return {
      value: settingsSchema.parse({
        ...defaults,
        ...legacy,
        version: 2,
        boundaries: { ...defaults.boundaries, ...legacy.boundaries },
        mediaOptions: {
          scenes: legacy.images,
          portraits: legacy.images,
          items: legacy.images,
          soundscapes: false,
        },
        mutes: { ...defaults.mutes, master: legacy.audio.master === 0 },
      }),
      warning: "",
    };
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
  shortcuts: "Keyboard shortcuts",
  audio: "Audio",
  media: "Media and graphics",
  ai: "AI transparency",
  gameplay: "Gameplay",
  account: "Account and subscription",
  privacy: "Privacy and security",
  notifications: "Notifications",
  advanced: "Advanced",
  about: "About",
} as const;
export function translate(key: keyof typeof english) {
  return t((key === "settings" ? "settings.title" : "settings." + key) as MessageKey);
}
export const formatCount = formatNumber;
export function effectiveVisual(
  settings: PlayerSettings,
  reducedMotion: boolean,
  lowStimulation: boolean,
  adaptiveSlow = false,
) {
  const performance =
    settings.graphics === "performance" ||
    (settings.graphics === "adaptive" && adaptiveSlow) ||
    settings.visual.batterySaver;
  const base =
    settings.graphics === "custom" || settings.graphics === "adaptive"
      ? settings.visual
      : {
          ...settings.visual,
          particles: settings.graphics === "ultra",
          glow: settings.graphics !== "performance",
          blur: settings.graphics === "ultra",
          diceMotion: true,
        };
  return {
    ...base,
    particles: base.particles && !performance && !reducedMotion && !lowStimulation,
    glow: base.glow && !performance && !lowStimulation,
    blur: base.blur && !performance && !lowStimulation,
    diceMotion: base.diceMotion && !performance && !reducedMotion && !lowStimulation,
    preload: base.preload && !performance,
    celebrations: settings.reading.celebrations && !reducedMotion && !lowStimulation,
  };
}
export function effectiveVolume(
  settings: PlayerSettings,
  channel: (typeof outputChannels)[number],
) {
  return settings.mutes.master || settings.mutes[channel]
    ? 0
    : channel === "master"
      ? settings.audio.master
      : Math.round((settings.audio.master * settings.audio[channel]) / 100);
}
