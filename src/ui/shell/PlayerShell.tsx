import {
  defaultAccountPreferences,
  type AccountPreferences,
} from "@/shared/schemas/account-profile";
import { builtInThemes } from "@/ui/themes/theme-engine";
import { useAdaptiveQuality } from "@/ui/settings/use-adaptive-quality";
import { AccessibilitySettings } from "@/ui/settings/AccessibilitySettings";
import "@/ui/settings/settings-runtime.css";
import {
  defaultGameplayTools,
  gameplayToolsSchema,
  type GameplayTools,
} from "@/ui/adventure/gameplay-tools";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  BookMarked,
  Compass,
  Home,
  Users,
  Swords,
  Backpack,
  ScrollText,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  MoreHorizontal,
  LockKeyhole,
  type LucideIcon,
} from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { PersonalThemeSurface } from "@/ui/themes/PersonalThemeSurface";
import { resolveTheme, loadLibrary, defaultLibrary, saveLibrary } from "@/ui/themes/theme-library";
import { ThemeEditor } from "@/ui/themes/ThemeEditor";
import type { ThemeLibrary } from "@/shared/schemas/personal-theme";

import { cn } from "@/lib/utils";
import {
  defaultShellPreferences,
  defaultShortcuts,
  loadShellPreferences,
  saveShellPreferences,
  shellPreferencesSchema,
  playerRoutes,
  routeKeys,
  workspaces,
  workspaceKeys,
  playerHref,
  resolvePlayerRoute,
  matchShortcut,
  shortcutKeys,
  shortcutLabels,
  searchCommands,
  type PlayerRoute,
  type ShellPreferences,
  type ShortcutAction,
  type Shortcuts,
  type Command,
  type Workspace,
} from "./shell-model";
import { DockWorkspace } from "@/ui/workspace/DockWorkspace";
import { useDockLibrary } from "@/ui/workspace/use-dock-library";
import { activeLayout, panelIds, panelRegistry } from "@/ui/workspace/dock-model";
import { Dashboard, GuideSettings } from "@/ui/dashboard/Dashboard";
import { useOnboarding } from "@/ui/dashboard/use-onboarding";
import "./player-shell.css";
import { SettingsCenter } from "@/ui/settings/SettingsCenter";
import {
  loadSettings,
  saveSettings,
  defaultSettings,
  effectiveVisual,
} from "@/ui/settings/settings-model";
import { AccountSections } from "@/ui/account/AccountPreview";

import { AdventureContext } from "@/ui/adventure/AdventureContext";
import { AdventureLibrary } from "@/ui/adventure/AdventureLibrary";
import { emptyAdventure } from "@/ui/adventure/preview-model";
import { appendEntry, type PreviewEntry } from "@/ui/adventure/gameplay-model";
import { GameplayPanel } from "@/ui/adventure/GameplayPanels";
import {
  isFeatureEnabled,
  type FeatureFlagKey,
  type FeatureFlagState,
} from "@/shared/schemas/feature-flags";

const icons: Record<PlayerRoute, LucideIcon> = {
  dashboard: Home,
  campaigns: Compass,
  characters: Users,
  story: Swords,
  inventory: Backpack,
  journal: ScrollText,
  codex: BookMarked,
  settings: Settings,
};
const mobileRoutes = ["dashboard", "campaigns", "characters", "settings"] as const;
const commands: Command[] = [
  ...panelIds.map((panel) => ({
    id: "panel-" + panel,
    label: "Open " + panelRegistry[panel] + " panel",
    route: "story" as const,
    panel,
    keywords: "dock workspace layout",
  })),
  ...workspaceKeys.map((workspace) => ({
    id: "workspace-" + workspace,
    label: "Switch to " + workspaces[workspace].title,
    workspace,
    keywords: "workspace preset",
  })),
  ...routeKeys.map((route) => ({
    id: "go-" + route,
    label: "Go to " + playerRoutes[route].title,
    route,
    keywords: route === "settings" ? "appearance theme preferences shortcuts" : route,
  })),
  {
    id: "toggle-sidebar",
    label: "Toggle sidebar",
    action: "sidebar",
    keywords: "collapse expand navigation",
  },
];
function readPreferences() {
  try {
    return loadShellPreferences(window.localStorage);
  } catch {
    return { preferences: defaultShellPreferences(), warning: "Local preferences unavailable." };
  }
}
function readThemes() {
  try {
    return loadLibrary(window.localStorage).library;
  } catch {
    return defaultLibrary();
  }
}
function editableTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest(
      "input,textarea,select,[contenteditable]:not([contenteditable='false']),[role='textbox'],[role='combobox']",
    )
  );
}

function NavLink({
  route,
  current,
  compact = false,
  onNavigate,
}: {
  route: PlayerRoute;
  current: PlayerRoute | null;
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const Icon = icons[route];
  const link = (
    <a
      href={playerHref(route)}
      onClick={onNavigate}
      aria-current={current === route ? "page" : undefined}
      aria-label={playerRoutes[route].title}
      className={cn(
        "shell-nav-link",
        current === route && "shell-nav-active",
        compact && "shell-nav-compact",
      )}
    >
      <Icon aria-hidden="true" className="size-5 shrink-0" />
      <span className={compact ? "sr-only" : undefined}>{playerRoutes[route].title}</span>
    </a>
  );
  return (
    <Tooltip text={playerRoutes[route].title} side={compact ? "right" : "top"}>
      {link}
    </Tooltip>
  );
}
function ShortcutSettings({
  shortcuts,
  onSave,
}: {
  shortcuts: Shortcuts;
  onSave: (value: Shortcuts) => boolean;
}) {
  const [draft, setDraft] = useState(shortcuts);
  const valid = shellPreferencesSchema.safeParse({
    ...defaultShellPreferences(),
    shortcuts: draft,
  }).success;
  return (
    <section className="shell-panel grid gap-3" aria-labelledby="shortcut-heading">
      <h2 id="shortcut-heading" className="shell-section-title">
        Keyboard shortcuts
      </h2>
      <p>
        Choose modified letter bindings or disable them. Operating system and browser shortcuts may
        take precedence.
      </p>
      {shortcutKeys.map((action) => (
        <label key={action} className="grid gap-1 sm:grid-cols-2 sm:items-center">
          {shortcutLabels[action]}
          <select
            aria-label={shortcutLabels[action]}
            className="shell-select"
            value={draft[action] ?? ""}
            onChange={(e) => setDraft({ ...draft, [action]: e.target.value || null })}
          >
            <option value="">Disabled</option>
            {Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").map((letter) => (
              <option key={letter} value={"Alt+Shift+" + letter}>
                Alt + Shift + {letter}
              </option>
            ))}
          </select>
        </label>
      ))}
      {!valid && <p role="alert">Shortcut conflict: each action needs a unique binding.</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!valid} onClick={() => onSave(draft)}>
          Save shortcuts
        </Button>
        <Button variant="outline" onClick={() => setDraft({ ...defaultShortcuts })}>
          Reset shortcut draft
        </Button>
      </div>
    </section>
  );
}

function CommandPalette({
  open,
  setOpen,
  recent,
  onCommand,
  trigger,
  shortcuts,
  workspace,
  currentRoute,
  focusAfterNavigation,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  recent: string[];
  onCommand: (command: Command) => void;
  trigger: ReactNode;
  shortcuts: Shortcuts;
  workspace: Workspace;
  currentRoute: PlayerRoute | null;
  focusAfterNavigation: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const navigated = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const contextCommands = [...commands]
    .filter((command) => command.workspace !== workspace)
    .sort((a, b) => {
      const order = workspaces[workspace].routes as readonly PlayerRoute[];
      return (a.route ? order.indexOf(a.route) : 100) - (b.route ? order.indexOf(b.route) : 100);
    });
  const results = searchCommands(contextCommands, query, recent);
  const selected = Math.min(active, Math.max(0, results.length - 1));
  function close(value: boolean) {
    setOpen(value);
    if (!value) {
      setQuery("");
      setActive(0);
    }
  }
  function run(command: Command) {
    navigated.current = !!command.route;
    close(false);
    onCommand(command);
  }
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        heading="Command palette"
        description="Search registered navigation and interface commands."
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          returnFocus.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          document.getElementById("shell-command-query")?.focus();
        }}
        onCloseAutoFocus={(e) => {
          if (navigated.current) {
            e.preventDefault();
            focusAfterNavigation();
          } else if (returnFocus.current?.isConnected) {
            e.preventDefault();
            returnFocus.current.focus();
          }
          navigated.current = false;
        }}
      >
        <Input
          id="shell-command-query"
          aria-label="Search commands"
          placeholder="Search commands…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive(Math.min(selected + 1, Math.max(0, results.length - 1)));
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive(Math.max(0, selected - 1));
            }
            if (e.key === "Enter" && results[selected]) {
              e.preventDefault();
              run(results[selected]);
            }
          }}
        />
        <p role="status" className="text-sm text-muted-foreground">
          {results.length} commands{results[selected] ? " · " + results[selected].label : ""}
        </p>
        <div className="grid gap-1" aria-label="Matching commands">
          {results.map((command, index) => (
            <Button
              key={command.id}
              variant={index === selected ? "secondary" : "ghost"}
              className="justify-between whitespace-normal"
              onClick={() => run(command)}
            >
              {command.label}
              {command.route === currentRoute && <span className="text-xs">Current</span>}
              {command.action === "sidebar" && shortcuts.sidebar && (
                <kbd className="text-xs">{shortcuts.sidebar}</kbd>
              )}
            </Button>
          ))}
          {!results.length && <p>No matching commands.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Shell({
  themeFlag,
  domainFlags,
  accountAppearance,
}: {
  themeFlag: FeatureFlagState | null;
  domainFlags: readonly FeatureFlagState[];
  accountAppearance?: AccountPreferences;
}) {
  const [settingsInitial] = useState(() => {
    try {
      return loadSettings(window.localStorage);
    } catch {
      return { value: defaultSettings(), warning: "Settings storage unavailable." };
    }
  });
  const [settings, setSettings] = useState(settingsInitial.value);
  const [adventure, setAdventure] = useState(emptyAdventure);
  const [art, setArt] = useState<Record<string, string>>({});
  const [campaignSelection, setCampaignSelection] = useState("");
  const activeCampaign = adventure.campaigns.find((c) => c.id === campaignSelection && !c.archived);
  const [histories, setHistories] = useState<Record<string, PreviewEntry[]>>({});
  const historyKey = activeCampaign?.id ?? "unassigned-preview";
  const [gameplayTools, setGameplayTools] = useState<Record<string, GameplayTools>>({});
  const tools = gameplayTools[historyKey] ?? defaultGameplayTools();
  const entries = histories[historyKey] ?? [];
  const scopedAdventure = {
    campaigns: activeCampaign ? [activeCampaign] : [],
    characters: activeCampaign
      ? adventure.characters.filter((c) => c.campaignId === activeCampaign.id)
      : [],
  };

  const setArtwork = (id: string, image: string | null) =>
    setArt((current) => {
      const next = { ...current };
      if (image === null) delete next[id];
      else next[id] = image;
      return next;
    });
  const fixtureEnabled = (key: FeatureFlagKey) =>
    isFeatureEnabled(domainFlags.find((flag) => flag.key === key) ?? null, true);
  const [initial] = useState(readPreferences);
  const [prefs, setPrefs] = useState(initial.preferences);
  const dock = useDockLibrary(prefs.workspace);
  const guide = useOnboarding();
  const [dockView, setDockView] = useState(0);
  const [notice, setNotice] = useState(initial.warning || settingsInitial.warning);
  const [route, setRoute] = useState(() => resolvePlayerRoute(window.location.hash));
  const [library, setLibrary] = useState<ThemeLibrary>(readThemes);
  const [appearanceRevision, setAppearanceRevision] = useState(0);
  const [systemLight, setSystemLight] = useState(
    () => window.matchMedia("(prefers-color-scheme: light)").matches,
  );
  const [palette, setPalette] = useState(false);
  const [more, setMore] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousRoute = useRef(route);
  const main = useRef<HTMLElement>(null);
  const mobileNavigated = useRef(false);
  function commit(next: ShellPreferences, message: string) {
    try {
      saveShellPreferences(window.localStorage, next);
      setPrefs(next);
      setNotice(message);
      return true;
    } catch {
      setNotice("Could not save shell preferences; previous saved values retained.");
      return false;
    }
  }
  function navigate(next: PlayerRoute) {
    if (route === next) {
      heading.current?.focus();
      return;
    }
    window.location.hash = playerHref(next);
  }
  function perform(action: ShortcutAction) {
    if (action === "palette") setPalette(true);
    else if (action === "sidebar")
      commit(
        { ...prefs, collapsed: !prefs.collapsed },
        prefs.collapsed ? "Sidebar expanded." : "Sidebar collapsed.",
      );
    else navigate(action);
  }
  useEffect(() => {
    const update = () => setRoute(resolvePlayerRoute(window.location.hash));
    window.addEventListener("hashchange", update);
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const updateSystem = () => setSystemLight(media.matches);
    media.addEventListener("change", updateSystem);
    return () => {
      window.removeEventListener("hashchange", update);
      media.removeEventListener("change", updateSystem);
    };
  }, []);
  useEffect(() => {
    document.title =
      (route ? playerRoutes[route].title : "Page not found") + " · Endless Codex preview";
    if (previousRoute.current !== route) {
      heading.current?.focus();
      main.current?.scrollIntoView({ block: "start" });
      previousRoute.current = route;
    }
  }, [route]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (palette || more || document.querySelector('[role="dialog"]')) return;
      const action = matchShortcut(event, prefs.shortcuts, editableTarget(event.target));
      if (action) {
        event.preventDefault();
        perform(action);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const reader = accountAppearance ?? {
    ...defaultAccountPreferences,
    readingWidth: settings.reading.width,
    readingSpacing: settings.reading.spacing,
    readingFont: settings.reading.font,
    readingDirection: settings.direction,
    preferCaptions: settings.reading.captions,
  };
  const accessibility = accountAppearance ?? library.accessibility;
  const theme =
    reader.themePreset === "device"
      ? resolveTheme(library, systemLight)
      : builtInThemes[reader.themePreset];
  const adaptiveSlow = useAdaptiveQuality(
    settings.graphics === "adaptive" &&
      !settings.visual.batterySaver &&
      !accessibility.reducedMotion &&
      !accessibility.lowStimulation,
  );
  const visual = effectiveVisual(
    settings,
    accessibility.reducedMotion,
    accessibility.lowStimulation,
    adaptiveSlow,
  );
  const runtimeTheme = {
    ...theme,
    effects: { ...theme.effects, glow: visual.glow ? theme.effects.glow : 0 },
    background: { ...theme.background, blur: visual.blur ? theme.background.blur : 0 },
  };
  function savePlayerSettings(next: typeof settings) {
    try {
      saveSettings(window.localStorage, next);
      setSettings(next);
      setNotice("Settings saved locally.");
    } catch {
      setNotice("Settings could not be saved; previous settings retained.");
    }
  }

  const title = route ? playerRoutes[route].title : "Page not found";
  return (
    <AdventureContext.Provider
      value={{
        flags: domainFlags,
        state: scopedAdventure,
        setState: setAdventure,
        art,
        setArtwork,
        entries,
        tools,
        diceMotion: visual.diceMotion,
        reader,
        updateTools: (fn) => {
          setGameplayTools((current) => ({
            ...current,
            [historyKey]: gameplayToolsSchema.parse(
              fn(current[historyKey] ?? defaultGameplayTools()),
            ),
          }));
        },
        addEntry: (entry) => {
          const recorded = { ...entry, id: crypto.randomUUID(), at: Date.now() };
          setHistories((current) => ({
            ...current,
            [historyKey]: appendEntry(current[historyKey] ?? [], recorded),
          }));
        },
      }}
    >
      <PersonalThemeSurface
        theme={runtimeTheme}
        lang="en"
        data-reading-width={reader.readingWidth}
        data-reading-spacing={reader.readingSpacing}
        data-reading-font={reader.readingFont}
        data-graphics-glow={visual.glow ? "on" : "off"}
        data-graphics-blur={visual.blur ? "on" : "off"}
        data-graphics-particles={visual.particles ? "on" : "off"}
        data-dice-motion={visual.diceMotion ? "on" : "off"}
        direction={settings.direction}
        access={accessibility}
        className="player-shell"
        data-testid="player-shell"
      >
        <a
          href="#shell-main"
          className="shell-skip"
          onClick={(e) => {
            e.preventDefault();
            heading.current?.focus();
          }}
        >
          Skip to workspace content
        </a>
        <header className="shell-header">
          <div className="flex min-w-0 items-center gap-2">
            <BookOpen className="size-6 shrink-0" aria-hidden="true" />
            <span className="font-heading font-semibold">Endless Codex</span>
          </div>
          <label className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-sm">Workspace</span>
            <select
              className="shell-select"
              aria-label="Active workspace"
              value={prefs.workspace}
              onChange={(e) => {
                const next = shellPreferencesSchema.parse({ ...prefs, workspace: e.target.value });
                commit(next, "Workspace selected. Navigation priority updated.");
              }}
            >
              {workspaceKeys.map((key) => (
                <option key={key} value={key}>
                  {workspaces[key].title}
                </option>
              ))}
            </select>
          </label>
          <CommandPalette
            open={palette}
            setOpen={setPalette}
            shortcuts={prefs.shortcuts}
            recent={recent}
            workspace={prefs.workspace}
            currentRoute={route}
            focusAfterNavigation={() => heading.current?.focus()}
            onCommand={(command) => {
              setRecent((current) =>
                [command.id, ...current.filter((id) => id !== command.id)].slice(0, 8),
              );
              if (command.panel) {
                if (fixtureEnabled("docking") && dock.openPanel(command.panel)) {
                  setDockView((v) => v + 1);
                  navigate("story");
                }
              } else if (command.route) navigate(command.route);
              else if (command.action) perform(command.action);
              else if (command.workspace)
                commit(
                  { ...prefs, workspace: command.workspace },
                  "Workspace selected. Navigation priority updated.",
                );
            }}
            trigger={
              <Button
                variant="outline"
                aria-label="Open command palette"
                tooltip={
                  prefs.shortcuts.palette
                    ? "Search commands · " + prefs.shortcuts.palette
                    : "Search navigation and workspace commands"
                }
              >
                <Search aria-hidden="true" />
                <span>Commands</span>
              </Button>
            }
          />
          <span className="shell-preview-label">
            <LockKeyhole className="size-4" aria-hidden="true" /> Local preview
          </span>
        </header>
        <div className={cn("shell-body", prefs.collapsed && "shell-collapsed")}>
          <aside className="shell-sidebar" aria-label="Player sidebar">
            <Button
              variant="ghost"
              aria-label={prefs.collapsed ? "Expand sidebar" : "Collapse sidebar"}
              tooltip={
                (prefs.collapsed ? "Expand sidebar" : "Collapse sidebar") +
                (prefs.shortcuts.sidebar ? " · " + prefs.shortcuts.sidebar : "")
              }
              tooltipSide="right"
              aria-expanded={!prefs.collapsed}
              aria-controls="shell-navigation"
              onClick={() => perform("sidebar")}
              className={cn("w-full", prefs.collapsed ? "justify-center" : "justify-start")}
            >
              {prefs.collapsed ? (
                <PanelLeftOpen aria-hidden="true" />
              ) : (
                <PanelLeftClose aria-hidden="true" />
              )}
              {!prefs.collapsed && <span>Collapse</span>}
            </Button>
            <nav id="shell-navigation" aria-label="Player navigation" className="grid gap-1">
              {workspaces[prefs.workspace].routes.map((item) => (
                <NavLink key={item} route={item} current={route} compact={prefs.collapsed} />
              ))}
            </nav>
          </aside>
          <main ref={main} id="shell-main" className="shell-content">
            <nav aria-label="Workspace breadcrumb" className="shell-crumb">
              <a href={playerHref("dashboard")}>Player workspace</a>
              <span aria-hidden="true"> / </span>
              <span aria-current="page">{title}</span>
            </nav>
            <h1 tabIndex={-1} ref={heading} className="shell-heading">
              {title}
            </h1>
            <p className="shell-intro">
              {route
                ? playerRoutes[route].detail
                : "This player route is not registered. Choose a valid destination."}
            </p>
            {route === "settings" ? (
              <SettingsCenter
                value={settings}
                onSave={savePlayerSettings}
                workspace={
                  <GuideSettings
                    guide={guide}
                    onNavigate={navigate}
                    onboardingEnabled={fixtureEnabled("onboarding")}
                    hintsEnabled={fixtureEnabled("contextualHints")}
                  />
                }
                flags={domainFlags}
                shortcuts={
                  <ShortcutSettings
                    shortcuts={prefs.shortcuts}
                    onSave={(shortcuts) =>
                      commit({ ...prefs, shortcuts }, "Keyboard shortcuts saved.")
                    }
                  />
                }
                accessibility={
                  <AccessibilitySettings
                    access={library.accessibility}
                    value={settings}
                    onSave={savePlayerSettings}
                    onAccess={(access) => {
                      try {
                        const next = { ...library, accessibility: access };
                        saveLibrary(window.localStorage, next);
                        setLibrary(next);
                        setAppearanceRevision((n) => n + 1);
                        setNotice("Accessibility preferences saved.");
                      } catch {
                        setNotice("Accessibility preferences could not be saved.");
                      }
                    }}
                  />
                }
                appearance={
                  <section aria-label="Appearance preferences" className="shell-panel min-w-0">
                    <ThemeEditor
                      key={appearanceRevision}
                      flag={themeFlag}
                      capabilityAvailable={true}
                      embedded
                      onLibraryChange={setLibrary}
                    />
                  </section>
                }
                account={<AccountSections flags={domainFlags} />}
              />
            ) : route === "campaigns" || route === "characters" ? (
              <AdventureLibrary
                key={route}
                kind={route}
                state={adventure}
                onChange={setAdventure}
                art={art}
                onArtwork={setArtwork}
                enabled={fixtureEnabled(route)}
              />
            ) : route === "inventory" || route === "journal" || route === "codex" ? (
              <section className="shell-panel">
                <GameplayPanel panel={route === "journal" ? "history" : route} />
              </section>
            ) : route === "story" ? (
              <>
                <label className="grid gap-1">
                  Active preview campaign
                  <select
                    className="shell-select"
                    value={activeCampaign?.id ?? ""}
                    onChange={(e) => setCampaignSelection(e.target.value)}
                  >
                    <option value="">No campaign selected</option>
                    {adventure.campaigns
                      .filter((c) => !c.archived)
                      .map((c) => (
                        <option value={c.id} key={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </label>
                {fixtureEnabled("docking") ? (
                  <DockWorkspace
                    key={dock.library.activeId + "-" + dockView + "-" + historyKey}
                    workspace={prefs.workspace}
                    controller={dock}
                    focusedPanelsEnabled={fixtureEnabled("mobileFocusedPanels")}
                  />
                ) : (
                  <section className="shell-panel grid gap-3">
                    <p>Dockable workspaces are disabled in this preview.</p>
                    {(["narrative", "dice", "combat", "party", "character"] as const).map(
                      (panel) => (
                        <GameplayPanel key={panel} panel={panel} />
                      ),
                    )}
                  </section>
                )}
              </>
            ) : route === "dashboard" ? (
              fixtureEnabled("dashboard") ? (
                <Dashboard
                  guide={guide}
                  onNavigate={navigate}
                  onPalette={() => setPalette(true)}
                  workspace={prefs.workspace}
                  layoutName={activeLayout(dock.library).name}
                  onboardingEnabled={fixtureEnabled("onboarding")}
                  hintsEnabled={fixtureEnabled("contextualHints")}
                />
              ) : (
                <section className="shell-panel">
                  <p>
                    Player dashboard is disabled in this preview. Use navigation to access available
                    features.
                  </p>
                </section>
              )
            ) : route ? (
              <section className="shell-panel grid gap-3">
                <h2 className="shell-section-title">Not available yet</h2>
                <p>No live data or actions are available for this destination.</p>
                <a className="shell-inline-link" href={playerHref("dashboard")}>
                  Return to Dashboard
                </a>
              </section>
            ) : (
              <section className="shell-panel">
                <a className="shell-inline-link" href={playerHref("dashboard")}>
                  Return to Dashboard
                </a>
              </section>
            )}
            <p role="status" className="shell-notice">
              {notice}
            </p>
          </main>
        </div>
        <nav className="shell-mobile" aria-label="Mobile navigation">
          {mobileRoutes.map((item) => (
            <NavLink key={item} route={item} current={route} />
          ))}
          <Dialog open={more} onOpenChange={setMore}>
            <DialogTrigger asChild>
              <Button variant="ghost" className="shell-mobile-more">
                <MoreHorizontal aria-hidden="true" className="size-5" />
                <span>More</span>
              </Button>
            </DialogTrigger>
            <DialogContent
              onCloseAutoFocus={(e) => {
                if (mobileNavigated.current) {
                  e.preventDefault();
                  heading.current?.focus();
                  mobileNavigated.current = false;
                }
              }}
              className={
                fixtureEnabled("mobileBottomSheets") ? "mobile-navigation-sheet" : undefined
              }
              heading="More destinations"
              description="All player destinations remain available in every workspace."
            >
              <nav aria-label="Additional player navigation" className="grid gap-1">
                {workspaces[prefs.workspace].routes
                  .filter((item) => !mobileRoutes.some((mobile) => mobile === item))
                  .map((item) => (
                    <NavLink
                      key={item}
                      route={item}
                      current={route}
                      onNavigate={() => {
                        mobileNavigated.current = true;
                        setMore(false);
                      }}
                    />
                  ))}
              </nav>
            </DialogContent>
          </Dialog>
        </nav>
      </PersonalThemeSurface>
    </AdventureContext.Provider>
  );
}

/** No production route mounts this shell until a trusted session exists. */
export function PlayerShellPreview({
  themeFlag,
  domainFlags = [],
  accountAppearance,
}: {
  themeFlag: FeatureFlagState | null;
  domainFlags?: readonly FeatureFlagState[];
  accountAppearance?: AccountPreferences;
}) {
  if (!isFeatureEnabled(domainFlags.find((flag) => flag.key === "playerShell") ?? null, true))
    return (
      <main>
        <h1>Player application shell is disabled in this preview.</h1>
      </main>
    );
  return (
    <Shell themeFlag={themeFlag} domainFlags={domainFlags} accountAppearance={accountAppearance} />
  );
}
