import { defineConfig } from "drizzle-kit";

/**
 * Offline schema-to-SQL generation only. Production D1 credentials and HTTP
 * access are intentionally not configured here.
 *
 * Keep generated migrations and Wrangler's local migration workflow aligned.
 * The manually authored 0001_foundation.sql must be reconciled with Drizzle's
 * generated journal/snapshot before accepting subsequent generated migrations.
 */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/worker/database/schema.ts",
  out: "./migrations",
  strict: true,
  verbose: true,
});
