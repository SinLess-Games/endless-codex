import { z } from "zod";
import {
  accountPreferencePatchSchema,
  accountUsernameSchema,
  decodeStoredAccountPreferences,
  profileFieldsSchema,
  profileVisibilitySchema,
} from "@/shared/schemas/account-profile";
import type { AppEnvironment } from "@/worker/config/environment";
import { webSessionMfaScope } from "@/worker/database/auth-session-policy";
import { authTokenPattern, hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";

export const ACCOUNT_PROFILE_PREVIEW_BASE = "/api/v1/account/profile-preview";
export const accountProfilePreviewActions = ["read", "update", "preferences"] as const;
const purpose = "account-profile-preview";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const empty = (status: number) => new Response(null, { status, headers });
const visibilityPatchSchema = z.strictObject({
  displayName: z.enum(["private", "public"]).optional(),
  biography: z.enum(["private", "public"]).optional(),
  pronouns: z.enum(["private", "public"]).optional(),
  picture: z.enum(["private", "public"]).optional(),
  frame: z.enum(["private", "public"]).optional(),
  banner: z.enum(["private", "public"]).optional(),
});
const patchSchema = z
  .strictObject({
    username: accountUsernameSchema.optional(),
    publicProfile: z.boolean().optional(),
    profile: profileFieldsSchema.optional(),
    visibility: visibilityPatchSchema.optional(),
    preferences: accountPreferencePatchSchema.optional(),
  })
  .refine(
    (patch) =>
      patch.username !== undefined ||
      patch.publicProfile !== undefined ||
      [patch.profile, patch.visibility, patch.preferences].some(
        (value) => value && Object.keys(value).length > 0,
      ),
  );

type SettingsRow = {
  username: string | null;
  public_profile: number | null;
  profile: string | null;
  visibility: string | null;
  preferences: string | null;
};
const scope = `s.token_hash = ? AND s.expires_at > ? AND s.revoked_at IS NULL
  AND i.email_verified_at IS NOT NULL AND (${webSessionMfaScope("s")})
  AND (SELECT enabled FROM feature_flag_changes WHERE key = 'authEmailPassword'
    ORDER BY revision DESC LIMIT 1) = 1`;

export async function handleAccountProfilePreview(
  action: (typeof accountProfilePreviewActions)[number],
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  if (environment !== "development" && environment !== "test") return empty(404);
  const vars = env as unknown as Record<string, unknown> | undefined;
  const origin = await readAuthPreviewOrigin(
    request,
    vars?.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars?.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const target = new URL(request.url);
  if (
    vars?.AUTH_ACCOUNT_PROFILE_PREVIEW_ENABLED !== "true" ||
    !origin ||
    target.origin !== origin ||
    !env.DB
  )
    return empty(404);
  if (request.method !== "POST") return empty(405);
  if (request.headers.get("Origin") !== origin) return empty(403);
  if (
    target.search ||
    request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return empty(400);
  const token = readWebAuthCookie(request);
  if (!token || !authTokenPattern.test(token)) return empty(401);

  try {
    const db = env.DB.withSession("first-primary");
    const hash = await hashOpaqueAuthToken(token);
    let row: SettingsRow | null;
    if (action === "update") {
      if (!(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), purpose)))
        return empty(403);
      const parsed = patchSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return empty(400);
      const patch = parsed.data;
      // Merge against current state at write time, never a stale client snapshot.
      // The write itself checks current session validity and MFA.
      row = await db
        .prepare(
          `INSERT INTO account_profile_settings (user_id, profile, visibility, preferences, username, public_profile)
        SELECT s.user_id, ?, ?, ?, ?, ? FROM auth_web_sessions s JOIN auth_identities i ON i.user_id = s.user_id
        WHERE ${scope}
        ON CONFLICT(user_id) DO UPDATE SET
          profile = json_patch(account_profile_settings.profile, excluded.profile),
          visibility = json_patch(account_profile_settings.visibility, excluded.visibility),
          preferences = json_patch(account_profile_settings.preferences, excluded.preferences),
          username = coalesce(excluded.username, account_profile_settings.username),
          public_profile = coalesce(excluded.public_profile, account_profile_settings.public_profile)
        RETURNING profile, visibility, preferences, username, public_profile`,
        )
        .bind(
          JSON.stringify(patch.profile ?? {}),
          JSON.stringify(patch.visibility ?? {}),
          JSON.stringify(patch.preferences ?? {}),
          patch.username ?? null,
          patch.publicProfile === undefined ? null : Number(patch.publicProfile),
          hash,
          Date.now(),
        )
        .first<SettingsRow>();
    } else {
      row = await db
        .prepare(
          `SELECT p.profile, p.visibility, p.preferences, p.username, p.public_profile
        FROM auth_web_sessions s JOIN auth_identities i ON i.user_id = s.user_id
        LEFT JOIN account_profile_settings p ON p.user_id = s.user_id WHERE ${scope}`,
        )
        .bind(hash, Date.now())
        .first<SettingsRow>();
    }
    if (!row) return empty(401);
    const preferences = decodeStoredAccountPreferences(row.preferences);
    if (action === "preferences") return Response.json(preferences, { headers });
    return Response.json(
      {
        csrfToken: await browserSessionCsrf(token, purpose),
        username: row.username,
        publicProfile: row.public_profile === 1,
        profile: profileFieldsSchema.parse(JSON.parse(row.profile ?? "{}")),
        visibility: profileVisibilitySchema.parse(JSON.parse(row.visibility ?? "{}")),
        preferences,
      },
      { headers },
    );
  } catch (error) {
    if (
      action === "update" &&
      error instanceof Error &&
      error.message.includes("UNIQUE constraint failed") &&
      error.message.includes("account_profile_username_unique")
    )
      return empty(409);
    return empty(503);
  }
}
