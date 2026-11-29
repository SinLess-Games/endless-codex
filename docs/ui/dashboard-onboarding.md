# Phase 3.7: Fixed dashboard and onboarding

Status: locally verified player preview; authenticated data and production routing pending.

Run `pnpm exec vite --config scripts/ui/preview.config.mts` and open `http://localhost:5174/?preview=shell#/player/dashboard`.

## Fixed dashboard

The player dashboard uses semantic theme tokens and a responsive, non-dockable composition. Sections are welcome, current workspace and saved layout, optional orientation, continue adventure, quick actions, campaign and character overviews, recent activity, announcements/events and contextual tips. The displayed workspace and layout names are read from the actual local preferences. Links open registered player destinations. No widgets may be dragged, detached or resized.

Campaign, character and activity services are not connected. The resource-state primitive distinguishes unavailable from confirmed-empty, loading and recoverable error; a retry button requires a supplied handler. No artificial loading, fake counts, simulated live activity, resume button without a real game, seasonal rewards or account data. Current announcements are limited to a truthful local implementation note. Actual data adapters and events follow the relevant authorized backend phases.

## Optional orientation

The inline guide is not an obligatory modal or login gate. Start, navigate back/next, skip, resume, restart and replay through Settings. The seven steps explain welcome, appearance and accessibility, navigation, workspace, systems, Game Master options and first adventure. Interactive actions open the real local settings, command palette, Story docking manager and registered domain destinations; they never pretend to create a campaign or character. Returning to Dashboard retains the current step. Completion and skipping return focus to the dashboard welcome heading.

Contextual tips can be hidden on the dashboard or re-enabled in Settings. This preference affects the dashboard tip, not the shared accessibility-oriented button tooltips.

## Local storage and accessibility

A strict version-1 record stores only status, bounded step index and hint preference. No identity, session data or telemetry. Local key: `endless-codex.onboarding.v1`; read limit: 2048 characters. Invalid data restores defaults; unavailable storage permits session-only use and displays a warning. No account synchronization. Future authenticated usage needs account-specific scope and lifecycle.

The guide uses native progress, descriptive headings, visible action text, shared tooltips, keyboard operation and focus management. Dashboard sections reflow without horizontal scrolling at tested widths; player theme preferences remain in effect. Full screen-reader review, actual packaged WebView testing and owner visual approval are separate release gates.

## Verification

Foundation tests cover transitions, skip/resume/replay, invalid records and storage errors, and the resource-state presentation. Browser tests cover the fixed dashboard, honest unavailable states, actual navigation, progress after reload, replay, hint persistence and recovery, and widths 320, 390, 768, 1280 and 1440 pixels.
