import { describe, expect, it } from "vitest";
import {
  defaultThemeAccessibility,
  isBoundedPng,
  personalThemeSchema,
  parseThemeDocument,
  themeLibrarySchema,
  MAX_THEMES,
  MAX_THEME_DOCUMENT_CHARS,
} from "@/shared/schemas/personal-theme";
import { builtInThemes, contrast, themeVariables } from "@/ui/themes/theme-engine";
import {
  addTheme,
  defaultLibrary,
  deleteTheme,
  loadLibrary,
  resolveTheme,
  saveLibrary,
  themeStorageKey,
  updateTheme,
} from "@/ui/themes/theme-library";

const theme = builtInThemes["celestial-dark"];
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=";

describe("personal theme validation", () => {
  it("validates each built-in and round trips versioned JSON", () => {
    for (const preset of Object.values(builtInThemes))
      expect(parseThemeDocument(JSON.stringify(preset))).toEqual(preset);
  });
  it("rejects unknown versions, properties, code and unsafe resource URLs", () => {
    for (const invalid of [
      { ...theme, version: 2 },
      { ...theme, css: "body{display:none}" },
      { ...theme, colors: { ...theme.colors, primary: "red;display:none" } },
      {
        ...theme,
        typography: {
          ...theme.typography,
          body: { preset: "local", localName: 'x";url(https://example.com)' },
        },
      },
      {
        ...theme,
        background: { ...theme.background, mode: "image", image: "https://example.com/image.png" },
      },
      { ...theme, background: { ...theme.background, mode: "image", image: null } },
      { ...theme, effects: { ...theme.effects, radius: 100 } },
    ])
      expect(personalThemeSchema.safeParse(invalid).success).toBe(false);
    expect(() => parseThemeDocument("x".repeat(MAX_THEME_DOCUMENT_CHARS + 1))).toThrow();
    expect(() => parseThemeDocument("{")).toThrow();
  });
  it("bounds PNG dimensions and rejects invalid or active image formats", () => {
    expect(isBoundedPng(png)).toBe(true);
    expect(isBoundedPng("data:image/svg+xml;base64,PHN2Zy8+")).toBe(false);
    expect(isBoundedPng(png.slice(0, -12))).toBe(false);
    const bytes = Buffer.from(png.split(",")[1], "base64");
    bytes.writeUInt32BE(5000, 16);
    expect(isBoundedPng("data:image/png;base64," + bytes.toString("base64"))).toBe(false);
    expect(isBoundedPng(png + "AAAA")).toBe(false);
  });
});
describe("theme runtime", () => {
  it("ensures semantic text and control contrast across all presets and adversarial colors", () => {
    for (const preset of [
      ...Object.values(builtInThemes),
      {
        ...theme,
        colors: {
          background: "#888888",
          surface: "#888888",
          text: "#888888",
          primary: "#888888",
          accent: "#888888",
          ornament: "#888888",
        },
      },
    ]) {
      const v = themeVariables(preset);
      expect(contrast(v["--personal-text"], v["--personal-background"])).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(v["--personal-card-text"], v["--personal-surface"])).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        contrast(v["--personal-primary-text"], v["--personal-primary"]),
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v["--personal-accent-text"], v["--personal-accent"])).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(v["--personal-card-focus"], v["--personal-surface"])).toBeGreaterThanOrEqual(
        3,
      );
    }
  });
  it("suppresses decorative effects for accessibility and retains larger text scale", () => {
    expect(
      themeVariables({ ...theme, typography: { ...theme.typography, scale: 90 } })[
        "--personal-scale"
      ],
    ).toBe("0.9");
    const imageTheme = {
      ...theme,
      background: { ...theme.background, mode: "image" as const, image: png },
    };
    expect(themeVariables(imageTheme)["--personal-image"]).toContain("data:image/png");
    for (const access of [
      { ...defaultThemeAccessibility, highContrast: true },
      { ...defaultThemeAccessibility, lowStimulation: true },
    ]) {
      const v = themeVariables(imageTheme, { ...access, textScale: 200 });
      expect(v["--personal-image"]).toBe("none");
      expect(v["--personal-glow"]).toBe("none");
      expect(v["--personal-shadow"]).toBe("none");
      expect(v["--personal-scale"]).toBe("2");
    }
  });
});
describe("theme library", () => {
  it("creates, updates, duplicates, selects, deletes and resolves system themes", () => {
    let lib = addTheme(defaultLibrary(), "custom-one", theme);
    lib = updateTheme(lib, "custom-one", { ...theme, name: "My theme" });
    expect(resolveTheme(lib).name).toBe("My theme");
    lib = addTheme(lib, "custom-two", { ...theme, name: "Copy" });
    expect(resolveTheme(lib).name).toBe("Copy");
    expect(resolveTheme(deleteTheme(lib, "custom-two")).name).toBe("Celestial Dark");
    expect(resolveTheme({ ...lib, activeId: "system" }, true).scheme).toBe("light");
    expect(resolveTheme({ ...lib, activeId: "system" }, false).scheme).toBe("dark");
    expect(() => updateTheme(lib, "celestial-dark", theme)).toThrow();
  });
  it("rejects duplicate IDs, capacity overflow, and malformed saved data", () => {
    let lib = defaultLibrary();
    for (let i = 0; i < MAX_THEMES; i++) lib = addTheme(lib, "custom-" + i, theme);
    expect(() => addTheme(lib, "custom-extra", theme)).toThrow();
    expect(
      themeLibrarySchema.safeParse({ ...lib, custom: [lib.custom[0], lib.custom[0]] }).success,
    ).toBe(false);
    expect(loadLibrary({ getItem: () => "{broken" }).library).toEqual(defaultLibrary());
    expect(
      loadLibrary({ getItem: () => JSON.stringify({ ...lib, activeId: "missing" }) }).library
        .activeId,
    ).toBe("celestial-dark");
    expect(
      loadLibrary({
        getItem: () => {
          throw new Error("blocked");
        },
      }).warning,
    ).toBeTruthy();
  });
  it("persists only validated bounded preferences and handles storage failures", () => {
    let raw: string | null = null;
    const storage = {
      getItem: (key: string) => (key === themeStorageKey ? raw : null),
      setItem: (key: string, value: string) => {
        expect(key).toBe(themeStorageKey);
        raw = value;
      },
    };
    expect(loadLibrary(storage).library).toEqual(defaultLibrary());
    const lib = addTheme(defaultLibrary(), "custom-one", theme);
    saveLibrary(storage, lib);
    expect(loadLibrary(storage).library).toEqual(lib);
    expect(() =>
      saveLibrary(
        {
          setItem: () => {
            throw new Error("quota");
          },
        },
        lib,
      ),
    ).toThrow();
  });
});
