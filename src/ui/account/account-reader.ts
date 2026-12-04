import {
  defaultAccountPreferences,
  type AccountPreferences,
} from "@/shared/schemas/account-profile";

export function accountReaderAttributes(settings: AccountPreferences = defaultAccountPreferences) {
  return {
    "data-account-reader": "",
    "data-reading-width": settings.readingWidth,
    "data-reading-spacing": settings.readingSpacing,
    "data-reading-font": settings.readingFont,
    dir: settings.readingDirection,
  } as const;
}

export function readerDate(date: Date, settings: AccountPreferences = defaultAccountPreferences) {
  return new Intl.DateTimeFormat(settings.regionalFormat, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function readerNumber(
  count: number,
  settings: AccountPreferences = defaultAccountPreferences,
) {
  return new Intl.NumberFormat(settings.regionalFormat).format(count);
}
