# ADR-020: Dockable workspaces and command controls

**Status:** Accepted direction, November 28, 2026; implementation pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

The owner approved IDE-style customizable workspaces, collapsible sidebar, no application-level tabs, fixed dashboard and customizable shortcuts.

## Decision

Use one active workspace with registered dockable panels, splits, panel-local tab groups, resize, float, saved layouts and restore. Global command palette dispatches registered, context-aware actions; shortcuts configurable with conflict handling. Contextual workspace presets are proposed, not permissions. Touch-first mobile uses adapted panels.

## Consequences

Persist validated layout/preferences locally with safe defaults and account isolation when synced. Provide keyboard alternatives to drag/drop. Native detached windows/multiple monitors require separate least-privilege Tauri review; browser floating panels are not native windows. No custom admin permission inference from workspace.

## Implementation scope

3.5–3.7, 3.10, 3.14–3.15; docking/router/shortcut library evaluation and native windowing integration remain open.
