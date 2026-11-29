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

## Consequences

Rich entity behavior is possible without an identity map or automatic Unit of Work. Repositories and services must explicitly persist changes, and tests must validate aggregate consistency and permission boundaries. D1's per-database capacity, query result limits, migrations, and Worker resource limits must be checked before schema design; large binary assets should not be placed in relational tables by default.

Retain ADR-003's hybrid authentication model (HttpOnly web cookies and secure Tauri bearer/refresh tokens). Phase 2.7 only establishes the persistence foundation; actual authentication and authorization belong to Phase 6.

## Implementation scope and verification

Phase 2.7 must add the Drizzle runtime and D1 binding after environment decisions, a minimal typed schema, reviewed migrations, repository adapters, isolated local D1 integration tests, and error handling. Regenerate Wrangler types after adding a D1 binding. Verify migrations and database behavior locally; production provisioning, connectivity, migration and data changes require separate explicit approval. The owner supplied an existing production D1 database ID; its metadata was verified and the binding configured. The initial migration, reconciled Drizzle history, and ephemeral D1 repository tests pass locally. No remote SQL or deployment has been performed.

References:

- [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- [Workers database connectivity](https://developers.cloudflare.com/workers/databases/connecting-to-databases/)
- [D1 nested migration layouts](https://developers.cloudflare.com/changelog/post/2026-06-04-migrations-pattern/)
