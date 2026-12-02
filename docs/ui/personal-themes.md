# Phase 3.4: Personal theme engine and editor

Status: player theme foundation and isolated local editor implemented. The authenticated player shell, account synchronization and live feature flag management are later milestones.

## Preview

Run `pnpm exec vite --config scripts/ui/preview.config.mts` and open `http://localhost:5174/?preview=themes`. The preview is loopback-only and runs without the Worker or external calls. Use `?preview=themes-disabled` to verify the disabled state. The normal application remains unchanged; no fake player settings route is exposed.

## Theme schema and runtime

The strict version-1 data-only Zod schema lives in `src/shared/schemas/personal-theme.ts`. Four immutable presets (Celestial Dark, Celestial Light, Abyss OLED and Royal Gold) plus system light/dark selection provide a baseline. The runtime maps validated colors, fonts, sizes, radius, glow, shadow, density and borders to semantic tokens. Text on background, card, primary and accent colors is adjusted to meet 4.5:1 contrast; focus and control accents use a 3:1 target. Status colors are independently derived, and text cues must still be present. The reusable `PersonalThemeSurface` applies the theme to refined player surfaces only. The context also propagates scoped theme variables to dialog portals. Professional and cinematic surface definitions do not opt into personal tokens.

Backgrounds support solid color, bounded gradients and uploaded static PNGs with position, opacity and blur. Panel tint blends opaque surface and background colors, rather than placing text directly over unknown artwork. Typography uses bundled/system presets or a constrained locally installed family name (with fallback); arbitrary font-file uploads and remote font loading are not supported in v1. Theme font scale applies to inherited typography and the sample; future player layouts must use relative typography to honor larger text. This does not establish full application accessibility compliance.

High contrast, reduced motion, low stimulation and text scaling are independent local preferences. Accessibility overrides decorative effects, with forced-colors and system reduced-motion CSS handling. Low stimulation and high contrast disable decorative backgrounds, glow and panel tint.

## Import, export, persistence and limits

A custom theme can be created from a built-in, edited, renamed, duplicated, selected, deleted with confirmation, or reset to its saved state. Export is a single versioned JSON document; import validates and creates a new ID. Built-ins cannot be overwritten. Save failures retain the prior saved state. Invalid or missing saved selections recover to the default. The local device library is bounded to eight custom themes and two million JSON characters; a single import is bounded to 600,000 characters/bytes. Images are PNG only, up to 384 KiB and 1600 × 1600, with structural checks before decoding, no animated PNG, no external URLs, and browser canvas re-encoding on upload/import to strip metadata. Invalid images are rejected; persisted image decoding remains browser-dependent. No HTML, raw CSS, remote URLs, executable themes or arbitrary font resources are accepted.

Preferences are stored in localStorage under `endless-codex.personal-themes.v1`, scoped to the origin/device. No private account data, cloud sync, server writes, game persistence or telemetry. Preview origin data does not migrate automatically to the future application origin. Storage unavailability and quota failures are reported.

## Feature availability and integration

The editor accepts a typed `themeEditor` release flag and independently determined capability availability; absent or disabled flags fail closed. The isolated fixture supplies an explicitly local enabled flag for review. The production editor must use trusted server-derived availability when Phase 3.5 and Phase 6 integrations are ready. Feature flags never grant authentication or entitlement. No production flag changes are needed for this milestone.

## Verification

Foundation tests cover schema rejection, image bounds, contrast, accessibility, local storage recovery, library operations and system theme resolution. The isolated browser gate covers live semantic tokens, dialog portals, saved state, export/import, image upload, cancellation/reset, responsive layout and unavailable-state handling. Actual packaged WebView testing, screen-reader review, final font licensing if uploads are later introduced, and owner visual approval remain separate gates.
