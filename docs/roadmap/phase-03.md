# Phase 3: User interface and application shell

Owner direction, November 28, 2026: UI development after the Phase 2 merge. The [UI specification](../ui/phase-03-ui-specification.md) records the 3.1 discussion and separates approved, proposed, deferred and excluded features. Track [issue #8](https://github.com/SinLess-Games/endless-codex/issues/8) and draft [PR #9](https://github.com/SinLess-Games/endless-codex/pull/9).

## Implementation milestones

| Milestone | Deliverable                                              | Acceptance focus                                                                                                                 | Status                                        |
| --------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| 3.1       | UI specification and design architecture                 | Record decisions, conflicts, scope and ADRs                                                                                      | Documented                                    |
| 3.2       | Design tokens, typography and reusable component library | Semantic tokens, focus, contrast, responsive primitives, license checks                                                          | Locally verified                              |
| 3.3       | Cinematic public website                                 | Owner mockup hierarchy, responsive layout, honest feature availability, public routes                                            | Locally verified; review pending              |
| 3.4       | Personal theme engine and editor                         | Safe versioned schema, preview, import/export, reset, accessible overrides                                                       | Locally verified; integration pending         |
| 3.5       | App shell and navigation                                 | Collapsible sidebar, single active workspace, command palette, shortcut conflicts, route boundaries                              | Locally verified; integration pending         |
| 3.6       | Docking and workspace manager                            | Split/resize/tab panels, save/reset layouts, keyboard alternatives, corrupted layout recovery                                    | Locally verified; integration pending         |
| 3.7       | Fixed dashboard and onboarding                           | Real empty states, fixed responsive layout, skippable tutorial and hints                                                         | Locally verified; integration pending         |
| 3.8       | Campaign and character interfaces                        | Multi-campaign/character views, Quick Start/Advanced and 3 creation flows, system-aware sheets                                   | Extended UI verified; integration gaps remain |
| 3.9       | Gameplay, inventory and combat interfaces                | Hybrid narrative, three party/DM/control/combat options, 3 inventory views, dice/history/rich text                               | Extended UI verified; integration gaps remain |
| 3.10      | Settings, accessibility, localization and UI data layer  | Searchable settings, English/RTL readiness, typed loading/error/cancel/cache boundaries, audio/media/AI preferences, consent     | Extended UI verified; integration gaps remain |
| 3.11      | Account, subscription and profile interfaces             | Selected providers, plan management, profile visibility, usage/credits/cosmetics/rewards/security previews; no fake auth/payment | Extended UI verified; integration gaps remain |
| 3.12      | Professional administration interface                    | Fixed-role reference, independent release gates, scoped cache, audit and unavailable-data states                                 | Extended UI verified; integration gaps remain |
| 3.13      | Support center and limited scripted demo                 | Independent support/demo flags, isolated demo, public help cache, validated GitHub feedback adapter; no live submission          | Extended UI; integration gates remain         |
| 3.14      | Touch-first mobile and native startup                    | Bottom navigation, safe areas, adaptive panels, skip animation and real startup state                                            | Local UI and Android emulator launch verified |
| 3.15      | UI verification and final review                         | Browser/Worker regression, accessibility, performance, localization, native limitations, documentation                           | Local review complete; release gates pending  |

The expanded roadmap supersedes the original 3.1–3.10 plan. 3.1 is a documentation milestone only; no approved UI behavior is implemented by marking it documented. Specific visual details and route hierarchy remain proposed.

See the [design system foundation](../ui/design-system.md) for 3.2 implementation and local gallery. Phase 3.2 provides the verified baseline primitives and typography. Owner visual feedback and any refined display-font/artwork choices can be incorporated during 3.3; do not mistake the gallery for final page approval.

See the [public website implementation](../ui/public-website.md) for the refined 3.3 website, verified navigation and remaining visual/release gates.

See [personal theme engine](../ui/personal-themes.md) for the 3.4 local editor, runtime, limits and integration gates.

See [player application shell](../ui/player-shell.md) for 3.5 navigation, shortcuts, contextual workspace presets and authentication boundaries.

See [workspace manager](../ui/workspace-manager.md) for 3.6 docking, bounded layouts and keyboard alternatives. See [dashboard and onboarding](../ui/dashboard-onboarding.md) for 3.7 fixed layout, optional orientation and unavailable-service boundaries.

See [Phase 3 implementation and review](../ui/phase-03-final-review.md) for the remaining interface previews, implementation gaps, and release boundaries.

See [campaign and character interfaces](../ui/campaign-character-interfaces.md) and [gameplay interfaces](../ui/gameplay-interfaces.md) for the extended 3.8 and 3.9 implementation and remaining service boundaries.

See [settings and UI data layer](../ui/settings-data-layer.md) for 3.10 preference migration, accessibility, localization and cache isolation. See [account interfaces](../ui/account-interfaces.md) for the expanded 3.11 preview and integration gates.

See the [administration console](../ui/administration-console.md) for 3.12 independent module release gates, simulated audit revisions and scoped cache boundaries.

See [support and GitHub feedback](../ui/support-feedback.md) for Phase 3.13 release controls, cache policy, and submission admission requirements.

## Boundaries and dependencies

Keep React, TypeScript, Vite, Tailwind CSS 4, the existing Radix-based shadcn configuration, Lucide and TanStack Query/tRPC. Reuse existing branding assets; the selected mockup is a composition reference, not a functional raster page. Preserve the actual system API diagnostic and restricted per-page Faro consent. Do not add server domains or production dependencies for visual placeholders. Only system procedures exist. No account, payment, campaign, media, admin, support or AI functionality may be presented as live until its backend and authorization are implemented and tested. Use local development-only labeled fixtures, except the deliberately limited public scripted demo. No account-scoped cache until the isolation/lifecycle design and real auth are available. No offline gameplay.

Later: fully integrated map editor, world encyclopedia/knowledge graph (much later), homebrew editor, advanced saves/branching, live rules engine, AI/media, billing/entitlements, progression/seasonal operations, multiplayer and native detach/runtime verification as their dependencies permit. No theme marketplace, application-level tabs, dashboard widgets, custom sheet designer, systemless mode, manual model selection/BYOK, custom admin roles, internal social platform, paid battle pass or competitive leaderboards.

## Carry-forward gates

Phase 2 was squash-merged at 73aeff32b9547e8d5bd84943563451dcf412c6ae at the owner's explicit direction despite GitHub Actions being unable to start because of billing. Local verification passed; latest pinned-toolchain CI, hosted behavior, actual native packages and public distribution approval are outstanding. Production Grafana configuration passed read-only preflight; token scopes and production ingestion remain unverified. See [Phase 2 review](../operations/phase-2-release-review.md), [quality gates](../operations/quality-gates.md), [legal decisions](../legal-release-decisions.md) and [ADR index](../decisions/README.md). No deployment or release authorized.
