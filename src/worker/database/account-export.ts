import {
  decodeStoredAccountPreferences,
  profileFieldsSchema,
  profileVisibilitySchema,
} from "@/shared/schemas/account-profile";
import { createProfileCosmeticStore } from "@/worker/database/profile-cosmetics";
import {
  privateExportDigest,
  privateExportJobKey,
  privateExportKey,
} from "@/worker/database/account-private-media";

export const exportLifetimeMs = 86_400_000;
const pageSize = 500;
// Leave space for admission, lease, profile, and publication queries.
const maxPages = 40;
const partSize = 5 * 1024 * 1024;
const maxBytes = 32 * 1024 * 1024;
const leaseMs = 15 * 60_000;
const maxAttempts = 3;
const active = `EXISTS(SELECT 1 FROM auth_identities a WHERE a.user_id=?1 AND a.email_verified_at IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM account_deletion_requests d WHERE d.user_id=?1 AND d.cancelled_at IS NULL)`;
type JobStatus = {
  state: "queued" | "running" | "ready" | "failed";
  expires_at: number | null;
  object_id: string | null;
  failure: "too-large" | "retry" | null;
};
type Claimed = { user_id: string; lease: string; attempts: number };

export class ExportTooLarge extends Error {}

const datasets = {
  policyAcceptances:
    "SELECT terms_version,privacy_version,age_attested,accepted_at FROM auth_registration_acceptances WHERE user_id=?1",
  providerConnections:
    "SELECT provider,linked_at FROM auth_provider_accounts WHERE user_id=?1 ORDER BY provider",
  securityHistory:
    "SELECT kind,created_at FROM auth_security_events WHERE user_id=?1 ORDER BY created_at",
  connectionHistory:
    "SELECT provider,action,created_at FROM auth_connection_events WHERE user_id=?1 ORDER BY created_at",
  browserSessions:
    "SELECT created_at,expires_at,revoked_at FROM auth_web_sessions WHERE user_id=?1 ORDER BY created_at",
  deviceSessions:
    "SELECT client_id,created_at,expires_at,revoked_at FROM auth_native_session_families WHERE user_id=?1 ORDER BY created_at",
  securityKeys:
    "SELECT created_at,confirmed_at,revoked_at FROM auth_passkeys WHERE user_id=?1 AND confirmed_at IS NOT NULL ORDER BY created_at",
  authenticatorEnrollment:
    "SELECT created_at,confirmed_at FROM auth_totp_factors WHERE user_id=?1 AND confirmed_at IS NOT NULL",
  campaignMemberships:
    "SELECT campaign_id,joined_at FROM campaign_members WHERE user_id=?1 ORDER BY campaign_id",
  ownedCampaigns:
    "SELECT id,name,created_at,updated_at,deleted_at FROM campaigns WHERE owner_id=?1 ORDER BY id",
  ownedCampaignWorlds: `SELECT w.campaign_id,w.name,w.premise,w.starting_location,w.updated_at
    FROM campaign_worlds w JOIN campaigns c ON c.id=w.campaign_id WHERE c.owner_id=?1 ORDER BY w.campaign_id`,
  ownedCampaignCheckpointMetadata: `SELECT cp.id,cp.campaign_id,cp.name,cp.kind,cp.pinned,cp.created_at
    FROM campaign_checkpoints cp JOIN campaigns c ON c.id=cp.campaign_id WHERE c.owner_id=?1 ORDER BY cp.created_at`,
  ownedCharacters:
    "SELECT id,campaign_id,name,created_at,updated_at,deleted_at FROM characters WHERE owner_id=?1 ORDER BY id",
  characterExperienceRewards: `SELECT e.character_id,e.amount,e.resulting_experience,e.recorded_at
    FROM campaign_gameplay_events e JOIN characters c ON c.id=e.character_id
    WHERE c.owner_id=?1 AND c.campaign_id=e.campaign_id AND e.kind='grant-experience' ORDER BY e.recorded_at`,
  characterMaterialRewards: `SELECT e.character_id,e.kind,e.item_id,e.denomination,e.amount,e.resulting_balance,e.recorded_at
    FROM campaign_gameplay_events e JOIN characters c ON c.id=e.character_id
    WHERE c.owner_id=?1 AND c.campaign_id=e.campaign_id AND e.kind<>'grant-experience' ORDER BY e.recorded_at`,
  characterCoinBalances: `SELECT cb.character_id,cb.denomination,cb.balance,cb.updated_at
    FROM character_coin_balances cb JOIN characters c ON c.id=cb.character_id WHERE c.owner_id=?1 ORDER BY cb.character_id`,
  characterSheets: `SELECT sh.character_id,sh.sheet,sh.revision,sh.saved_at
    FROM character_sheets sh JOIN characters c ON c.id=sh.character_id WHERE c.owner_id=?1 ORDER BY sh.character_id`,
  characterInventory: `SELECT inv.character_id,inv.item_id,inv.quantity,inv.created_at,inv.updated_at
    FROM character_inventory inv JOIN characters c ON c.id=inv.character_id WHERE c.owner_id=?1 ORDER BY inv.character_id,inv.id`,
  assistantPermissions:
    "SELECT campaign_id,permission,granted_at FROM campaign_assistant_grants WHERE user_id=?1 ORDER BY campaign_id,permission",
  customCampaignRoles:
    "SELECT campaign_id,role_id FROM campaign_custom_assignments WHERE user_id=?1 ORDER BY campaign_id",
  staffRoleHistory:
    "SELECT role,granted_at,revoked_at FROM staff_role_assignments WHERE user_id=?1",
  invitations:
    "SELECT campaign_id,expires_at FROM campaign_invitations WHERE target_id=?1 ORDER BY campaign_id",
  ownershipOffers:
    "SELECT campaign_id,expires_at FROM campaign_ownership_offers WHERE (from_user_id=?1 OR target_user_id=?1) ORDER BY campaign_id",
  membershipHistory:
    "SELECT campaign_id,kind,recorded_at FROM campaign_membership_events WHERE subject_id=?1 ORDER BY recorded_at",
  reportedDisputes:
    "SELECT campaign_id,opened_at,resolved_at FROM campaign_disputes WHERE reporter_id=?1 ORDER BY opened_at",
  cosmeticTestPurchases:
    "SELECT cosmetic_id,cost FROM profile_cosmetic_preview_purchases WHERE user_id=?1 ORDER BY cosmetic_id",
  blockHistory: "SELECT created_at FROM profile_blocks WHERE blocker_id=?1 ORDER BY created_at",
} as const;

// A joined dataset must use an explicitly scoped row ID.
const datasetCursors: Readonly<Record<string, string>> = {
  characterInventory: "inv.rowid",
  characterSheets: "sh.rowid",
  ownedCampaignWorlds: "w.rowid",
  ownedCampaignCheckpointMetadata: "cp.rowid",
  characterExperienceRewards: "e.rowid",
  characterMaterialRewards: "e.rowid",
  characterCoinBalances: "cb.rowid",
};

function base64(source: Uint8Array) {
  let raw = "";
  for (let cursor = 0; cursor < source.length; cursor += 8192)
    raw += String.fromCharCode(...source.subarray(cursor, cursor + 8192));
  return btoa(raw);
}

export function createAccountExportStore(binding: D1Database, bucket: R2Bucket) {
  async function readHeader(userId: string) {
    const db = binding.withSession("first-primary");
    const account = await db
      .prepare(
        `SELECT i.email,i.email_verified_at,u.created_at,u.display_name AS account_display_name,
      p.username,p.profile,p.visibility,p.public_profile,p.preferences
      FROM users u JOIN auth_identities i ON i.user_id=u.id
      LEFT JOIN account_profile_settings p ON p.user_id=u.id
      WHERE u.id=? AND i.email_verified_at IS NOT NULL`,
      )
      .bind(userId)
      .first<{
        email: string;
        email_verified_at: number;
        created_at: number;
        account_display_name: string;
        username: string | null;
        profile: string | null;
        visibility: string | null;
        public_profile: number | null;
        preferences: string | null;
      }>();
    if (!account) return null;
    const cosmetics = createProfileCosmeticStore(binding, bucket);
    const [selection, picture] = await Promise.all([
      cosmetics.exportSettings(userId),
      cosmetics.picture(userId),
    ]);
    if (picture && picture.size > 350_000) throw new ExportTooLarge();
    return {
      formatVersion: 1,
      account: {
        email: account.email,
        emailVerifiedAt: account.email_verified_at,
        createdAt: account.created_at,
        displayName: account.account_display_name,
      },
      profile: {
        username: account.username,
        fields: profileFieldsSchema.parse(JSON.parse(account.profile ?? "{}")),
        privacy: profileVisibilitySchema.parse(JSON.parse(account.visibility ?? "{}")),
        shared: account.public_profile === 1,
      },
      preferences: decodeStoredAccountPreferences(account.preferences),
      cosmetics: selection,
      uploadedProfilePicture: picture
        ? {
            encoding: "base64",
            mime: "image/png",
            content: base64(new Uint8Array(await picture.arrayBuffer())),
          }
        : null,
      excluded: [
        "Passwords and credential material",
        "Other players’ private data",
        "Confidential moderator notes",
      ],
    };
  }

  const primary = () => binding.withSession("first-primary");

  async function build(userId: string, key: string, start: Date) {
    const header = await readHeader(userId);
    if (!header) throw new Error("Account no longer available.");
    const db = primary();
    const buffer = new Uint8Array(partSize);
    const metadata = {
      httpMetadata: { contentType: "application/json", cacheControl: "no-store" },
    };
    const encoder = new TextEncoder();
    let used = 0;
    let size = 0;
    let multipart: R2MultipartUpload | undefined;
    const parts: R2UploadedPart[] = [];
    async function flush(bytes: Uint8Array<ArrayBuffer>) {
      const upload = (multipart ??= await bucket.createMultipartUpload(key, metadata));
      parts.push(await upload.uploadPart(parts.length + 1, bytes));
    }
    async function emit(chunk: string) {
      const encoded = encoder.encode(chunk);
      size += encoded.length;
      if (size > maxBytes) throw new ExportTooLarge();
      for (let offset = 0; offset < encoded.length;) {
        const copied = Math.min(buffer.length - used, encoded.length - offset);
        buffer.set(encoded.subarray(offset, offset + copied), used);
        used += copied;
        offset += copied;
        if (used === buffer.length) {
          await flush(buffer);
          used = 0;
        }
      }
    }
    try {
      await emit(JSON.stringify({ ...header, generatedAt: start.toISOString() }).slice(0, -1));
      let pages = 0;
      for (const [label, query] of Object.entries(datasets)) {
        const rowid = datasetCursors[label] ?? "rowid";
        const [source = ""] = query.split(" ORDER BY ", 1);
        const paged =
          source.replace(/^SELECT /, "SELECT " + rowid + " AS _export_cursor, ") +
          " AND " +
          rowid +
          ">?2 ORDER BY " +
          rowid +
          " LIMIT " +
          pageSize;
        await emit("," + JSON.stringify(label) + ":[");
        let cursor = 0;
        let first = true;
        while (true) {
          if (++pages > maxPages) throw new ExportTooLarge();
          const page = await db
            .prepare(paged)
            .bind(userId, cursor)
            .all<{ _export_cursor: number; [column: string]: unknown }>();
          for (const row of page.results) {
            const { _export_cursor, ...safeFields } = row;
            cursor = _export_cursor;
            await emit((first ? "" : ",") + JSON.stringify(safeFields));
            first = false;
          }
          if (page.results.length < pageSize) break;
        }
        await emit("]");
      }
      await emit("}");
      if (multipart) {
        if (used) await flush(buffer.subarray(0, used));
        return (await multipart.complete(parts)).uploaded;
      }
      const completed = await bucket.put(key, buffer.subarray(0, used), metadata);
      if (!completed) throw new Error("Could not write export.");
      return completed.uploaded;
    } catch (error) {
      if (multipart) await multipart.abort().catch(() => undefined);
      throw error;
    }
  }

  return {
    async enqueue(userId: string, at: number) {
      const result = await primary()
        .prepare(
          `INSERT INTO account_export_jobs(user_id,id,state,available_at)
        SELECT ?1,?2,'queued',?3 WHERE ${active}
        ON CONFLICT(user_id) DO UPDATE SET id=excluded.id,state='queued',attempts=0,
        available_at=excluded.available_at,lease=NULL,object_id=NULL,expires_at=NULL,failure=NULL
        WHERE (account_export_jobs.state IN ('ready','failed')
        AND (account_export_jobs.expires_at IS NULL OR account_export_jobs.expires_at<=?3))
        OR (account_export_jobs.state='running' AND account_export_jobs.attempts>=3 AND account_export_jobs.available_at<=?3)`,
        )
        .bind(userId, crypto.randomUUID(), at)
        .run();
      return result.meta.changes === 1;
    },

    async status(userId: string, at: number) {
      const row = await primary()
        .prepare(
          "SELECT state,expires_at,object_id,failure,attempts,available_at FROM account_export_jobs WHERE user_id=?1",
        )
        .bind(userId)
        .first<JobStatus & { attempts: number; available_at: number }>();
      if (!row || (row.state === "ready" && (!row.expires_at || row.expires_at <= at)))
        return { state: "idle" } as const;
      if (row.state === "ready" && row.expires_at)
        return { state: "ready", expiresAt: new Date(row.expires_at).toISOString() } as const;
      if (
        row.state === "failed" ||
        (row.state === "running" && row.attempts >= maxAttempts && row.available_at <= at)
      )
        return { state: "failed", reason: row.failure ?? "retry" } as const;
      return { state: "pending", startable: row.available_at <= at } as const;
    },

    async process(userId?: string) {
      const db = primary();
      const now = Date.now();
      const lease = crypto.randomUUID();
      const job = await db
        .prepare(
          `UPDATE account_export_jobs SET state='running',attempts=attempts+1,lease=?2,available_at=?3
         WHERE user_id=(SELECT j.user_id FROM account_export_jobs j
         WHERE (?4 IS NULL OR j.user_id=?4) AND j.state IN ('queued','running') AND j.available_at<=?1 AND j.attempts<?5
         AND EXISTS(SELECT 1 FROM auth_identities a WHERE a.user_id=j.user_id AND a.email_verified_at IS NOT NULL)
         AND NOT EXISTS(SELECT 1 FROM account_deletion_requests d WHERE d.user_id=j.user_id AND d.cancelled_at IS NULL)
         ORDER BY j.available_at,j.user_id LIMIT 1) RETURNING user_id,lease,attempts`,
        )
        .bind(now, lease, now + leaseMs, userId ?? null, maxAttempts)
        .first<Claimed>();
      if (!job) return false;
      const key = privateExportJobKey(await privateExportDigest(job.user_id), job.lease);
      try {
        const uploadedAt = await build(job.user_id, key, new Date(now));
        const result = await db
          .prepare(
            `UPDATE account_export_jobs SET state='ready',lease=NULL,object_id=?2,expires_at=?3
          WHERE user_id=?1 AND state='running' AND lease=?2 AND ${active}`,
          )
          .bind(job.user_id, job.lease, uploadedAt.getTime() + exportLifetimeMs)
          .run();
        if (!result.meta.changes) await bucket.delete(key);
      } catch (error) {
        await bucket.delete(key).catch(() => undefined);
        const size = error instanceof ExportTooLarge;
        await db
          .prepare(
            `UPDATE account_export_jobs SET state=?3,lease=NULL,available_at=?4,failure=?5
           WHERE user_id=?1 AND state='running' AND lease=?2`,
          )
          .bind(
            job.user_id,
            job.lease,
            size || job.attempts >= maxAttempts ? "failed" : "queued",
            Date.now() + 15_000,
            size ? "too-large" : "retry",
          )
          .run();
      }
      return true;
    },

    async download(userId: string, now: Date) {
      const digest = await privateExportDigest(userId);
      const row = await primary()
        .prepare(
          "SELECT object_id FROM account_export_jobs WHERE user_id=? AND state='ready' AND expires_at>?",
        )
        .bind(userId, now.getTime())
        .first<string>("object_id");
      if (row) return bucket.get(privateExportJobKey(digest, row));
      // Existing downloads keep working until their original deadline.
      const legacy = await bucket.get(privateExportKey(digest));
      if (!legacy) return null;
      const expiresAt = Number(legacy.customMetadata?.expiresAt);
      if (!Number.isSafeInteger(expiresAt) || expiresAt <= now.getTime()) {
        await legacy.body.cancel();
        return null;
      }
      return legacy;
    },
  };
}
