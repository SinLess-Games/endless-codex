import { t } from "@/ui/i18n/locale";
import { z } from "zod";
import type { PanelId } from "@/ui/workspace/dock-model";

export const playerRoutes = {
  dashboard: {
    title: t("nav.dashboard"),
    detail: "Your adventure overview, quick actions and optional orientation.",
  },
  campaigns: {
    title: t("nav.campaigns"),
    detail:
      "Campaign library and creation will be available after the campaign interface and authorized services are implemented.",
  },
  characters: {
    title: t("nav.characters"),
    detail:
      "Character roster and system-aware creation are planned. No character records are loaded.",
  },
  story: {
    title: t("nav.story"),
    detail: "The narrative and gameplay workspace is not connected to a game session.",
  },
  inventory: {
    title: t("nav.inventory"),
    detail: "Inventory management requires an active character and implemented game rules.",
  },
  journal: {
    title: t("nav.journal"),
    detail: "Session history, quests, notes and timelines are planned.",
  },
  codex: {
    title: t("nav.codex"),
    detail: "The rules library awaits verified licensed content and supported game systems.",
  },
  settings: {
    title: t("nav.settings"),
    detail: "Local appearance and keyboard preferences are available in this preview.",
  },
} as const;
export type PlayerRoute = keyof typeof playerRoutes;
export const routeKeys = Object.keys(playerRoutes) as PlayerRoute[];

export function resolvePlayerRoute(hash: string): PlayerRoute | null {
  if (hash === "" || hash === "#/player" || hash === "#/player/") return "dashboard";
  const match = /^#\/player\/([a-z]+)\/?$/.exec(hash);
  return match && Object.hasOwn(playerRoutes, match[1]) ? (match[1] as PlayerRoute) : null;
}
export const playerHref = (route: PlayerRoute) => "#/player/" + route;

export const workspaces = {
  adventurer: {
    title: "Adventurer",
    routes: [
      "dashboard",
      "campaigns",
      "characters",
      "story",
      "inventory",
      "journal",
      "codex",
      "settings",
    ],
  },
  dungeonMaster: {
    title: "Dungeon Master",
    routes: [
      "dashboard",
      "campaigns",
      "story",
      "journal",
      "codex",
      "characters",
      "inventory",
      "settings",
    ],
  },
  characterBuilder: {
    title: "Character Builder",
    routes: [
      "dashboard",
      "characters",
      "inventory",
      "codex",
      "campaigns",
      "story",
      "journal",
      "settings",
    ],
  },
  immersiveStory: {
    title: "Immersive Story",
    routes: [
      "dashboard",
      "story",
      "journal",
      "characters",
      "campaigns",
      "inventory",
      "codex",
      "settings",
    ],
  },
} as const satisfies Record<string, { title: string; routes: readonly PlayerRoute[] }>;
export type Workspace = keyof typeof workspaces;
export const workspaceKeys = [
  "adventurer",
  "dungeonMaster",
  "characterBuilder",
  "immersiveStory",
] as const;

// Restrict bindings to modified letters; never capture bare keys, Ctrl+K,
// browser reload, tab/window management, or platform navigation shortcuts.
export const shortcutKeys = ["palette", "sidebar", "dashboard", "settings"] as const;
export type ShortcutAction = (typeof shortcutKeys)[number];
export const shortcutLabels: Record<ShortcutAction, string> = {
  palette: "Open command palette",
  sidebar: "Toggle sidebar",
  dashboard: "Go to Dashboard",
  settings: "Go to Settings",
};
const binding = z
  .string()
  .regex(/^Alt\+Shift\+[A-Z]$/)
  .nullable();
export const shortcutSchema = z
  .strictObject({ palette: binding, sidebar: binding, dashboard: binding, settings: binding })
  .refine((value) => {
    const assigned = Object.values(value).filter((v) => v !== null);
    return new Set(assigned).size === assigned.length;
  }, "Shortcut conflict");
export type Shortcuts = z.infer<typeof shortcutSchema>;
export const defaultShortcuts: Shortcuts = {
  palette: "Alt+Shift+K",
  sidebar: "Alt+Shift+B",
  dashboard: null,
  settings: null,
};
export const shellPreferencesSchema = z.strictObject({
  version: z.literal(1),
  collapsed: z.boolean(),
  workspace: z.enum(workspaceKeys),
  shortcuts: shortcutSchema,
});
export type ShellPreferences = z.infer<typeof shellPreferencesSchema>;
export const shellStorageKey = "endless-codex.shell.v1";
export const defaultShellPreferences = (): ShellPreferences => ({
  version: 1,
  collapsed: false,
  workspace: "adventurer",
  shortcuts: { ...defaultShortcuts },
});
export function loadShellPreferences(storage: Pick<Storage, "getItem">): {
  preferences: ShellPreferences;
  warning: string;
} {
  try {
    const raw = storage.getItem(shellStorageKey);
    if (!raw) return { preferences: defaultShellPreferences(), warning: "" };
    if (raw.length > 4096) throw new Error();
    return { preferences: shellPreferencesSchema.parse(JSON.parse(raw)), warning: "" };
  } catch {
    return {
      preferences: defaultShellPreferences(),
      warning: "Invalid or unavailable shell preferences; restored defaults.",
    };
  }
}
export function saveShellPreferences(storage: Pick<Storage, "setItem">, value: ShellPreferences) {
  storage.setItem(shellStorageKey, JSON.stringify(shellPreferencesSchema.parse(value)));
}

export interface KeyInput {
  key: string;
  altKey: boolean;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
}
export function matchShortcut(
  event: KeyInput,
  shortcuts: Shortcuts,
  editable: boolean,
): ShortcutAction | null {
  if (
    editable ||
    event.repeat ||
    event.isComposing ||
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    !event.altKey ||
    !event.shiftKey ||
    !/^[a-z]$/i.test(event.key)
  )
    return null;
  const chord = "Alt+Shift+" + event.key.toUpperCase();
  return shortcutKeys.find((key) => shortcuts[key] === chord) ?? null;
}
export interface Command {
  id: string;
  label: string;
  keywords?: string;
  route?: PlayerRoute;
  action?: ShortcutAction;
  workspace?: Workspace;
  panel?: PanelId;
}
export function searchCommands(
  commands: readonly Command[],
  query: string,
  recent: readonly string[] = [],
): Command[] {
  const q = query.trim().toLowerCase();
  function score(command: Command) {
    if (!q) return 0;
    const label = command.label.toLowerCase();
    const text = (command.label + " " + (command.keywords ?? "")).toLowerCase();
    if (label === q) return 0;
    if (label.startsWith(q)) return 1;
    if (
      label
        .split(/\s+/)
        .map((word) => word[0])
        .join("") === q
    )
      return 2;
    if (text.includes(q)) return 3;
    let cursor = 0;
    for (const char of label) if (char === q[cursor]) cursor++;
    return cursor === q.length ? 4 : Infinity;
  }
  return commands
    .map((command, index) => ({
      command,
      index,
      score: score(command),
      recent: recent.indexOf(command.id),
    }))
    .filter((item) => Number.isFinite(item.score))
    .sort(
      (a, b) =>
        a.score - b.score ||
        (a.recent < 0 ? 999 : a.recent) - (b.recent < 0 ? 999 : b.recent) ||
        a.index - b.index,
    )
    .map((item) => item.command);
}
