# Phase 3.2: Design system foundation

Status: Phase 3.2 component foundation implemented; local verification and visual review recorded below. See the [UI specification](phase-03-ui-specification.md), ADR-018 and ADR-019. This is not the completed landing page, theme engine, app shell or admin console.

## Local preview

Run `corepack pnpm exec vite --config scripts/ui/preview.config.mts` from the repository root and open http://127.0.0.1:5174/. Stop it with Ctrl+C. This isolated loopback gallery uses a separate HTML entry under tests/fixtures/ui, no Worker, no dotenv files, no public assets, and no AI/authentication/telemetry. It is not imported by the normal application entry. Do not expose the development server to a network.

The gallery compares all three surfaces with live light/dark controls, high-contrast borders, reduced motion, right-to-left direction, form validation, a switch, a dialog, native choices, contextual panel navigation, sortable/filterable/paginated sample records, progress and celestial ornaments. Sample data are illustrative, not actual account or game state.

## Semantic tokens

`src/ui/design/tokens.css` owns the three scope palettes. The default root is refined dark. `DesignSurface` establishes a full visual boundary and inherits accessibility and direction from its parent; cinematic always dark, refined and professional dark/light. A new surface resets all palette, typography and decorative tokens rather than inheriting player gold/ornaments into administration. Dialog portals receive the same surface preferences from React context.

| Surface            | Background | Card    | Primary | Focus   |
| ------------------ | ---------- | ------- | ------- | ------- |
| Cinematic          | #0B1026    | #1E2048 | #FFC36A | #40DFFF |
| Refined dark       | #0B1026    | #1E2048 | #B77CFF | #40DFFF |
| Refined light      | #F5F1FA    | #FFFFFF | #6932A7 | #6932A7 |
| Professional dark  | #10151D    | #1B2330 | #93C5FD | #93C5FD |
| Professional light | #F1F5F9    | #FFFFFF | #1D4E91 | #1D4E91 |

Use `bg-background text-foreground`, `bg-card text-card-foreground`, `bg-primary text-primary-foreground`, `text-muted-foreground`, `border-input` and `text-success/warning/info/destructive` rather than hardcoding component colors. Decorative ornament, glow and panel shadow are separate from focus and semantic status; only cinematic has a decorative gradient/glow. Use labels or icons alongside color to convey meaning. `ui-section` offers responsive section padding, `ui-reading` a 68ch reading width, `ui-transition` a controlled motion duration, and `ui-panel`/ `ui-ornament` the surface-specific decoration. Prefer logical CSS spacing, wrapping layouts and explicit keyboard focus. Compact controls are optional and should not be used for primary touch actions.

## Typography and font licensing

Use the existing locally bundled Inter Variable 5.3.0 for body and internal headings. Display/narrative roles use system Georgia/Times New Roman fallback; numerical role uses system monospace. Professional display/narrative roles use Inter, not fantasy typography. No additional font dependencies, external font requests or font uploads. The installed package's OFL-1.1 license and copyright text are preserved verbatim in public/licenses/inter-OFL.txt for inclusion in built assets. See the [software notice plan](../licenses/software-notices.md). This is the selected baseline for Phase 3.2: Inter, system serif and system monospace. Cinzel, Cormorant Garamond, Lora and JetBrains Mono remain optional future refinements; adding them requires exact distribution and license review. System font appearance varies by platform.

## Component conventions

Shared primitives live in src/components/ui. Use Button (including celestial, secondary, outline, ghost, destructive and link variants), Card with header/title/description/content/footer, Input/Label/FieldMessage, Badge, Alert, Switch, Dialog and EmptyState. Buttons default to type=button; use explicit submit where appropriate. Icon-only controls need an accessible name. Input/label IDs and aria-describedby must be connected; use aria-invalid only for actual invalid input. Alert includes text and icon; choose role=alert or status only for appropriate dynamic announcements. Switch uses Radix, Dialog uses Radix focus containment/escape/return and requires a descriptive heading and description. Do not use visual roles or a theme surface as an authorization boundary. Dialog portal styling uses inherited surface context; no raw HTML.

Additional primitives:

- Textarea, Select, Checkbox, Radio and Fieldset retain native form semantics, validation and platform input behavior. Use explicit labels and fieldset legends; inputs are not persisted by these controls.
- Breadcrumb uses actual links and a current-page marker. Disclosure uses native details/summary. PanelTabs uses Radix keyboard navigation and is only for a contextual panel group, not application-level tabs. Direction comes from the enclosing design surface.
- DataTable is a semantic table with caption, scoped column headings, keyboard-focusable horizontal scrolling and controlled sortable headings with aria-sort. Sorting, filtering, pagination, authorization and data fetching belong to the caller; the sample uses local fictional records only. Pagination is controlled and disables unavailable page actions.
- Progress uses a native progress element, displays bounded percentages and supports an indeterminate value without an invented percentage. Use it only when actual progress is known or work is truly pending.
- CelestialFrame, CelestialDivider and Reveal use surface tokens; only cinematic receives ornamental glyphs, glow and a short one-shot transform. No infinite decorative animations. High contrast and reduced-motion preferences suppress the relevant effects; professional never inherits fantasy decoration. Forced colors restores native form controls and suppresses ornamental effects.

The manual API diagnostic and telemetry consent use shared Button styling and are retained in the Phase 3.3 public website. The consent mechanism, API transport, Worker settings and Tauri permissions are unchanged. Do not widen the telemetry policy.

## Verification and limits

After installing Chromium, run `node scripts/ui/verify-design-system.mjs` (optional UI_TEST_CHROMIUM for a local wrapper). The test starts a loopback Vite server and aborts external browser requests. It measures actual computed semantic token contrast against solid surfaces (normal text >= 4.5:1; tested control borders/focus >= 3:1), tests light/dark scope, typography, 44px default button targets, input validation, keyboard switch, visible focus, modal focus containment and return, RTL, reduced-motion preference, high-contrast inheritance and horizontal reflow at 320/390/768/1280px. Extended tests verify native required field validation, radio keyboard navigation, disabled checkbox, table sort/filter/page reset and empty states, panel tab keyboard navigation in LTR and RTL, disclosure activation, progress semantics, nested professional ornament suppression and forced-colors fallbacks. Desktop and 390px mobile screenshots were inspected locally. This is not a complete WCAG audit or actual native WebView test. Additional artwork/backdrop contrast, full forced-colors audit, screen-reader and real touch/native verification remain later gates. The preview is local-only, and user-defined theme validation/import, persistence, font upload and full settings UI are Phase 3.4+.

The prior consent regression passed with intercepted real Faro SDK requests and no external delivery. CI adds the gallery smoke after Chromium installation without new dependencies. Preserve the existing foundation regression gates and check the normal production bundle does not include preview-only entry code.

## Button hover hints

The shared Button provides a non-modal, theme-aware tooltip using its visible text, accessible label or explicit tooltip string. Override with `tooltip="Description"`, set `tooltipSide` to choose a preferred side, or use `tooltip={false}` to opt out. Icon-only controls still require an accessible name. Radix handles delayed pointer hover, keyboard focus, Escape dismissal and viewport collision; touch does not open a hover-only dialog. Escape dismisses an open tooltip before dismissing its enclosing dialog. Native disabled buttons do not show automatic tooltips. Important instructions and reasons for disabled actions must remain visible outside the tooltip. Do not put links or interactive controls inside tooltip text. Tooltips preserve the active design surface and personal theme variables through the portal.
