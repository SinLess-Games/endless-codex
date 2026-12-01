import { useRef, useState, useSyncExternalStore, type DragEvent, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PanelTabs, PanelTabList, PanelTab, PanelTabContent } from "@/components/ui/panel-tabs";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import {
  panelIds,
  panelRegistry,
  groups,
  usedPanels,
  dockPanel,
  hidePanel,
  floatPanel,
  updateFloating,
  updateGroup,
  resizeSplit,
  reorderTab,
  presetLayout,
  activeLayout,
  addLayout,
  updateLayout,
  deleteLayout,
  parseLayoutDocument,
  type DockLibrary,
  type DockLayout,
  type PanelId,
  type DockPosition,
  type DockNode,
  type Group,
  type Floating,
} from "./dock-model";
import type { Workspace } from "@/ui/shell/shell-model";
import "./dock-workspace.css";
import { GameplayPanel } from "@/ui/adventure/GameplayPanels";

import type { DockController as Controller } from "./use-dock-library";
const positions: DockPosition[] = ["tab", "left", "right", "above", "below"];
const groupLabel = (g: Group) => g.tabs.map((p) => panelRegistry[p]).join(" / ");
function PanelBody({ panel }: { panel: PanelId }) {
  return <GameplayPanel panel={panel} />;
}
function PanelControls({
  panel,
  layout,
  controller,
  groupId,
  onFocus,
}: {
  panel: PanelId;
  layout: DockLayout;
  controller: Controller;
  groupId?: string;
  onFocus: () => void;
}) {
  const [open, setOpen] = useState(false);
  const changed = useRef(false);
  const [target, setTarget] = useState(groupId ?? groups(layout)[0]?.id ?? "");
  const [position, setPosition] = useState<DockPosition>("tab");
  const validTarget = groups(layout).some((g) => g.id === target)
    ? target
    : (groups(layout)[0]?.id ?? "");
  const label = panelRegistry[panel];
  function run(fn: (l: DockLayout) => DockLayout, msg: string) {
    if (controller.change(fn, msg)) {
      changed.current = true;
      setOpen(false);
      onFocus();
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          aria-label={"Arrange " + label}
          tooltip={"Move, split, float or hide " + label}
        >
          Arrange
        </Button>
      </DialogTrigger>
      <DialogContent
        heading={"Arrange " + label}
        description="Move, split, hide or float this panel. All controls work without dragging."
        onCloseAutoFocus={(e) => {
          if (changed.current) {
            e.preventDefault();
            onFocus();
            changed.current = false;
          }
        }}
      >
        <label className="grid gap-1">
          Destination group
          <select
            className="shell-select"
            value={validTarget}
            onChange={(e) => setTarget(e.target.value)}
          >
            {groups(layout).map((g) => (
              <option key={g.id} value={g.id}>
                {groupLabel(g)}
              </option>
            ))}
            {!groups(layout).length && <option value="">New group</option>}
          </select>
        </label>
        <label className="grid gap-1">
          Dock position
          <select
            className="shell-select"
            value={position}
            onChange={(e) => setPosition(e.target.value as DockPosition)}
          >
            {positions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <Button
          onClick={() =>
            run((l) => dockPanel(l, panel, validTarget || null, position), label + " docked.")
          }
        >
          Apply docking
        </Button>
        {groupId && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() =>
                controller.change((l) => reorderTab(l, groupId, panel, -1), "Tab moved.")
              }
            >
              Move tab earlier
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                controller.change((l) => reorderTab(l, groupId, panel, 1), "Tab moved.")
              }
            >
              Move tab later
            </Button>
          </div>
        )}
        {groupId && (
          <Button
            variant="outline"
            onClick={() => run((l) => floatPanel(l, panel), label + " floated.")}
          >
            Float panel
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => run((l) => hidePanel(l, panel), label + " hidden.")}
        >
          Hide panel
        </Button>
      </DialogContent>
    </Dialog>
  );
}
function Splitter({
  node,
  controller,
}: {
  node: Extract<DockNode, { kind: "split" }>;
  controller: Controller;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const pointer = useRef<number | null>(null);
  function ratio(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return node.ratio;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const raw =
      node.axis === "horizontal"
        ? (rtl ? box.right - e.clientX : e.clientX - box.left) / box.width
        : (e.clientY - box.top) / box.height;
    return Math.max(20, Math.min(80, Math.round(raw * 100)));
  }
  return (
    <div
      className="dock-divider"
      role="separator"
      tabIndex={0}
      aria-label={"Resize " + node.id}
      aria-orientation={node.axis === "horizontal" ? "vertical" : "horizontal"}
      aria-valuemin={20}
      aria-valuemax={80}
      aria-valuenow={draft ?? node.ratio}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDraft(ratio(e));
      }}
      onPointerMove={(e) => {
        if (pointer.current === e.pointerId) {
          const value = ratio(e);
          setDraft(value);
          e.currentTarget.parentElement?.style.setProperty("--dock-ratio", value + "%");
        }
      }}
      onPointerUp={(e) => {
        if (pointer.current !== e.pointerId) return;
        pointer.current = null;
        const value = ratio(e);
        setDraft(null);
        e.currentTarget.parentElement?.style.setProperty("--dock-ratio", node.ratio + "%");
        controller.change((l) => resizeSplit(l, node.id, value), "Split resized.");
      }}
      onLostPointerCapture={(e) => {
        if (pointer.current !== null) {
          pointer.current = null;
          setDraft(null);
          e.currentTarget.parentElement?.style.setProperty("--dock-ratio", node.ratio + "%");
        }
      }}
      onPointerCancel={(e) => {
        pointer.current = null;
        setDraft(null);
        e.currentTarget.parentElement?.style.setProperty("--dock-ratio", node.ratio + "%");
      }}
      onKeyDown={(e) => {
        const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
        const delta =
          e.key === "ArrowRight"
            ? rtl
              ? -5
              : 5
            : e.key === "ArrowLeft"
              ? rtl
                ? 5
                : -5
              : e.key === "ArrowDown"
                ? 5
                : e.key === "ArrowUp"
                  ? -5
                  : 0;
        if (delta || e.key === "Home" || e.key === "End") {
          e.preventDefault();
          controller.change(
            (l) =>
              resizeSplit(
                l,
                node.id,
                e.key === "Home" ? 20 : e.key === "End" ? 80 : node.ratio + delta,
              ),
            "Split resized.",
          );
        }
      }}
      title="Drag or use arrow keys to resize"
    >
      <span />
    </div>
  );
}
function FloatingPanel({
  item,
  layout,
  controller,
  onFocus,
}: {
  item: Floating;
  layout: DockLayout;
  controller: Controller;
  onFocus: () => void;
}) {
  const label = panelRegistry[item.panel];
  return (
    <section
      className="dock-float dock-group"
      aria-label={"Floating " + label}
      id={"floating-" + item.panel}
      tabIndex={-1}
      style={{
        width: item.width + "%",
        insetInlineStart: ((100 - item.width) * item.x) / 100 + "%",
        top: item.y * 0.3 + "%",
        maxHeight: "calc(100% - " + item.y * 0.3 + "%)",
      }}
    >
      <div className="dock-toolbar">
        <h3 className="font-semibold">{label} · Floating</h3>
        <Button
          variant="outline"
          onClick={() =>
            controller.change(
              (l) => updateFloating(l, item.panel, { minimized: !item.minimized }),
              "Floating panel updated.",
            )
          }
        >
          {item.minimized ? "Restore" : "Minimize"}
        </Button>
        <PanelControls
          panel={item.panel}
          layout={layout}
          controller={controller}
          onFocus={onFocus}
        />
      </div>
      {!item.minimized && (
        <>
          <PanelBody panel={item.panel} />
          <div className="dock-float-controls">
            {(["x", "y", "width"] as const).map((key) => (
              <label key={key} className="grid gap-1 text-sm">
                {key === "x"
                  ? "Horizontal position"
                  : key === "y"
                    ? "Vertical position"
                    : "Floating width"}
                <input
                  type="range"
                  min={key === "width" ? 30 : 0}
                  max={100}
                  value={item[key]}
                  onChange={(e) =>
                    controller.change(
                      (l) => updateFloating(l, item.panel, { [key]: Number(e.target.value) }),
                      "Floating position updated.",
                    )
                  }
                />
              </label>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

const focusedQuery = "(max-width: 767px), (pointer: coarse) and (max-width: 1024px)";
function subscribeCompact(callback: () => void) {
  const media = window.matchMedia(focusedQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
function compactViewport() {
  return window.matchMedia(focusedQuery).matches;
}

export function DockWorkspace({
  workspace,
  controller,
  focusedPanelsEnabled = false,
}: {
  workspace: Workspace;
  controller: Controller;
  focusedPanelsEnabled?: boolean;
}) {
  const { library, notice } = controller;
  const saved = activeLayout(library),
    layout = saved.layout;
  const compact = useSyncExternalStore(subscribeCompact, compactViewport, () => false);
  const [focusMode, setFocusMode] = useState(false);
  const [focusedPanel, setFocusedPanel] = useState<PanelId>("narrative");
  const visiblePanels = usedPanels(layout);
  const selectedPanel = visiblePanels.includes(focusedPanel) ? focusedPanel : visiblePanels[0];
  const focused = compact && focusedPanelsEnabled && focusMode;
  const [maximized, setMaximized] = useState<string | null>(null);
  const [dragging, setDragging] = useState<PanelId | null>(null);
  const dragRef = useRef<PanelId | null>(null);
  const [add, setAdd] = useState<PanelId>("narrative");
  const [name, setName] = useState(saved.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const hidden = panelIds.filter((p) => !usedPanels(layout).includes(p));
  const currentAdd = hidden.includes(add) ? add : hidden[0];
  const maxGroup = groups(layout).find((g) => g.id === maximized);
  function focus() {
    requestAnimationFrame(() => heading.current?.focus());
  }
  function select(next: DockLibrary, message: string) {
    if (controller.commit(next, message)) {
      setName(activeLayout(next).name);
      setMaximized(null);
      setConfirmDelete(false);
      setConfirmReset(false);
    }
  }
  function saveCopy(usePreset: boolean) {
    try {
      select(
        addLayout(
          library,
          "layout-" + crypto.randomUUID(),
          usePreset ? "New " + workspace + " layout" : saved.name.slice(0, 52) + " copy",
          usePreset ? presetLayout(workspace) : structuredClone(layout),
        ),
        "Layout saved.",
      );
    } catch {
      controller.setNotice("Layout library is full or invalid.");
    }
  }
  function drop(e: DragEvent, target: string, position: DockPosition) {
    if (!dragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const p = dragRef.current;
    dragRef.current = null;
    setDragging(null);
    controller.change((l) => dockPanel(l, p, target, position), panelRegistry[p] + " docked.");
  }
  function renderNode(key: string): React.ReactNode {
    const node = layout.nodes.find((n) => n.id === key);
    if (!node) return null;
    if (node.kind === "split")
      return (
        <div
          key={key}
          className={"dock-split dock-" + node.axis}
          style={{ "--dock-ratio": node.ratio + "%" } as React.CSSProperties}
        >
          {renderNode(node.first)}
          <Splitter node={node} controller={controller} />
          {renderNode(node.second)}
        </div>
      );
    return (
      <section
        key={key}
        className="dock-group"
        aria-label={"Panel group " + groupLabel(node)}
        data-group={key}
        data-minimized={node.minimized ? "true" : undefined}
      >
        <div className="dock-toolbar">
          <span className="font-semibold">Panel group</span>
          <Button
            variant="outline"
            tooltip={node.minimized ? "Restore this panel group" : "Minimize this panel group"}
            aria-label={(node.minimized ? "Restore " : "Minimize ") + groupLabel(node)}
            onClick={() =>
              controller.change(
                (l) => updateGroup(l, key, { minimized: !node.minimized }),
                "Panel group updated.",
              )
            }
          >
            {node.minimized ? "Restore" : "Minimize"}
          </Button>
          <Button
            variant="outline"
            tooltip={maxGroup ? "Return to the full layout" : "Show only this panel group"}
            aria-label={(maxGroup ? "Restore layout from " : "Maximize ") + groupLabel(node)}
            onClick={() => setMaximized(maxGroup ? null : key)}
          >
            {maxGroup ? "Restore layout" : "Maximize"}
          </Button>
          <PanelControls
            key={node.active}
            panel={node.active}
            layout={layout}
            controller={controller}
            groupId={key}
            onFocus={focus}
          />
        </div>
        {!node.minimized && (
          <PanelTabs
            value={node.active}
            onValueChange={(value) =>
              controller.change(
                (l) => updateGroup(l, key, { active: value as PanelId }),
                "Panel selected.",
              )
            }
          >
            <PanelTabList aria-label={"Tabs " + groupLabel(node)}>
              {node.tabs.map((p) => (
                <PanelTab
                  key={p}
                  value={p}
                  draggable
                  onDragStart={(e) => {
                    dragRef.current = p;
                    setDragging(p);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", p);
                  }}
                  onDragEnd={() => {
                    dragRef.current = null;
                    setDragging(null);
                  }}
                  onDragOver={(e) => {
                    if (dragRef.current) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    const source = dragRef.current;
                    if (!source) return;
                    e.preventDefault();
                    e.stopPropagation();
                    dragRef.current = null;
                    setDragging(null);
                    controller.change((l) => {
                      const g = groups(l).find((g) => g.id === key);
                      if (g?.tabs.includes(source))
                        return reorderTab(
                          l,
                          key,
                          source,
                          g.tabs.indexOf(p) - g.tabs.indexOf(source),
                        );
                      return dockPanel(l, source, key, "tab");
                    }, panelRegistry[source] + " moved.");
                  }}
                >
                  {panelRegistry[p]}
                </PanelTab>
              ))}
            </PanelTabList>
            {node.tabs.map((p) => (
              <PanelTabContent key={p} value={p}>
                <PanelBody panel={p} />
              </PanelTabContent>
            ))}
          </PanelTabs>
        )}
        {dragging && (
          <div className="dock-targets" aria-label="Dock drop targets">
            {positions.map((p) => (
              <div
                key={p}
                data-drop={p}
                onDragOver={(e) => {
                  if (dragRef.current) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                  }
                }}
                onDrop={(e) => drop(e, key, p)}
              >
                {p}
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }
  return (
    <section className="dock-manager" aria-label="Workspace layout manager">
      <h2 ref={heading} tabIndex={-1} className="shell-section-title">
        Workspace layout manager
      </h2>
      <p>
        Arrange registered panels. Layout preferences are saved on this device; gameplay and native
        window detachment are not connected.
      </p>
      <div className="dock-library shell-panel">
        <label className="grid gap-1">
          Saved layout
          <select
            className="shell-select"
            value={library.activeId}
            onChange={(e) => select({ ...library, activeId: e.target.value }, "Layout selected.")}
          >
            {library.layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          Layout name
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="dock-toolbar">
          <Button
            variant="outline"
            disabled={!name.trim()}
            onClick={() => select(updateLayout(library, { name }), "Layout renamed.")}
          >
            Rename
          </Button>
          <Button
            variant="outline"
            disabled={library.layouts.length >= 12}
            onClick={() => saveCopy(false)}
          >
            Duplicate layout
          </Button>
          <Button
            variant="outline"
            disabled={library.layouts.length >= 12}
            onClick={() => saveCopy(true)}
          >
            New from preset
          </Button>
          <Button
            variant="outline"
            disabled={library.layouts.length === 1}
            onClick={() => setConfirmDelete(true)}
          >
            Delete layout
          </Button>
          <Button variant="outline" onClick={() => setConfirmReset(true)}>
            Reset to preset
          </Button>
        </div>
        {confirmDelete && (
          <div className="dock-toolbar">
            <p>Delete selected saved layout?</p>
            <Button
              variant="destructive"
              onClick={() => select(deleteLayout(library), "Layout deleted.")}
            >
              Confirm delete layout
            </Button>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </div>
        )}
        {confirmReset && (
          <div className="dock-toolbar">
            <p>Replace selected layout with the current workspace preset?</p>
            <Button
              onClick={() =>
                select(
                  updateLayout(library, { layout: presetLayout(workspace) }),
                  "Preset restored.",
                )
              }
            >
              Confirm reset layout
            </Button>
            <Button variant="outline" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
          </div>
        )}
        <div className="dock-toolbar">
          <Button
            variant="outline"
            disabled={library.layouts.length >= 12}
            onClick={() => importRef.current?.click()}
          >
            Import layout
          </Button>
          <input
            ref={importRef}
            type="file"
            accept=".json,application/json"
            aria-label="Import layout file"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = "";
              try {
                if (file.size > 20000) throw new Error();
                const imported = parseLayoutDocument(await file.text());
                if (controller.importLayout(imported)) {
                  setMaximized(null);
                  setConfirmDelete(false);
                  setConfirmReset(false);
                }
              } catch {
                controller.setNotice("Layout import rejected.");
              }
            }}
          />
          <Button
            variant="outline"
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob([JSON.stringify({ name: saved.name, layout }, null, 2)], {
                  type: "application/json",
                }),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = "endless-codex-layout.json";
              a.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            Export layout
          </Button>
          <span>{library.layouts.length}/12 layouts</span>
        </div>
      </div>
      <div className="dock-toolbar">
        <label className="flex flex-wrap items-center gap-2">
          Hidden panels
          <select
            className="shell-select"
            value={currentAdd ?? ""}
            disabled={!hidden.length}
            onChange={(e) => setAdd(e.target.value as PanelId)}
          >
            {hidden.map((p) => (
              <option key={p} value={p}>
                {panelRegistry[p]}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={!currentAdd}
          onClick={() => {
            if (currentAdd && controller.openPanel(currentAdd)) setMaximized(null);
          }}
        >
          Open panel
        </Button>
        {maxGroup && (
          <Button variant="outline" onClick={() => setMaximized(null)}>
            Restore all groups
          </Button>
        )}
      </div>
      {compact && focusedPanelsEnabled && (
        <div className="dock-toolbar">
          <Button
            variant="outline"
            aria-pressed={focused}
            onClick={() => setFocusMode((value) => !value)}
          >
            {focused ? "Show stacked panels" : "Focus one panel"}
          </Button>
        </div>
      )}
      {!focused && layout.floating.length > 0 && !maxGroup && (
        <div className="dock-toolbar" aria-label="Floating panel switcher">
          {layout.floating.map((f) => (
            <Button
              key={f.panel}
              variant="outline"
              onClick={() => document.getElementById("floating-" + f.panel)?.focus()}
            >
              {panelRegistry[f.panel]} floating
            </Button>
          ))}
        </div>
      )}
      {focused ? (
        <section className="dock-group" aria-label="Focused workspace panel">
          {selectedPanel ? (
            <>
              <label className="grid gap-1">
                Focused panel
                <select
                  className="shell-select"
                  aria-label="Focused panel"
                  value={selectedPanel}
                  onChange={(e) => {
                    const next = visiblePanels.find((p) => p === e.target.value);
                    if (next) setFocusedPanel(next);
                  }}
                >
                  {visiblePanels.map((p) => (
                    <option key={p} value={p}>
                      {panelRegistry[p]}
                    </option>
                  ))}
                </select>
              </label>
              <PanelBody key={selectedPanel} panel={selectedPanel} />
            </>
          ) : (
            <p>No available panels. Open a hidden panel above.</p>
          )}
        </section>
      ) : (
        <div className="dock-viewport">
          <div className="dock-tree">
            {maxGroup ? (
              renderNode(maxGroup.id)
            ) : layout.root ? (
              renderNode(layout.root)
            ) : (
              <p>No docked panels. Open a hidden panel or redock a floating panel.</p>
            )}
          </div>
          {!maxGroup && layout.floating.length > 0 && (
            <div className="dock-floating-layer">
              {layout.floating.map((item) => (
                <FloatingPanel
                  key={item.panel}
                  item={item}
                  layout={layout}
                  controller={controller}
                  onFocus={focus}
                />
              ))}
            </div>
          )}
        </div>
      )}
      <p role="status">{notice}</p>
    </section>
  );
}
