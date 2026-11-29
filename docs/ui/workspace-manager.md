# Phase 3.6: Docking and workspace manager

Status: locally verified implementation in the isolated player shell. Production session and gameplay integration, packaged WebView and owner review remain open.

Open `http://localhost:5174/?preview=shell#/player/story` after running `pnpm exec vite --config scripts/ui/preview.config.mts`.

## Architecture and controls

Use the existing React, Radix panel tabs, Zod and CSS Grid. General-purpose FlexLayout and Dockview were considered as alternatives; the current bounded implementation avoids a new dependency and supports the required initial panel registry. This is not a comparative benchmark or exhaustive library audit. Reconsider a dedicated library if future complexity justifies it.

A flat, versioned node graph represents horizontal/vertical splits and panel-local tabs. Validation rejects duplicate panels, unknown IDs, cycles, disconnected nodes, invalid active tabs, out-of-bounds ratios and excessive depth. There is one active saved layout; the dashboard is never dockable. Four proposed contextual presets provide starting points. Workspace preset selection changes navigation priority; creating or resetting a layout applies that preset explicitly, without overwriting the current custom layout merely by switching navigation context.

Registered panel containers: narrative, party, character, inventory, spells, combat, map, quests, dice, history, codex, notes, AI transparency and activity. Contents are honest unavailable states, not gameplay.

Drag tabs onto groups or their drop targets; use Arrange to dock into a tab group, split, reorder, hide or float without dragging. Splitters support pointer resizing and keyboard arrow keys, Home and End. Groups can be minimized or maximized. Floating panels remain within the workspace, can be positioned and sized with range controls, and return to docking via Arrange. No OS windows, native detachment or new Tauri capabilities. Smaller containers use stacked groups and inline floating cards; desktop split handles are hidden there.

The command palette can open registered panels and move to Story. Local preferences inherit personal theme and accessibility tokens. Button hints use the shared tooltip primitive. Keyboard alternatives and browser reflow were verified; comprehensive assistive-technology review is still required.

## Persistence

Changes save automatically to the selected named layout. Rename, duplicate, create from preset, delete with confirmation, reset and JSON import/export are supported. The library permits 12 layouts, 14 distinct panels per layout, 27 graph nodes and depth at most six, split ratios 20–80%, 20,000-character/byte import bounds and 100,000-character local JSON storage. Invalid records restore a preset; failed saves retain prior state. No account or game data, cloud sync, native storage or cross-origin migration. Account isolation is required before authenticated synchronization.

## Verification

Six focused model tests and the isolated browser suite passed. Browser coverage includes split, keyboard resize, tab selection, float/redock, drag/drop, hide/open, maximize, layout persistence and JSON import/export, corruption recovery, command palette integration and narrow-screen reflow. Production routes remain unavailable and fixture code is not mounted by the public app.
