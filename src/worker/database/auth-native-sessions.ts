import {
  campaignSyncStateSchema,
  nativeCampaignSyncListSchema,
  type NativeCampaignSyncRequest,
} from "@/shared/schemas/campaign-sync";
import {
  campaignRelease,
  characterRelease,
  requireReleaseFlags,
} from "@/worker/database/authorization-release";
import {
  accountPreferencePatchSchema,
  decodeStoredAccountPreferences,
} from "@/shared/schemas/account-profile";
import { nonStaffNativeFamily } from "@/worker/database/auth-session-policy";
import {
  authTokenPattern,
  createOpaqueAuthToken,
  hashOpaqueAuthToken,
} from "@/worker/lib/auth/opaque-token";

export const nativeAccessLifetime = 900_000;
export const nativeFamilyLifetime = 2_592_000_000;
const clientPattern = /^[A-Za-z0-9._-]{1,64}$/;
const familyActive =
  "f.client_id = ? AND f.revoked_at IS NULL AND f.created_at <= ? AND f.expires_at > ?";
const identityActive =
  " AND EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id = f.user_id AND i.email_verified_at IS NOT NULL)" +
  nonStaffNativeFamily;
const activeAccessScope =
  "t.access_hash = ? AND t.refresh_used_at IS NULL AND t.created_at <= ? AND t.access_expires_at > ? AND " +
  familyActive +
  identityActive;
// Until native session families carry authenticator proof, do not use them
// to retrieve or change preferences for an account protected by MFA.
const nativePreferenceScope =
  activeAccessScope +
  " AND NOT EXISTS (SELECT 1 FROM auth_totp_factors m WHERE m.user_id=f.user_id AND m.confirmed_at IS NOT NULL)";

async function accessParameters(accessToken: string, clientId: string, now: Date) {
  const at = now.getTime();
  if (
    !authTokenPattern.test(accessToken) ||
    !clientPattern.test(clientId) ||
    !Number.isSafeInteger(at) ||
    at <= 0
  )
    return null;
  return [await hashOpaqueAuthToken(accessToken), at, at, clientId, at, at] as const;
}

export async function createNativeTokenMaterial() {
  const accessToken = createOpaqueAuthToken();
  const refreshToken = createOpaqueAuthToken();
  const [accessHash, refreshHash] = await Promise.all(
    [accessToken, refreshToken].map(hashOpaqueAuthToken),
  );
  return { accessToken, refreshToken, accessHash, refreshHash, id: crypto.randomUUID() };
}

/** Private native session storage. Clients must serialize refresh per family:
 * reuse of an already-rotated credential revokes all tokens in that family. */
export function createAuthNativeSessionStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  return {
    async findActive(accessToken: string, clientId: string, now: Date) {
      const params = await accessParameters(accessToken, clientId, now);
      if (!params) return null;
      return primary()
        .prepare(
          "SELECT f.id AS familyId, f.user_id AS userId FROM auth_native_session_tokens t " +
            "JOIN auth_native_session_families f ON f.id = t.family_id WHERE " +
            activeAccessScope,
        )
        .bind(...params)
        .first<{ familyId: string; userId: string }>();
    },

    async campaignSync(
      accessToken: string,
      clientId: string,
      request: NativeCampaignSyncRequest,
      now: Date,
      mode: "local" | "hosted-synthetic" = "local",
    ) {
      const params = await accessParameters(accessToken, clientId, now);
      if (!params) return null;
      const at = params[1];
      const source =
        " FROM auth_native_session_tokens t JOIN auth_native_session_families f ON f.id=t.family_id";
      const membership =
        " JOIN campaign_members m ON m.user_id=f.user_id AND m.joined_at<=?" +
        " JOIN campaigns c ON c.id=m.campaign_id AND c.deleted_at IS NULL" +
        " JOIN campaign_rulesets p ON p.campaign_id=c.id";
      const ownCharacter =
        " JOIN characters ch ON ch.campaign_id=c.id AND ch.owner_id=f.user_id AND ch.deleted_at IS NULL";
      // Hosted sync is a separate dev-only pilot. Only synthetic subjects
      // and their explicitly staged campaigns qualify; public flags stay off.
      const hosted = mode === "hosted-synthetic";
      const allowed =
        " WHERE " +
        nativePreferenceScope +
        (hosted
          ? " AND substr(f.user_id,1,12)='android-dev-' AND length(f.user_id)=76 AND substr(f.user_id,13) NOT GLOB '*[^0-9a-f]*'"
          : "");
      const pilot = hosted ? " AND substr(c.id,1,9)='dev-sync-' AND c.owner_id=f.user_id" : "";
      const db = primary();
      if (request.kind === "list-campaigns" || request.kind === "list-characters") {
        const characters = request.kind === "list-characters";
        const flags = hosted ? [] : characters ? characterRelease : campaignRelease;
        const field = characters ? "ch" : "c";
        const [authorized, rows] = await db.batch<{ id: string; name: string }>([
          db
            .prepare("SELECT 1" + source + allowed + requireReleaseFlags(flags))
            .bind(...params, ...flags),
          db
            .prepare(
              "SELECT " +
                field +
                ".id," +
                field +
                ".name" +
                source +
                membership +
                (characters
                  ? ownCharacter + " JOIN character_sheets sh ON sh.character_id=ch.id"
                  : "") +
                allowed +
                requireReleaseFlags(flags) +
                pilot +
                (characters ? " AND c.id=?" : "") +
                " ORDER BY " +
                field +
                ".name," +
                field +
                ".id LIMIT 51",
            )
            .bind(at, ...params, ...flags, ...(characters ? [request.campaignId] : [])),
        ]);
        if (!authorized?.results.length || !rows) return null;

        return nativeCampaignSyncListSchema.parse({
          items: rows.results.slice(0, 50),
          hasMore: rows.results.length > 50,
        });
      }

      const characters = request.kind === "character";
      const flags = hosted ? [] : characters ? characterRelease : campaignRelease;
      const row = await db
        .prepare(
          (characters
            ? "SELECT f.user_id AS viewer,sh.revision,sh.saved_at AS savedAt"
            : "SELECT f.user_id AS viewer,c.updated_at AS updatedAt,c.owner_id=f.user_id AS owner," +
              " coalesce(w.revision,0) AS worldRevision,p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion") +
            source +
            membership +
            (characters
              ? ownCharacter + " JOIN character_sheets sh ON sh.character_id=ch.id"
              : " LEFT JOIN campaign_worlds w ON w.campaign_id=c.id") +
            allowed +
            requireReleaseFlags(flags) +
            pilot +
            " AND c.id=?" +
            (characters ? " AND ch.id=?" : ""),
        )
        .bind(
          at,
          ...params,
          ...flags,
          request.campaignId,
          ...(characters ? [request.characterId] : []),
        )
        .first();
      return row
        ? campaignSyncStateSchema.parse({
            version: 1,
            marker: await hashOpaqueAuthToken(JSON.stringify([1, request, row])),
          })
        : null;
    },

    async readPreferences(accessToken: string, clientId: string, now: Date) {
      const params = await accessParameters(accessToken, clientId, now);
      if (!params) return null;
      const row = await primary()
        .prepare(
          `SELECT p.preferences FROM auth_native_session_tokens t
          JOIN auth_native_session_families f ON f.id = t.family_id
          LEFT JOIN account_profile_settings p ON p.user_id = f.user_id
          WHERE ${nativePreferenceScope}`,
        )
        .bind(...params)
        .first<{ preferences: string | null }>();
      return row ? decodeStoredAccountPreferences(row.preferences) : null;
    },

    async updatePreferences(accessToken: string, clientId: string, rawPatch: unknown, now: Date) {
      const params = await accessParameters(accessToken, clientId, now);
      const patch = accountPreferencePatchSchema.safeParse(rawPatch);
      if (!params || !patch.success) return null;
      const row = await primary()
        .prepare(
          `INSERT INTO account_profile_settings(user_id, preferences)
          SELECT f.user_id, ? FROM auth_native_session_tokens t
          JOIN auth_native_session_families f ON f.id = t.family_id WHERE ${nativePreferenceScope}
          ON CONFLICT(user_id) DO UPDATE SET
            preferences = json_patch(account_profile_settings.preferences, excluded.preferences)
          RETURNING preferences`,
        )
        .bind(JSON.stringify(patch.data), ...params)
        .first<{ preferences: string }>();
      return row ? decodeStoredAccountPreferences(row.preferences) : null;
    },

    async refresh(refreshToken: string, clientId: string, now: Date) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(refreshToken) ||
        !clientPattern.test(clientId) ||
        !Number.isSafeInteger(at) ||
        at <= 0
      )
        return null;
      const [digest, next] = await Promise.all([
        hashOpaqueAuthToken(refreshToken),
        createNativeTokenMaterial(),
      ]);
      const claim = crypto.randomUUID();
      const db = primary();
      const [used, successor] = await db.batch([
        db
          .prepare(
            "UPDATE auth_native_session_tokens SET refresh_used_at = ?, rotation_id = ? WHERE refresh_hash = ? " +
              "AND refresh_used_at IS NULL AND created_at <= ? AND EXISTS (" +
              "SELECT 1 FROM auth_native_session_families f WHERE f.id = auth_native_session_tokens.family_id AND " +
              familyActive +
              identityActive +
              ")",
          )
          .bind(at, claim, digest, at, clientId, at, at),
        db
          .prepare(
            "INSERT INTO auth_native_session_tokens (id,family_id,access_hash,refresh_hash,created_at,access_expires_at) " +
              "SELECT ?, f.id, ?, ?, ?, min(?, f.expires_at) FROM auth_native_session_tokens t " +
              "JOIN auth_native_session_families f ON f.id = t.family_id WHERE t.refresh_hash = ? AND t.rotation_id = ? " +
              "RETURNING access_expires_at",
          )
          .bind(
            next.id,
            next.accessHash,
            next.refreshHash,
            at,
            at + nativeAccessLifetime,
            digest,
            claim,
          ),
        db
          .prepare(
            "UPDATE auth_native_session_families SET revoked_at = max(?, created_at) WHERE client_id = ? AND revoked_at IS NULL " +
              "AND created_at <= ? AND expires_at > ? AND id = (SELECT family_id FROM auth_native_session_tokens " +
              "WHERE refresh_hash = ? AND refresh_used_at IS NOT NULL AND refresh_used_at <= ? AND rotation_id <> ?)",
          )
          .bind(at, clientId, at, at, digest, at, claim),
      ]);
      const row = successor.results[0] as { access_expires_at?: number } | undefined;
      return used.meta.changes === 1 && successor.meta.changes === 1 && row?.access_expires_at
        ? {
            accessToken: next.accessToken,
            refreshToken: next.refreshToken,
            accessExpiresAt: new Date(row.access_expires_at),
          }
        : null;
    },

    async revokeFamily(userId: string, familyId: string, now: Date) {
      const at = now.getTime();
      if (!Number.isSafeInteger(at) || at <= 0) return false;
      const { meta } = await primary()
        .prepare(
          "UPDATE auth_native_session_families SET revoked_at = max(?, created_at) WHERE user_id = ? AND id = ? AND revoked_at IS NULL",
        )
        .bind(at, userId, familyId)
        .run();
      return meta.changes === 1;
    },
  };
}
