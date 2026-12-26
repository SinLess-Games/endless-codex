import { gameplayRecoveryWindowMs } from "@/worker/database/campaign-lifecycle";
import { z } from "zod";
import { idPattern } from "@/worker/database/authorization";
import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";

const maxRecords = 1000;
const id = z.string().regex(idPattern);
const record = z
  .strictObject({
    kind: z.enum(["campaign", "character"]),
    entityId: id,
    campaignId: id,
    recordedAt: z.number().int().positive(),
  })
  .refine((row) => row.kind !== "campaign" || row.entityId === row.campaignId);
const manifestSchema = z.strictObject({
  version: z.literal(1),
  installationId: id,
  generation: z.number().int().positive(),
  tombstones: z.array(record).max(maxRecords),
});
const trustedHeadSchema = z.strictObject({
  installationId: id,
  generation: z.number().int().positive(),
  manifestSha256: z.string().regex(/^[0-9a-f]{64}$/),
});
type Row = z.infer<typeof record>;
const key = (row: Row) => row.kind + ":" + row.entityId;
const same = (a: Row, b: Row | undefined) =>
  b !== undefined && a.campaignId === b.campaignId && a.recordedAt === b.recordedAt;

async function verifyGameplayLedger(
  installationId: string,
  rawManifest: string,
  externalHead: unknown,
) {
  const head = trustedHeadSchema.safeParse(externalHead);
  if (
    !head.success ||
    head.data.installationId !== installationId ||
    new TextEncoder().encode(rawManifest).length > 262144 ||
    (await hashOpaqueAuthToken(rawManifest)) !== head.data.manifestSha256
  ) {
    return { state: "rejected", reason: "unverified-ledger" } as const;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawManifest);
  } catch {
    return { state: "rejected", reason: "invalid-ledger" } as const;
  }
  const parsed = manifestSchema.safeParse(decoded);
  if (
    !parsed.success ||
    parsed.data.installationId !== installationId ||
    parsed.data.generation !== head.data.generation
  )
    return { state: "rejected", reason: "invalid-ledger" } as const;
  const keys = new Set(parsed.data.tombstones.map(key));
  if (keys.size !== parsed.data.tombstones.length)
    return { state: "rejected", reason: "duplicate-tombstone" } as const;
  return { manifest: parsed.data, generation: head.data.generation } as const;
}

/**
 * Offline recovery gate for an isolated restored copy, never a product route.
 * The caller must obtain the current head from outside the database AND backup
 * being restored, for the explicitly selected installation. No head, no reopen.
 * This function never promotes a database or physically deletes gameplay rows.
 */
export async function reconcileGameplayBackup(
  isolated: D1Database,
  installationId: string,
  rawManifest: string,
  externalHead: unknown,
) {
  const verified = await verifyGameplayLedger(installationId, rawManifest, externalHead);
  if ("reason" in verified) return verified;
  const expected = new Map(verified.manifest.tombstones.map((row) => [key(row), row]));

  const db = isolated.withSession("first-primary");
  const read = async () =>
    (
      await db
        .prepare(
          "SELECT kind,entity_id AS entityId,campaign_id AS campaignId,recorded_at AS recordedAt FROM gameplay_deletion_tombstones LIMIT ?",
        )
        .bind(maxRecords + 1)
        .all<Row>()
    ).results;
  const before = await read();
  if (before.some((row) => !same(row, expected.get(key(row)))))
    return { state: "rejected", reason: "ledger-conflicts-with-copy" } as const;
  const known = new Set(before.map(key));
  const missing = verified.manifest.tombstones.filter((row) => !known.has(key(row)));
  for (let offset = 0; offset < missing.length; offset += 24) {
    await db.batch(
      missing
        .slice(offset, offset + 24)
        .map((row) =>
          db
            .prepare(
              "INSERT INTO gameplay_deletion_tombstones(kind,entity_id,campaign_id,recorded_at) VALUES(?,?,?,?) ON CONFLICT(kind,entity_id) DO NOTHING",
            )
            .bind(row.kind, row.entityId, row.campaignId, row.recordedAt),
        ),
    );
  }

  const after = await read();
  if (after.length !== expected.size || after.some((row) => !same(row, expected.get(key(row)))))
    return { state: "rejected", reason: "incomplete-reconciliation" } as const;

  // Quarantine is not enough: a restored copy stays closed if any deleted
  // entity or checkpoint payload is still physically present.
  const residue = await db
    .prepare(
      `SELECT
    (SELECT count(*) FROM campaigns c JOIN gameplay_deletion_tombstones t ON t.kind='campaign' AND t.entity_id=c.id) AS campaigns,
    (SELECT count(*) FROM characters ch WHERE EXISTS (
      SELECT 1 FROM gameplay_deletion_tombstones t WHERE (t.kind='campaign' AND t.entity_id=ch.campaign_id) OR
      (t.kind='character' AND t.entity_id=ch.id)
    )) AS characters,
    (SELECT count(*) FROM campaign_checkpoints cp WHERE EXISTS (
      SELECT 1 FROM gameplay_deletion_tombstones t WHERE t.kind='campaign' AND t.entity_id=cp.campaign_id
    ) OR EXISTS (
      SELECT 1 FROM json_each(cp.snapshot,'$.characters') ch JOIN gameplay_deletion_tombstones t
        ON t.kind='character' AND t.entity_id=ch.value->>'$.id'
    )) AS checkpoints`,
    )
    .first<{ campaigns: number; characters: number; checkpoints: number }>();
  if (!residue) return { state: "rejected", reason: "residue-check-missing" } as const;
  if (residue.campaigns || residue.characters || residue.checkpoints)
    return { state: "blocked", reason: "deleted-data-present", ...residue } as const;
  return {
    state: "verified",
    generation: verified.generation,
    tombstones: expected.size,
  } as const;
}

/** Apply one externally recorded deletion. No scheduler or product route calls this.
 * The operator must obtain the latest ledger head from independent storage. */
export async function purgeRecordedGameplayDeletion(
  binding: D1Database,
  installationId: string,
  rawManifest: string,
  externalHead: unknown,
  target: {
    kind: "campaign" | "character";
    entityId: string;
    campaignId: string;
    deletedAt: number;
  },
  now: Date,
) {
  const decoded = await verifyGameplayLedger(installationId, rawManifest, externalHead);
  if ("reason" in decoded) return { state: "rejected", reason: decoded.reason } as const;
  const row = decoded.manifest.tombstones.find(
    (entry) =>
      entry.kind === target.kind &&
      entry.entityId === target.entityId &&
      entry.campaignId === target.campaignId,
  );
  const at = now.getTime();
  if (
    !row ||
    !Number.isSafeInteger(at) ||
    !Number.isSafeInteger(target.deletedAt) ||
    target.deletedAt <= 0 ||
    target.deletedAt > at - gameplayRecoveryWindowMs ||
    row.recordedAt < target.deletedAt + gameplayRecoveryWindowMs ||
    row.recordedAt > at
  )
    return { state: "rejected", reason: "expired-deletion-receipt-required" } as const;

  const db = binding.withSession("first-primary");
  const campaign = row.kind === "campaign";
  const source = campaign ? "campaigns" : "characters";
  const scoped = campaign ? "id=?" : "id=? AND campaign_id=?";
  const keyArgs = campaign ? [row.entityId] : [row.entityId, row.campaignId];
  const records = JSON.stringify(
    decoded.manifest.tombstones.filter((item) =>
      campaign
        ? item.campaignId === row.campaignId
        : item.kind === row.kind && item.entityId === row.entityId,
    ),
  );
  const staged = `SELECT j.value->>'$.kind' AS kind,j.value->>'$.entityId' AS entity_id,
    j.value->>'$.campaignId' AS campaign_id,j.value->>'$.recordedAt' AS recorded_at FROM json_each(?) j`;
  const complete = campaign
    ? ` AND NOT EXISTS (
    SELECT 1 FROM characters ch WHERE ch.campaign_id=? AND NOT EXISTS(
      SELECT 1 FROM offered o WHERE o.kind='character' AND o.entity_id=ch.id
        AND o.recorded_at>=? AND o.recorded_at<=?
    ))`
    : "";
  const childArgs = campaign
    ? [row.campaignId, target.deletedAt + gameplayRecoveryWindowMs, at]
    : [];
  // If the target is recovered or the roster is incomplete, this inserts nothing.
  // Only a matching externally recorded tombstone authorizes dependent deletes.
  const begin = db
    .prepare(
      `WITH offered AS (${staged}),
    eligible AS (SELECT 1 FROM ${source} WHERE ${scoped} AND deleted_at=?${complete}
      AND NOT EXISTS(SELECT 1 FROM offered o JOIN gameplay_deletion_tombstones t
        ON t.kind=o.kind AND t.entity_id=o.entity_id
        WHERE t.campaign_id<>o.campaign_id OR t.recorded_at<>o.recorded_at))
    INSERT INTO gameplay_deletion_tombstones(kind,entity_id,campaign_id,recorded_at)
    SELECT kind,entity_id,campaign_id,recorded_at FROM offered o WHERE EXISTS(SELECT 1 FROM eligible)
      AND (o.kind='campaign' OR EXISTS(SELECT 1 FROM characters ch WHERE ch.id=o.entity_id AND ch.campaign_id=o.campaign_id))
    ON CONFLICT(kind,entity_id) DO NOTHING`,
    )
    .bind(records, ...keyArgs, target.deletedAt, ...childArgs);

  const permission =
    `EXISTS(SELECT 1 FROM ${source} WHERE ${scoped} AND deleted_at=?)
    AND EXISTS(SELECT 1 FROM gameplay_deletion_tombstones
      WHERE kind=? AND entity_id=? AND campaign_id=? AND recorded_at=?)` +
    (campaign
      ? ` AND NOT EXISTS(SELECT 1 FROM characters ch WHERE ch.campaign_id=? AND NOT EXISTS(
      SELECT 1 FROM gameplay_deletion_tombstones t JOIN (${staged}) o
        ON o.kind=t.kind AND o.entity_id=t.entity_id AND o.campaign_id=t.campaign_id AND o.recorded_at=t.recorded_at
      WHERE t.kind='character' AND t.entity_id=ch.id AND t.campaign_id=ch.campaign_id AND t.recorded_at>=? AND t.recorded_at<=?
    ))`
      : "");
  const permitArgs = [
    ...keyArgs,
    target.deletedAt,
    row.kind,
    row.entityId,
    row.campaignId,
    row.recordedAt,
    ...(campaign ? [childArgs[0], records, ...childArgs.slice(1)] : []),
  ];
  const remove = (table: string, predicate: string, args: string[]) =>
    db
      .prepare(`DELETE FROM ${table} WHERE ${predicate} AND ${permission}`)
      .bind(...args, ...permitArgs);
  const dependent = campaign
    ? [
        remove(
          "character_inventory",
          "character_id IN (SELECT id FROM characters WHERE campaign_id=?)",
          [row.campaignId],
        ),
        remove("characters", "campaign_id=?", [row.campaignId]),
        ...[
          "campaign_ownership_offers",
          "campaign_invitations",
          "campaign_disputes",
          "campaign_membership_events",
          "campaign_authorization_audit",
          "campaign_custom_roles",
          "campaign_members",
        ].map((table) => remove(table, "campaign_id=?", [row.campaignId])),
      ]
    : [remove("character_inventory", "character_id=?", [row.entityId])];
  const results = await db.batch([begin, ...dependent, remove(source, scoped, keyArgs)]);
  return { state: results.at(-1)?.meta.changes ? "purged" : "not-eligible" } as const;
}
