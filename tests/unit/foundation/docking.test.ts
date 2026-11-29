import { describe, it, expect } from "vitest";
import {
  presetLayout,
  layoutSchema,
  groups,
  usedPanels,
  dockPanel,
  hidePanel,
  floatPanel,
  updateFloating,
  updateGroup,
  resizeSplit,
  reorderTab,
  defaultDockLibrary,
  addLayout,
  deleteLayout,
  updateLayout,
  activeLayout,
  loadDockLibrary,
  saveDockLibrary,
  parseLayoutDocument,
  librarySchema,
  panelIds,
  dockStorageKey,
} from "@/ui/workspace/dock-model";
import { workspaceKeys } from "@/ui/shell/shell-model";

describe("validated docking model", () => {
  it("provides valid distinct presets and registered panel IDs", () => {
    for (const workspace of workspaceKeys) {
      const layout = presetLayout(workspace);
      expect(layoutSchema.safeParse(layout).success).toBe(true);
      expect(new Set(usedPanels(layout)).size).toBe(usedPanels(layout).length);
      expect(usedPanels(layout).every((p) => panelIds.includes(p))).toBe(true);
    }
    expect(groups(presetLayout("immersiveStory"))).toHaveLength(1);
  });
  it("docks in tabs and both split axes without mutating input", () => {
    const original = presetLayout("immersiveStory");
    const snapshot = JSON.stringify(original);
    let layout = dockPanel(original, "inventory", "group-0", "right");
    expect(layout.nodes.some((n) => n.kind === "split" && n.axis === "horizontal")).toBe(true);
    layout = dockPanel(layout, "dice", "group-0", "below");
    expect(layout.nodes.some((n) => n.kind === "split" && n.axis === "vertical")).toBe(true);
    layout = dockPanel(layout, "inventory", "group-0", "tab");
    expect(groups(layout).find((g) => g.id === "group-0")?.active).toBe("inventory");
    expect(usedPanels(layout).filter((p) => p === "inventory")).toHaveLength(1);
    expect(JSON.stringify(original)).toBe(snapshot);
  });
  it("supports resize bounds, tabs, minimized groups, hiding and float redocking", () => {
    let layout = presetLayout("adventurer");
    layout = resizeSplit(layout, "split-root", 999);
    expect(layout.nodes.find((n) => n.id === "split-root")).toMatchObject({ ratio: 80 });
    layout = resizeSplit(layout, "split-root", -1);
    expect(layout.nodes.find((n) => n.id === "split-root")).toMatchObject({ ratio: 20 });
    layout = reorderTab(layout, "group-0", "character", -1);
    expect(groups(layout)[0].tabs).toEqual(["character", "party"]);
    layout = updateGroup(layout, "group-0", { active: "character", minimized: true });
    expect(groups(layout)[0]).toMatchObject({ active: "character", minimized: true });
    layout = floatPanel(layout, "character");
    expect(layout.floating[0].panel).toBe("character");
    layout = updateFloating(layout, "character", { x: 10, width: 60, minimized: true });
    expect(layout.floating[0]).toMatchObject({ x: 10, width: 60, minimized: true });
    layout = dockPanel(layout, "character", "group-0", "tab");
    expect(layout.floating).toHaveLength(0);
    expect(groups(layout)[0]).toMatchObject({ active: "character", minimized: false });
    for (const p of usedPanels(layout)) layout = hidePanel(layout, p);
    expect(layout.root).toBeNull();
    expect(layout.nodes).toEqual([]);
    expect(usedPanels(dockPanel(layout, "narrative", null, "tab"))).toEqual(["narrative"]);
  });
  it("rejects cycles, detached nodes, duplicates, invalid active tabs and unknown panel IDs", () => {
    const layout = presetLayout("adventurer");
    const variants = [
      { ...layout, root: "unknown" },
      {
        ...layout,
        nodes: layout.nodes.map((n) => (n.id === "split-root" ? { ...n, first: "split-root" } : n)),
      },
      { ...layout, nodes: [...layout.nodes, layout.nodes[0]] },
      {
        ...layout,
        nodes: [
          ...layout.nodes,
          { kind: "group", id: "detached", tabs: ["ai"], active: "ai", minimized: false },
        ],
      },
      {
        ...layout,
        nodes: layout.nodes.map((n) => (n.id === "group-0" ? { ...n, active: "ai" } : n)),
      },
      {
        ...layout,
        nodes: layout.nodes.map((n) =>
          n.id === "group-0" ? { ...n, tabs: ["admin"], active: "admin" } : n,
        ),
      },
      {
        ...layout,
        nodes: layout.nodes.map((n) =>
          n.id === "group-0" ? { ...n, tabs: ["narrative"], active: "narrative" } : n,
        ),
      },
      { ...layout, floating: [{ panel: "narrative", x: 50, y: 50, width: 45, minimized: false }] },
      {
        ...layout,
        nodes: layout.nodes.map((n) => (n.id === "split-root" ? { ...n, ratio: 100 } : n)),
      },
      { ...layout, version: 2 },
    ];
    for (const bad of variants) expect(layoutSchema.safeParse(bad).success).toBe(false);
  });
});
describe("saved layout library", () => {
  it("creates, renames, duplicates, deletes and round-trips documents", () => {
    let lib = defaultDockLibrary("adventurer");
    const layout = activeLayout(lib).layout;
    lib = addLayout(lib, "copy", "Copy", layout);
    lib = updateLayout(lib, { name: "My dock" });
    expect(activeLayout(lib).name).toBe("My dock");
    expect(parseLayoutDocument(JSON.stringify({ name: "My dock", layout }))).toEqual({
      name: "My dock",
      layout,
    });
    expect(() => parseLayoutDocument("x".repeat(20001))).toThrow();
    expect(() =>
      parseLayoutDocument(JSON.stringify({ name: "My dock", layout, code: "bad" })),
    ).toThrow();
    expect(librarySchema.safeParse({ ...lib, activeId: "missing" }).success).toBe(false);
    expect(() => addLayout(lib, "copy", "Duplicate ID", layout)).toThrow();
    expect(deleteLayout(lib).activeId).toBe("default");
  });
  it("persists bounded validated layouts, reports errors and restores defaults", () => {
    let raw: string | null = null;
    const storage = {
      getItem: (key: string) => (key === dockStorageKey ? raw : null),
      setItem: (key: string, value: string) => {
        expect(key).toBe(dockStorageKey);
        raw = value;
      },
    };
    let lib = defaultDockLibrary("immersiveStory");
    for (let i = 0; i < 11; i++)
      lib = addLayout(lib, "copy-" + i, "Copy " + i, presetLayout("adventurer"));
    expect(() => addLayout(lib, "extra", "Extra", presetLayout("adventurer"))).toThrow();
    saveDockLibrary(storage, lib);
    expect(loadDockLibrary(storage, "adventurer").library).toEqual(lib);
    raw = "{invalid";
    expect(loadDockLibrary(storage, "immersiveStory").library).toEqual(
      defaultDockLibrary("immersiveStory"),
    );
    expect(loadDockLibrary(storage, "immersiveStory").warning).toBeTruthy();
    expect(() =>
      saveDockLibrary(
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
