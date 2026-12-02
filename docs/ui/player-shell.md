# Phase 3.5: Player application shell and navigation

Status: locally implemented shell, integrated personal theme editor and preview-only navigation. Production mounting awaits trusted identity and authorization.

Run `pnpm exec vite --config scripts/ui/preview.config.mts` and visit `http://localhost:5174/?preview=shell`. This fixture is loopback-only, does not call the Worker, and does not establish a session. The production `/app` and `/admin` remain unavailable. Unknown player routes recover to a not-found view; routing, workspace presets and feature flags are not security boundaries.

## Navigation

The shell provides a responsive header, collapsible 256/64px sidebar (icons retain accessible names and native title hints), mobile bottom navigation with additional destinations in a modal, skip link, breadcrumbs, active-link state and route heading focus. The bounded hash route registry supports direct entry and browser history. Dashboard, campaigns, characters, story, inventory, journal, codex and settings are registered. All domain destinations explicitly describe their unavailable state. The fixed dashboard and onboarding are now implemented locally. Authenticated domain services and final mobile adaptations remain separate milestones.

Adventurer, Dungeon Master, Character Builder and Immersive Story are proposed contextual presets from ADR-020. One active preset changes ordering only, never permissions or access. No application-level tabs or native detachment. Story now hosts the [workspace manager](workspace-manager.md); the [dashboard and onboarding](dashboard-onboarding.md) remain fixed.

## Commands and preferences

The palette searches only registered actions using prefix, initials, substring and subsequence matching, prioritizes the current workspace, and keeps up to eight recent command IDs in memory. Commands navigate, select a workspace or toggle the sidebar. Keyboard search, arrow selection, Enter, Escape and focus restoration are implemented with shared dialog controls. No arbitrary command execution or backend calls.

The configurable default shortcuts are Alt+Shift+K (palette) and Alt+Shift+B (sidebar). Dashboard and Settings navigation bindings are disabled by default. Users can choose unique Alt+Shift+letter bindings, disable them, or reset the draft and save. This deliberately avoids common browser Ctrl shortcuts; OS and keyboard-layout conflicts are still possible. Shortcuts ignore editable controls, composing/repeated events, already handled events and open dialogs.

The versioned local preference record contains only sidebar state, active workspace and shortcut bindings, bounded to 4096 characters. Invalid records restore defaults and storage failures preserve previous saved values. No account/game data, cloud synchronization or cross-origin migration is provided. Future authenticated mounting must scope account preferences appropriately.

## Themes

The shell uses the existing PersonalThemeSurface, theme library and system appearance preference. Settings embeds the Phase 3.4 editor; successful local saves update the shell immediately. Accessibility overrides remain separate from decorative settings. The editor availability gate uses a typed fixture flag; use `?preview=shell-themes-disabled#/player/settings` to check the unavailable state. Production flags and permissions must be derived from trusted services. No public or admin surface is themed.

## Verification

Unit tests cover route allowlisting, workspace ordering invariants, search, shortcut validation and storage recovery. Browser tests exercise sidebar persistence, history, palette, workspace selection, conflict handling, editable-input suppression, theme application, mobile navigation and route rejection. Full packaged WebView, screen-reader and owner visual review remain open.
