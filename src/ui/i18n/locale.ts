// One fully supported locale initially; no browser-language guessing or translated rules claims.
export const localeRegistry = {
  en: { language: "English", direction: "ltr", intl: "en-US" },
} as const;
export type Locale = keyof typeof localeRegistry;
export const messages = {
  "settings.title": "Settings",
  "settings.search": "Search settings",
  "settings.noResults": "No matching settings.",
  "settings.general": "General",
  "settings.appearance": "Appearance",
  "settings.workspace": "Workspace",
  "settings.accessibility": "Accessibility",
  "settings.shortcuts": "Keyboard shortcuts",
  "settings.audio": "Audio",
  "settings.media": "Media and graphics",
  "settings.ai": "AI transparency",
  "settings.gameplay": "Gameplay",
  "settings.account": "Account and subscription",
  "settings.privacy": "Privacy and security",
  "settings.notifications": "Notifications",
  "settings.advanced": "Advanced",
  "settings.about": "About",
  "settings.language": "Interface language",
  "settings.direction": "Reading direction",
  "settings.narrativeLanguage": "Narrative language preference",
  "settings.voiceLanguage": "Voice language preference",
  "settings.localOnly":
    "Local preferences only. Connected media and gameplay services are unavailable.",
  "settings.audioNotice": "No audio plays and no microphone is requested.",
  "settings.mediaNotice":
    "Media generation is unavailable; cost estimates require an authorized service.",
  "settings.privacyNotice":
    "No training consent is collected here. Optional public-site analytics is a separate per-page choice.",
  "settings.aiNotice": "Automatic routing only. No provider keys or manual model selection.",
  "settings.reset": "Reset general preferences",
  "settings.resetConfirm": "Restore only general settings? Themes and layouts are preserved.",
  "common.cancel": "Cancel",
  "common.unavailable": "Unavailable",
  "common.retry": "Retry",
  "common.loading": "Loading…",
  "nav.dashboard": "Dashboard",
  "nav.campaigns": "Campaigns",
  "nav.characters": "Characters",
  "nav.story": "Story",
  "nav.inventory": "Inventory",
  "nav.journal": "Journal",
  "nav.codex": "Codex",
  "nav.settings": "Settings",
  "count.one": "{count} result",
  "count.other": "{count} results",
} as const;
export type MessageKey = keyof typeof messages;
export function t(key: MessageKey, params: Readonly<Record<string, string | number>> = {}): string {
  return messages[key].replace(/\{([a-zA-Z]+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}
export function resolveLocale(input: unknown): Locale {
  return input === "en" ? "en" : "en";
}
export function formatNumber(value: number, locale: Locale = "en") {
  return new Intl.NumberFormat(localeRegistry[locale].intl).format(value);
}
export function formatDate(value: Date, locale: Locale = "en") {
  return new Intl.DateTimeFormat(localeRegistry[locale].intl, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}
export function resultCount(value: number, locale: Locale = "en") {
  const plural = new Intl.PluralRules(localeRegistry[locale].intl).select(value);
  return t(plural === "one" ? "count.one" : "count.other", { count: formatNumber(value, locale) });
}
