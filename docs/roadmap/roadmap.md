# Endless Codex: Master development roadmap

**Last updated:** December 5, 2026

**Active milestone:** Phase 4.8, subscription, entitlements and credit accounting

**Repository:** [SinLess-Games/endless-codex](https://github.com/SinLess-Games/endless-codex)

**Active development:** [Phase 4 PR #30](https://github.com/SinLess-Games/endless-codex/pull/30)

## Product vision

Endless Codex is an online, AI-driven tabletop roleplaying application for web, desktop and mobile. It brings campaigns, system-aware character sheets, inventory, authoritative gameplay, and an AI Dungeon Master together in a cohesive workspace. The initial gameplay priority is single-player; shared campaigns and multiplayer functionality must be separately verified and released. The product is not a general-purpose AI chat service.

The roadmap separates engineering completion from release readiness. An implemented or locally verified capability is not necessarily deployed, publicly enabled, licensed, or commercially ready.

## Development overview

| Phase | Deliverable                                              | Status                                       | Detailed roadmap       |
| ----- | -------------------------------------------------------- | -------------------------------------------- | ---------------------- |
| 1     | Project initialization and repository foundation         | Configuration merged                         | [Phase 1](phase-01.md) |
| 2     | Backend foundation                                       | Merged; hosted release gates remain          | [Phase 2](phase-02.md) |
| 3     | User interface and application shell                     | Merged; integration and release gates remain | [Phase 3](phase-03.md) |
| 4     | Infrastructure, identity and core service integration    | In progress (4.8)                            | [Phase 4](phase-04.md) |
| 5     | Rulesets and authoritative gameplay engine               | Proposed scope; owner review required        | Not yet specified      |
| 6     | AI Dungeon Master and narrative gameplay                 | Proposed scope; owner review required        | Not yet specified      |
| 7     | Complete product experience and campaign tools           | Proposed scope; owner review required        | Not yet specified      |
| 8     | Cross-platform integration and shared-campaign readiness | Proposed scope; owner review required        | Not yet specified      |
| 9     | Closed alpha and public beta validation                  | Proposed scope; owner review required        | Not yet specified      |
| 10    | Version 1.0 release and ongoing operations               | Proposed scope; owner review required        | Not yet specified      |

Phases 1–4 follow the current repository's phase-specific roadmaps. The titles and grouping of Phases 5–10 are a proposed future sequence, not an approved schedule or authorization to begin work. Earlier planning assigned database, authentication, UI and desktop work to different phase numbers; the current Phase 2–4 documents supersede those earlier assignments for overlapping work. Reconcile historical Phase 6 authentication and Phase 8 native integration references when their ADRs are next reviewed. Do not weaken their original security requirements or silently redefine accepted decisions.

No delivery dates or completion percentages are assigned without agreed acceptance criteria and reliable evidence.

## Phase 1: Project initialization and repository foundation

Establish the application identity, repository, shared web/native stack, Worker configuration, development scripts and safe baseline configuration.

- 1.1 Repository initialization and application scaffold.
- 1.2 React, TypeScript, Vite and shared UI tooling.
- 1.3 Cloudflare Worker and application identity.
- 1.4 Tauri desktop identity and packaging baseline.
- 1.5 Development and production security defaults.
- 1.6 Developer tools, repository conventions and onboarding.
- 1.7 Initial acceptance and handoff.

These seven labels are a retrospective breakdown of the original configuration work. [PR #1](https://github.com/SinLess-Games/endless-codex/pull/1) merged November 24, 2026. See the [Phase 1 roadmap](phase-01.md) for historical evidence and deferred verification.

## Phase 2: Backend foundation

Establish one versioned Hono/tRPC Worker with shared contracts, request lifecycle, security, persistence, observability, readiness and automated tests.

| Milestone | Deliverable                                                      |
| --------- | ---------------------------------------------------------------- |
| 2.1       | Shared constants, contracts, environment and boundary validation |
| 2.2       | Hono application and versioned HTTP routes                       |
| 2.3       | Request lifecycle, typed errors, deadlines and cancellation      |
| 2.4       | Observability foundation                                         |
| 2.5       | API security, CORS, origin protection and rate limits            |
| 2.6       | tRPC adapter, context, system procedures and client              |
| 2.7       | D1, Drizzle and domain persistence foundation                    |
| 2.8       | Detailed health and readiness                                    |
| 2.9       | OTLP ingestion, queues and Grafana delivery                      |
| 2.10      | Integration/security tests and coverage gates                    |
| 2.11      | Cache foundation and invalidation                                |
| 2.12      | Documentation, build, security and release review                |

See [Phase 2](phase-02.md), [PR #2](https://github.com/SinLess-Games/endless-codex/pull/2) and the [release review](../operations/phase-2-release-review.md). Later phases extend the initial backend implementation; the historical roadmap's limitations are not a current inventory.

## Phase 3: User interface and application shell

Deliver a cinematic public site, a restrained application workspace, reusable components, personal themes and system-aware interfaces without presenting prototypes as live product capabilities.

| Milestone | Deliverable                                             |
| --------- | ------------------------------------------------------- |
| 3.1       | UI specification and design architecture                |
| 3.2       | Design tokens and reusable component library            |
| 3.3       | Cinematic public website                                |
| 3.4       | Personal theme engine and editor                        |
| 3.5       | Application shell and navigation                        |
| 3.6       | Docking and workspace manager                           |
| 3.7       | Fixed dashboard and onboarding                          |
| 3.8       | Campaign and character interfaces                       |
| 3.9       | Gameplay, inventory and combat interfaces               |
| 3.10      | Settings, accessibility, localization and UI data layer |
| 3.11      | Account, subscription and profile interfaces            |
| 3.12      | Administration interface                                |
| 3.13      | Support center and limited scripted demo                |
| 3.14      | Touch-first mobile and native startup                   |
| 3.15      | UI verification and final review                        |

See [Phase 3](phase-03.md), [PR #9](https://github.com/SinLess-Games/endless-codex/pull/9) and the [UI specification](../ui/phase-03-ui-specification.md). The UI foundation is merged; authoritative behavior, accessibility, assets and public release remain subject to the applicable gates.

## Phase 4: Infrastructure, identity and core service integration

Connect the application shell and backend to authorized, persistent services and establish the operational controls needed for later gameplay and launch. The twenty milestones below are the approved sequence.

| Milestone | Deliverable                                                   | Status                                                                       |
| --------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 4.1       | Environment architecture and automated release management     | Isolated builds verified; release gates open                                 |
| 4.2       | Cloudflare resource inventory, provisioning and configuration | Existing resources adopted; recovery and expansion gates open                |
| 4.3       | Authentication, OAuth and sessions                            | Local previews and native handoffs implemented; release gates open           |
| 4.4       | Authorization, roles and permissions                          | Local implementation verified; release gates open                            |
| 4.5       | User profiles and persistent preferences                      | Implementation accepted; release work deferred                               |
| 4.6       | Campaign and character persistence                            | Core implementation verified; catalogs and purge gates open                  |
| 4.7       | API integration, cache isolation and synchronization          | Local and restricted dev sync verified; hosted realtime/AI streaming pending |
| 4.8       | Subscription, entitlements and credit accounting              | Active implementation                                                        |
| 4.9       | Background jobs, queues and scheduled operations              | Approved; integration pending                                                |
| 4.10      | Observability and operational monitoring                      | Approved; integration pending                                                |
| 4.11      | Security hardening and abuse prevention                       | Approved; integration pending                                                |
| 4.12      | Backup and disaster recovery                                  | Approved; operational verification pending                                   |
| 4.13      | Secrets and configuration management                          | Approved; integration pending                                                |
| 4.14      | AI service infrastructure                                     | Approved; execution integration pending                                      |
| 4.15      | Media and object storage                                      | Profile media foundation exists; broader integration pending                 |
| 4.16      | Support and external integrations                             | Approved; integration pending                                                |
| 4.17      | Data lifecycle and privacy compliance                         | Preview foundations exist; compliance gates pending                          |
| 4.18      | Infrastructure cost management                                | Approved; operational integration pending                                    |
| 4.19      | Authoritative feature flag management                         | Flag ledger exists; management integration pending                           |
| 4.20      | Infrastructure and integration verification                   | Detailed final acceptance scope pending approval                             |

The [Phase 4 roadmap](phase-04.md) is the detailed source of truth, with [issues #10–29](https://github.com/SinLess-Games/endless-codex/issues) and [PR #30](https://github.com/SinLess-Games/endless-codex/pull/30).

### Current checkpoint and critical path

Recorded December 5, 2026, after the full-pack dispute implementation:

- All 565 local foundation tests across 81 files passed. Coverage: 92.54% lines, 89.00% statements, 89.68% functions and 85.35% branches, exceeding the new 85% minimum in every metric. TypeScript, ESLint, formatting, database checks, production build and Wrangler dry run passed.
- The previous [foundation CI run](https://github.com/SinLess-Games/endless-codex/actions/runs/47549505529) failed a schema uniqueness assertion. Its correction passed locally; CI and browser/native verification remain open. Housekeeping and Commitlint passed; Windows readiness is queued while its runner is offline.
- Sandbox Stripe purchases, subscription lifecycle, credit ledger primitives, audited expired-invoice refund resolution, and full credit/shard pack refund and dispute compensation are implemented. Refund/dispute verification uses synthetic provider responses so far; production payments remain disabled.
- Next: complete CI and runner verification, verify actual sandbox refunds/disputes and remaining case handling, implement subscription upgrades/proration, AI usage settlement, reconciliation, marketplace and billing UI; complete remaining Phase 4 milestones.
- Protected release tags, production approval enforcement, full platform packaging, legal clearance and D&D catalog licensing are independent release gates.

## Proposed post-Phase-4 development

The following sections organize known product requirements and propose acceptance boundaries. Review each with the owner before creating its detailed phase document or starting implementation. Existing ADRs remain authoritative.

### Phase 5: Rulesets and authoritative gameplay engine

- Finish provenance-reviewed data catalogs and versioned ruleset modules for D&D 3.5 and Pathfinder Second Edition Remaster.
- Implement and verify character creation, progression, dice, checks, saving throws, combat, conditions, equipment, currency, inventory and applicable system-specific mechanics.
- Validate structured gameplay actions against rules, character state, campaign permissions and revision constraints.
- Keep the game engine independent from AI provider outputs and visual presentation. Test deterministic mechanics, atomic writes, retries and restoration.

**Proposed exit gate:** a complete representative solo adventure with licensed or original content, authoritative game mechanics and reproducible save/recovery behavior. Exact launch rules coverage requires owner approval.

### Phase 6: AI Dungeon Master and narrative gameplay

- Build on 4.14 managed AI routing, metering, authorization and streaming. Use permission-scoped campaign memory, context retrieval and narrative preferences.
- Translate narrative actions into validated, rules-aware commands. The AI cannot override permission checks, authoritative dice, balances or gameplay transactions.
- Support narrative interaction, suggested actions, structured state changes and approved content boundaries. Preserve meaningful user control and transparent usage.
- Verify interruption, retry, fallback, cost settlement, consent and privacy; do not send private campaign content to telemetry.

**Proposed exit gate:** an end-to-end solo AI campaign with reliable context, meaningful narrative continuity, enforced mechanics and reconciled usage. Model selection and provider commitments require separate review.

### Phase 7: Complete product experience and campaign tools

- Integrate the verified rules and AI systems into campaign and character workspaces, onboarding, combat, inventory and the gameplay journal.
- Complete approved Quick Start/Advanced flows, player-created worlds, theme/presentation customization and campaign recovery experiences.
- Review map editing, optional media, audio and voice requirements with their own permissions and feature gates. Preserve a usable text-only experience.
- Refine account/profile, support, administrative and cosmetic experiences using authoritative APIs rather than fixtures.

**Proposed exit gate:** coherent, accessible end-to-end product workflows suitable for controlled player testing. Deferred homebrew editors, encyclopedia/knowledge graph and other unapproved features are not automatically launch requirements.

### Phase 8: Cross-platform integration and shared-campaign readiness

- Verify web, Linux, Windows and Android experiences against the same server contracts, secure sessions, account preferences and campaign permissions.
- Complete native installation, secure storage, callback, update, reconnect and platform distribution testing. iOS and macOS availability remain separately gated by Apple-native infrastructure and requirements.
- Assess shared-campaign interaction, delegated roles and realtime concurrency using the existing authoritative ownership and restore model. Do not release multiplayer before its requirements and safety gates are approved.
- Validate platform-specific billing and store compliance; do not assume one checkout path is permitted everywhere.

**Proposed exit gate:** verified supported-platform parity and separately approved shared-campaign capabilities. Online gameplay stays server-authoritative; no offline gameplay or cross-campaign character migration is implied.

### Phase 9: Closed alpha and public beta validation

- Start with authorized testers and synthetic or appropriate consented data; track feedback, defects, accessibility, performance, AI quality and support processes.
- Validate workload costs, abuse controls, financial reconciliation, alerting, recoverability and privacy operations under realistic conditions.
- Resolve release-blocking defects and tune configurable defaults based on evidence. No unapproved changes to credit economics or licensing.
- Expand access only after the owner approves the relevant release gates.

**Proposed exit gate:** documented alpha and beta acceptance evidence, known issue review, validated user journeys and sustainable operational behavior.

### Phase 10: Version 1.0 release and ongoing operations

- Complete production readiness, legal/entity and content-license approvals, provider/store obligations and customer support readiness.
- Verify immutable artifacts, deployment protection, database migration/restore drills, staged rollout and rollback, monitoring and incident response.
- Publish only approved, verified platform builds and features. Maintain changelog, security patches, availability and post-release review.
- Plan future content, events, multiplayer expansion and product improvements separately based on owner priorities.

**Proposed exit gate:** explicit owner release authorization, complete release evidence and an operationally supported Version 1.0. A roadmap entry is not permission to deploy.

## Release progression

| Stage                            | Access and intent                                                          | Gate                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Announcement / marketing preview | Public brand, product vision, roadmap, changelog and community information | Approved public copy and actual availability; no implied account, payment, gameplay or download access |
| Development updates              | Verified implementation updates and approved demonstrations                | No exposure of private previews or unfinished capabilities                                             |
| Closed alpha                     | Restricted tester access                                                   | Approved identity, safety, privacy, support and environment gates                                      |
| Public beta                      | Broader testing of explicitly released capabilities                        | Owner approval, operational evidence and applicable legal/store gates                                  |
| Version 1.0                      | Supported public product                                                   | Final acceptance and explicit release authorization                                                    |

Release stages are separate from phase numbers. Marketing can precede gameplay availability; phased public access is not a commitment to a particular calendar date.

## Cross-cutting engineering and product constraints

- **Architecture:** React/TypeScript/Vite, Tailwind and accessible components; Tauri 2; one Cloudflare Worker per environment with Hono, tRPC, Zod, TanStack Query, D1/Drizzle and reviewed resource bindings. Keep shared contracts distinct from runtime-specific APIs.
- **Persistence:** online-only gameplay, server-authoritative confirmed writes, one campaign per character, edition-pinned campaigns, scoped reversible restores, separate financial records and safe deletion boundaries.
- **Security:** fail closed, authoritative identity and permissions, staff MFA and applicable step-up, validated inputs, environment isolation, no secrets in browser bundles or telemetry.
- **AI and monetization:** managed provider routing without BYOK or manual provider selection; metered authoritative credit accounting, free core gameplay and Premium benefits without pay-to-win. Exact prices, allowances, Lifetime and cosmetics rules belong to [ADR-024](../decisions/ADR-024-entitlements-and-cosmetics.md), not duplicate mutable master-roadmap tables.
- **Content:** original or specifically authorized and properly attributed content only. An OGL title or a source's inclusion in a catalog does not establish rights to every part of it.
- **Operations:** privacy-preserving observability, reviewed costs, retention, reconciliation, durable recovery, and independent release controls. Essential security, privacy and financial integrity cannot be disabled by optional feature flags.
- **Verification:** use the [quality gate runbook](../operations/quality-gates.md), pinned toolchains, coverage thresholds, actual Worker/browser/native tests and applicable platform build verification. Dry runs and isolated fixtures are not hosted production evidence.

## Roadmap governance

1. Record approved product decisions in the relevant phase document and ADR. Label unresolved proposals explicitly.
2. Define milestone acceptance criteria and GitHub issue scope before implementation. Keep changes focused and link commits/PRs to their issues.
3. Record verification with the actual revision, environment, outcome and limitations. Update current status rather than rewriting historical evidence.
4. Separate implementation, local verification, hosted verification, owner acceptance and release activation. Completion of one does not imply the others.
5. Resolve blockers openly. Do not lower security or coverage thresholds to mark a phase complete. Do not merge, deploy, publish, provision or mutate live data without applicable authorization.

## Reference documents

| Topic                            | Source                                                                                                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository and local development | [README](../../README.md), [AGENTS](../../AGENTS.md), [Contributing](../../.github/CONTRIBUTING.md)                                                                                                       |
| Architecture decisions           | [ADR index](../decisions/README.md)                                                                                                                                                                       |
| UI and gameplay direction        | [UI specification](../ui/phase-03-ui-specification.md), [ADR-021](../decisions/ADR-021-online-gameplay-ui.md), [ADR-022](../decisions/ADR-022-ai-experience.md)                                           |
| Billing and cosmetics            | [ADR-024](../decisions/ADR-024-entitlements-and-cosmetics.md), [Billing readiness](../releases/phase-4.8-readiness-checklist.md)                                                                          |
| Infrastructure and release       | [ADR-025](../decisions/ADR-025-environment-and-release-management.md), [Resource inventory](../operations/phase-4-resource-inventory.md), [Release preflight](../operations/phase-4-release-preflight.md) |
| Native packaging and quality     | [GitHub-hosted packaging](../operations/self-hosted-packaging.md), [Quality gates](../operations/quality-gates.md)                                                                                          |
| Legal, privacy and licensing     | [Legal decision register](../legal-release-decisions.md), [Attributions](../attributions.md), [Distribution licensing checklist](../licenses/distribution-release-checklist.md)                           |

This master roadmap is an index and planning synthesis. Detailed phase documents, accepted ADRs, current code and verified release evidence govern implementation and activation.
