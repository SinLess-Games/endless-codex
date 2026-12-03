# Phase 4: Infrastructure, identity and core service integration

Owner discussion, November 30, 2026. Phase 3 local UI foundation is accepted; its release gates remain outstanding. The owner approved expanding the milestone sequence to 4.1–4.20 on November 30, 2026; detailed requirements and implementation status remain tracked individually. The 4.1 decisions are accepted in [ADR-025](../decisions/ADR-025-environment-and-release-management.md). No provisioning or deployment is authorized by this roadmap alone.

| Milestone | Deliverable                                                   | Status                                                               |
| --------- | ------------------------------------------------------------- | -------------------------------------------------------------------- |
| 4.1       | Environment architecture and automated release management     | Runner and isolated build checks passed; release protections pending |
| 4.2       | Cloudflare resource inventory, provisioning and configuration | R2 state adopted; D1 provider update remains an apply gate           |
| 4.3       | Authentication, OAuth and sessions                            | Requirements approved; implementation pending                        |
| 4.4       | Authorization, roles and permissions                          | Role permissions approved; implementation pending                    |
| 4.5       | User profiles and persistent preferences                      | Requirements approved; implementation pending                        |
| 4.6       | Campaign and character persistence                            | Requirements approved; implementation pending                        |
| 4.7       | API integration, cache isolation and synchronization          | Requirements approved; implementation pending                        |
| 4.8       | Subscription, entitlements and credit accounting              | Requirements approved; implementation pending                        |
| 4.9       | Background jobs, queues and scheduled operations              | Requirements approved; implementation pending                        |
| 4.10      | Observability and operational monitoring                      | Requirements approved; implementation pending                        |
| 4.11      | Security hardening and abuse prevention                       | Requirements approved; implementation pending                        |
| 4.12      | Backup and disaster recovery                                  | Requirements approved; implementation pending                        |
| 4.13      | Secrets and configuration management                          | Requirements approved; implementation pending                        |
| 4.14      | AI service infrastructure                                     | Requirements approved; implementation pending                        |
| 4.15      | Media and object storage                                      | Requirements approved; implementation pending                        |
| 4.16      | Support and external integrations                             | Requirements approved; implementation pending                        |
| 4.17      | Data lifecycle and privacy compliance                         | Requirements approved; implementation pending                        |
| 4.18      | Infrastructure cost management                                | Requirements approved; implementation pending                        |
| 4.19      | Authoritative feature flag management                         | Requirements approved; implementation pending                        |
| 4.20      | Infrastructure and integration verification                   | Discussion pending                                                   |

## 4.1 implementation

The protected-tag release selector, read-only GitHub Actions preflight, pure rollout policy and generated Worker configuration guard are implemented. Sixteen infrastructure regression tests pass. On December 2, 2026, all four runners were online; foundation CI and three platform-readiness jobs passed. The corrected security-scan job passed; other housekeeping checks and the latest foundation rerun are pending. The isolated production/development Vite builds, Wrangler dry runs, type regeneration and 32 targeted CORS/CSRF tests passed in a scratch checkout. Repository ruleset access remains blocked by private-repository plan eligibility, and production approval enforcement is not established. See the [release preflight runbook](../operations/phase-4-release-preflight.md). Hosted Access, live resource isolation, scoped deployment credentials, immutable release artifacts, protected tags, actual rollout/rollback and daily drift notifications remain release gates. No release or deployment was performed.

## 4.2 discussion

The existing Wrangler file declares one Worker with static assets, D1, KV, two rate-limit bindings, an OTLP queue and dead-letter queue, and the production custom domain. Declaration is not proof of remote provisioning. Inventory existing resources read-only before importing them into Terraform. Evaluate separate application R2 buckets, state buckets, Access, DNS, Grafana resources and future services against concrete requirements. Confirm product limits, plan eligibility and costs before authorizing each resource. Defer optional AI, vector and media services until their requirements are accepted.

Retain the single Worker application architecture per environment and existing ADRs. Authentication/session-bound CSRF and authoritative service integration must be reconciled with existing Phase 6 security references before enabling account access. Release flags remain default disabled until authorized capabilities and tests exist. No production data in development. No new paid services without approval.

Read-only inventory on December 1, 2026 verified existing development and production D1, KV, OTLP/DLQ and R2 media/state resources. No project Worker or Access application was identified, and the Cloudflare zone is moved. See the [resource inventory](../operations/phase-4-resource-inventory.md) for evidence and remaining gates. No live changes or Terraform imports were performed.

December 1 follow-up: registry delegation now points to the assigned Cloudflare nameservers, but zone activation remained unconfirmed. Terraform state credentials are still missing; the credential-creation attempt was blocked. The resource inventory runbook records the bucket-scoped credential setup and import gates. No imports or live changes are confirmed.

The two initial Cloudflare Terraform roots now declare all twelve existing resources with import blocks and destruction protection. Both passed offline backend-disabled provider initialization and configuration validation. Remote state authentication, locking, recovery, imports and live drift review remain pending. No new resource provisioning is authorized.

A disabled-by-default Terraform expansion now covers application queues/DLQs, backup storage and retention, development Access, AI Gateway, production-owned DNS/WAF, and separate Grafana dashboard/alert roots. Wrangler retains deployment and bindings. The [expansion runbook](../../infrastructure/phase4-expansion.md) documents remaining provider-specific setup, including Turnstile secret state restrictions, independent backup copies and CI. No provisioning or live activation is authorized.

## 4.3 discussion

The owner selected Auth.js on November 30, 2026. See [ADR-003](../decisions/ADR-003-authentication.md) for the library decision, compatibility investigation, provider and session constraints, release gates and cache policy. Preserve ADR-004 and ADR-023; reconcile the existing Phase 6 and Phase 8 implementation references before enabling authentication. No provider credentials, dependencies, migrations, live routes or production changes are introduced by this decision.

The owner subsequently approved account linking, MFA, passwordless sign-in, verification and recovery, Resend transactional email, session/device management, public registration and abuse controls, native system-browser sign-in, independent authentication release flags, security auditing and five-minute step-up authentication. The consolidated requirements are in ADR-003. Provider compatibility, exact credential/session schema, delivery and retention policies, native platform verification and authorization dependencies remain implementation/release gates.

## 4.4 discussion

The owner approved seven global roles (Owner, Administrator, Developer, Finance, Moderator, Support and Player) and three standard campaign roles (Dungeon Master, Assistant Dungeon Master and Player), customizable assistant permissions and custom campaign roles. Also approved: one campaign owner, secure voluntary ownership transfer, delegated membership management, campaign dispute resolution, restricted role visibility and audit history. See [ADR-004](../decisions/ADR-004-authorization.md) for the consolidated requirements, discussed global privileges and implementation guardrails. The owner also approved the seven global role capability boundaries and universal rules: no self-promotion, mandatory staff MFA, privileged-action audit, server-side enforcement and immediate privilege revocation. Implementation-level permission identifiers, precise delegation and approval limits, role composition, retention and the Phase 6 enforcement references remain to be resolved. No authorization implementation, migration or production activation is introduced by this decision.

## 4.5 discussion

The owner approved profile customization, free basic options and earned/purchased cosmetics, private-by-default profiles, per-field visibility and blocking, account-isolated cloud preference synchronization across web/desktop/mobile, safe native preference fallbacks, localization and accessibility settings, full personal data export and account deletion with clear warnings. The authoritative requirements are in [ADR-023](../decisions/ADR-023-identity-and-administration.md), with access boundaries in [ADR-004](../decisions/ADR-004-authorization.md), validated theme requirements in ADR-019 and cache policy in ADR-009. Offline fallback is limited to safe preferences, not gameplay. Exact schemas, conflict resolution, media upload policy, release switches and export/deletion retention and shared-campaign handling remain implementation and release gates. No runtime, migration or production changes are authorized by this decision.

## 4.6 discussion

The owner approved automatic server-authoritative saving after confirmed gameplay actions, manual and automatic campaign checkpoints, confirmed and audited reversible restores limited to a single campaign, and soft deletion of campaigns and characters with a grace period followed by permanent removal. Financial records, purchases and subscriptions are outside rollback and gameplay deletion. See [ADR-016](../decisions/ADR-016-d1-drizzle-domain-layer.md), [ADR-021](../decisions/ADR-021-online-gameplay-ui.md) and [ADR-004](../decisions/ADR-004-authorization.md) for persistence, online-only gameplay and authorization boundaries. Preserve feature flag and account/campaign cache policies. Exact retention periods, checkpoint format and triggers, storage and capacity review, atomicity and concurrency verification, and recovery/purge authorization remain implementation gates. No migration, live data change or deployment is authorized by this decision.

## 4.7 discussion

The owner approved Hono, tRPC, Zod, TanStack Query, WebSockets for realtime updates and SSE for AI streaming; shared API contracts with authoritative authentication, authorization and release gates; environment/account/campaign/character cache isolation, differentiated freshness, targeted invalidation and sign-out cleanup; and server-authoritative conflict resolution with non-conflicting preference merges and no gameplay forks. See [ADR-011](../decisions/ADR-011-trpc-on-hono.md), [ADR-009](../decisions/ADR-009-caching.md) and [ADR-004](../decisions/ADR-004-authorization.md). Exact realtime infrastructure, transport security, cache TTLs, revision and conflict contracts, capacity/cost review and runtime verification remain implementation gates. No production activation or provisioning is authorized.

## 4.8 discussion

The owner approved Stripe web payments, Apple/Google mobile in-app purchases and unified server-authoritative entitlements; free, USD 9.99 monthly and USD 99.99 annual options; free daily AI allowance refresh without rollover; accumulating non-expiring premium daily grants; separate non-expiring purchased AI credits excluded from daily allowances; spending priority of free daily, premium accumulated and purchased credits; separate non-gameplay cosmetic currency; and refunds subject to mandatory law and platform rules. See [ADR-024](../decisions/ADR-024-entitlements-and-cosmetics.md) and [ADR-004](../decisions/ADR-004-authorization.md). Exact grant amounts and reset timing, premium benefits, subscription-lapse handling, ledger schema, credit pricing, refund/reversal handling, provider/store compliance and integration testing remain implementation gates. Preserve independent feature flags and authoritative balance checks with targeted cache invalidation. No live payment provider setup, migration or deployment is authorized by this decision.

Lifetime Premium is also approved at USD 399.99 once, with no renewal: Premium feature access, a one-time AI-credit grant of an amount still to be set, and no daily Premium subscription credit accrual. Optional purchased credits remain separate. Model it as a non-renewing account entitlement, not a role; verify store availability and idempotent grant/restore/revocation behavior before enabling any purchases.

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
