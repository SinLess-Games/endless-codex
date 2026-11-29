# Phase 3 UI specification

Decision baseline: November 28, 2026; owner discussion following PR #2. Tracking: issue #8, PR #9. This records intended product behavior, not implemented capabilities or release approval.

**Status language:** Approved = explicit owner choice or clear delegated decision; Proposed = recommended detail not separately settled; Deferred = approved direction for later development or deliberately excluded from Phase 3; Excluded = rejected for current scope. Detailed visual prototypes, fictional characters, statistics, prices other than approved base subscription prices, and sample names were illustrative. They are not production fixtures, entitlements, licensed-content evidence or final copy. The roadmap schedules UI work, not all dependent domain systems.

## 1. Experience and visual identity

| Discussion | Decision                                                                                                            | Status                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 3.1.1      | Cinematic celestial fantasy public website, restrained internal celestial theme, professional neutral admin console | Approved                                        |
| 3.1.2      | Full personal theme creation: colors, fonts, backgrounds; validated theme format and preview                        | Approved                                        |
| 3.1.2      | Public community theme marketplace                                                                                  | Excluded                                        |
| 3.1.3      | Collapsible left sidebar; responsive navigation                                                                     | Approved                                        |
| 3.1.4      | IDE-like docking, resizing, rearranging, tabbed panel groups, floating panels, saved layouts                        | Approved                                        |
| 3.1.5      | Unified application with contextual workspace presets rather than rigid modes                                       | Proposed resolution of qualified owner response |
| 3.1.6      | Application-level tabs                                                                                              | Excluded; panel tab groups remain supported     |
| 3.1.7      | Global command palette and configurable keyboard shortcuts                                                          | Approved                                        |
| 3.1.8      | Fixed responsive dashboard, not draggable/resizable widgets                                                         | Approved                                        |

### Public landing reference

The owner supplied a 1672 × 941 PNG mockup in the UI discussion, selected as the front-page reference (image(1).png, SHA-256 4217f55ee6783ee07053dd7ab65d8c3c8f20783979e0fdd74032bd6142e692c4). It is not currently a tracked repository asset. Do not confuse it with the existing logo/homepage artwork in public/Images/logos/ or design-assets/logos/. Reuse existing brand assets where appropriate; obtain clean background art and ornament layers rather than rasterizing functional UI.

Visual composition: midnight/navy fantasy landscape with floating castles, waterfalls, celestial violet/cyan energy, adventurers and foreground flowers; open-book infinity logo at upper left; horizontal navigation and gold-accented Play Now at upper right. Artwork occupies the left hero; right hero is a translucent rounded indigo panel with glowing violet/cyan edge, gold ornaments, infinity mark, dramatic italic serif headline "Forge Infinite Adventures", description, primary "Start Your Adventure" and secondary "Watch Overview" actions. Beneath, three ornate feature cards ("Create Worlds", "Run & Play Together", "Any Game System") and a narrow game-system/benefit strip. Preserve the hierarchy and atmosphere, not a pixel-for-pixel bitmap. Use semantic HTML, real links/buttons, responsive layout, real text, CSS/SVG decoration, accessible focus and contrast, reduced motion and performant art.

Mockup numbers 100K+ adventurers, 10K+ campaigns and infinity systems are placeholders. Logos/names D&D, Pathfinder, Call of Cthulhu and other third-party marks, "Any Game System", multiplayer and synchronization claims are not release-approved content. Only verified supported systems, appropriately licensed assets and functioning features may be represented as available. No fabricated metrics or overview video; hide or label unavailable actions. Public website remains cinematic; admin never inherits decorative player backgrounds.

### Proposed starter tokens (validate contrast before adoption)

| Token           | Candidate |
| --------------- | --------- |
| Midnight Abyss  | #0B1026   |
| Astral Indigo   | #1E2048   |
| Arcane Violet   | #7029CC   |
| Mystic Lavender | #B77CFF   |
| Celestial Cyan  | #40DFFF   |
| Royal Gold      | #FFC36A   |
| Ivory Light     | #FFF1DB   |
| Moonlight       | #D5CDE9   |
| Magical Rose    | #E879F9   |

Candidate typography: Cinzel for major headings, Cormorant Garamond for cinematic headlines, Inter for UI, Lora for narrative, JetBrains Mono for numerical data. Only Inter is currently installed; verify font licenses, subsets, fallback, readability and distribution before adding fonts. Proposed built-in themes: Celestial Dark, Celestial Light/Ivory, Abyss OLED, Royal Gold; system preference option. Do not lock the theme engine to the initial palette. Use semantic tokens (surface, foreground, border, focus, status, primary, etc.) with theme-defined values and accessibility overrides. Layer decorative glow separately from focus, status and readable text.

### Themes and workspaces

Theme editor: create/edit/duplicate/rename/delete; live preview, reset, import/export; custom color families, typography, background images/gradients, opacity/blur/position, radius/borders/shadows/glow, spacing/density, effects intensity and motion. Validate a bounded versioned data-only schema; no arbitrary CSS, HTML, scripts, remote executable fonts, or unsafe URLs. File size/type/decoding limits and font license policy are implementation decisions. Import/export is personal, not public publishing. Local non-sensitive preferences may persist; private account sync is future, not proof of cloud storage. No theme marketplace.

Sidebar: expanded labels and collapsed icons with accessible names/tooltips, keyboard toggle, remember preference. Candidate widths 256/64 px; optional resize and hide during gameplay. Header proposals: global search, workspace selector, dice, notifications, profile and breadcrumbs. Command palette: fuzzy search, contextual and recent commands; configurable shortcuts, conflict detection, reset and disabled bindings. Candidate Ctrl+K, Ctrl+B, Ctrl+Shift+F/W/D, Ctrl+comma, F11, Alt+C/I/S/J/M, Ctrl+Enter must be checked against platform/browser reservations and editable inputs. No app-level tabs.

Workspace layout: dock, drag, resize, split horizontal/vertical, group in panel tabs, hide/minimize/maximize, float, save/name/duplicate/reset/switch layouts. One active workspace. Candidate presets Adventurer, Dungeon Master, Character Builder, Immersive Story; World Builder and Codex tools accessible without rigid mode locks. Context changes tool priorities, never permissions. Native detach/multiple monitors is a target for later native capability review; browser in-page float with popup limits, mobile adaptive focused panels. Provide keyboard alternatives to dragging and safe fallback for missing panels or corrupted layouts. Persist device-specific window position separately; no native capabilities granted by this spec.

Dashboard fixed sections proposed: welcome/announcements, continue last adventure, quick actions, campaign overview, character overview, recent activity and updates. Empty states must be honest; no fake account data.

## 2. Campaigns, characters and gameplay

| Discussion | Decision                                                                               | Status                                          |
| ---------- | -------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 3.1.9      | Multiple campaigns and multiple characters per account; hybrid story/chat presentation | Approved                                        |
| 3.1.10     | Solo, party and hybrid character control (delegate selected characters to AI)          | Approved                                        |
| 3.1.11     | AI, human and AI-assisted Dungeon Master                                               | Approved                                        |
| 3.1.12     | Quick Start and Advanced campaign setup                                                | Approved                                        |
| 3.1.13     | AI-generated, guided and manual character creation                                     | Approved                                        |
| 3.1.14     | User-designed character sheet formulas/layouts                                         | Excluded                                        |
| 3.1.15     | Grid, list and character equipment inventory views                                     | Approved                                        |
| 3.1.16     | Narrative, tactical and hybrid combat                                                  | Approved                                        |
| 3.1.17     | Integrated map editor: AI generation, manual creation, import                          | Approved direction; later editor implementation |
| 3.1.18     | World encyclopedia and connected knowledge graph                                       | Deferred much later                             |
| 3.1.22     | Freeform, optional suggested, mechanical and voice actions                             | Approved                                        |
| 3.1.23     | Session history, campaign journal, quest journal, personal notes, campaign timeline    | Approved                                        |
| 3.1.24     | Advanced manual saves/checkpoints/rollback/campaign branching                          | Deferred; autosave/resume baseline proposed     |
| 3.1.25     | Every campaign uses a supported game system; systemless mode                           | Systemless excluded                             |
| 3.1.26     | 3D customizable dice and instant-roll alternative                                      | Approved                                        |
| 3.1.27     | Optional cinematic milestone celebrations                                              | Approved                                        |
| 3.1.28     | Validated interactive rich text in narrative and references                            | Approved                                        |
| 3.1.29     | Codex Library of supported licensed rules                                              | Proposed interface                              |
| 3.1.30     | Dedicated manual/AI homebrew editor                                                    | Deferred                                        |

### Campaign and character UI

Campaign library and character roster expose campaign-specific system, world, story and progression. Each character belongs to exactly one campaign (ADR-016); user ownership and membership remain distinct. No cross-campaign sharing of progression. Proposed duplicate/template/copy flows must use new identities and validated rules, require domain decision and do not alter ADR-016 by implication. Archive/delete UI must respect soft deletion and permission boundaries. No recovery, duplication or persistence claim without implemented backend.

Quick Start and Advanced share the same validated configuration. Candidate advanced steps: identity and cover, game system, world, DM configuration, party control, rules/difficulty/house rules, narrative boundaries and character selection, review/launch. Drafts and reusable templates are proposals. Solo = player one character, AI companions; party = player multiple characters; hybrid = per-character AI delegation. Show current controlled character/turn, party status and controls; changes depend on server rules. AI DM, human DM, AI-assisted DM with human final authority in assisted mode. Candidate responsibility controls include narrative, NPCs, encounters, rules, loot, world simulation, quests and summaries; exact policy remains future domain work. Human DM support does not imply live multiplayer.

AI character generation produces reviewable, validated drafts; guided follows ruleset; manual allows legal values. System-defined sheets, not a custom formula/layout designer. Proposed fields: portrait, attributes, skills, feats/abilities, combat/resources, inventory, spellbook, backstory, relationships, progression and conditions as appropriate to system; interactive rolls, derived statistics and exports. Homebrew content editor later, not a bypass of validation. Inventory grid/list/equipment views with system-specific slots, search/sort, stack, comparison, containers, currencies, capacity, party inventory and accessible alternatives to drag/drop; rules and data integration later.

### Narrative and combat

Hybrid conversation and storybook interface: readable story passages, optional scene illustrations, player actions, mechanical actions and dice cards; optional suggested choices never restrict freeform. Voice input is optional with text alternative. Current actor and pending/failed/succeeded action state must be visible. Never report success before server acknowledgment. Narrative/tactical/hybrid combat share authoritative encounter state; proposed turn/initiative order, target selection, health/resources/status, range/AOE, fog of war, line of sight, action history, human DM override; all system-specific. No combat engine in Phase 3.

Map explorer concept world to region/settlement/building/room; later editor supports generation/import/drawing, markers, layers, borders, paths, nested maps, grids, tokens, distance and DM-only visibility. World encyclopedia later supports lore, history, locations, cultures, organizations, timelines, links, knowledge graph, and permissions; never expose secret lore. Dedicated homebrew editor later supports system validation and manual/AI drafts.

Five history tools: chronological session transcript, editable AI-generated campaign summary/journal, quest state, manual notes, timeline. Search/bookmarks/exports and permission-aware player/DM or character-specific views are proposed. No fake completeness. Automatic server-confirmed save/resume is intended online-only baseline; show pending, failed and last-confirmed save. Advanced save management/branching deferred. No offline gameplay, local authoritative saves, undoing server mutations or replay promises.

Dice visuals decoupled from authoritative rolls; 3D and instant, selectable materials/color/fonts/glow/sound, system-specific expressions/rerolls/hidden DM rolls, history, saved formulas proposed. Use non-authoritative local dice only in clearly labeled demo/preview; actual results from rules engine. Celebrations for significant events optional, skippable and reduced-motion safe. Rich text: Markdown, safe typed dice/action cards, item/spell/NPC/creature/location links, rule explanations, media, tables, formulas, spoilers and inspection panels. Validate structured content, sanitize renderer, no arbitrary HTML/AI code, confirm costly/destructive actions, enforce permissions at action endpoints. Codex Library filters by system/source and shows provenance/attribution; actual content must be original/licensed and verified, not copied from proprietary sourcebooks.

## 3. Settings, accessibility, startup and immersion

| Discussion | Decision                                                                                               | Status   |
| ---------- | ------------------------------------------------------------------------------------------------------ | -------- |
| 3.1.19     | Visually pleasing searchable settings across individual settings/categories                            | Approved |
| 3.1.20     | Music, ambience, UI sounds, combat sounds, narration, microphone input                                 | Approved |
| 3.1.21     | Text-only, balanced, cinematic and custom media preferences                                            | Approved |
| 3.1.31     | Dedicated touch-first mobile with bottom navigation                                                    | Approved |
| 3.1.32     | Cinematic native startup, skippable                                                                    | Approved |
| 3.1.33     | Connection/retry, maintenance and update screens                                                       | Proposed |
| 3.1.34     | Interactive skippable onboarding and contextual hints                                                  | Approved |
| 3.1.35     | Accessibility presets plus individual settings                                                         | Approved |
| 3.1.36     | Localization architecture now; English initial fully supported                                         | Approved |
| 3.1.37     | Automatic adaptive graphics plus manual controls                                                       | Approved |
| 3.1.38     | Security/privacy center                                                                                | Proposed |
| 3.1.39     | AI Transparency Center                                                                                 | Approved |
| 3.1.40     | Automatic model routing only; no manual model selection/BYOK; campaign AI behavior/custom instructions | Approved |
| 3.1.41     | Global content defaults with campaign overrides                                                        | Approved |

Settings categories: General, Appearance, Workspace, Accessibility, Keyboard Shortcuts, Audio, AI, Gameplay, Notifications, Account, Subscription, Privacy & Security, Advanced and About. Search setting labels/descriptions/keywords; visual previews, reset, clear destructive confirmation and unavailable states. Keep existing per-page Faro consent contract (ADR-006); do not persist or broaden that consent, do not confuse telemetry preferences with training consent.

Audio channels independent volume/mute, master output and separate mic gain, text alternatives, optional narration/voice input. Candidate contextual music transitions, NPC voices, rate, ducking, push-to-talk, voice activity detection and device selection subject to permissions, provider and platform support. No recording or external media generation without user consent/authorization. Media presets: text only, balanced, cinematic, custom switches for scenes, portraits, items, animated sequences, narration and soundscapes; global defaults and campaign override proposal. Show estimated cost and availability; no autoplay/microphone capture by default. Media disabled must not block text gameplay.

Accessibility target WCAG 2.2 AA (target, not certification): semantic elements, visible focus, keyboard operation including docking alternatives, screen readers, contrast, text size/reflow, reading width/spacing, optional accessible fonts, non-color status cues, captions/transcripts, reduced motion/no flashing, touch targets, visual audio alternatives. Presets high contrast, reading comfort, reduced motion, low stimulation; individually configurable. Accessibility overrides theme/graphics and celebrations. English initial translation, translation keys/plurals/locale formatting, separate interface/narrative/voice preferences, RTL readiness and font fallback. No claim of translated licensed rules.

Mobile bottom navigation with safe areas, portrait/landscape, touch controls, bottom sheets and focused panels; desktop and web shared frontend, adapt tablet split layout; no forced desktop docking on phone. Native startup: real initialization state, logo/circles/particles, optional sound, skip/reduced motion, no artificial delays; recoverable failures and retry. Online-only game; connection loss preserves last confirmed state, no fake offline sync. Onboarding optional/replayable, theme/accessibility/immersion setup, navigation/help and first campaign/character where implemented; no mandatory tutorial.

Performance presets Performance/Balanced/Ultra/Custom plus adaptive quality based on local render measurements, with user override. Candidate settings particles, glow, animation, glass blur, dice quality, rendering limits where supported, images, preloading, battery saving. Do not collect hardware fingerprints or expand telemetry. Avoid claiming hardware acceleration or frame rate guarantees. Use reduced-motion preference first, no decorative effect is required to use controls.

### Privacy and AI

Proposed security center: password/MFA/recovery, sessions/devices, permissions, consent, data export/deletion, history and safety preferences. Authentication/backend Phase 6 and legal release gates remain prerequisites. AI Transparency Center displays actual model/provider assignments, input/output usage, media usage, remaining allowance, estimated/actual costs where applicable, context categories and permitted context details, recent operations, campaign breakdown and warnings. Never expose provider secrets, internal instructions, DM-only info or other users' data. Automatic routing only, no manual selection or BYOK. Users configure campaign narrative style, pacing, difficulty, rules enforcement, NPC behavior, realism, guidance, sandbox/linear direction, encounters, consequences, response length, AI initiative and custom instructions within rules, safety and permissions.

Global and campaign content boundaries: configurable intensity/avoidance of violence, graphic description, horror, language, romance, intrigue, psychological themes, character death, moral dilemmas and religious themes; custom topics, fade-to-black, warnings and mid-campaign updates. Age requirements and platform safety take precedence; no unrestricted or bypass setting. Minimum age policy and separate training opt-in remain in legal register.

## 4. Accounts, monetization and community

| Discussion | Decision                                                                        | Status                                               |
| ---------- | ------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 3.1.42     | Permanent free tier; USD 9.99/mo and USD 99.99/yr existing approved base prices | Approved                                             |
| 3.1.43     | Independent daily and monthly AI allowances                                     | Approved                                             |
| 3.1.44     | Optional AI credit packs                                                        | Approved                                             |
| 3.1.45     | Purchased AI credits never expire                                               | Approved                                             |
| 3.1.46     | Professional administration interface                                           | Approved                                             |
| 3.1.47     | Predefined admin roles, no custom role editor                                   | Approved                                             |
| 3.1.48     | AI support assistant and human escalation                                       | Approved                                             |
| 3.1.49     | Discord and GitHub, no internal social platform                                 | Approved                                             |
| 3.1.50     | Public site information architecture                                            | Proposed routes                                      |
| 3.1.51     | Limited public interactive demo                                                 | Approved                                             |
| 3.1.52     | Native email/password, Discord, Google, GitHub sign-in                          | Approved                                             |
| 3.1.53     | Public profiles                                                                 | Approved                                             |
| 3.1.54     | Account achievements, collectible titles and badges                             | Approved                                             |
| 3.1.55     | Account leveling and cosmetic rewards independent of characters                 | Approved                                             |
| 3.1.56     | Earnable and purchasable cosmetics                                              | Approved                                             |
| 3.1.57     | Direct purchases and separate cosmetic currency                                 | Interpretation of owner "both"; stated in discussion |
| 3.1.58     | Earnable and purchasable cosmetic currency                                      | Delegated recommendation adopted                     |
| 3.1.59     | Free seasonal events; no paid battle pass                                       | Approved                                             |
| 3.1.60     | No public competitive rankings/leaderboards                                     | Excluded                                             |

### Billing, entitlements and currency

Free tier permanent. Monthly and annual paid subscriptions at approved USD base prices, annual savings USD 19.89 (about 16.6%). Taxes, regional/store prices, exact entitlements, usage limits, AI credit units/prices, reset timezone, charge/refund/cancellation/restore rules and caps need economic and legal review. Proposed free/paid differentiation focuses on quotas, not locking basic accessibility or theming. No invented campaign/character limit or unlimited promise. Both daily and monthly budget enforced server-side; show reset times, usage by service, warnings (candidate 75/90/100%), exhaustion states, and preserve confirmed progress. Non-AI features remain accessible subject to entitlement. Purchased AI credit packs never expire; retain unused purchased credits after downgrade/cancellation/inactivity, subject to account deletion/legal requirements. Proposed included-allowance-first, separately tracked balance, explicit authorization to spend paid credits, no automatic overages or purchases. Cost estimation and idempotent ledger, reconciliation and verified store entitlements required later. No client-authoritative wallet.

Provisional currency names Arcane Credits (AI) and Celestial Shards (cosmetics). Direct cosmetic purchase and separate cosmetic currency; no conversion between AI, cosmetic or in-game currencies. Shards earnable through meaningful achievements, level milestones, completed campaigns, seasonal events and proposed weekly challenges, also purchasable. Adopted recommendation: earned/purchased shards equal purchasing power and no expiry; no daily login streak penalties or repeat farming incentives. Proposed no trading/transfers, cash redemption except legal requirements, transparent real-money equivalents, transaction history. Prices, reward amounts, pack sizes and economy balance undecided. Cosmetics: profile frames/banners, dice skins/animations, magic effects, interface ornaments and portrait frames; achievement-exclusive badges/titles not purchasable. No pay-to-win, buying XP/achievements or paid randomized loot boxes. Cosmetic ownership and refunds subject to legal/store policy. Free seasonal events for every tier, optional challenges/rewards and permanent earned rewards; no premium battle pass or purchased progression skips. No public leaderboards. Actual progression, commerce and season mechanics later.

### Accounts, profiles and support

Sign in/register: native email/password ("embedded"), Discord OAuth, Google OIDC, GitHub OAuth; Apple/Microsoft not in scope. Email verification, recovery, MFA, session/device management, secure linking/unlinking, age and agreement acceptance are proposed security requirements for Phase 6, not live. Preserve ADR-003 web cookie/CSRF and native bearer/secure storage separation. No embedded provider passwords, OAuth secrets in client or fake authenticated states. Native store requirements must be reviewed, including potential sign-in requirements.

Public profile shareable at proposed /profile/:username; configurable public achievements, titles, level, statistics, campaign/character showcase, links and status. Username/display name/avatar/banner/bio are candidate public fields subject to privacy review; email, payment, AI usage, security, private transcripts never public. Proposed explicit visibility controls and spoiler protection, privacy-protective defaults for minors; no publishing private campaign data or linked identity automatically. Age safety and moderation controls before public profiles activate. Account achievements, levels and cosmetics independent of character level; no gameplay advantage. Candidate achievement categories exploration, combat, storytelling, character development, world building, ruleset mastery, DM and hidden achievements; server validation, milestones/history/optional celebrations. Progression titles/levels/XP rules not finalized.

Support center searchable help/docs, known issues, release notes, service status, tickets, bugs and feature requests, optional sanitized diagnostics, AI documentation-grounded support and human escalation. Proposed support AI not charged to gameplay allowance, no account/refund/billing mutations without authorization. GitHub issue synchronization for public feedback, privacy review/consent before sending, private support stays private. Discord/GitHub external community links only, no internal forum/feed or marketplace; verify actual URLs before publication.

Public demo limited anonymous, one scripted introductory adventure, preset characters, one implemented/approved ruleset, basic dice/character/inventory and encounter preview, theme previews/limited layouts; no live AI, purchases or permanent account saves. Duration/story are proposed, not a commitment. Isolate fixture state and label clearly. Do not send demo actions to production gameplay, billing or analytics.

### Administration

Professional light/dark neutral interface separate from cinematic/player theme; collapsible sidebar, dense accessible tables, filters/sort/pagination, charts, actionable states, minimal animations, Inter/mono proposed. Sections overview, users, billing, AI routing/usage/costs, credits, game systems/licensed content, moderation, support, feedback, announcements, feature flags, Grafana/health, audit and configuration. Proposed fixed roles Super Administrator, Administrator, Developer, Moderator, Support Agent, Financial Administrator, Content Manager, Analyst; exact permission matrix and multi-role assignment need review. No custom administrative roles or permission editing. Deny by default, enforce trusted server-side capabilities, step-up where appropriate, confirm privileged changes, record durable audit; no live admin access through hidden routes or fixture roles. ADR-004 clarification applies specifically to admin roles; campaign role customization not resolved by that decision. Monitoring status unknown until real evidence; no invented metrics or Grafana credentials in UI.

## 5. Proposed route inventory

Routes are frontend proposals to verify against Vite/Tauri history, asset fallback and existing API paths before implementation. No endpoint contract is created here.

| Route              | Screen                                                   |
| ------------------ | -------------------------------------------------------- |
| /                  | Home                                                     |
| /features          | Feature overview                                         |
| /systems           | Supported game systems                                   |
| /pricing           | Free, paid, credit information                           |
| /downloads         | Verified native downloads                                |
| /community         | Discord and GitHub                                       |
| /roadmap           | Development roadmap                                      |
| /changelog         | Releases                                                 |
| /help              | Help center                                              |
| /status            | Service status                                           |
| /about             | Product/company                                          |
| /legal             | Policies, licenses, attribution                          |
| /demo              | Limited scripted demo                                    |
| /login             | Sign in                                                  |
| /register          | Registration                                             |
| /profile/:username | Public profile                                           |
| /app               | Protected app shell, dashboard and contextual workspaces |
| /admin             | Protected professional console                           |

Internal child routes and routing package remain implementation decisions. Public pages cannot claim pending features are live. Native app startup and mobile navigation should use the same route semantics where appropriate. No separate backend/server and no changes to /api/v1. Before authentication exists, any application/admin prototype is local development-only fixture mode, not a production-accessible protected surface.

## 6. Architecture and acceptance

Reuse React 19, Vite, TypeScript, Tailwind 4, Radix/shadcn and Lucide, existing alias @ and TanStack Query/tRPC. Keep frontend components independent of Worker/D1 APIs and native-only code behind platform adapters. Runtime-validate theme/layout/settings/media and AI structured data; no arbitrary code. Keep the real system.ping/version diagnostic and restricted telemetry behavior while replacing starter UI. Only system procedures exist; do not add fake server functionality in UI. Design typed feature capability/empty/loading/error/unavailable states, isolate demo fixtures and enforce server authorization later. Account-scoped cache design must include isolation on account switch/logout, cancellation and no sensitive persistent data. No offline gameplay; local preference storage is not campaign persistence.

Acceptance per milestone: responsive and keyboard/screen-reader friendly UI, contrast and reduced motion, focus restoration and dialog behavior, theme/layout malformed import and recovery tests, desktop/mobile viewport and keyboard/safe-area tests, typed API diagnostic success/failure recovery, no new telemetry before consent, no credential leakage, all local quality gates appropriate to change. Automated tests plus manual review, real packaged WebView and hosted tests separately. No new dependencies without review; no prod deploy, resource creation, migrations, payment or AI integration merely to complete design.

### Deferred and open decisions

- Much later: world encyclopedia and graph; dedicated homebrew editor; advanced saves and alternative timelines. Full map editing/generation, AI execution, rules/combat engine, 3D render integration, real audio/media, account sync, multiplayer, authentication/authorization, support integration, progression, seasonal events, billing/credits/cosmetics and live admin operations follow appropriate backend/platform phases. Phase 3 may design prototypes and interfaces, not activate them.
- Review the contextual workspace interpretation, exact route hierarchy, component tokens/fonts, clean artwork, native detach security, theme import limits, preference sync, permissions matrix, supported systems/licensing, pricing/allowances/currency and age/privacy/publication defaults before the affected work. Do not convert illustrative prototypes into binding product details.
- Carry forward Phase 2 CI billing blocker, two moderate tooling advisories, hosted/packaged verification, production telemetry scopes/ingestion and counsel/legal approval. See [Phase 2 release review](../operations/phase-2-release-review.md), [legal decisions](../legal-release-decisions.md), [Phase 3 roadmap](../roadmap/phase-03.md) and [ADR index](../decisions/README.md).

### Feature flag foundation

The initial named release flags, D1 revision ledger and isolated professional preview are documented in [feature flags](../architecture/feature-flags.md). Real admin read/write procedures, permissions and server-side enforcement of each independently implemented feature remain gated on the Phase 6 trusted identity and authorization work.
