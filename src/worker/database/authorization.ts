import { requireReleaseFlags } from "@/worker/database/authorization-release";
import type { FeatureFlagKey } from "@/shared/schemas/feature-flags";
import { webSessionMfaScope } from "@/worker/database/auth-session-policy";
import { authTokenPattern, hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import {
  allowsCampaignAction,
  allowsStaffAction,
  campaignDelegations,
} from "@/worker/lib/authorization/policy";

export const authenticated =
  " FROM auth_web_sessions s JOIN auth_identities i ON i.user_id = s.user_id " +
  " LEFT JOIN auth_totp_factors f ON f.user_id = s.user_id AND f.confirmed_at IS NOT NULL ";
export const eligible =
  " WHERE s.token_hash = ? AND s.created_at <= ? AND s.expires_at > ? " +
  "AND s.revoked_at IS NULL AND i.email_verified_at IS NOT NULL AND i.email_verified_at <= ? " +
  "AND " +
  webSessionMfaScope("s");
const mfa = "CASE WHEN f.factor_id = s.mfa_verified_factor_id THEN 1 ELSE 0 END AS mfa_verified";
export const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
type StaffRow = { user_id: string; mfa_verified: number; role: string };
type CampaignRow = {
  user_id: string;
  mfa_verified: number;
  id: string;
  name: string;
  owner_id: string;
  assistant_id: string | null;
  custom_permissions: number | null;
  custom_name: string | null;
  permission: string | null;
};

export async function sessionArgs(token: string, now: Date) {
  const at = now.getTime();
  if (!authTokenPattern.test(token) || !Number.isSafeInteger(at) || at <= 0) return null;
  return [await hashOpaqueAuthToken(token), at, at, at] as const;
}

/** Private, fail-closed reads. Every operation starts at the primary and joins
 * session, membership and grants in a single statement. Never cache results
 * for use in a later write. A mutation must recheck authority in its transaction. */
export function createAuthorizationStore(binding: D1Database) {
  async function checkCampaign(
    token: string,
    campaignId: string,
    action: string,
    now: Date,
    targetUserId?: string,
    flags: readonly FeatureFlagKey[] = [],
  ) {
    if (
      !idPattern.test(campaignId) ||
      (targetUserId !== undefined && !idPattern.test(targetUserId))
    )
      return null;
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const at = args[1];
    const result = await binding
      .withSession("first-primary")
      .prepare(
        "SELECT s.user_id, " +
          mfa +
          ", c.id, c.name, c.owner_id, a.user_id AS assistant_id, g.permission, r.permissions AS custom_permissions, r.name AS custom_name" +
          authenticated +
          " JOIN campaign_members m ON m.user_id = s.user_id AND m.campaign_id = ? AND m.joined_at <= ?" +
          " JOIN campaigns c ON c.id = m.campaign_id AND c.deleted_at IS NULL" +
          " LEFT JOIN campaign_assistant_roles a ON a.campaign_id = c.id AND a.user_id = m.user_id AND a.appointed_at <= ?" +
          " LEFT JOIN campaign_assistant_grants g ON g.campaign_id = a.campaign_id AND g.user_id = a.user_id AND g.granted_at BETWEEN a.appointed_at AND ?" +
          " LEFT JOIN campaign_custom_assignments ca ON ca.campaign_id = c.id AND ca.user_id = m.user_id" +
          " LEFT JOIN campaign_custom_roles r ON r.campaign_id = ca.campaign_id AND r.id = ca.role_id" +
          eligible +
          requireReleaseFlags(flags),
      )
      .bind(campaignId, at, at, at, ...args, ...flags)
      .all<CampaignRow>();
    const row = result.results[0];
    if (!row) return null;
    const current = { id: row.id, ownerId: row.owner_id };
    const userId = row.user_id;
    const role =
      row.owner_id === userId
        ? "dungeon-master"
        : row.assistant_id
          ? "assistant-dungeon-master"
          : row.custom_permissions !== null
            ? "custom"
            : "player";
    const grants =
      role === "dungeon-master"
        ? [...campaignDelegations]
        : row.assistant_id
          ? result.results.flatMap(({ permission }) => (permission ? [permission] : []))
          : campaignDelegations.filter((_, i) => ((row.custom_permissions ?? 0) & (1 << i)) !== 0);
    const permitted = allowsCampaignAction(
      { userId, mfaVerified: row.mfa_verified === 1 },
      current,
      { campaignId: row.id, userId, active: true, role, grants },
      action,
      targetUserId,
    );
    return permitted
      ? {
          id: row.id,
          name: row.name,
          role,
          grants,
          nameOfCustomRole: role === "custom" ? row.custom_name : null,
        }
      : null;
  }
  return {
    async allowsStaff(
      token: string,
      action: string,
      now: Date,
      flags: readonly FeatureFlagKey[] = [],
    ) {
      const args = await sessionArgs(token, now);
      if (!args) return false;
      const row = await binding
        .withSession("first-primary")
        .prepare(
          "SELECT s.user_id, " +
            mfa +
            ", a.role" +
            authenticated +
            " JOIN staff_role_assignments a ON a.user_id = s.user_id AND a.revoked_at IS NULL AND a.granted_at < s.created_at" +
            eligible +
            requireReleaseFlags(flags),
        )
        .bind(...args, ...flags)
        .first<StaffRow>();
      return (
        !!row &&
        allowsStaffAction(
          { userId: row.user_id, mfaVerified: row.mfa_verified === 1 },
          { userId: row.user_id, role: row.role, active: true },
          action,
        )
      );
    },
    async allowsCampaign(
      token: string,
      campaignId: string,
      action: string,
      now: Date,
      targetUserId?: string,
    ) {
      return !!(await checkCampaign(token, campaignId, action, now, targetUserId));
    },
    async readCampaign(token: string, campaignId: string, now: Date) {
      const result = await checkCampaign(token, campaignId, "view-campaign", now);
      return result ? { id: result.id, name: result.name } : null;
    },
    async readOwnCampaignAccess(
      token: string,
      campaignId: string,
      now: Date,
      flags: readonly FeatureFlagKey[] = [],
    ) {
      return checkCampaign(token, campaignId, "view-campaign", now, undefined, flags);
    },
  };
}
