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

- **3.8:** Validated temporary campaign and character records, Quick Start/Advanced, GM/party/combat choices, manual/guided example creation, explicit unavailable AI generation, bounded PNG artwork, filtering, sorting, sheet tabs and archive/restore. The original example attributes and system fixture are not a licensed or playable rules engine. Campaign settings edits, complete system-specific sheets and authoritative validation remain future work.
- **3.9:** Dockable character, party, narrative, inventory, combat, dice and history previews. Each selected campaign has a separate in-memory history; no server writes or game saves. Inventory modes have honest unavailable states. The tactical grid is a selectable example, not combat. Dice are non-authoritative local rolls with instant and decorative tile presentation; full 3D dice, live rich-text actions, voice, map editing, authoritative combat and complete history tools are outstanding. No offline play.
- **3.10:** Searchable settings categories, English initial label map, RTL direction, bounded local audio/media/content/graphics preferences, existing theme/accessibility/shortcut/onboarding controls. No recording, playback, media generation, notifications, telemetry expansion or model selection. Localization is a starting structure, not a complete extraction of every string. Private query/cache isolation and authenticated data contracts must precede live services; existing public tRPC system diagnostic remains separate.
- **3.11:** Account identity, planned plans/prices, usage, profile visibility, reward and security views. No authentication, credentials, purchase, real balances, public profile publication or actual account security operations. All providers and commerce operations disabled until backend authorization and legal gates.
- **3.12:** Professional admin console with section navigation, search, light/dark, fixed role reference, unknown metrics, and integrated simulated flag controls. No effective permissions and no actual admin data. The existing feature flag ledger migration is local source only; authorization and production migration remain separate. Other admin sections are unavailable-data layouts, not operational tables or charts.
- **3.13:** Searchable static public help and local original scripted adventure with branching choices, preset character and example dice. No external AI, account saves, support submission or billing. Public demo activation requires an approved implemented ruleset and release controls.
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

## Release boundaries

No public deployment, merge, legal adoption, native package distribution, paid feature activation, production migration or telemetry changes are authorized by this document. Preserve the distinction between a marketing release and the future player application. Review artwork rights, privacy/legal pages, real authentication and permissions, service integration, pinned CI toolchains, assistive technology, actual WebViews and device testing before release.

Local preferences are versioned and bounded; preview game records, artwork and histories reset on reload. Feature switches in fixtures do not grant rights and do not update the global flag repository. No account scope is available to the preview.
