import { desc, eq } from "drizzle-orm";
import {
  defaultFeatureFlag,
  featureFlagChangeSchema,
  featureFlagKeySchema,
  type FeatureFlagKey,
} from "@/shared/schemas/feature-flags";
import type { FeatureFlagRepository } from "../domain/feature-flags";
import type { AppDatabase } from "./connection";
import { featureFlagChanges } from "./schema";

export function createFeatureFlagRepository(db: AppDatabase): FeatureFlagRepository {
  async function read(key: FeatureFlagKey) {
    featureFlagKeySchema.parse(key);
    const [row] = await db
      .select({
        enabled: featureFlagChanges.enabled,
        revision: featureFlagChanges.revision,
      })
      .from(featureFlagChanges)
      .where(eq(featureFlagChanges.key, key))
      .orderBy(desc(featureFlagChanges.revision))
      .limit(1);
    return row ? { key, ...row } : defaultFeatureFlag(key);
  }

  return {
    read,
    async append(input, actorId) {
      const change = featureFlagChangeSchema.parse(input);
      if (!actorId.trim()) throw new Error("Missing trusted actor");
      const current = await read(change.key);
      if (current.revision !== change.expectedRevision || current.enabled === change.enabled)
        return null;
      const revision = current.revision + 1;
      // Concurrent writes for the same expected revision collide on the PK.
      // No updates/deletes of past revisions are exposed by this adapter.
      const [row] = await db
        .insert(featureFlagChanges)
        .values({
          key: change.key,
          enabled: change.enabled,
          revision,
          actorId,
          reason: change.reason,
        })
        .onConflictDoNothing()
        .returning({ enabled: featureFlagChanges.enabled, revision: featureFlagChanges.revision });
      return row ? { key: change.key, ...row } : null;
    },
  };
}
