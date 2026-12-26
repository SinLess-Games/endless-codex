# D1 database foundation: local migrations and production safety

**Issue:** [#5](https://github.com/SinLess-Games/endless-codex/issues/5). **ADR:** [ADR-016](../decisions/ADR-016-d1-drizzle-domain-layer.md).

## Environment policy

Use **local and production** only; no staging D1 database. Phase 2.7 must be tested locally before production is considered. Production provisioning, database IDs, migration application, restore, or data changes require a separately authorized target and maintenance plan. Nothing in this runbook authorizes deployment or remote D1 access.

Cloudflare D1 bindings require `binding`, `database_name`, and a **real** `database_id`. Never invent a production database UUID or commit credentials. The owner supplied the ID and the Cloudflare metadata lookup verified the database name `endless-codex`. The authoritative `wrangler.json` now binds it as `DB`, with `remote: false` for local development. Do not use remote bindings or remote migration commands without explicit approval. When the real binding is configured, regenerate `worker-configuration.d.ts` via `pnpm cf:typegen` and review the generated changes.

## Migration and ORM status

- The schema source is `src/worker/database/schema.ts`; Drizzle Kit reads `drizzle.config.ts`.
- `migrations/0001_foundation.sql` is the **initial manually authored migration** for six foundational tables. There are no production seeds.
- The Drizzle Kit journal and snapshot are reconciled to the existing migration (`meta/_journal.json`, `meta/0001_snapshot.json`). `pnpm db:generate` now reports no schema changes; the history guard rejects missing or untracked migration files.
- The generated baseline was compared with the original SQL in separate SQLite databases: columns, defaults, primary/foreign keys, indexes and the positive-quantity check matched. The original SQL filename and bytes were retained for Wrangler migration history. Future migrations are generated and reviewed, not applied automatically.
- `pnpm db:verify:sqlite` verifies the committed SQL against an **in-memory local SQLite database** using Node 22's `node:sqlite`. It does not verify the Drizzle adapter or Cloudflare D1's workerd/Miniflare runtime.
- No seed files, scripts, fixture datasets, or application-startup seeding are part of Phase 2.7.

## Local validation sequence

1. Use Node 22 and pnpm 10.34.9. Resolve `pnpm-lock.yaml` with `pnpm install` and commit the resulting lockfile. **Do not edit pnpm integrity hashes manually**.
2. Run `pnpm db:verify:sqlite`. Review any migration failures; don't alter a previously applied migration in production.
3. With the configured binding, run `pnpm exec wrangler d1 migrations apply endless-codex --local --config wrangler.json --persist-to .wrangler/d1-foundation-verification`. Ensure no `--remote` or remote binding is selected.
4. Run local Worker/Miniflare integration tests against the actual D1 binding, including insert/select, joins, soft deletion, inventory visibility, repeated migration checks, error handling and generated types. Keep test data ephemeral. The four tests in `tests/integration/api/d1-local.test.ts` exercise the repositories through an ephemeral Miniflare D1 binding, foreign keys, failed-batch rollback, isolation, soft deletion and Hono readiness. They run with `pnpm test:foundation`. The Hono request itself runs in the Node harness; hosted Worker behavior is not claimed.
5. Run `pnpm cf:typegen` after any real Wrangler binding change, followed by `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test:foundation`, `pnpm build`, and `pnpm exec wrangler deploy --dry-run`. Record the actual outcomes, not assumed passes.

## Future production rollout (not authorized)

- Confirm a real Cloudflare D1 database name and ID, quotas, region constraints, cost, and who may execute the change. Review [D1 platform limits](https://developers.cloudflare.com/d1/platform/limits/), including the 500 MB Free / 10 GB Paid per-database ceiling and 7-day Free / 30-day Paid Time Travel window (reviewed November 28, 2026). Confirm the account plan and actual data location before launch.
- D1 meters rows read/written and storage; indexes reduce scanned rows but add writes and storage. Review [pricing](https://developers.cloudflare.com/d1/platform/pricing/) and monitor actual row usage before production. [Jurisdiction restrictions](https://developers.cloudflare.com/d1/configuration/data-location/) must be chosen at database creation; do not infer a locality guarantee from the database ID.
- Prepare a dated backup/recovery strategy using [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) where eligible. Record a pre-migration bookmark, stop writers before any authorized restore, assess data written since that bookmark, and verify schema, migration history, and application behavior after recovery. Availability of a backup is not proof of restoration; never restore production from a local test.
- Review migration SQL and confirm the exact production target and expected data impact. Require a separate explicit authorization for any `--remote` command or live database provisioning.
- Apply versioned migrations in order with a planned maintenance window and monitoring, then verify schema version, table and index integrity, foreign keys, application reads, and error rates.
- Do not manually reverse a migration without a separately reviewed recovery plan. For incompatible schema edits, prefer a reviewed forward migration.
- Data removal uses soft deletion for characters and campaigns. Phase 4.17 approves a 30-day deletion grace period followed by permanent purge of eligible data, subject to applicable earlier obligations. Local recovery permissions and guarded purge code are implemented. Hosted activation, legal exceptions and operational verification remain open.

## Operational safeguards

The repository has a verified D1 database identity and configured `DB` binding. On November 28, 2026, Wrangler applied `0001_foundation.sql` to isolated local persistence at `.wrangler/d1-foundation-verification`; the migration list reported no pending migrations, all six application tables existed, and `PRAGMA foreign_key_check` returned no violations. No remote SQL was executed. The Drizzle journal/snapshot are reconciled and local D1 repository integration is verified. The local CLI migration list and in-memory tests verify the existing baseline; a failed D1 batch rolls back its earlier insert and local recovery preserves inventory. A separate scratch migration generated as `0002_verification_only.sql` upgraded the local baseline while retaining an existing test row; a deliberately invalid third migration rolled back its insert and was not recorded as applied. Neither synthetic migration is part of the repository. Production Time Travel restoration is not tested. Protected tRPC domain endpoints must not be enabled until the Phase 6 auth/authorization controls exist.

Official references: [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/), [D1 local development](https://developers.cloudflare.com/d1/best-practices/local-development/), [Wrangler D1 configuration](https://developers.cloudflare.com/workers/wrangler/configuration/), [Drizzle Kit generation](https://orm.drizzle.team/docs/drizzle-kit-generate).

## Phase 4.12 recovery policy

The owner approved daily independent backups retained for 30 days, higher-frequency snapshots retained for seven days, point-in-time recovery where supported, regular automated restore tests, backup failure alerts, a 24-hour RPO and a four-hour RTO. See ADR-016 and ADR-004. Verify independent backups by checksum, isolated restore and integrity/application tests; measure recovery age and full service recovery duration. A proposed recovery sequence is to contain the incident, stop affected writers, select a verified recovery point, preserve the current state where possible, restore to an authorized isolated target or follow a separately authorized live recovery plan, reconcile deletion/security/financial records and validate before reopening access. The provider plan, storage destination, snapshot cadence, drill frequency and reconciliation design remain open. Do not restore production or copy production data into development to test this policy.

### Gameplay deletion reconciliation before promoting a restored copy

This is a required offline check, not an enabled purge or deployment job.
Keep the copy unbound to public Workers and stop any restore or production
promotion if this check is absent or fails. Never trust a deletion manifest
or its current head found inside the database snapshot being restored.

1. Identify the intended installation and restore into an isolated copy.
   Verify its backup provenance and apply the reviewed migrations there.
2. From an independent, access-controlled append-only source, obtain the
   current head with installation ID, generation and SHA-256 of the exact
   manifest bytes. Obtain the full version-1 manifest for that head. The
   manifest contains only deletion IDs, parent campaign IDs and recorded
   timestamps; it is not a user data export. Never substitute an older head
   or a head computed from a candidate backup. Stop if that independent
   source is unavailable, incomplete or not configured.
3. Invoke the internal `reconcileGameplayBackup` check on that copy. It
   validates the exact manifest against the independent head, imports
   missing deletion records, quarantines matching old rows and removes
   any checkpoint that contains those records. A mismatched installation,
   conflicting entry or invalid/incomplete ledger is rejected. The initial
   bound is 1,000 records; exceeding it requires a reviewed paged check.
4. If the check returns `blocked`, keep the copy offline. Resolve the remaining
   deleted rows and dependent data with the authorized cleanup procedure,
   then rerun against the current independent head. A `verified` result covers
   gameplay IDs and checkpoints only. It does not clear the other security,
   privacy, billing, validation or promotion gates, and does not reopen access.
5. Before enabling permanent cleanup in a hosted environment, provision
   and verify the independent ledger writer and head publication, rehearse
   promotion with a synthetic old backup, and verify that no other release
   path can bypass the reconciliation step. Do not use live data for the drill.

### Guarded gameplay purge

The internal `purgeRecordedGameplayDeletion` function processes one exact
campaign or character and is not callable from a Worker route or schedule.
Supply the reviewed target ID, campaign ID, unchanged soft-deletion timestamp
and the independently published ledger head with its exact manifest. It refuses
targets still within the 30-day window, incomplete campaign rosters, missing
or conflicting receipts, and changed soft-deletion timestamps. Campaign purges
require receipts for all remaining characters before removing dependent rows.
Character purges preserve the surviving campaign and its journal. Dependent
writes, tombstones and deletion are one transaction; a failure rolls them all
back. This feature does not delete accounts, subscriptions or billing.

Do not run permanent cleanup on hosted records until the independent writer
and promotion gate are configured and a synthetic hosted backup drill passes.
The caller must always obtain the current ledger head from the independent
source, never calculate a head from the database or copy being restored.
