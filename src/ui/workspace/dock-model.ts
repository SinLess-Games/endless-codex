import { z } from "zod";
import type { Workspace } from "@/ui/shell/shell-model";

export const panelRegistry = {
  narrative: "Narrative",
  party: "Party management",
  character: "Character sheet",
  inventory: "Inventory",
  spells: "Spellbook",
  combat: "Tactical combat",
  map: "World map",
  quests: "Quest journal",
  dice: "Dice roller",
  history: "Session history",
  codex: "Codex library",
  notes: "Personal notes",
  ai: "AI transparency",
  activity: "Activity log",
} as const;
export type PanelId = keyof typeof panelRegistry;
export const panelIds = Object.keys(panelRegistry) as PanelId[];
const panel = z.enum(panelIds as [PanelId, ...PanelId[]]);
const id = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const group = z.strictObject({
  kind: z.literal("group"),
  id,
  tabs: z.array(panel).min(1).max(14),
  active: panel,
  minimized: z.boolean(),
});
const split = z.strictObject({
  kind: z.literal("split"),
  id,
  axis: z.enum(["horizontal", "vertical"]),
  ratio: z.number().int().min(20).max(80),
  first: id,
  second: id,
});
const node = z.discriminatedUnion("kind", [group, split]);
export type DockNode = z.infer<typeof node>;
export type Group = z.infer<typeof group>;
const floating = z.strictObject({
  panel,
  x: z.number().int().min(0).max(100),
  y: z.number().int().min(0).max(100),
  width: z.number().int().min(30).max(100),
  minimized: z.boolean(),
});
export type Floating = z.infer<typeof floating>;
export const layoutSchema = z
  .strictObject({
    version: z.literal(1),
    root: id.nullable(),
    nodes: z.array(node).max(27),
    floating: z.array(floating).max(14),
  })
  .superRefine((layout, ctx) => {
    const nodes = new Map(layout.nodes.map((n) => [n.id, n]));
    const seen = new Set<string>(),
      panels = new Set<PanelId>();
    function issue() {
      ctx.addIssue({ code: "custom", message: "Invalid layout graph or duplicate panel" });
    }
    function claim(p: PanelId) {
      if (panels.has(p)) issue();
      panels.add(p);
    }
    function visit(key: string, depth: number) {
      if (depth > 6 || seen.has(key)) {
        issue();
        return;
      }
      const n = nodes.get(key);
      if (!n) {
        issue();
        return;
      }
      seen.add(key);
      if (n.kind === "split") {
        visit(n.first, depth + 1);
        visit(n.second, depth + 1);
      } else {
        if (!n.tabs.includes(n.active)) issue();
        n.tabs.forEach(claim);
      }
    }
    if (layout.root) visit(layout.root, 0);
    if (seen.size !== layout.nodes.length || nodes.size !== layout.nodes.length) issue();
    layout.floating.forEach((f) => claim(f.panel));
  });
export type DockLayout = z.infer<typeof layoutSchema>;
export type DockPosition = "tab" | "left" | "right" | "above" | "below";
export const groups = (layout: DockLayout) =>
  layout.nodes.filter((n): n is Group => n.kind === "group");
export const usedPanels = (layout: DockLayout) => [
  ...groups(layout).flatMap((g) => g.tabs),
  ...layout.floating.map((f) => f.panel),
];
const leaf = (id: string, tabs: PanelId[]): Group => ({
  id,
  kind: "group",
  tabs,
  active: tabs[0],
  minimized: false,
});
export function presetLayout(workspace: Workspace): DockLayout {
  const content: Record<Workspace, PanelId[][]> = {
    adventurer: [
      ["party", "character"],
      ["narrative"],
      ["inventory", "spells"],
      ["dice", "activity"],
    ],
    dungeonMaster: [
      ["party", "quests"],
      ["narrative", "combat"],
      ["map", "codex"],
      ["dice", "history"],
    ],
    characterBuilder: [
      ["character", "party"],
      ["inventory", "spells"],
      ["codex"],
      ["notes", "dice"],
    ],
    immersiveStory: [["narrative", "history", "notes"]],
  };
  const leaves = content[workspace].map((tabs, i) => leaf("group-" + i, tabs));
  if (leaves.length === 1)
    return layoutSchema.parse({ version: 1, root: leaves[0].id, nodes: leaves, floating: [] });
  return layoutSchema.parse({
    version: 1,
    root: "split-root",
    nodes: [
      ...leaves,
      {
        kind: "split",
        id: "split-root",
        axis: "vertical",
        ratio: 72,
        first: "split-main",
        second: "group-3",
      },
      {
        kind: "split",
        id: "split-main",
        axis: "horizontal",
        ratio: 28,
        first: "group-0",
        second: "split-right",
      },
      {
        kind: "split",
        id: "split-right",
        axis: "horizontal",
        ratio: 65,
        first: "group-1",
        second: "group-2",
      },
    ],
    floating: [],
  });
}
function fresh(layout: DockLayout, prefix: string) {
  let i = 0;
  while (layout.nodes.some((n) => n.id === prefix + i)) i++;
  return prefix + i;
}
function replace(layout: DockLayout, old: string, next: string | null) {
  if (layout.root === old) {
    layout.root = next;
    return;
  }
  const parent = layout.nodes.find(
    (n) => n.kind === "split" && (n.first === old || n.second === old),
  );
  if (!parent || parent.kind !== "split") throw new Error("Missing parent");
  if (next !== null) {
    if (parent.first === old) parent.first = next;
    else parent.second = next;
  } else {
    const sibling = parent.first === old ? parent.second : parent.first;
    replace(layout, parent.id, sibling);
    layout.nodes = layout.nodes.filter((n) => n.id !== parent.id);
  }
}
function remove(layout: DockLayout, p: PanelId) {
  layout.floating = layout.floating.filter((f) => f.panel !== p);
  const g = groups(layout).find((n) => n.tabs.includes(p));
  if (!g) return;
  g.tabs = g.tabs.filter((t) => t !== p);
  if (!g.tabs.length) {
    replace(layout, g.id, null);
    layout.nodes = layout.nodes.filter((n) => n.id !== g.id);
  } else if (g.active === p) g.active = g.tabs[0];
}
export function dockPanel(
  input: DockLayout,
  p: PanelId,
  target: string | null,
  position: DockPosition,
): DockLayout {
  const layout = structuredClone(input);
  const source = groups(layout).find((g) => g.tabs.includes(p));
  if (source?.id === target && source.tabs.length === 1)
    return updateGroup(input, source.id, { minimized: false });
  if (source?.id === target && position === "tab") {
    source.active = p;
    source.minimized = false;
    return layoutSchema.parse(layout);
  }
  remove(layout, p);
  if (!layout.root) {
    const g = leaf(fresh(layout, "group-"), [p]);
    layout.root = g.id;
    layout.nodes.push(g);
    return layoutSchema.parse(layout);
  }
  const dest = groups(layout).find((g) => g.id === target) ?? groups(layout)[0];
  if (position === "tab") {
    dest.tabs.push(p);
    dest.active = p;
    dest.minimized = false;
  } else {
    const g = leaf(fresh(layout, "group-"), [p]);
    const splitId = fresh(layout, "split-");
    const before = position === "left" || position === "above";
    replace(layout, dest.id, splitId);
    layout.nodes.push(g, {
      kind: "split",
      id: splitId,
      axis: position === "left" || position === "right" ? "horizontal" : "vertical",
      ratio: 50,
      first: before ? g.id : dest.id,
      second: before ? dest.id : g.id,
    });
  }
  return layoutSchema.parse(layout);
}
export function hidePanel(input: DockLayout, p: PanelId) {
  const layout = structuredClone(input);
  remove(layout, p);
  return layoutSchema.parse(layout);
}
export function floatPanel(input: DockLayout, p: PanelId) {
  const layout = hidePanel(input, p);
  layout.floating.push({ panel: p, x: 75, y: 10, width: 45, minimized: false });
  return layoutSchema.parse(layout);
}
export function updateFloating(
  input: DockLayout,
  p: PanelId,
  change: Partial<Omit<Floating, "panel">>,
) {
  return layoutSchema.parse({
    ...input,
    floating: input.floating.map((f) => (f.panel === p ? { ...f, ...change } : f)),
  });
}
export function updateGroup(
  input: DockLayout,
  key: string,
  change: Partial<Pick<Group, "active" | "minimized" | "tabs">>,
) {
  return layoutSchema.parse({
    ...input,
    nodes: input.nodes.map((n) => (n.id === key && n.kind === "group" ? { ...n, ...change } : n)),
  });
}
export function resizeSplit(input: DockLayout, key: string, ratio: number) {
  return layoutSchema.parse({
    ...input,
    nodes: input.nodes.map((n) =>
      n.id === key && n.kind === "split"
        ? { ...n, ratio: Math.max(20, Math.min(80, Math.round(ratio))) }
        : n,
    ),
  });
}
export function reorderTab(input: DockLayout, key: string, p: PanelId, offset: number) {
  const g = groups(input).find((g) => g.id === key);
  if (!g) return input;
  const tabs = [...g.tabs],
    i = tabs.indexOf(p),
    j = i + offset;
  if (i < 0 || j < 0 || j >= tabs.length) return input;
  [tabs[i], tabs[j]] = [tabs[j], tabs[i]];
  return updateGroup(input, key, { tabs });
}
const saved = z.strictObject({ id, name: z.string().trim().min(1).max(60), layout: layoutSchema });
export const librarySchema = z
  .strictObject({ version: z.literal(1), activeId: id, layouts: z.array(saved).min(1).max(12) })
  .refine(
    (l) =>
      new Set(l.layouts.map((x) => x.id)).size === l.layouts.length &&
      l.layouts.some((x) => x.id === l.activeId),
    "Invalid layout selection",
  );
export type DockLibrary = z.infer<typeof librarySchema>;
export const dockStorageKey = "endless-codex.docking.v1";
export const defaultDockLibrary = (workspace: Workspace): DockLibrary => ({
  version: 1,
  activeId: "default",
  layouts: [{ id: "default", name: "My workspace", layout: presetLayout(workspace) }],
});
export function loadDockLibrary(storage: Pick<Storage, "getItem">, workspace: Workspace) {
  try {
    const raw = storage.getItem(dockStorageKey);
    if (!raw) return { library: defaultDockLibrary(workspace), warning: "" };
    if (raw.length > 100000) throw new Error();
    return { library: librarySchema.parse(JSON.parse(raw)), warning: "" };
  } catch {
    return {
      library: defaultDockLibrary(workspace),
      warning: "Invalid or unavailable saved layouts; restored default.",
    };
  }
}
export function saveDockLibrary(storage: Pick<Storage, "setItem">, value: DockLibrary) {
  const raw = JSON.stringify(librarySchema.parse(value));
  if (raw.length > 100000) throw new Error("Layout storage limit");
  storage.setItem(dockStorageKey, raw);
}
export function parseLayoutDocument(raw: string) {
  if (raw.length > 20000) throw new Error("Layout file too large");
  return saved.omit({ id: true }).parse(JSON.parse(raw));
}
export function activeLayout(library: DockLibrary) {
  const selected = library.layouts.find((l) => l.id === library.activeId);
  if (!selected) throw new Error("Missing selected layout");
  return selected;
}
export function addLayout(library: DockLibrary, key: string, name: string, layout: DockLayout) {
  return librarySchema.parse({
    ...library,
    activeId: key,
    layouts: [...library.layouts, { id: key, name, layout }],
  });
}
export function updateLayout(
  library: DockLibrary,
  change: Partial<Pick<DockLibrary["layouts"][number], "name" | "layout">>,
) {
  return librarySchema.parse({
    ...library,
    layouts: library.layouts.map((l) => (l.id === library.activeId ? { ...l, ...change } : l)),
  });
}
export function deleteLayout(library: DockLibrary) {
  if (library.layouts.length === 1) return library;
  const layouts = library.layouts.filter((l) => l.id !== library.activeId);
  return librarySchema.parse({ ...library, activeId: layouts[0].id, layouts });
}
