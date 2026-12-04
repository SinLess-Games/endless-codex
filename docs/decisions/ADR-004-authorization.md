# ADR-004: Hybrid authorization

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Combine global and resource-scoped roles, granular permissions and resource relationships. Administrative roles are predefined, with centrally maintained granular permissions and no custom admin role creator or permission editor (owner decision in Phase 3.1; see ADR-023). Custom campaign roles are permitted within campaign scope as specified below; enforce least privilege and deny by default. Audit privileged actions. Global and campaign roles are independent; client role claims are never authoritative.

### Phase 4.4 global roles (approved November 30, 2026)

The owner approved the seven predefined global roles and the following permission boundaries on November 30, 2026. Player is the baseline non-staff role; the other six are privileged roles.

| Role          | Approved capabilities                                                                                                                                                 | Restrictions                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Owner         | Platform administration, staff assignment and revocation, release flags, infrastructure approvals, financial oversight, security policy and ownership transfer        | Mandatory security controls still apply; no raw credential access or security bypass                            |
| Administrator | User management, account restrictions, announcements, operational settings, authorized flags and assignment of approved lower-privilege roles within delegated limits | No ownership transfer, owner-only overrides or self-escalation                                                  |
| Developer     | AI routing, technical settings, diagnostics, game-system configuration, development flags and operational monitoring                                                  | Production changes require authorization; no unrestricted private player or financial data                      |
| Finance       | Subscriptions, billing disputes, authorized refunds, AI credits, cosmetic currency, transaction histories and financial reporting                                     | No gameplay or security policy modification                                                                     |
| Moderator     | Report investigation, public content moderation, warnings, suspensions, bans and moderation appeals                                                                   | Private information only when necessary and authorized for an investigation; no billing or system configuration |
| Support       | Tickets, bug reports, feature requests and routine account assistance                                                                                                 | No MFA bypass, player impersonation, refunds or permanent bans                                                  |
| Player        | Own characters, gameplay, campaign-scoped capabilities, profile customization, subscriptions, purchases and support requests                                          | Ownership, entitlements and campaign permissions apply; no global staff privileges                              |

Retain fixed, centrally maintained global role definitions; no custom staff roles or permission editor. The owner approved five universal rules: no self-promotion, mandatory staff MFA, audit all privileged actions, enforce permissions server-side and immediately revoke removed privileges. Multiple compatible staff roles remain a proposed composition model; exact grantable role sets, refund and other sensitive-action limits, conflict rules and permission identifiers must be resolved before implementation enables those actions. Mandatory step-up authentication applies under ADR-003. Deny by default where an action is not explicitly authorized. No role bypasses security or grants access to raw credentials.

### Phase 4.4 campaign authorization (approved November 30, 2026)

- Provide three predefined campaign roles: Dungeon Master (campaign management, rules, membership, NPCs, encounters, story, rewards and assistant appointments), Assistant Dungeon Master (delegated capabilities), and Player (own characters, gameplay and permitted campaign information).
- Dungeon Masters can assign, modify and revoke individual assistant permissions for combat, story, NPCs, world-building, inventory, rewards and quests. Support custom named campaign roles with granular permissions bounded by the granting Dungeon Master's authority. Assistants cannot transfer ownership or remove the primary Dungeon Master.
- Each campaign has one owner at a time and may have multiple assistants. Support voluntary ownership transfer with secure confirmation. Preserve ownership and membership invariants; recovery or succession for unavailable owners remains unspecified.
- Dungeon Masters have final authority over membership. Assistants can invite or remove members only if delegated; audit membership changes and notify affected members. Dungeon Masters resolve ordinary campaign disputes with a simple dispute record; platform staff handle misconduct or safety issues within their own authorized remit.
- Restrict campaign membership and role details to authorized members of that campaign; do not expose staff role assignments to ordinary players. Public profiles do not bypass these boundaries.
- Audit role changes, ownership transfers, removals and major gameplay overrides. Players can access their own authorized history; exact retention and disclosure policies remain to be finalized.

### Implementation guardrails

Enforce authorization server-side, deny by default and validate authenticated identity, resource membership, ownership, permissions and applicable release flags independently. Feature flags are release gates, not grants; authorization, audit and privacy checks are not optional. Do not trust cached permission decisions or client role claims. Isolate private client queries by account and campaign and invalidate affected data on confirmed permission changes; prevent stale privileged results after revocation. Require step-up authentication for sensitive actions as defined in ADR-003. Verify cross-campaign isolation, no self-escalation, bounded delegation, concurrent ownership transfer, revocation and audit visibility before release. These are requirements, not implemented services.

### Phase 4.5 profile visibility

Enforce private-by-default profiles, per-field visibility, blocking, resource-scoped permissions and owner-authorized data export and deletion as specified in ADR-023. Staff roles and private campaign membership must not leak through public profiles. Profile visibility settings cannot grant access to data the viewer is otherwise unauthorized to see.

### Phase 4.6 persistence authorization

Apply the campaign-scoped Dungeon Master and delegation model to checkpoint creation, restoration and recovery as specified in ADR-016. Restore requires explicit confirmation and a durable audit record; ordinary players cannot restore without an explicit applicable grant. Restores cannot alter another campaign or account-level financial or entitlement state, and cannot undo permission changes or security/audit records. Deletion and recovery require server-side resource authorization; permanent purge and recovery limits remain to be finalized.

### Phase 4.7 API and realtime authorization

Apply the same authoritative identity, resource membership, permission and feature-gate checks to HTTP/tRPC operations, WebSocket subscriptions and SSE streams. Prevent cross-environment, cross-account and cross-campaign disclosure; revalidate access on reconnect and enforce revocation for active connections. Cached data, events and client claims never confer permission. See ADR-009 and ADR-011 for approved synchronization boundaries; exact transport enforcement is an implementation gate.

### Phase 4.8 billing and entitlement authorization

Apply the approved Finance, Owner and Player capability boundaries to the unified entitlement service and separate AI-credit/cosmetic ledgers in ADR-024. Players access only their own permitted balances and transactions. Staff actions require appropriate permission, audit and step-up for sensitive changes; single-administrator adjustments are limited to 5,000 AI credits or 500 Astral Shards per adjustment; larger adjustments require a second distinct authorized administrator. Require a reason, step-up and durable audit for every adjustment; prohibit splitting adjustments to avoid approval. Single-administrator cumulative limits are 10,000 AI credits or 1,000 Astral Shards daily and 25,000 AI credits or 2,500 Astral Shards monthly; exceeding any applicable limit requires a second distinct authorized administrator. Refund authority and aggregate enforcement details remain to be defined. Validate provider events independently of player sessions and never accept client-supplied entitlements or cached balances as authority. Feature flags do not bypass financial integrity or statutory obligations. Monthly financial summaries cover total revenue, direct AI costs, AI credits and shards granted and spent, outstanding balances, refunds and administrative adjustments; restrict financial reports and cost-to-revenue threshold alerts to the Owner and CFO (authorized Finance capability). Reconcile verified Stripe transactions daily and alert authorized staff to discrepancies. Temporarily restrict suspicious financial activity pending review without automatically banning players or blocking ordinary gameplay. Only Owner or CFO may lift financial restrictions, with audit and applicable step-up. Enforce server-side AI request reservation and the 20% balance cap, and prevent duplicate Lifetime purchases and overlapping recurring renewals as specified in ADR-024. Apply the approved purchase-specific reversal and negative-balance policy in ADR-024.

For Astral Shards and cosmetic ownership, enforce account-bound balances and personal/campaign ownership scopes as defined in ADR-024. Dungeon Masters and Assistant Dungeon Masters may manage shared campaign appearance with applicable campaign permissions; this does not grant access to another member's wallet or authority to spend on their behalf. Restrict catalog, reward and pricing configuration to explicitly authorized staff; financial adjustments require appropriate financial authority, a reason, durable auditing and applicable step-up. Users may view only their own financial transaction history. Campaign access and ownership transfer do not transfer personal cosmetics or shards. Verify these boundaries before release.

### Phase 4.9 background job authorization

Queue consumers and scheduled handlers use trusted, narrowly scoped service identities rather than client-supplied roles or cached permissions. User-initiated jobs require authorization at submission and revalidation of relevant permissions and resource state before execution. Restrict manual retry, dead-letter inspection and replay to authorized staff, with audit records and step-up authentication where appropriate. Automated credit grants and payment reconciliation must obey the authoritative entitlement and ledger rules in ADR-024. Optional services honor their own release gates; mandatory security, financial reconciliation and legally required cleanup must not be silently disabled. Keep environment boundaries, secrets and private payloads isolated. See the Phase 4.9 roadmap for delivery, retry and operational requirements.

### Phase 4.10 monitoring authorization

Apply the approved Owner, Administrator and Developer operational permissions, and the limited Finance, Moderator and Support responsibilities, to monitoring access under ADR-006. Restrict each dashboard, diagnostic operation and alert configuration to its authorized scope; aggregate telemetry does not grant access to individual security or financial audit records. Audit privileged configuration changes, require step-up where applicable and enforce environment isolation. Preserve privacy redaction and deny-by-default authorization independently of optional monitoring flags. Exact dashboard and alert-management permission identifiers remain implementation work.

### Phase 4.11 security operations authorization

Apply the approved Owner, Administrator, Developer and Moderator capability boundaries to abuse prevention and incident response. Restrict access to evidence, security configuration, emergency mitigations and account enforcement to explicitly authorized actors; preserve mandatory MFA, step-up authentication where applicable, audit trails and environment separation. No optional feature flag grants permission or disables essential security checks. Incident responders must not bypass privacy or inspect unrelated player data. Exact emergency authority, approval paths and escalation contacts require review before operational activation. See ADR-002, ADR-006, ADR-010 and the Phase 4.11 roadmap.

### Phase 4.12 backup and recovery authorization

Restrict backup access, export, restoration and retention administration to explicitly authorized service identities and staff, with least privilege, separate environment credentials, step-up authentication for sensitive actions and durable auditing. Production recovery requires explicit owner authorization of the target and recovery plan. Validate current account deletion, permissions, security and financial state before allowing access to recovered data; a backup must not bypass these boundaries. See ADR-016 for recovery objectives and the Phase 4.12 roadmap. Exact recovery roles, credentials and approval procedures remain implementation gates.

### Phase 4.13 secrets and configuration authorization

Restrict secret administration, rotation and deployment configuration to authorized staff and narrowly scoped service identities under ADR-025. Separate environment and integration scopes, require step-up for sensitive privileged changes where applicable, and audit metadata without recording secret values. Application roles do not automatically confer infrastructure credential access. Emergency revocation and replacement must follow authorized incident procedures. Exact permission mappings, provider identities and rotation approvals remain implementation gates.

### Phase 4.14 AI service authorization

Apply authoritative account, campaign and character permissions, AI entitlement and credit checks, content boundaries and applicable independent release gates before dispatching AI requests under ADR-022 and ADR-024. Restrict provider routing configuration and operational diagnostics to authorized staff under the approved role boundaries; preserve audit and step-up requirements for sensitive changes. Provider fallbacks must enforce the same access and privacy policy as the primary route. Monthly account spend alerts do not grant additional credits or bypass authorization and abuse controls. Exact permissions and metering enforcement remain implementation work.

### Phase 4.15 media and object storage authorization

Apply authoritative account ownership, profile visibility, blocking, campaign membership and delegated permissions to media upload, read, sharing, replacement and deletion. Cloudflare R2 is the approved application media store; persisted user media is retained until authorized deletion, not automatically expired by age. Keep private objects inaccessible through public bucket endpoints; an object key or client claim never grants access. Generated artwork and audio follow the same resource permissions and release gates as user uploads. Preserve environment isolation, least privilege, restricted staff access and auditing of privileged actions. Deletion and access revocation must prevent subsequent unauthorized delivery, including cached or temporary access paths; reconcile shared assets, account deletion and backup recovery with ADR-023, ADR-016 and Phase 4.17. Exact permission identifiers, upload and download mechanisms, cache invalidation and purge behavior remain implementation gates. See the Phase 4.15 roadmap for validation and capacity requirements.

### Phase 4.16 support and external integration authorization

Authorize in-app bug reports, feature requests and private support operations server-side under the applicable Player, Support, Developer and Finance role boundaries. The owner approved automatic publication of sanitized ordinary reports to the public SinLess-Games/endless-codex GitHub repository. Show the public destination before submission; validate and redact titles and bodies before dispatch, and withhold reports that cannot safely be made public. Never publish private account, billing, campaign, security or credential information; route vulnerability reports to the existing private security advisory channel. Staff access to private reports and replies requires explicit scope, with no implicit privilege escalation, impersonation or financial authority. External integrations use narrowly scoped server-side credentials, independent environment configuration and applicable release gates. Audit privileged actions without recording sensitive payloads. Exact permission identifiers, moderation workflow and integration credentials remain implementation gates.

### Phase 4.17 data lifecycle and privacy authorization

Apply server-side ownership, resource permissions, identity verification and step-up authentication to personal data export, account deletion, deletion cancellation and authorized recovery. The owner approved automated retention and permanent purging with a 30-day deletion grace period, subject to earlier applicable deletion obligations. Restrict pending-deletion data from ordinary access and prevent stale sessions, caches, temporary media links or background jobs from bypassing deletion state. Exports must exclude other users' private data and credentials; use narrowly scoped, short-lived delivery access. Purge jobs must revalidate deletion status, eligibility, shared ownership and documented legal retention exceptions before acting. Restrict staff and service identities to necessary operations, audit outcomes without retaining deleted content and never restore purged data to ordinary access. Privacy rights cannot be disabled by optional feature flags. Exact permission identifiers, verification/recovery flows and legal exceptions remain release gates; see ADR-023, ADR-016 and the Phase 4.17 roadmap.

### Phase 4.18 infrastructure cost management authorization

Restrict infrastructure cost visibility and budget administration to explicitly authorized staff within the existing Owner, Finance, Administrator and Developer capability boundaries. Budget changes, cost data access and notification routing must be scoped, audited and subject to applicable step-up requirements. Cost alerts go only to the authorized Discord operations destination, with aggregate, redacted payloads and no credentials or player financial or identifying data. A budget alert is not permission to purchase services, apply infrastructure changes or disable essential controls. Preserve explicit approval for new paid resources and production changes, as well as existing credit, entitlement, security and legal enforcement. Exact grantable permissions, budget approval authority and Discord destination remain implementation gates.

### Phase 4.19 authoritative feature flag authorization

The owner approved centralized server-side Boolean on/off release flags, authorized administration, environment isolation, durable audit history and emergency disable controls. Percentage rollouts and per-user targeting are out of scope. Preserve the existing Owner, Administrator and Developer capability boundaries: production changes require explicit authority and developers have development flag access only unless separately authorized. Require trusted identity, staff MFA, applicable step-up and CSRF protection, explicit confirmation, a bounded reason and expected revision for changes. Read, write, rollback and audit access must be independently authorized. Rollback and emergency disable are new audited revisions, not history edits or authorization bypasses. Never trust a client flag or stale cache to authorize an operation. Mandatory security, privacy, financial integrity, accessibility and recovery functions remain independent of release flags. Exact capability identifiers, production approval and emergency recovery procedures remain implementation gates; see the feature flag architecture and Phase 4.19 roadmap.

## Consequences

Resource membership and ownership require trusted server-side state. The approved role sets and permission boundaries are specified above; implementation-level permission identifiers, assignment limits and conflict rules remain to be resolved.

## Implementation scope

Phase 2.7 has been reassigned to database foundation. Phase 6: authorization interfaces, deny-by-default tests, policy data, role definitions and enforcement; later domain-specific access checks. The global/resource role distinction and server enforcement remain unchanged. Phase 3.1 narrows administrative customization; Phase 4.4 approves the role and capability boundaries. Reconcile the Phase 6 implementation references before enabling protected services.
