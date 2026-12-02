import type { CSSProperties } from "react";
import {
  defaultThemeAccessibility,
  personalThemeSchema,
  type PersonalTheme,
  type ThemeAccessibility,
} from "@/shared/schemas/personal-theme";

const font = (preset: PersonalTheme["typography"]["body"]["preset"]) => ({ preset, localName: "" });
function preset(
  name: string,
  scheme: PersonalTheme["scheme"],
  colors: PersonalTheme["colors"],
): PersonalTheme {
  return personalThemeSchema.parse({
    version: 1,
    name,
    scheme,
    colors,
    typography: {
      body: font("inter"),
      heading: font("serif"),
      narrative: font("serif"),
      scale: 100,
    },
    background: {
      mode: "solid",
      color: colors.surface,
      angle: 135,
      image: null,
      opacity: 40,
      blur: 0,
      position: "center",
    },
    effects: { radius: 12, glow: 25, shadow: 25, density: 100, border: 1, panelOpacity: 100 },
  });
}
export const builtInThemes = {
  "celestial-dark": preset("Celestial Dark", "dark", {
    background: "#0B1026",
    surface: "#1E2048",
    text: "#FFF1DB",
    primary: "#B77CFF",
    accent: "#40DFFF",
    ornament: "#FFC36A",
  }),
  "celestial-light": preset("Celestial Light", "light", {
    background: "#FFF1DB",
    surface: "#FFFFFF",
    text: "#26203B",
    primary: "#7029CC",
    accent: "#176B85",
    ornament: "#805B29",
  }),
  "abyss-oled": preset("Abyss OLED", "dark", {
    background: "#000000",
    surface: "#141414",
    text: "#E5E7EB",
    primary: "#9333EA",
    accent: "#22D3EE",
    ornament: "#E5E7EB",
  }),
  "royal-gold": preset("Royal Gold", "dark", {
    background: "#17130C",
    surface: "#302619",
    text: "#FFF1DB",
    primary: "#D4AF37",
    accent: "#FFF1DB",
    ornament: "#D4AF37",
  }),
} as const;
export const defaultThemeId = "celestial-dark";

function luminance(hex: string): number {
  return [1, 3, 5]
    .map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrast(a: string, b: string): number {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function readable(requested: string, background: string, minimum = 4.5): string {
  if (contrast(requested, background) >= minimum) return requested;
  return contrast("#FFFFFF", background) >= contrast("#000000", background) ? "#FFFFFF" : "#000000";
}
function family(value: PersonalTheme["typography"]["body"]): string {
  const map = {
    inter: '"Inter Variable", system-ui, sans-serif',
    serif: 'Georgia, "Times New Roman", serif',
    mono: "ui-monospace, monospace",
    system: "system-ui, sans-serif",
  };
  return value.preset === "local"
    ? '"' + value.localName + '", system-ui, sans-serif'
    : map[value.preset];
}
export type ThemeVariables = CSSProperties & Record<`--personal-${string}`, string>;
export function themeVariables(
  input: PersonalTheme,
  access: ThemeAccessibility = defaultThemeAccessibility,
): ThemeVariables {
  const theme = personalThemeSchema.parse(input);
  const base = theme.colors;
  const amount =
    access.highContrast || access.lowStimulation ? 1 : theme.effects.panelOpacity / 100;
  const blend = (foreground: string, background: string) =>
    "#" +
    [1, 3, 5]
      .map((offset) =>
        Math.round(
          parseInt(foreground.slice(offset, offset + 2), 16) * amount +
            parseInt(background.slice(offset, offset + 2), 16) * (1 - amount),
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  const c = {
    ...base,
    surface: amount === 1 ? base.surface : blend(base.surface, base.background),
  };
  const muted = readable(c.text, c.surface);
  const safe = access.highContrast || access.lowStimulation;
  const image =
    safe || theme.background.mode !== "image" || !theme.background.image
      ? "none"
      : 'url("' + theme.background.image + '")';
  const gradient =
    safe || theme.background.mode !== "gradient"
      ? "none"
      : `linear-gradient(${theme.background.angle}deg, ${c.background}, ${theme.background.color})`;
  return {
    "--personal-background": c.background,
    "--personal-surface": c.surface,
    "--personal-text": readable(c.text, c.background),
    "--personal-card-text": muted,
    "--personal-primary": c.primary,
    "--personal-primary-text": readable(c.text, c.primary),
    "--personal-accent": c.accent,
    "--personal-accent-text": readable(c.text, c.accent),
    "--personal-ornament": readable(c.ornament, c.surface, 3),
    "--personal-border": readable(c.accent, c.surface, 3),
    "--personal-focus": readable(c.accent, c.background, 3),
    "--personal-success": readable(theme.scheme === "dark" ? "#83D8AC" : "#16643D", c.surface),
    "--personal-warning": readable(theme.scheme === "dark" ? "#FFC36A" : "#824B08", c.surface),
    "--personal-info": readable(theme.scheme === "dark" ? "#40DFFF" : "#175E85", c.surface),
    "--personal-danger": readable(theme.scheme === "dark" ? "#FFB4B8" : "#A8203F", c.surface),
    "--personal-card-focus": readable(c.accent, c.surface, 3),
    "--personal-body": family(theme.typography.body),
    "--personal-heading": family(theme.typography.heading),
    "--personal-narrative": family(theme.typography.narrative),
    "--personal-scale": String(
      (access.textScale > 100
        ? Math.max(theme.typography.scale, access.textScale)
        : theme.typography.scale) / 100,
    ),
    "--personal-radius": theme.effects.radius + "px",
    "--personal-glow":
      safe || access.reducedMotion ? "none" : `0 0 ${theme.effects.glow / 4}px ${c.ornament}`,
    "--personal-shadow": safe ? "none" : `0 4px 18px rgb(0 0 0 / ${theme.effects.shadow}%)`,
    "--personal-density": String(theme.effects.density / 100),
    "--personal-border-width": theme.effects.border + "px",
    "--personal-image": image,
    "--personal-gradient": gradient,
    "--personal-image-opacity": String(theme.background.opacity / 100),
    "--personal-image-blur": theme.background.blur + "px",
    "--personal-image-position": theme.background.position,
  };
}
