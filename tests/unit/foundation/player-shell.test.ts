import { describe, expect, it } from "vitest";
import {
  defaultShellPreferences,
  defaultShortcuts,
  loadShellPreferences,
  saveShellPreferences,
  shellStorageKey,
  shellPreferencesSchema,
  matchShortcut,
  resolvePlayerRoute,
  playerHref,
  routeKeys,
  workspaces,
  searchCommands,
  type KeyInput,
} from "@/ui/shell/shell-model";

describe("player navigation", () => {
  it("resolves only known player routes, including direct entry and trailing slash", () => {
    expect(resolvePlayerRoute("")).toBe("dashboard");
    expect(resolvePlayerRoute("#/player")).toBe("dashboard");
    for (const route of routeKeys) {
      expect(resolvePlayerRoute(playerHref(route))).toBe(route);
      expect(resolvePlayerRoute(playerHref(route) + "/")).toBe(route);
    }
    for (const path of [
      "#/admin",
      "#/player/admin",
      "#/player/__proto__",
      "#/player/settings?x=1",
      "#/player/../admin",
      "#/player/unknown",
      "#/player/%73ettings",
    ])
      expect(resolvePlayerRoute(path)).toBeNull();
  });
  it("workspace priorities never hide or authorize destinations", () => {
    for (const workspace of Object.values(workspaces))
      expect([...workspace.routes].sort()).toEqual([...routeKeys].sort());
  });
  it("ranks fuzzy matches, keywords and recent commands", () => {
    const list = [
      { id: "dash", label: "Go to Dashboard" },
      { id: "settings", label: "Go to Settings", keywords: "appearance theme" },
      { id: "sidebar", label: "Toggle sidebar" },
    ];
    expect(searchCommands(list, "gts")[0].id).toBe("settings");
    expect(searchCommands(list, "theme").map((x) => x.id)).toEqual(["settings"]);
    expect(searchCommands(list, "", ["sidebar"])[0].id).toBe("sidebar");
    expect(searchCommands(list, "not a command")).toEqual([]);
  });
});
describe("shell preferences and shortcuts", () => {
  const event: KeyInput = {
    key: "K",
    altKey: true,
    shiftKey: true,
    ctrlKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
  };
  it("rejects conflicting, reserved or malformed bindings and handles disabled actions", () => {
    const prefs = defaultShellPreferences();
    expect(
      shellPreferencesSchema.safeParse({
        ...prefs,
        shortcuts: { ...defaultShortcuts, sidebar: defaultShortcuts.palette },
      }).success,
    ).toBe(false);
    expect(
      shellPreferencesSchema.safeParse({
        ...prefs,
        shortcuts: { ...defaultShortcuts, palette: "Ctrl+K" },
      }).success,
    ).toBe(false);
    expect(shellPreferencesSchema.safeParse({ ...prefs, workspace: "admin" }).success).toBe(false);
    expect(matchShortcut(event, defaultShortcuts, false)).toBe("palette");
    expect(matchShortcut(event, { ...defaultShortcuts, palette: null }, false)).toBeNull();
    expect(matchShortcut(event, defaultShortcuts, true)).toBeNull();
    for (const change of [
      { repeat: true },
      { isComposing: true },
      { defaultPrevented: true },
      { metaKey: true },
      { ctrlKey: true },
      { altKey: false },
      { shiftKey: false },
      { key: "F11" },
    ])
      expect(matchShortcut({ ...event, ...change }, defaultShortcuts, false)).toBeNull();
  });
  it("persists validated preferences and safely recovers from broken data", () => {
    let raw: string | null = null;
    const storage = {
      getItem: (key: string) => (key === shellStorageKey ? raw : null),
      setItem: (key: string, value: string) => {
        expect(key).toBe(shellStorageKey);
        raw = value;
      },
    };
    expect(loadShellPreferences(storage).preferences).toEqual(defaultShellPreferences());
    const prefs = {
      ...defaultShellPreferences(),
      collapsed: true,
      workspace: "characterBuilder" as const,
    };
    saveShellPreferences(storage, prefs);
    expect(loadShellPreferences(storage).preferences).toEqual(prefs);
    for (const value of ["{bad", "x".repeat(4097), JSON.stringify({ ...prefs, version: 2 })]) {
      raw = value;
      expect(loadShellPreferences(storage).preferences).toEqual(defaultShellPreferences());
      expect(loadShellPreferences(storage).warning).toBeTruthy();
    }
    expect(() =>
      saveShellPreferences(
        {
          setItem: () => {
            throw new Error("quota");
          },
        },
        prefs,
      ),
    ).toThrow();
  });
});
