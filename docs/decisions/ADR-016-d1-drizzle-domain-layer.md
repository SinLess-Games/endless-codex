# ADR-016: Cloudflare D1 with Drizzle and a separate domain layer

**Status:** Accepted architecture decision. Phase 2.7 foundation implemented and locally verified; hosted rollout remains separately gated.

## Context

Endless Codex uses one Hono/tRPC Cloudflare Worker with React and Tauri clients. Campaigns, characters, inventory, spells, and other RPG features will have complex relationships and gameplay invariants. The database and ORM must support those relationships without making game rules depend on persistence APIs.

Cloudflare D1 was selected for Phase 2.7. Drizzle Kit is already present as a development dependency; this does not imply that the Drizzle runtime, schemas, D1 bindings, migrations, or repositories have been implemented.

## Decision

- Use **Cloudflare D1** (SQLite-based) for the Worker database and **Drizzle ORM** with its D1 adapter and SQLite schema definitions.
- Keep the dependency direction **transport/API → application use cases → domain model and rules**. Application use cases depend on repository interfaces (ports); infrastructure implements those ports with Drizzle/D1. No Drizzle table types, Worker bindings, Hono context, or tRPC procedures belong in the domain layer.
- Model relational integrity explicitly with primary/foreign keys, unique constraints, indexes, and reviewed join tables as needed. Do not assume D1 relationships load or save automatically; repository methods must implement deliberate query and persistence boundaries.
- Put domain invariants, character/campaign operations, and cross-entity business rules in domain/application code. Use transactions or D1 batches where supported and verified for multi-write consistency; design for Worker/D1 constraints and do not promise ORM-style implicit change tracking.
- Instantiate database access from the **request's D1 Worker binding**, not global mutable state or a browser-accessible secret. Use exactly two database environments: **local D1** for development and integration tests, and **production D1** for actual player data. No staging D1 environment is planned. Never route local commands or tests to production. Never expose D1 to React/Tauri directly.
- Use version-controlled, reviewed Drizzle-generated SQL migrations with explicit local and production execution paths. No automatic remote migrations during routine CI or application startup.
- **Seed capability is deferred.** Future production seeds will represent reviewed canonical/reference records with stable keys, provenance/licensing, versioning and explicit, idempotent rollout controls. Phase 2.7 does **not** create any seed scripts, seed files, sample data, or production seed content. Content and execution policy will be designed and approved separately. Production seed application always requires explicit authorization; never auto-seed at startup, in CI, or on deployment.
- **Soft deletion is required for campaigns and characters.** Track a nullable `deleted_at` timestamp on each, hide deleted records from normal queries, and retain related rows (including inventory) for recovery. If a campaign is soft-deleted, its characters and related data remain stored but must be inaccessible through normal gameplay queries. Avoid database-level destructive cascades. Recovery must be authorized and explicitly implemented; retention periods, permanent purge and restoration permissions are future policy decisions.
- Define the initial foundational schema for `users`, `campaigns`, `campaign_members`, `characters`, `items`, and `character_inventory`, reviewing identifiers, foreign keys, ownership and deletion policies before generating migrations. **Each character belongs to one and only one campaign** via required `characters.campaign_id` referencing `campaigns.id`. A campaign can contain many characters; no character-to-campaign join table or cross-campaign character sharing is part of the schema. Character ownership by a user remains separate from campaign membership. Cross-campaign copying/transfer is not assumed and would require a later explicit feature decision. Do not fabricate full gameplay models or authentication/session implementations.

### Initial dependency boundaries

1. **Domain**: entities/value objects, rules, and invariants; no database or transport imports.
2. **Application**: use-case services, transactional boundaries, and repository contracts.
3. **Infrastructure**: D1-backed Drizzle connection, schema, migrations, and repository implementations.
4. **Transport**: Hono/tRPC handlers validating input and invoking application use cases.

Directory placement should follow existing repository conventions and be finalized when implementation starts, without restructuring unrelated code.

### Phase 4.6 campaign persistence (approved November 30, 2026)

- **Automatic saves:** Persist every confirmed authoritative gameplay action server-side, including character statistics, inventory, experience, quests, NPC relationships, world events, combat outcomes and campaign history. Resume from the last confirmed state across supported devices. Failed or interrupted actions must not leave partial gameplay changes. Validate atomicity, concurrency and retry behavior during implementation; no offline gameplay or offline mutation replay.
- **Checkpoints:** Support named manual checkpoints and automatic checkpoints before significant gameplay events. Dungeon Masters can restore checkpoints within their authorized campaign, with confirmation, an audit record and preservation of the pre-restore state so an accidental rollback can be reversed. Ordinary players have no rollback authority unless explicitly delegated within the approved campaign permission model.
- **Rollback boundaries:** A restore affects only the selected campaign's gameplay state. It must never modify another campaign, subscriptions, purchases, financial records or other account-level entitlements. Authorization, security and audit records must not be reverted by a gameplay restore. Define checkpoint scope, schema compatibility, storage limits and retention before implementation.
- **Deletion and recovery:** Soft-delete campaigns and characters, hide them from ordinary access, retain them for an approved grace period and permit authorized recovery during that period. After the grace period, permanently purge the eligible gameplay data without changing billing records. Phase 4.17 approves a 30-day deletion grace period; recovery authority details, checkpoint interaction, shared ownership and backup/retention handling remain to be resolved before enabling purge. Respect the account data-rights policy in ADR-023.
- **Release and caching:** Independently gate optional checkpoint and restore capabilities with server-enforced release flags, subject to authorization. Essential save integrity and privacy protections cannot be disabled as optional features. Invalidate affected account/campaign-scoped client queries after committed changes, restores or deletions; never use cached data as authoritative gameplay state. Follow ADR-009 and ADR-004.

These decisions define target behavior, not existing implementation. Exact schemas, checkpoint representation, automatic trigger policy, retention, atomic commit strategy, idempotency, capacity/cost review and local/runtime verification remain implementation gates. No new storage service, migration, production data operation or deployment is authorized here.

### Phase 4.12 backup and disaster recovery (approved November 30, 2026)

- Use point-in-time recovery where supported, automated daily backups of critical persistent data, independent backup storage, regular automated restoration tests and Grafana alerts for backup failures. Keep backup data encrypted, access restricted and isolated by environment. Independent storage must be assessed for shared account/provider failure risks; the destination and credentials are not yet selected.
- Retain daily backups for 30 days and higher-frequency snapshots for seven days. Exact high-frequency cadence, backup scope, expiry verification and storage capacity/cost remain implementation decisions. These windows apply to backups, not account deletion grace periods or financial record retention.
- Target a recovery point objective (RPO) of 24 hours and a recovery time objective (RTO) of four hours. These are service recovery targets, not provider guarantees. Measure actual data loss and elapsed time through representative restore drills; establish stricter targets for specific workloads only after review. Protect financial integrity even when recovering within the approved RPO.
- Reconcile verified provider transactions, credit grants, financial and security audit history, deletion records and current authorization before reopening a recovered service. Recovery controls must survive the failure being recovered from; validate a separately durable reconciliation/deletion mechanism before release. Never resurrect deleted accounts, duplicate entitlements or silently lose committed financial records. Infrastructure recovery is distinct from campaign checkpoint restoration.
- D1 Time Travel documentation currently specifies minute-level recovery for eligible databases over seven days on Workers Free and 30 days on Workers Paid. It is not an independently stored export and does not currently support cloning to a new database. Verify the actual database and account plan. Use isolated synthetic restore targets or reviewed export/import methods for drills; no automatic production restore. See the D1 operations runbook and ADR-004.

Official references reviewed November 30, 2026: [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) and [R2 limits](https://developers.cloudflare.com/r2/platform/limits/). R2 is a candidate, not a selected independent backup provider. Exact backup implementation, failure-domain design, restore permissions, deletion reconciliation and measured recovery results remain release gates. No data export, resource provisioning or live restore is authorized.

### Phase 4.17 retention and purge policy

Apply the approved 30-day deletion grace period to eligible soft-deleted campaigns and characters, subject to applicable earlier deletion obligations and the account-deletion policy in ADR-023. Hide deleted resources immediately from ordinary access; allow only authorized recovery before purge eligibility. Use scheduled, bounded, idempotent cleanup that rechecks current deletion state and retention exceptions, handles dependent records and unreferenced media, and reconciles partial failures without deleting unrelated shared assets or financial records. Prevent cancellation and purge races, invalidate affected caches and test boundary conditions, retries and backup restoration. Preserve the Phase 4.12 daily backup retention of 30 days and higher-frequency snapshot retention of seven days; these are independent of the grace period. Reapply durable deletion state before restored data becomes accessible. Exact purge schema, scheduling, reference handling, retention inventory and measured verification remain implementation gates. No migration or live deletion is authorized.

## Consequences

Rich entity behavior is possible without an identity map or automatic Unit of Work. Repositories and services must explicitly persist changes, and tests must validate aggregate consistency and permission boundaries. D1's per-database capacity, query result limits, migrations, and Worker resource limits must be checked before schema design; large binary assets should not be placed in relational tables by default.

Retain ADR-003's hybrid authentication model (HttpOnly web cookies and secure Tauri bearer/refresh tokens). Phase 2.7 only establishes the persistence foundation; actual authentication and authorization belong to Phase 6.

## Implementation scope and verification

Phase 2.7 must add the Drizzle runtime and D1 binding after environment decisions, a minimal typed schema, reviewed migrations, repository adapters, isolated local D1 integration tests, and error handling. Regenerate Wrangler types after adding a D1 binding. Verify migrations and database behavior locally; production provisioning, connectivity, migration and data changes require separate explicit approval. The owner supplied an existing production D1 database ID; its metadata was verified and the binding configured. The initial migration, reconciled Drizzle history, and ephemeral D1 repository tests pass locally. No remote SQL or deployment has been performed.

References:

- [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- [Workers database connectivity](https://developers.cloudflare.com/workers/databases/connecting-to-databases/)
- [D1 nested migration layouts](https://developers.cloudflare.com/changelog/post/2026-06-04-migrations-pattern/)
