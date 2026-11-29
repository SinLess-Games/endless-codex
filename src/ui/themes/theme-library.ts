import {
  defaultThemeAccessibility,
  MAX_LIBRARY_CHARS,
  MAX_THEMES,
  themeLibrarySchema,
  personalThemeSchema,
  type PersonalTheme,
  type ThemeLibrary,
} from "@/shared/schemas/personal-theme";
import { builtInThemes, defaultThemeId } from "./theme-engine";

export const themeStorageKey = "endless-codex.personal-themes.v1";
export function defaultLibrary(): ThemeLibrary {
  return {
    version: 1,
    activeId: defaultThemeId,
    custom: [],
    accessibility: { ...defaultThemeAccessibility },
  };
}
export function resolveTheme(library: ThemeLibrary, systemLight = false): PersonalTheme {
  if (library.activeId === "system")
    return builtInThemes[systemLight ? "celestial-light" : defaultThemeId];
  if (Object.hasOwn(builtInThemes, library.activeId))
    return builtInThemes[library.activeId as keyof typeof builtInThemes];
  return (
    library.custom.find((entry) => entry.id === library.activeId)?.theme ??
    builtInThemes[defaultThemeId]
  );
}
export function loadLibrary(storage: Pick<Storage, "getItem">): {
  library: ThemeLibrary;
  warning: string;
} {
  try {
    const raw = storage.getItem(themeStorageKey);
    if (!raw) return { library: defaultLibrary(), warning: "" };
    if (raw.length > MAX_LIBRARY_CHARS) throw new Error();
    const library = themeLibrarySchema.parse(JSON.parse(raw));
    if (
      library.activeId !== "system" &&
      !Object.hasOwn(builtInThemes, library.activeId) &&
      !library.custom.some((entry) => entry.id === library.activeId)
    )
      return {
        library: { ...library, activeId: defaultThemeId },
        warning: "Missing selected theme; restored default.",
      };
    return { library, warning: "" };
  } catch {
    return {
      library: defaultLibrary(),
      warning: "Theme preferences could not be read; restored defaults.",
    };
  }
}
export function saveLibrary(storage: Pick<Storage, "setItem">, library: ThemeLibrary): void {
  const raw = JSON.stringify(themeLibrarySchema.parse(library));
  if (raw.length > MAX_LIBRARY_CHARS) throw new Error("Theme library exceeds storage limit");
  storage.setItem(themeStorageKey, raw);
}
export function addTheme(library: ThemeLibrary, id: string, theme: PersonalTheme): ThemeLibrary {
  if (library.custom.length >= MAX_THEMES) throw new Error("Theme library is full");
  return themeLibrarySchema.parse({
    ...library,
    activeId: id,
    custom: [...library.custom, { id, theme: personalThemeSchema.parse(theme) }],
  });
}
export function updateTheme(library: ThemeLibrary, id: string, theme: PersonalTheme): ThemeLibrary {
  if (!library.custom.some((entry) => entry.id === id))
    throw new Error("Built-in themes cannot be edited");
  return themeLibrarySchema.parse({
    ...library,
    custom: library.custom.map((entry) => (entry.id === id ? { id, theme } : entry)),
  });
}
export function deleteTheme(library: ThemeLibrary, id: string): ThemeLibrary {
  return {
    ...library,
    activeId: library.activeId === id ? defaultThemeId : library.activeId,
    custom: library.custom.filter((entry) => entry.id !== id),
  };
}
