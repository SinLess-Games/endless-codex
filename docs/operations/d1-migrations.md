# D1 database foundation: local migrations and production safety

**Issue:** [#5](https://github.com/SinLess-Games/endless-codex/issues/5). **ADR:** [ADR-016](../decisions/ADR-016-d1-drizzle-domain-layer.md).

## Environment policy

Use **local and production** only; no staging D1 database. Phase 2.7 must be tested locally before production is considered. Production provisioning, database IDs, migration application, restore, or data changes require a separately authorized target and maintenance plan. Nothing in this runbook authorizes deployment or remote D1 access.

Cloudflare D1 bindings require `binding`, `database_name`, and a **real** `database_id`. Never invent a production database UUID or commit credentials. The owner supplied the ID and the Cloudflare metadata lookup verified the database name `endless-codex`. The authoritative `wrangler.json` now binds it as `DB`, with `remote: false` for local development. Do not use remote bindings or remote migration commands without explicit approval. When the real binding is configured, regenerate `worker-configuration.d.ts` via `pnpm cf:typegen` and review the generated changes.

## Migration and ORM status

- The schema source is `src/worker/database/schema.ts`; Drizzle Kit reads `drizzle.config.ts`.
- `migrations/0001_foundation.sql` is the **initial manually authored migration** for six foundational tables. There are no production seeds.
- The initial Drizzle Kit snapshot and journal are **not** yet generated or reconciled. `pnpm db:generate` intentionally fails closed until that history is established. Do not bypass this check, or generate another six-table baseline on top of the existing migration.
- Reconcile by generating a Drizzle baseline in a throwaway output directory with the pinned Drizzle Kit and ORM installed. Compare the generated SQL, constraints, table/index names, and timestamp defaults with `0001_foundation.sql`. Adopt a single initial SQL migration and matching Drizzle metadata/journal; do not commit a duplicate baseline. Verify a fresh local database and migrations already applied. Only then enable ordinary follow-up `db:generate` usage.
- `pnpm db:verify:sqlite` verifies the committed SQL against an **in-memory local SQLite database** using Node 22's `node:sqlite`. It does not verify the Drizzle adapter or Cloudflare D1's workerd/Miniflare runtime.
- No seed files, scripts, fixture datasets, or application-startup seeding are part of Phase 2.7.

## Local validation sequence

1. Use Node 22 and pnpm 10.34.9. Resolve `pnpm-lock.yaml` with `pnpm install` and commit the resulting lockfile. **Do not edit pnpm integrity hashes manually**.
2. Run `pnpm db:verify:sqlite`. Review any migration failures; don't alter a previously applied migration in production.
3. With the configured binding, run `pnpm exec wrangler d1 migrations apply endless-codex --local --config wrangler.json --persist-to .wrangler/d1-foundation-verification`. Ensure no `--remote` or remote binding is selected.
4. Run local Worker/Miniflare integration tests against the actual D1 binding, including insert/select, joins, soft deletion, inventory visibility, repeated migration checks, error handling and generated types. Keep test data ephemeral. This step is **not verified yet**.
5. Run `pnpm cf:typegen` after any real Wrangler binding change, followed by `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test:foundation`, `pnpm build`, and `pnpm exec wrangler deploy --dry-run`. Record the actual outcomes, not assumed passes.

## Future production rollout (not authorized)

- Confirm a real Cloudflare D1 database name and ID, quotas, region constraints, cost, and who may execute the change. Review [D1 platform limits](https://developers.cloudflare.com/d1/platform/limits/), including the 10 GB per-database ceiling, single-threaded per-database execution, 30-second query duration, and 50 MB result-size limit.
- Prepare a dated backup/recovery strategy (including D1 export or Time Travel where eligible) and verify recovery capability. An export/Time Travel feature is **not equivalent to tested restoration**.
- Review migration SQL and confirm the exact production target and expected data impact. Require a separate explicit authorization for any `--remote` command or live database provisioning.
- Apply versioned migrations in order with a planned maintenance window and monitoring, then verify schema version, table and index integrity, foreign keys, application reads, and error rates.
- Do not manually reverse a migration without a separately reviewed recovery plan. For incompatible schema edits, prefer a reviewed forward migration.
- Data removal uses soft deletion for characters and campaigns. Permanent purge, retention period and recovery permission policy remain future decisions.

## Operational safeguards

The repository has a verified D1 database identity and configured `DB` binding. On November 28, 2026, Wrangler applied `0001_foundation.sql` to isolated local persistence at `.wrangler/d1-foundation-verification`; the migration list reported no pending migrations, all six application tables existed, and `PRAGMA foreign_key_check` returned no violations. No remote SQL was executed. Actual Worker/Drizzle repository integration and reconciliation of the Drizzle snapshot/journal remain pending. Protected tRPC domain endpoints must not be enabled until the Phase 6 auth/authorization controls exist.

Official references: [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/), [D1 local development](https://developers.cloudflare.com/d1/best-practices/local-development/), [Wrangler D1 configuration](https://developers.cloudflare.com/workers/wrangler/configuration/), [Drizzle Kit generation](https://orm.drizzle.team/docs/drizzle-kit-generate).
