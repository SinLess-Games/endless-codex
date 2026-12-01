# Phase 3 implementation and review

## Scope

The public site and isolated development preview are the only mounted UI surfaces. The preview is intentionally not an authenticated application. Use:

```bash
pnpm exec vite --config scripts/ui/preview.config.mts
```

| Preview                 | Path                                 |
| ----------------------- | ------------------------------------ |
| Dashboard               | `/?preview=shell#/player/dashboard`  |
| Campaigns               | `/?preview=shell#/player/campaigns`  |
| Characters              | `/?preview=shell#/player/characters` |
| Story                   | `/?preview=shell#/player/story`      |
| Settings                | `/?preview=shell#/player/settings`   |
| Account                 | `/?preview=account`                  |
| Administration          | `/?preview=admin`                    |
| Demo                    | `/?preview=demo`                     |
| Initialization recovery | `/?preview=startup`                  |

Preview server binds only to loopback. The production app does not mount these private fixture routes. The public Help Center now includes a static searchable help index; the public demo remains unavailable until release and ruleset approval.

## Remaining milestones

- **3.8:** See [campaign and character interfaces](campaign-character-interfaces.md). Editable campaign configuration, guided/manual character drafts, ten-section system-defined fixture sheets, JSON export, bounded artwork and archive/restore. Actual licensed ruleset integration and authoritative creation/validation remain separate.
- **3.9:** See [gameplay interfaces](gameplay-interfaces.md). Structured action cards and scoped references, 3D polyhedral dice, inventory interaction, combat rehearsal and five history views use campaign-partitioned temporary state. No authoritative gameplay, voice, server saves, real rules or map editor. Optional cinematic celebrations and further rich-text/media capabilities remain open.
- **3.10:** See [settings and data layer](settings-data-layer.md). Expanded searchable settings, migrated version-2 preferences, shared accessibility presets, reading presentation, locale helpers, bounded adaptive quality, typed resource states and private-cache lifecycle helpers. No connected audio, voice, media, notifications or authenticated data; full localization extraction and integration remain open.
- **3.11:** See [account interfaces](account-interfaces.md). Expanded sign-in/register/recovery requirements, plan and billing management, independent allowance/wallet views, private-by-default public profile simulation, reward categories and security controls. No authentication, credentials, purchase, real balances, public profile publication or actual account security operations. All providers and commerce operations disabled until backend authorization and legal gates.
- **3.12:** Professional admin console with section navigation, search, light/dark, fixed role reference, unknown metrics, and integrated simulated flag controls. No effective permissions and no actual admin data. The existing feature flag ledger migration is local source only; authorization and production migration remain separate. Administration module release switches, validated cached capability checklists, searchable and sortable paged tables, a local release-state chart and session-local revision-checked flag audit history are implemented. Operational records, metrics, durable audit writes and privileged operations remain unavailable.
- **3.13:** Searchable static public help with a validated versioned read cache, separate gated support request forms, and a server-only GitHub issue adapter not mounted on the Worker. The original scripted adventure includes independently gated character, inventory, dice, encounter, appearance and layout controls. No external AI, account saves, live support submission or billing. Public demo activation requires an approved implemented ruleset and release controls.
- **3.14:** Existing adaptive bottom navigation and docking reflow, native startup uses actual asynchronous frontend module loading, skip/reduced motion and retry/reload. It does not guarantee backend connectivity or package installation. Native device review and final portrait/landscape interaction review remain required.
- **3.15:** Local verification is tracked separately from production readiness. Do not mark complete merely because individual previews render.

## Local verification, November 29, 2026

| Gate                                                            | Result                                                                                                                    |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Typecheck, ESLint, Prettier                                     | Passed                                                                                                                    |
| Foundation tests                                                | 334/334, 39 files                                                                                                         |
| Configured coverage (statements / branches / functions / lines) | 92.29% / 90.11% / 87.96% / 95.66%                                                                                         |
| Production build and Drizzle consistency                        | Passed                                                                                                                    |
| Isolated browser suite                                          | Passed, including campaign/character flows, scoped history, RTL/settings, accounts/admin, scripted demo and startup retry |
| Worker integration                                              | Passed, including local health, security, Queue delivery, request measurements and cache                                  |
| Public web and simulated native Chromium                        | Passed                                                                                                                    |
| Native Rust contract tests                                      | 3/3 passed                                                                                                                |
| Emitted JavaScript scan                                         | No isolated fixture markers or internal legal drafts found                                                                |

Coverage measures the configured backend/shared/transport scope, not every React component. Local Node 24.21.0, pnpm 12.11.2 and Rust 1.98.1 differ from the pinned toolchain. Browser and Rust checks required temporary NixOS runtime environment wrappers. No actual packaged WebView/device verification, hosted service verification, pinned-toolchain CI or full screen-reader review was performed. The local build included existing untracked artwork; do not use it as a release artifact. The Phase 3 UI foundation is reviewable, but the remaining gaps above are not waived.

## Extended 3.8–3.10 verification, November 30, 2026

350 foundation tests in 42 files passed; configured line coverage remains 95.66%. Typecheck, ESLint, formatting, production build, public web and simulated Tauri browser tests passed. The full isolated browser suite passed, including extended campaign/character editing, 3D dice, inventory and encounter controls, history isolation, migrated settings, accessibility presets, reading preferences and resource lifecycle. No private preview markers were found in the production JavaScript scan. These are local checks, not hosted CI, a packaged native review, or production service verification. No real gameplay or authentication is enabled.

## Extended 3.11 verification, November 30, 2026

353 foundation tests in 43 files passed; configured line coverage remains 95.66%. Typecheck, ESLint, formatting, production build, isolated UI browser suite, public web and simulated Tauri Chromium, local Worker integration and native Rust contract tests (3/3) passed. The production JavaScript scan found no account preview markers. Local toolchain and actual packaged-device/hosted verification limitations still apply.

## Account feature flag follow-up, November 30, 2026

354 foundation tests in 43 files, typecheck, ESLint, formatting, production build and the isolated UI browser suite passed. The five account release flags were tested independently, with missing flags treated as disabled; a profile-only browser fixture verifies that commerce and registration remain off. These are preview gates, not live authorization or flag changes.

## Phase 3.1–3.10 release flag follow-up, November 30, 2026

The shared registry now contains 30 default-disabled flags, including 19 additional player and gameplay switches. The isolated UI tests cover the disabled shell, independent instant dice with 3D presentation off, fixed panel fallback without docking, optional settings disabled with accessibility retained, and the earlier account gates. The inventory regression test now explicitly finishes native select interaction before setting its fixture and retains the full add/split/move assertions. The complete isolated browser suite passed after correcting the duplicate disabled-panel assertion. All 354 foundation tests, typecheck, lint, formatting, production build, local Worker integration, public/simulated native browser and Rust contract tests passed locally. The public marketing site and core safety/accessibility controls remain outside optional switches. Production authorization, live flag management, hosted CI and packaged device verification remain pending.

## Extended 3.12 verification, November 30, 2026

The professional administration preview includes twelve additional independent release flags (42 total), paged capability requirement tables, local release-state summary, reason/revision checked simulated audit history and a scoped in-memory read cache. Disabling a module removes its exact cached checklist; clearing the preview cache rotates the simulated session. No actual administrative permissions or privileged operations are enabled. All 361 foundation tests in 44 files passed, as did TypeScript, lint, formatting, production build, local Worker integration, public and simulated native Chromium, full isolated UI regression and native Rust contract tests. Hosted CI, actual packaged-device review, approved roles and server authorization, durable audit, and live records/metrics remain outstanding.

## Extended 3.13 verification, November 30, 2026

The public help catalog now uses a validated versioned in-memory read cache; six support and six demo flags bring the shared registry to 54 default-disabled switches. The original scripted demo includes optional character, item, encounter, dice, appearance and layout interactions, with full reset and a story-only fallback. Separate local ticket, bug and feature drafts prevent cross-type text carryover; a server-only GitHub adapter validates consent, flags and independent admission, with mocked issue creation tests and no live route. All 365 foundation tests in 45 files, typecheck, lint, formatting, build, full isolated UI regression, local Worker tests, public/simulated native browser (passed on isolated rerun after a parallel homepage locator timeout), and native contract tests passed locally. Live GitHub submissions need approved admission, replay prevention and credentials; demo publication needs approved implemented rules. Hosted CI and actual packaged-device verification remain outstanding.

## Release boundaries

No public deployment, merge, legal adoption, native package distribution, paid feature activation, production migration or telemetry changes are authorized by this document. Preserve the distinction between a marketing release and the future player application. Review artwork rights, privacy/legal pages, real authentication and permissions, service integration, pinned CI toolchains, assistive technology, actual WebViews and device testing before release.

Local preferences are versioned and bounded; preview game records, artwork and histories reset on reload. Feature switches in fixtures do not grant rights and do not update the global flag repository. No account scope is available to the preview.
