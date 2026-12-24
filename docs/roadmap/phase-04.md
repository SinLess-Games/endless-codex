# Phase 4: Infrastructure, identity and core service integration

> **December 24 owner direction:** Application observability and monitoring are retired. Supersedes earlier monitoring, telemetry, and Grafana integration requirements below. Health-gated releases and business/security audit records remain. Historical evidence is retained.

Owner discussion, November 30, 2026. Phase 3 has since been merged into master; release gates remain outstanding. The owner approved the sequence 4.1–4.20 on November 30. Track the [Phase 4 draft PR #30](https://github.com/SinLess-Games/endless-codex/pull/30) and its twenty milestone issues. The 4.1 decisions are accepted in [ADR-025](../decisions/ADR-025-environment-and-release-management.md). No provisioning, deployment or financial mutation is authorized by this roadmap alone.

## Current implementation status (December 5, 2026)

Snapshot of branch `feat/phase-4-infrastructure` after the December 5 full-pack dispute and coverage work. Statuses distinguish documented requirements, implemented and verified components, and outstanding release gates. Historical discussion and verification notes below are retained; the latest evidence takes precedence over earlier pending-state descriptions.

| Milestone | Deliverable                                                   | Issue                                                           | Current status                                                                                             |
| --------- | ------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 4.1       | Environment architecture and automated release management     | [#10](https://github.com/SinLess-Games/endless-codex/issues/10) | Hosted CI and master protection verified; rollout and drift gates open                                     |
| 4.2       | Cloudflare resource inventory, provisioning and configuration | [#11](https://github.com/SinLess-Games/endless-codex/issues/11) | Inventory reconciled Dec 24; offline dev preflight passes; live credentials and restoration pending        |
| 4.3       | Authentication, OAuth and sessions                            | [#12](https://github.com/SinLess-Games/endless-codex/issues/12) | Local account/authentication previews and native handoffs implemented; public release gates open           |
| 4.4       | Authorization, roles and permissions                          | [#13](https://github.com/SinLess-Games/endless-codex/issues/13) | Local roles, transfers and audit verified; release gates open                                              |
| 4.5       | User profiles and persistent preferences                      | [#14](https://github.com/SinLess-Games/endless-codex/issues/14) | Owner accepted implementation; deferred release work remains                                               |
| 4.6       | Campaign and character persistence                            | [#15](https://github.com/SinLess-Games/endless-codex/issues/15) | Local gameplay persistence and development restore smoke verified; catalogs and purge gates remain         |
| 4.7       | API integration, cache isolation and synchronization          | [#16](https://github.com/SinLess-Games/endless-codex/issues/16) | Local realtime hints and restricted native development sync verified; hosted room and AI streaming pending |
| 4.8       | Subscription, entitlements and credit accounting              | [#17](https://github.com/SinLess-Games/endless-codex/issues/17) | In progress: local ledger, sandbox payments and full-pack refund/dispute reconciliation verified           |
| 4.9       | Background jobs, queues and scheduled operations              | [#18](https://github.com/SinLess-Games/endless-codex/issues/18) | Requirements approved; milestone integration pending                                                       |
| 4.10      | Observability and operational monitoring                      | [#19](https://github.com/SinLess-Games/endless-codex/issues/19) | Existing telemetry foundation and candidate billing alert; milestone integration pending                   |
| 4.11      | Security hardening and abuse prevention                       | [#20](https://github.com/SinLess-Games/endless-codex/issues/20) | Existing security foundation; milestone integration pending                                                |
| 4.12      | Backup and disaster recovery                                  | [#21](https://github.com/SinLess-Games/endless-codex/issues/21) | Requirements approved; end-to-end operational recovery pending                                             |
| 4.13      | Secrets and configuration management                          | [#22](https://github.com/SinLess-Games/endless-codex/issues/22) | Existing environment isolation; milestone integration pending                                              |
| 4.14      | AI service infrastructure                                     | [#23](https://github.com/SinLess-Games/endless-codex/issues/23) | Requirements approved; provider execution integration pending                                              |
| 4.15      | Media and object storage                                      | [#24](https://github.com/SinLess-Games/endless-codex/issues/24) | R2 profile media foundation verified; broader media milestone pending                                      |
| 4.16      | Support and external integrations                             | [#25](https://github.com/SinLess-Games/endless-codex/issues/25) | Requirements approved; milestone integration pending                                                       |
| 4.17      | Data lifecycle and privacy compliance                         | [#26](https://github.com/SinLess-Games/endless-codex/issues/26) | Export/deletion previews exist; retention, purge and compliance gates pending                              |
| 4.18      | Infrastructure cost management                                | [#27](https://github.com/SinLess-Games/endless-codex/issues/27) | Requirements approved; operational cost integration pending                                                |
| 4.19      | Authoritative feature flag management                         | [#28](https://github.com/SinLess-Games/endless-codex/issues/28) | Existing D1 flag ledger; milestone management and rollout gates pending                                    |
| 4.20      | Infrastructure and integration verification                   | [#29](https://github.com/SinLess-Games/endless-codex/issues/29) | Final acceptance scope not yet approved                                                                    |

### Current verification and blockers

- Latest isolated local verification: 565 foundation tests in 81 files passed. Coverage: 89.00% statements, 85.35% branches, 89.68% functions and 92.54% lines. All four new 85% global ADR-010 thresholds passed without exclusions. TypeScript, lint, formatting, database checks, production build and Wrangler dry run passed. Local Node 24 differs from the pinned CI Node 22.
- The previous [foundation CI run](https://github.com/SinLess-Games/endless-codex/actions/runs/47549505529) failed the schema uniqueness assertion for migration 0051. The corrected schema test verifies the actual equivalent inline unique constraint and foreign keys; local verification passed. Full CI rerun and earlier browser timeout investigation remain outstanding.
- Commit conventions and Housekeeping/security checks passed. Linux and Android readiness passed; Windows runner offline and its readiness job queued. Full platform packaging remains unverified.
- GitHub protected-tag ruleset and private-repository production approval eligibility remain release blockers. No protection bypass or automatic merge.
- Production payments remain disabled. D&D catalog licensing review and seed work remain separate.

### Immediate implementation sequence

1. Verify the corrected foundation CI and remaining browser/native gates; verify the replacement GitHub-hosted Linux, Android and Windows runners.
2. Verify actual sandbox refund/dispute delivery, extend unsupported-case reconciliation and implement subscription upgrades/proration.
3. Connect authorized AI reservation and settlement to metered execution, complete marketplace and reconciliation, then finish billing UI and legal/store release gates.
4. Proceed through 4.9–4.20 using their approved requirements and issue acceptance criteria. Do not close the entire Phase 4 PR merely because a component passed local tests.

## 4.1 implementation

The protected-tag release selector, read-only GitHub Actions preflight, pure rollout policy and generated Worker configuration guard are implemented. Sixteen infrastructure regression tests pass. On December 2, 2026, all four runners were online; foundation CI and three platform-readiness jobs passed. The corrected security-scan job passed; other housekeeping checks and the latest foundation rerun are pending. The isolated production/development Vite builds, Wrangler dry runs, type regeneration and 32 targeted CORS/CSRF tests passed in a scratch checkout. Repository ruleset access remains blocked by private-repository plan eligibility, and production approval enforcement is not established. See the [release preflight runbook](../operations/phase-4-release-preflight.md). Hosted Access, live resource isolation, scoped deployment credentials, immutable release artifacts, protected tags, actual rollout/rollback and daily drift notifications remain release gates. No release or deployment was performed.

## 4.2 discussion

The existing Wrangler file declares one Worker with static assets, D1, KV, two rate-limit bindings, an OTLP queue and dead-letter queue, and the production custom domain. Declaration is not proof of remote provisioning. Inventory existing resources read-only before importing them into Terraform. Evaluate separate application R2 buckets, state buckets, Access, DNS, Grafana resources and future services against concrete requirements. Confirm product limits, plan eligibility and costs before authorizing each resource. Defer optional AI, vector and media services until their requirements are accepted.

Retain the single Worker application architecture per environment and existing ADRs. Authentication/session-bound CSRF and authoritative service integration must be reconciled with existing Phase 6 security references before enabling account access. Release flags remain default disabled until authorized capabilities and tests exist. No production data in development. No new paid services without approval.

Read-only inventory on December 1, 2026 verified existing development and production D1, KV, OTLP/DLQ and R2 media/state resources. No project Worker or Access application was identified, and the Cloudflare zone is moved. See the [resource inventory](../operations/phase-4-resource-inventory.md) for evidence and remaining gates. No live changes or Terraform imports were performed.

December 1 follow-up: registry delegation now points to the assigned Cloudflare nameservers, but zone activation remained unconfirmed. Terraform state credentials are still missing; the credential-creation attempt was blocked. The resource inventory runbook records the bucket-scoped credential setup and import gates. No imports or live changes are confirmed.

The two initial Cloudflare Terraform roots now declare all twelve existing resources with import blocks and destruction protection. Both passed offline backend-disabled provider initialization and configuration validation. Remote state authentication, locking, recovery, imports and live drift review remain pending. No new resource provisioning is authorized.

A disabled-by-default Terraform expansion now covers application queues/DLQs, backup storage and retention, development Access, AI Gateway, production-owned DNS/WAF, and separate Grafana dashboard/alert roots. Wrangler retains deployment and bindings. The [expansion runbook](../../infrastructure/phase4-expansion.md) documents remaining provider-specific setup, including Turnstile secret state restrictions, independent backup copies and CI. No provisioning or live activation is authorized.

### 4.2 latest recorded outcome (December 3)

The [resource inventory runbook](../operations/phase-4-resource-inventory.md#december-3-follow-up-clean-plans-and-state-output-apply) records cross-bucket access checks, disposable lock contention and recovery probes, and state-only adoption of six existing resources per environment. Matching live D1 replication settings resolved the computed-field update plan. Reviewed output-only applies recorded deployment contracts in state with zero resources added, changed or destroyed; subsequent plans reported no changes. Existing production Grafana dashboard and alert-group ownership was also adopted separately. Real independent state backups, ongoing restore drills, optional resource approval and deployment remain open. This supersedes the earlier pending-import and D1-update descriptions above.

## 4.3 discussion

The owner selected Auth.js on November 30, 2026. See [ADR-003](../decisions/ADR-003-authentication.md) for the library decision, compatibility investigation, provider and session constraints, release gates and cache policy. Preserve ADR-004 and ADR-023; reconcile the existing Phase 6 and Phase 8 implementation references before enabling authentication. No provider credentials, dependencies, migrations, live routes or production changes are introduced by this decision.

The owner subsequently approved account linking, MFA, passwordless sign-in, verification and recovery, Resend transactional email, session/device management, public registration and abuse controls, native system-browser sign-in, independent authentication release flags, security auditing and five-minute step-up authentication. The consolidated requirements are in ADR-003. Provider compatibility, exact credential/session schema, delivery and retention policies, native platform verification and authorization dependencies remain implementation/release gates.

### 4.3 implementation status

The [authentication foundation runbook](../operations/phase-4-auth-foundation.md) documents Auth.js preview integration, verified account linking, hashed browser sessions, password and action-token flows, TOTP, recovery codes, email code and passkey previews, session-bound CSRF, session/device revocation and native system-browser authorization. Local Chromium and isolated D1 checks cover supported flows. Native development pilots are described in 4.7. Do not treat these previews as public authentication activation; real provider callbacks, applicable MFA proof, secure storage, abuse protection and deployment release gates remain.

## 4.4 discussion

The owner approved seven global roles (Owner, Administrator, Developer, Finance, Moderator, Support and Player) and three standard campaign roles (Dungeon Master, Assistant Dungeon Master and Player), customizable assistant permissions and custom campaign roles. Also approved: one campaign owner, secure voluntary ownership transfer, delegated membership management, campaign dispute resolution, restricted role visibility and audit history. See [ADR-004](../decisions/ADR-004-authorization.md) for the consolidated requirements, discussed global privileges and implementation guardrails. The owner also approved the seven global role capability boundaries and universal rules: no self-promotion, mandatory staff MFA, privileged-action audit, server-side enforcement and immediate privilege revocation. Implementation-level permission identifiers, precise delegation and approval limits, role composition, retention and the Phase 6 enforcement references remain to be resolved. The local implementation now includes audited staff and campaign role changes, custom roles, invitations and removals, recipient notices, dispute resolution and voluntary ownership transfer. The gated application API and local screen enforce those rules, with character and inventory reads scoped on the server. See the [authorization runbook](../operations/phase-4-authorization-foundation.md) for verification and the remaining policy and release decisions. Nothing is publicly enabled.

## 4.5 discussion

The owner approved profile customization, free basic options and earned/purchased cosmetics, private-by-default profiles, per-field visibility and blocking, account-isolated cloud preference synchronization across web/desktop/mobile, safe native preference fallbacks, localization and accessibility settings, full personal data export and account deletion with clear warnings. The authoritative requirements are in [ADR-023](../decisions/ADR-023-identity-and-administration.md), with access boundaries in [ADR-004](../decisions/ADR-004-authorization.md), validated theme requirements in ADR-019 and cache policy in ADR-009. Offline fallback is limited to safe preferences, not gameplay. Confirmed December 4: merge different preference fields and use server acceptance order for conflicts on one field; start with built-in and unlocked profile art; use a 30-day deletion grace period subject to existing deadlines, transfer shared campaigns and anonymize retained contributions; require fresh authentication for exports and expire download access after 24 hours. Exact schemas, upload moderation, release switches, shared-campaign exceptions and category-specific retention remain implementation and release gates. No runtime, migration or production changes are authorized by this decision.

### 4.5 completion and handoff

The owner accepted 4.5 implementation as complete on December 4, 2026,
excluding remaining owner work and release gates. Local browser coverage
verified profile preferences, visibility and blocking, and export and
deletion screens. The development Worker and migrations are deployed.
Synthetic tests against development D1 and R2 passed for the six catalog
assets, uploads and replacement, two-way blocking, and a 1,200-row
background export. See the [profile preview runbook](../operations/phase-4-profile-preview.md).

- **Deferred by the owner:** broader internationalization and the authenticated
  website, Android and desktop sync test.
- **Release handoff:** the owner can use an authorized Cloudflare Access
  session when ready for the direct hosted browser check. Interactive hosted
  profile and export routes remain disabled until rollout is approved.
- **Permanent deletion stays disabled:** verify backup restoration cannot
  resurrect accounts, reconcile external copies, and approve exception handling
  before activation. Real cosmetic purchases remain in 4.8.

This closes implementation, not production rollout. No production changes
are authorized by this status.

## 4.6 discussion

The owner approved automatic server-authoritative saving after confirmed gameplay actions, manual and automatic campaign checkpoints, confirmed and audited reversible restores limited to a single campaign, and soft deletion of campaigns and characters with a grace period followed by permanent removal. Financial records, purchases and subscriptions are outside rollback and gameplay deletion. See [ADR-016](../decisions/ADR-016-d1-drizzle-domain-layer.md), [ADR-021](../decisions/ADR-021-online-gameplay-ui.md) and [ADR-004](../decisions/ADR-004-authorization.md) for persistence, online-only gameplay and authorization boundaries. Preserve feature flag and account/campaign cache policies. Checkpoint format and cadence, storage and capacity review, atomicity and concurrency verification, and recovery/purge authorization remain implementation gates. No migration, live data change or deployment is authorized by this decision.

### 4.6 owner decisions: shared persistence and restore boundaries

- Use a common persistence layer for campaigns, characters, autosaves and
  checkpoints. Separate ruleset-and-edition modules define character sheet
  layout, validation and rule-specific data. A dice family is not an edition.
- Launch with built-in sheets for D&D 3.5 and Pathfinder Second Edition
  Remaster, not pre-Remaster Pathfinder. Do not ship a custom sheet builder
  or custom sheet imports at launch.
- A campaign is permanently pinned to the ruleset and character-sheet version
  chosen at creation. There is no upgrade path for existing campaigns; new
  versions are available only to new campaigns. Old checkpoints remain usable
  with their original version. Do not copy or move characters between campaigns.
- Save confirmed gameplay actions on the server; retries must not apply an
  accepted action twice. A restore affects only that campaign's gameplay
  data, including character sheets, inventory, quests and encounters. It
  leaves chat, audit history, membership, permissions and financial data intact.
- In a shared campaign, the Dungeon Master requests a restore and the
  campaign owner approves it after reviewing a preview. Pause new gameplay
  actions while restoring. If gameplay changed after the preview, require
  a new preview and approval.
- Keep five checkpoints total per campaign, including pinned checkpoints.
  Reserve one of the five slots for the safety checkpoint taken immediately
  before a restore.
- Campaigns and characters can be recovered for 30 days after soft deletion.
  After permanent removal, old checkpoints must not resurrect them.

These decisions define the implementation scope; they do not authorize
starting implementation, provisioning resources or activating deletion.

### Campaign visibility and AI Dungeon Master memory

- Campaigns are private at launch. Only members and invited players can
  see shared campaigns. Public listings are deferred and, when implemented,
  should expose only explicitly selected listing fields.
- A campaign-scoped journal records accepted actions, rolls, outcomes,
  discoveries and changes to the game world. The AI Dungeon Master uses
  summaries and scoped retrieval to find relevant details, but the
  authoritative gameplay records and journal take precedence over summaries.
- After a restore, retain the historical record while separating undone
  events from current gameplay context. DM-only information never enters
  a player-facing recap or public campaign listing.

### AI Dungeon Master sheet updates

The AI Dungeon Master can apply ordinary gameplay rewards directly to the
recipient's sheet and linked inventory; players do not manually re-enter
granted items, currency or experience. Apply each grant as a validated
server-side gameplay action scoped to the current campaign and ruleset.
Persist the reward, resulting changes and journal event together so retries
cannot grant the same reward twice. Show what changed on the sheet; keep
actual player decisions, such as selecting a feat, distinct from bookkeeping.
Players may also manage their sheets manually within the campaign's
permissions and rules. Both paths use the same server-side validation.
Phase 4.6 supplies the persistence and validated action interfaces; it
does not implement the AI Dungeon Master itself.

### Player-created campaign worlds

A player can create a private world for a campaign they own or start a
campaign without one and add it later. The first version saves a name,
premise and starting location in a separate campaign-linked record.
Campaign members can read that overview; owners edit it at launch.
This overview is not a place for hidden DM notes.

Expand the world later so players and Dungeon Masters can contribute
more detail. Store future entries such as settlements, regions, factions
and setting history separately. Set contribution permissions and
player-visible versus DM-only access before enabling those capabilities.

### Implementation foundation

New campaigns select a closed system enum: D&D 3.5 or Pathfinder 2e
Remaster. Creation saves the campaign, its owner membership, and its
immutable ruleset/sheet version together. Existing campaigns keep their
current data and receive no inferred ruleset. Owning players can create,
read, and save their own edition-specific sheets through the local gated
API; a stale edit cannot overwrite a newer revision.

In the local campaign workspace, open an owned or joined campaign and
use the World or Characters section. The creation form saves the pinned
system and optional world. A player can make an owned character and edit
the starter sheet for that edition: scores and half skill ranks in
D&D 3.5, or modifiers, ancestry/heritage IDs and proficiencies in
Pathfinder 2e Remaster. Reopening a sheet loads the last saved revision.

The preview requires `AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED=true` in
addition to the local product route and appropriate database feature flags.
Experience, item and coin grants are now authorized server operations.
Each updates gameplay state and saves a private journal entry in one
transaction. A retry returns the original result; reusing the ID for a
different reward is rejected. Item grants require an item mapping in the
pinned system and version. The inventory displays granted items and a
coin purse; coin denominations are stored separately. Journal reads and
the account export reveal reward records only within their authorized
scope. The journal migration copies existing XP entries without
applying those rewards again.

The local owner checkpoint screen now saves a bounded snapshot of the
pinned ruleset, active sheets, inventories, coin balances and journal
position. It keeps four regular saves plus one reserved safety slot,
rotating the oldest unpinned ordinary save. Pinned saves and the safety
slot are protected. Snapshot payloads omit account identities, campaign
descriptions, chat, permissions, billing and display names; the UI sees
only checkpoint summaries. An owner-only saved tracker records quest status
and encounter status and round; it is separate from the combat rehearsal.

The owner can also preview a selected checkpoint without changing the
campaign. The comparison summarizes changed sheets, inventories, purses,
characters present on only one side, and later journal events. An
opaque fingerprint identifies the current gameplay state the owner
reviewed. The campaign creator starts as owner and can appoint one current
member to request restores. That appointment does not transfer ownership or
grant any other campaign powers. The owner reviews and approves each
request separately. The server records both actors and rejects stale
previews or approvals after revocation. Approval alone changes no gameplay. The owner can then apply a still-current
approval to restore sheets, inventory, and coins and replace the one safety
checkpoint in a single D1 transaction. Concurrent gameplay writes serialize
around it, and stale approvals or a changed active roster stop the restore.
Journal entries remain available as history, with current-timeline status
derived from the restore lineage. New checkpoints also rewind quest and
encounter progress in the same transaction, and the safety checkpoint can
restore those later changes. Older checkpoints leave the tracker unchanged.

The private recovery list hides deleted campaigns and characters from normal
play and permits their current owner to recover them before the 30-day cutoff.
A deleted campaign is unavailable to members until recovered. Deleting or
recovering either entity invalidates earlier restore previews and approvals.
Expiry closes recovery, but permanent pruning is not enabled: it still needs
dependent-record cleanup. Local deletion records refuse reuse and invalidate
old checkpoints. The offline backup check compares against an independent
current ledger head and refuses a copy with deleted rows still present.
The hosted independent ledger and promotion workflow are not wired.

The workspace now browses a local, provenance-tagged starter equipment
catalog using the campaign's pinned system and ruleset version. It ships
only project-authored generic labels: backpacks, bedrolls, chalk, and
rope. No publisher rules text, prices, or mechanics were imported.
Unreviewed conversions and pre-Remaster Pathfinder are excluded.

The local reward panel lets owners and members with explicitly delegated
rewards permission pick an eligible active character, then award XP,
edition-matched equipment, or coins. An uncertain response can be retried
with the same operation ID. The workspace journal shows only authorized
history, newest first, and labels rewards that no longer belong to the
current timeline.

Campaign owners can start and end a play session in the local workspace.
Ending atomically saves one automatic checkpoint. Retries return the
original receipt after rotation. If all four regular slots are pinned,
the session stays open until a slot is available.

Seed the approved item catalogs and complete catalog-backed sheets,
and support for restores across roster changes. The local guarded purge
requires a verified independent deletion receipt. Hosted cleanup remains
disabled until the independent writer and backup promotion drill are verified.
The development deployment and private D1 restore smoke test passed;
interactive campaign routes remain disabled on the hosted site.

## 4.7 discussion

The owner approved Hono, tRPC, Zod, TanStack Query, WebSockets for realtime updates and SSE for AI streaming; shared API contracts with authoritative authentication, authorization and release gates; environment/account/campaign/character cache isolation, differentiated freshness, targeted invalidation and sign-out cleanup; and server-authoritative conflict resolution with non-conflicting preference merges and no gameplay forks. See [ADR-011](../decisions/ADR-011-trpc-on-hono.md), [ADR-009](../decisions/ADR-009-caching.md) and [ADR-004](../decisions/ADR-004-authorization.md). Exact realtime infrastructure, transport security, cache TTLs, revision and conflict contracts, capacity/cost review and runtime verification remain implementation gates. No production activation or provisioning is authorized.

The local campaign sync query returns a versioned change marker rather than
gameplay data. The campaign marker covers shared metadata and the world
revision; a character marker covers that character's sheet revision and can
only be read by its owner with current campaign access. Cache keys isolate
the environment, API origin, account, campaign and character. The shared
cache cleanup helper is ready for sign-out integration. The local world
and sheet editors check while visible and when the browser reconnects.
Clean views refresh; edited forms keep their drafts and offer a reload
after confirmation. A local-only Durable Object room now sends read-only
WebSocket refresh hints after world saves, character sheet saves, XP rewards,
or an approved restore. The server checks authorization for each listener
before sending any hint. Polling remains the fallback. A read-only native
preview uses separate Android and desktop bearer sessions to list authorized
campaigns and owned characters, then checks the same change markers as web.
The native preview uses polling. Hosted dev uses a separate read-only
pilot restricted to staged campaigns owned by synthetic dev identities.
It reuses the existing authenticated native endpoint without changing
Cloudflare Access. Its live smoke test confirmed Android and desktop API
parity, denied invalid sessions and cleaned up the synthetic records.
Staff and MFA accounts cannot use this native path until the native
session can carry that proof. The installed Android emulator build and
the running Linux desktop debug app both signed in, listed an authorized
campaign and character, and detected a sheet change made through the web
API against an isolated fixture. Hosted room provisioning and AI streaming
remain pending.

## 4.8 discussion

The owner approved Stripe and Google Pay purchases across web, desktop and mobile (updated December 4, 2026), with unsupported or prohibited checkout paths gated pending an owner-approved compliant solution, and unified server-authoritative entitlements; free, USD 9.99 monthly and USD 99.99 annual options; free daily AI allowance refresh without rollover; accumulating non-expiring premium daily grants; separate non-expiring purchased AI credits excluded from daily allowances; spending priority of free daily, premium accumulated and purchased credits; separate non-gameplay cosmetic currency; and refunds subject to mandatory law and platform rules. See [ADR-024](../decisions/ADR-024-entitlements-and-cosmetics.md) and [ADR-004](../decisions/ADR-004-authorization.md). Exact Premium model/context/queue limits, ledger schema, reconciliation edge cases, provider/store compliance and integration testing remain implementation gates. The approved credit and lifecycle defaults are recorded below. Preserve independent feature flags and authoritative balance checks with targeted cache invalidation. No live payment provider setup, migration or deployment is authorized by this decision.

Lifetime Premium is also approved at USD 399.99 once, with no renewal: Premium feature access, a one-time grant of 100,000 non-expiring AI credits plus the standard 200 daily credits, and no daily Premium subscription credit accrual. Optional purchased credits remain separate. Model it as a non-renewing account entitlement, not a role; verify store availability and idempotent grant/restore/revocation behavior before enabling any purchases.

### AI credit economy and subscription lifecycle (approved December 4, 2026)

See [ADR-024](../decisions/ADR-024-entitlements-and-cosmetics.md#ai-credit-pricing-and-subscription-lifecycle-approved-december-4-2026) for the authoritative requirements. Retail value is 1,000 credits per USD 1; actual AI usage is metered at an initial configurable 2x direct provider cost. Free and Lifetime accounts receive 200 non-rollover credits daily; monthly and annual Premium receive another 300 accumulating credits daily. Reset/grant at midnight UTC with a visible countdown. Initial non-expiring packs are USD 5, 10, 25, 50 and 100 at the base rate, without bonuses. Monitor real usage and costs during beta.

Ordinary subscription lapse preserves acquired balances and cosmetics. Failed recurring payments have a seven-day grace period with extra grants paused and restored once payment succeeds during grace. Monthly-to-annual or Lifetime upgrades are immediate with unused paid value credited; downgrades and cancellations occur at paid-period end. Refunds/chargebacks reverse affected purchases, allow a deficit in the affected balance and block spending from it until recovered; suspicious disputes receive review, not automatic permanent bans. Defer promos and gifting until after beta, behind release gates. Monthly financial reporting and per-adjustment single-admin limits of 5,000 AI credits or 500 Astral Shards are approved; larger adjustments require a second distinct authorized administrator and every adjustment requires a recorded reason and audit. Single-administrator cumulative limits are 10,000 AI credits or 1,000 shards daily and 25,000 AI credits or 2,500 shards monthly; exceeding any applicable limit requires dual approval. Refund authority limits and enforcement details remain open.

### Premium benefits, purchase security and financial reporting (approved December 4, 2026)

Free includes full core campaigns, characters and basic AI Dungeon Master interactions within available credits. Premium adds higher-quality AI models, longer context, faster queues and cosmetic perks, not gameplay power. See ADR-024 for the authoritative feature and purchase-security requirements. Fulfill only after verified server-side Stripe confirmation, prevent duplicate fulfillment and concurrent double spending, maintain append-only financial audit records, require administrative step-up, monitor fraud and temporarily restrict suspicious financial activity pending review without automatically banning or blocking ordinary gameplay. Reconcile against Stripe daily and alert authorized staff to discrepancies.

Monthly reports include revenue, direct AI costs, credits and shards granted and spent, outstanding balances, refunds and administrative adjustments. Access is limited to Owner and CFO; automatically alert them when costs exceed a configured percentage of revenue. Direct AI cost versus total net revenue alerts: early warning at 40%, elevated at 50%, critical at 70%; notify Owner/CFO without automatic shutdown. Monitor during beta. Estimate large AI requests, reserve credits upfront, settle actual usage and release unused reservations including on failure; cap each request at 20% of current spendable AI-credit balance. Block duplicate Lifetime purchases and stop recurring renewals on verified Lifetime upgrade, with proration where allowed. Only Owner or CFO may lift financial restrictions; recover deficits through future purchases or grants in the affected currency, never by removing unrelated cosmetics. Exact model/context/queue limits, alert calculation details, cumulative limit enforcement, settlement and provider reconciliation remain implementation gates.

### Astral Shards and cosmetic economy (approved December 4, 2026)

The owner approved the detailed [Astral Shards and cosmetic marketplace requirements in ADR-024](../decisions/ADR-024-entitlements-and-cosmetics.md#astral-shards-and-cosmetic-marketplace-approved-december-4-2026). Free users earn or buy shards; monthly, annual and Lifetime Premium also receive 100 non-expiring shards monthly at midnight UTC on the first day of the month, with an immediate first grant on verified purchase if not already granted that month. Shards are account-bound and non-redeemable. Initial USD packs and six rarity price defaults are defined in ADR-024. Direct purchases, ownership-aware bundles, permanent unlocks, Premium-exclusive acquisition, previews and saved presets are approved. Personal and campaign ownership remain distinct; Dungeon Masters and Assistant Dungeon Masters manage shared appearance within campaign permissions, and ownership and balances synchronize across clients. Earn-only seasonal exclusives never return; founders registering in the first 30 days receive exclusive cosmetics and 500 shards once per verified account; Lifetime Premium receives the Eternal Collection. Authorized configuration and append-only audited accounting are required.

Implementation remains pending. Preserve existing AI-credit rules, independent release gates and legal/store review. Verify idempotent grants, atomic debits, bundle pricing, campaign ownership transfers, subscription lapse, cross-platform restoration, refunds, fraud controls and privacy boundaries before activation.

### 4.8 implementation and verification

The local billing implementation includes authoritative wallet and ledger primitives, daily and monthly grants, AI credit reservation and settlement, financial restrictions, adjustment approvals and compensating reversals. Stripe sandbox Checkout and webhook processing cover verified one-time credit purchases, recurring monthly and annual subscription payments, renewal failure and grace recovery, post-grace reactivation for unexpired paid periods, and durable review of fully expired paid invoices. Actual sandbox evidence and limitations are recorded in the [Stripe sandbox runbook](../releases/phase-4.8-stripe-sandbox-local.md). The review warning is redacted and the Loki alert remains a candidate configuration.

On December 4, the migration journal and Drizzle schema were reconciled through migration 0052, with snapshots generated for the six sandbox migrations. The generated table shapes matched the original SQLite migration tables (columns, foreign keys and index structure), existing SQL bytes were retained, and Drizzle reports no pending schema changes. The migration history guard is now part of the database check. The first full foundation run passed 531 of 532 tests; an unrelated privacy-page test timed out under heavy disk load. The rerun passed all 532 tests in 79 files, including the previously timed-out privacy test. TypeScript, lint, formatting, database checks, production build and Wrangler dry run passed. Nine additional isolated D1/R2 account-security and campaign authorization integration tests restored all four coverage gates without changing the existing thresholds or production code. The final rerun passed 541/541 tests across 80 files, with 82.50% statements, 77.59% branches, 80.73% functions and 86.87% lines. TypeScript, ESLint and formatting passed again. This does not establish release readiness.

December 5 follow-up: the internal paginated expired-invoice review inbox is implemented and tested. It requires currently assigned Owner/Finance authority, a fresh post-assignment MFA session, enabled admin billing flags and exclusion of the operator's own invoice. It is read-only and has no HTTP endpoint. All 18 billing integration tests and the full 542-test foundation suite passed; the latest coverage and CI status are recorded at the top of this roadmap. The remaining resolution workflow must preserve immutable evidence and must not grant access, alter balances or issue refunds without verified authority and provider evidence.

December 5 subsequent implementation: migration 0053 adds evidence-only closure after a verified completed full sandbox refund; migration 0054 adds immutable full-pack dispute observations, atomic lost-dispute compensation and a narrowly scoped fraudulent-dispute restriction. Signed sandbox full-pack refund events also use the existing reversal ledger. Synthetic-response integration tests verify replay, concurrency, evidence and balance isolation. Actual Stripe refund and dispute delivery remains unverified.

Next: maintain the passing 85% foundation coverage gate and finish browser/native/Worker verification; verify real sandbox refunds/disputes, implement remaining review and reconciliation cases, subscription upgrades/proration, connect AI accounting to execution, implement the marketplace and scheduled reconciliation, and complete UI, compliance and release gates. See the [4.8 readiness checklist](../releases/phase-4.8-readiness-checklist.md). No shared development or production billing migration, live checkout activation or financial mutation is authorized by this record.

## 4.9 discussion

The owner approved Cloudflare Queues for background jobs, Workers Cron Triggers for scheduled daily credit grants, cleanup and payment reconciliation, and exponential retry backoff with dead-letter handling and alerting. Retain the existing single Worker architecture per environment and separate the existing telemetry queue from new application job workloads. Email delivery and other asynchronous operations are candidate workloads subject to their respective service requirements.

### Delivery and operational requirements

- Queue delivery can repeat. Use durable idempotency keys and authoritative job/ledger records, especially for daily grants, payment reconciliation and outbound email. Acknowledge only after durable success; retry transient failures without duplicating effects, and handle permanent failures explicitly. Preserve original operation identity during replay. Use bounded batches and checkpointed progress for large scheduled jobs.
- Apply bounded exponential backoff with jitter, configured retry budgets, dead-letter queues and actionable alerts. Provide authorized, audited inspection and replay; do not automatically replay poison messages indefinitely. Record sufficient durable failure state for recovery beyond queue retention without retaining unnecessary sensitive payloads. Monitor backlog, age, failures, retry rate and dead-letter arrivals through the existing observability policy.
- Cron Triggers run in UTC. The actual credit-day boundary and scheduling cadence remain to be finalized under ADR-024; ensure missed runs can be reconciled and overlapping runs cannot grant duplicate credits. Cleanup must respect deletion grace periods, retention and financial/legal boundaries.
- Apply the service-identity, permission, environment and feature-gate rules in [ADR-004](../decisions/ADR-004-authorization.md). Validate versioned job payloads, avoid secrets and unnecessary private content, and invalidate affected private queries only after committed changes. Preserve account/campaign isolation and no-store security decisions under ADR-009.

### Platform review and release gates

Official Cloudflare documentation reviewed November 30, 2026: [Queue limits](https://developers.cloudflare.com/queues/platform/limits/), [delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/), [batching and retries](https://developers.cloudflare.com/queues/configuration/batching-retries/), [dead-letter queues](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/), [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) and [Workers limits](https://developers.cloudflare.com/workers/platform/limits/). Queue messages are limited to 128 KB, batches to 100 messages and retry delays to 24 hours. Queue retention is plan-dependent; do not use the queue as the only durable accounting or audit record. Confirm actual account plan, capacity, pricing and workload-specific budgets before provisioning.

Exact queue topology, schedules, job schema, retry intervals, alert destinations, cleanup retention and implementation tests remain open. Verify duplicate delivery, interruption, backoff, dead-letter handling, missed/overlapping schedules, replay, authorization and environment isolation. No new queues, Cron Triggers, bindings, migrations or production changes are authorized by this documentation decision.

## 4.10 discussion

The owner approved extending Grafana Cloud monitoring to authentication, billing, AI usage, database performance, background jobs and application health; maintaining privacy guardrails with redacted, structured fields and opaque correlation identifiers; and alerting on failed payments, job backlogs, credit anomalies and authentication spikes with conservative thresholds. See [ADR-006](../decisions/ADR-006-observability.md), [ADR-004](../decisions/ADR-004-authorization.md) and the [observability architecture](../architecture/observability.md). Preserve consent, environment isolation, bounded dimensions, independent feature gates and authoritative security/financial audit records. Exact thresholds, dashboards, routing, retention, sampling, cost and hosted integration tests remain implementation gates. No production monitoring or exporter changes are authorized by this decision.

## 4.11 discussion

The owner approved edge rate limiting and bot protection, API abuse monitoring, vulnerability management with regular dependency updates, and incident response runbooks. See [ADR-002](../decisions/ADR-002-rate-limiting.md), [ADR-004](../decisions/ADR-004-authorization.md), [ADR-010](../decisions/ADR-010-testing.md) and the [API security runbook](../operations/api-security.md). Preserve mandatory security controls outside optional release flags, privacy-safe monitoring, environment isolation and private vulnerability reporting. Exact edge rules, bot mechanism, thresholds, dependency review cadence, emergency permissions, incident contacts, response procedures and hosted verification remain implementation gates. No live configuration, provisioning, deployment or new dependency update is authorized by this documentation decision.

## Expanded milestone scope (4.12–4.20)

The owner approved adding eight dedicated milestones and moving final infrastructure and integration verification from 4.12 to 4.20. The following scopes are approved for planning; detailed policies, service selections, budgets and acceptance criteria remain to be discussed. Earlier approved requirements remain in force.

- **4.12 — Backup and disaster recovery:** Automated backups, restoration testing, recovery procedures and data-loss prevention. Define recovery objectives, backup scope, retention and secure restoration boundaries, including financial and deletion safeguards.
- **4.13 — Secrets and configuration management:** Credential rotation, environment isolation, least-privilege secret access and configuration validation. No secrets in public builds, source control or logs.
- **4.14 — AI service infrastructure:** Model routing, provider failover, token accounting, streaming and AI spending limits. Preserve approved credit accounting, data privacy and the online-only gameplay direction. Provider selection and commercial terms remain open.
- **4.15 — Media and object storage:** Storage for avatars, maps, generated artwork, audio and other campaign assets. Define access control, upload validation, capacity, retention and lifecycle policies before provisioning.
- **4.16 — Support and external integrations:** Server-side GitHub issue creation for ordinary bug reports and feature requests, Resend delivery and support workflows. Preserve private security reporting, redaction and independent feature gates.
- **4.17 — Data lifecycle and privacy compliance:** Automated retention, personal data export, account deletion and secure purging. Reconcile grace periods, backup recovery, shared campaign data and mandatory financial/legal retention.
- **4.18 — Infrastructure cost management:** Service budgets, usage limits, cost dashboards and spending alerts. Define cost attribution, review actual account plans and prevent uncontrolled usage without compromising essential safeguards.
- **4.19 — Authoritative feature flag management:** Server-side evaluation, authorized administrative changes, durable audit history and safe rollback. Preserve independent feature gates, environment isolation and default-disabled release behavior; flags are not authorization.
- **4.20 — Infrastructure and integration verification:** Final security, performance, reliability and production-readiness verification across all preceding milestones. Exercise actual development integrations, recovery and rollback, supported clients and existing release gates before requesting separate production approval.

No implementation, resource provisioning, new paid service, production configuration change or deployment is authorized by approving this expanded roadmap. Phase 4.2 resource inventory and detailed decisions remain outstanding alongside the newly added milestones.

## 4.12 discussion

The owner approved point-in-time recovery where supported, automated daily critical-data backups with 30-day retention, higher-frequency snapshots with seven-day retention, independent backup storage, regular automated restore tests, safeguards against restoring deleted accounts or duplicating financial effects, and Grafana backup failure alerts. The approved recovery objectives are a 24-hour RPO and four-hour RTO. See [ADR-016](../decisions/ADR-016-d1-drizzle-domain-layer.md), [ADR-004](../decisions/ADR-004-authorization.md) and the [D1 operations runbook](../operations/d1-migrations.md). D1 Time Travel is plan-dependent (seven days Free, 30 days Paid) and not a separate backup copy; confirm eligibility and actual plan. Exact backup destinations, snapshot/drill cadence, failure domains, retention enforcement, reconciliation controls, capacity/cost and measured recovery performance remain implementation gates. No production exports, restores, resource changes or deployment are authorized.

## 4.13 discussion

The owner approved centralized secrets management, strict environment isolation, configuration validation before deployment, and a 90-day rotation interval for long-lived secrets (shorter where required by providers). See [ADR-025](../decisions/ADR-025-environment-and-release-management.md) and [ADR-004](../decisions/ADR-004-authorization.md). Preserve the previously approved Cloudflare-managed runtime secrets direction, separate bootstrap/runtime credentials, least privilege, audit metadata without values and no public/client/state exposure. Provider-specific rotation mechanisms, signing/encryption key compatibility, credential inventory, alerting, validation and rollback tests remain implementation gates. No actual credentials, provider configuration, infrastructure or deployments were changed.

## 4.14 discussion

The owner approved managed model routing, fallback providers, token accounting and spending monitoring. Monthly per-account monetary spending uses alerts only, not a hard cap. Preserve existing credit balances, entitlements, per-request cost authorization, abuse controls, streaming and privacy requirements. See [ADR-022](../decisions/ADR-022-ai-experience.md), [ADR-004](../decisions/ADR-004-authorization.md) and [ADR-024](../decisions/ADR-024-entitlements-and-cosmetics.md). Provider selection, model registry, context management, metering and reconciliation contracts, fallback behavior, alert thresholds and integration tests remain implementation gates. Platform-wide cost management is a separate Phase 4.18 decision. No live provider setup, AI charges or deployment are authorized.

## 4.15 discussion

The owner approved Cloudflare R2 for character portraits, profile media, campaign maps, generated artwork, audio and other campaign assets, with strict access controls, upload size limits and retention until authorized deletion. Completed user media must not have automatic age-based expiration. These requirements extend ADR-004 and ADR-023 without changing profile visibility, campaign permissions, AI content safeguards or account data rights.

Implementation guardrails and release gates:

- Keep application media buckets private and isolated by environment, separate from Terraform state and backup storage. Authorize object operations on the server and preserve profile visibility and campaign boundaries. Explicitly public assets must not expose private objects. Select delivery and sharing mechanisms during implementation; temporary access must have bounded scope and lifetime and a defined revocation strategy.
- Validate permitted file types, actual content and byte size; prevent unsafe or unapproved content from becoming accessible. Preserve the existing 1 MiB ordinary API body limit; design a separately reviewed upload flow for larger media, with explicit limits, authorization and abuse controls rather than relaxing the general API policy. Exact per-type limits, quotas, scanning and transport are open.
- Keep authorization and ownership metadata in trusted application state; store binary media in R2, not D1 relational rows. Design idempotent publication, replacement and deletion, failed-upload cleanup and reconciliation across the two stores. Distinguish incomplete uploads and temporary objects from retained user media. Reconcile shared references, deletion and backups under Phase 4.17 and the approved recovery policy; do not restore deleted assets to ordinary access.
- Preserve independent release gates, least-privilege service permissions and redacted observability. Verify cross-account/campaign access, revoked permissions, oversized and invalid uploads, deletion and cache behavior, environment isolation, failure recovery and storage costs before release.

Official Cloudflare references reviewed December 1, 2026: [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/), [R2 limits](https://developers.cloudflare.com/r2/platform/limits/), [public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/), [object lifecycles](https://developers.cloudflare.com/r2/buckets/object-lifecycles/) and [Workers limits](https://developers.cloudflare.com/workers/platform/limits/). R2 permits up to 5 TiB per object and 5 GiB for a single-part upload, but Worker ingress and application limits are separate. R2's default seven-day incomplete multipart cleanup is not expiration of completed media. Verify actual account eligibility, costs and configuration before provisioning. No buckets, bindings, credentials, migrations or live media operations are authorized by this documentation decision.

## 4.16 discussion

The owner approved automatic GitHub issue creation from in-app bug reports and feature requests in the public [SinLess-Games/endless-codex repository](https://github.com/SinLess-Games/endless-codex), provided reports are scrubbed of sensitive and personal data. Resend is approved for support replies, account notifications and billing notifications. Clear error handling is required. See ADR-004, ADR-003 and ADR-024 for authorization, email and financial boundaries.

Implementation guardrails and release gates:

- Use a fixed server-side issue destination, structured validation, public-disclosure notice and privacy screening before publishing. Do not automatically forward raw logs, attachments, credentials, identifying information, private campaign content or financial details. Withhold unsafe or ambiguous submissions for private handling; direct vulnerabilities to the [private security advisory form](https://github.com/SinLess-Games/endless-codex/security/advisories/new) in accordance with the existing security policy.
- Prefer a narrowly scoped GitHub App installation with Issues write access to the approved repository as an implementation candidate, not a selected or provisioned credential. Do not reuse player OAuth tokens or grant repository administration or code-write privileges for report submission. Preserve ADR-025 secret rotation and environment isolation; development tests must not publish to the production issue destination.
- Use Resend for branded, accessible transactional mail and private support replies. Resolve recipients from authoritative records and billing events; minimize personal and financial content. Track delivery outcomes, handle bounces and complaints, and verify signatures and deduplicate events if provider webhooks are introduced. Inbound support email processing, if selected, requires a separate trust-boundary design; untrusted email must not directly trigger privileged actions.
- Apply existing background job retry, deduplication, dead-letter and alert requirements. Distinguish accepted submissions from confirmed external creation or delivery, and reconcile ambiguous failures before retrying to avoid duplicate public issues or email. Use provider idempotency where supported within its documented limits and durable application-level tracking. Limit abuse, expose clear failure states and use privacy-safe operational telemetry.
- Verify redaction, authorization, cross-account isolation, provider failures, duplicate handling, environment isolation and notification correctness before activation. Preserve independent release flags without making essential security or legally required notifications optional.

Official provider references reviewed December 1, 2026: [GitHub issue creation API](https://docs.github.com/en/rest/issues/issues#create-an-issue), [GitHub App permissions](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app), [Resend idempotency keys](https://resend.com/docs/dashboard/emails/idempotency-keys) and [Resend webhooks](https://resend.com/features/webhooks). Exact support workflow, redaction rules, templates, provider credentials, quotas, retry and reconciliation behavior, and integration verification remain open. No GitHub issues, emails, provider configurations, resources or deployments are authorized by this documentation decision.

## 4.17 discussion

The owner approved automated retention enforcement, secure personal data exports and account deletion, with a 30-day deletion grace period followed by permanent purge of eligible data. See ADR-004, ADR-023, ADR-016 and the D1 operations runbook. Preserve the existing privacy draft's commitment to delete eligible account data within 30 days of an eligible request, subject to legal retention requirements and earlier applicable deadlines. The grace period must not add another 30 days to that commitment. Reconcile exact timing and recovery semantics with the internal legal register before release.

Implementation guardrails and release gates:

- Verify identity and resource authorization, require step-up and explicit confirmation for account deletion, restrict pending-deletion data from ordinary access and provide an authorized cancellation/recovery path before purge eligibility. Preserve the in-app and web request paths and explain separate subscription cancellation.
- Provide authorized portable personal data exports using minimized, time-limited private delivery. Exclude secrets and other users' private information; verify delivery, expiry and request status. Keep a category-level retention inventory for account, gameplay, AI, media, logs, support, audit, billing, backup and provider data; do not impose a blanket 30-day retention period.
- Use automated idempotent cleanup with current eligibility checks, concurrency protection, retries, failure alerts and audited completion. Reconcile shared campaigns, ownership and media references without deleting unrelated users' content. Preserve legally required financial or other records only within documented, restricted exceptions; verify deletion with processors and prevent restoration from making deleted records accessible.
- Preserve Phase 4.12 daily backup retention of 30 days and seven-day higher-frequency snapshots, and Phase 4.15 media retention until authorized deletion. The older legal draft's 90-day backup expiry is an outer policy bound, not the operational target for these backup classes; reconcile other backup classes and provider retention during legal review.
- Verify cross-account isolation, unauthorized requests, grace-period boundaries, cancellation/purge races, partial failures, backup restores, exports and legal retention exceptions before activation. Mandatory privacy rights and cleanup cannot be silently disabled by release flags.

Exact category retention periods, purge cadence and deadline enforcement, export format, recovery and shared-campaign procedures, processor handling and jurisdiction-specific legal review remain open. This is a requirements decision, not certification of compliance. No published policy, migration, data export, deletion, resource configuration or deployment is authorized.

## 4.18 discussion

The owner approved per-service infrastructure budgets, spending alerts, Grafana cost dashboards and an alerts-only monetary budget policy with no hard caps unless legally required. Infrastructure spending alerts are routed to Discord only, not email. See ADR-004, ADR-006 and ADR-025. This does not remove the separate Phase 4.14 AI credit and per-request authorization controls, provider quotas, abuse protections, essential security or mandatory legal obligations. Other account, billing and operational notifications retain their existing policies.

Implementation guardrails and release gates:

- Inventory costs for Cloudflare infrastructure, Grafana Cloud, AI providers, Resend, GitHub and other approved services as applicable. Allocate costs by service and environment where reliable, identify shared/unallocated charges, and reconcile estimates and forecasts with provider-reported usage and invoices. No new paid service is selected or authorized.
- Define owner-approved budget amounts, reporting periods and thresholds after reviewing actual account plans, free allowances, pricing, usage and projected workload. Track actual and estimated expenditure, budget utilization, anomalous growth and data freshness in Grafana; distinguish unavailable billing data from zero cost and avoid double counting.
- Route redacted cost alerts exclusively to the restricted Discord operations destination. Verify scoped credentials, delivery, grouping, deduplication, recovery and failure handling with synthetic data. No personal data, credentials or raw financial records in alert payloads or metric labels.
- Require authorized, audited budget changes and manual review of overruns. Do not automatically shut down infrastructure or change paid capacity on threshold breach. Preserve mandatory security, privacy, financial integrity and recovery operations; legally required caps must be reviewed separately.
- Verify cost reconciliation, missing/stale inputs, environment attribution, threshold boundaries, notification delivery and authorization before release.

Exact budgets, thresholds, billing periods, provider data sources, account plans, dashboard design, Discord channel and cost-review cadence remain open. No live cost collection, resource provisioning, Grafana changes, spending, notifications or deployment are authorized by this documentation decision.

## 4.19 discussion

The owner approved centralized server-side feature flags, administrative controls, environment-specific values, role-based access, audit history and emergency disable controls. Rollout is Boolean on/off only, without percentage rollouts or per-user targeting. See ADR-004, ADR-025 and the [feature flag architecture](../architecture/feature-flags.md). Reuse the existing code-defined registry and D1 revision ledger; the current isolated administrative preview is not a live management interface.

Implementation guardrails and release gates:

- Keep separate authoritative environment state and default unreleased flags to off. Enforce flags server-side independently of authorization and entitlements. Do not trust client-supplied flags, stale caches or unconstrained replica reads.
- Require authorized administrative reads and changes, trusted actor identity, mandatory staff MFA, applicable step-up, confirmation, reason, expected revision and durable audit. Restrict production changes to explicitly authorized staff. Rollback and emergency disable append revisions rather than erasing history.
- Validate feature dependencies and safe disable behavior; preserve recovery access, at least one usable sign-in method and mandatory security, privacy, financial reconciliation and accessibility controls. Prevent deployments and restores from silently re-enabling disabled features.
- Verify direct API enforcement, concurrent/stale updates, missing state and dependency failures, environment isolation, restricted audit access, safe in-flight behavior, emergency propagation and recovery before activation.

Exact permission keys, approval workflow, propagation objectives, safe shutdown behavior, audit retention and client availability contract remain implementation gates. No live flag changes, migrations, new infrastructure or deployments are authorized.

## 4.20 verification and release acceptance (proposed checklist)

The detailed 4.20 requirements have not yet been approved. This checklist is a proposed consolidation of existing milestone gates, not a new acceptance decision.

- [ ] Verify each issue's acceptance criteria against code, tests and recorded decisions.
- [ ] Complete foundation, actual local Worker, browser, native and target-platform packaging gates.
- [ ] Verify isolated development and production configuration, scoped credentials, state recovery, safe migration, deployment provenance and rollback.
- [ ] Verify authoritative authorization, billing idempotency, reconciliation, privacy/retention, security controls and observability failure handling.
- [ ] Confirm legal and content licensing approval, provider/store compliance and owner-authorized release readiness.
- [ ] Record outstanding risks and limitations; obtain owner approval before merging or deploying.

The [quality gates](../operations/quality-gates.md), [release preflight](../operations/phase-4-release-preflight.md) and [billing readiness checklist](../releases/phase-4.8-readiness-checklist.md) remain the operational evidence sources. No live activation follows from this checklist alone.
