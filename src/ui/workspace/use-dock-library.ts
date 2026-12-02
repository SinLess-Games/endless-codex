import { useRef, useState } from "react";
import type { Workspace } from "@/ui/shell/shell-model";
import {
  loadDockLibrary,
  defaultDockLibrary,
  saveDockLibrary,
  updateLayout,
  activeLayout,
  groups,
  updateGroup,
  updateFloating,
  dockPanel,
  panelRegistry,
  addLayout,
  type parseLayoutDocument,
  type DockLibrary,
  type DockLayout,
  type PanelId,
} from "./dock-model";
export function useDockLibrary(workspace: Workspace) {
  const [initial] = useState(() => {
    try {
      return loadDockLibrary(window.localStorage, workspace);
    } catch {
      return {
        library: defaultDockLibrary(workspace),
        warning: "Local layout storage unavailable.",
      };
    }
  });
  const [library, setLibrary] = useState(initial.library);
  const latest = useRef(initial.library);
  const [notice, setNotice] = useState(initial.warning);
  function commit(next: DockLibrary, message: string) {
    try {
      saveDockLibrary(window.localStorage, next);
      latest.current = next;
      setLibrary(next);
      setNotice(message);
      return true;
    } catch {
      setNotice("Layout could not be saved. Previous saved layout retained.");
      return false;
    }
  }
  function change(fn: (layout: DockLayout) => DockLayout, message: string) {
    try {
      return commit(
        updateLayout(latest.current, { layout: fn(activeLayout(latest.current).layout) }),
        message,
      );
    } catch {
      setNotice("Layout change rejected. Try a simpler split or another group.");
      return false;
    }
  }
  function openPanel(p: PanelId) {
    return change((layout) => {
      const g = groups(layout).find((g) => g.tabs.includes(p));
      if (g) return updateGroup(layout, g.id, { active: p, minimized: false });
      if (layout.floating.some((f) => f.panel === p))
        return updateFloating(layout, p, { minimized: false });
      return dockPanel(layout, p, groups(layout)[0]?.id ?? null, "tab");
    }, panelRegistry[p] + " opened.");
  }
  function importLayout(document: ReturnType<typeof parseLayoutDocument>) {
    return commit(
      addLayout(latest.current, "layout-" + crypto.randomUUID(), document.name, document.layout),
      "Layout imported.",
    );
  }
  return { library, notice, commit, change, openPanel, importLayout, setNotice };
}
export type DockController = ReturnType<typeof useDockLibrary>;
