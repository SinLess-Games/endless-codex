import { createContext, useContext } from "react";
import type { ThemeVariables } from "@/ui/themes/theme-engine";

export type SurfaceKind = "cinematic" | "refined" | "professional";
export type ColorScheme = "dark" | "light";

export interface SurfacePreferences {
  surface: SurfaceKind;
  scheme: ColorScheme;
  highContrast: boolean;
  reducedMotion: boolean;
  direction: "ltr" | "rtl";
  personalVariables?: ThemeVariables;
}

export const defaultSurface: SurfacePreferences = {
  surface: "refined",
  scheme: "dark",
  highContrast: false,
  reducedMotion: false,
  direction: "ltr",
};

export const SurfaceContext = createContext(defaultSurface);
export const useSurface = () => useContext(SurfaceContext);

export function surfaceAttributes(preferences: SurfacePreferences) {
  return {
    dir: preferences.direction,
    "data-personal-theme":
      preferences.surface === "refined" && preferences.personalVariables ? "" : undefined,
    "data-ui-surface": preferences.surface,
    "data-ui-scheme": preferences.surface === "cinematic" ? "dark" : preferences.scheme,
    "data-ui-contrast": preferences.highContrast ? "high" : "standard",
    "data-ui-motion": preferences.reducedMotion ? "reduced" : "standard",
  } as const;
}
