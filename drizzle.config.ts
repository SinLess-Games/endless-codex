import { defineConfig } from "drizzle-kit";

/**
 * Offline schema-to-SQL generation only. Production D1 credentials and HTTP
 * access are intentionally not configured here.
 *
 * Keep generated migrations and Wrangler's local migration workflow aligned.
 * The original 0001_foundation.sql is reconciled with Drizzle metadata.
 * Preserve its name and bytes; Wrangler applies reviewed SQL explicitly.
 */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/worker/database/schema.ts",
  out: "./migrations",
  strict: true,
  verbose: true,
});
