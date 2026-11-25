import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

/**
 * Construct only from a D1 Worker binding belonging to the current request.
 * No global database instance and no browser-exposed credentials.
 */
export function createDatabase(binding: D1Database) {
  return drizzle(binding, { schema });
}

export type AppDatabase = ReturnType<typeof createDatabase>;
