# Phase 3: User interface and application shell

Owner direction, November 28, 2026: begin UI development after the Phase 2 foundation merge. Detailed visual and product decisions remain proposed until reviewed. Track [issue #8](https://github.com/SinLess-Games/endless-codex/issues/8).

## Proposed milestones

| Milestone | Deliverables                                                                    | Status  |
| --------- | ------------------------------------------------------------------------------- | ------- |
| 3.1       | Brand direction, information architecture, design tokens and responsive layouts | Next    |
| 3.2       | Reusable accessible UI primitives and component conventions                     | Planned |
| 3.3       | Application shell, navigation and route structure                               | Planned |
| 3.4       | Public landing and onboarding screen layouts                                    | Planned |
| 3.5       | Campaign library and character-management screen layouts                        | Planned |
| 3.6       | Gameplay workspace, AI Dungeon Master conversation and inventory layouts        | Planned |
| 3.7       | Settings, connection diagnostics and telemetry consent                          | Planned |
| 3.8       | Typed frontend data access, loading/error/empty states and cache lifecycle      | Planned |
| 3.9       | Responsive, keyboard, accessibility and web/Tauri UI verification               | Planned |
| 3.10      | UI documentation and final review                                               | Planned |

## Boundaries

Keep React, TypeScript, Vite, Tailwind CSS 4, the existing Radix-based shadcn configuration, Lucide and TanStack Query. Reuse the existing Endless Codex branding assets. The current application is a starter screen with a typed public system API diagnostic and restricted per-page telemetry consent; preserve those working contracts while replacing the starter experience.

No authenticated domain procedures, campaign persistence, character creation, AI gameplay, purchases, offline play or account-data cache is implied by the visual layouts. Use clearly identified local fixtures or unavailable states until the respective backend features exist. Do not introduce account-data caching without an approved isolation/lifecycle design. Keep production credentials out of frontend code and do not enable optional telemetry by default.

Start with 3.1 and confirm the visual style, information architecture and screen priorities before designing the full application. Web and desktop share the frontend; mobile layouts should be responsive without claiming actual packaged mobile verification. Continue to use the existing quality gates and do not deploy or publish a release without separate authorization.

## Carry-forward gates

Phase 2 was squash-merged at 73aeff32b9547e8d5bd84943563451dcf412c6ae at the owner's explicit direction despite GitHub Actions being unable to start because of billing. Local verification passed; latest pinned-toolchain CI, hosted behavior, actual native packages and public distribution approval are still outstanding. Production Grafana configuration passed the read-only preflight after the token was supplied, but scopes and actual production ingestion remain unverified. See the [Phase 2 review](../operations/phase-2-release-review.md).
