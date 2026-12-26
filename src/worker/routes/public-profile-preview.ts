import { z } from "zod";
import {
  accountUsernameSchema,
  profileFieldsSchema,
  profileVisibilitySchema,
  projectPublicProfile,
} from "@/shared/schemas/account-profile";
import { cosmeticSlotSchema, findProfileCosmetic } from "@/shared/schemas/profile-cosmetics";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { createProfileCosmeticStore } from "@/worker/database/profile-cosmetics";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";

export const publicProfilesPreviewBase = "/api/v1/profiles-preview";
export const profileBlockingPreviewBase = "/api/v1/account/profile-blocking";
export const profileBlockingActions = ["read", "block", "unblock"] as const;
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const empty = (status: number) => new Response(null, { headers, status });
const purpose = "profile-blocking";
const block = z.strictObject({ username: accountUsernameSchema });
const unblock = z.strictObject({ blockId: z.uuid() });
const flags = "SELECT enabled FROM feature_flag_changes WHERE key=? ORDER BY revision DESC LIMIT 1";
const noBlocks = `NOT EXISTS(SELECT 1 FROM profile_blocks b WHERE
  (b.blocker_id=? AND b.blocked_id=p.user_id) OR
  (b.blocker_id=p.user_id AND b.blocked_id=?))`;

async function previewOrigin(request: Request, env: Env, environment: AppEnvironment) {
  if (environment !== "development" && environment !== "test") return null;
  const vars = env as unknown as Record<string, unknown>;
  const expected = await readAuthPreviewOrigin(
    request,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const url = new URL(request.url);
  return vars.AUTH_PUBLIC_PROFILE_PREVIEW_ENABLED === "true" &&
    expected &&
    url.origin === expected &&
    !url.search &&
    env.DB
    ? expected
    : null;
}

export async function handleProfileBlocking(
  action: (typeof profileBlockingActions)[number],
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  const origin = await previewOrigin(request, env, environment);
  if (!origin) return empty(404);
  if (request.method !== "POST") return empty(405);
  if (request.headers.get("Origin") !== origin) return empty(403);
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") return empty(400);
  const token = readWebAuthCookie(request);
  if (!token) return empty(401);
  try {
    const session = await createAuthWebSessionStore(env.DB).findActive(token, new Date());
    if (!session) return empty(401);
    const db = env.DB.withSession("first-primary");
    if ((await db.prepare(flags).bind("authEmailPassword").first<number>("enabled")) !== 1)
      return empty(404);
    if (action !== "read") {
      if (!(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), purpose)))
        return empty(403);
      const input: unknown = await request.json().catch(() => null);
      if (action === "block") {
        const parsed = block.safeParse(input);
        if (!parsed.success) return empty(400);
        // Do not use the block interface as a directory for private usernames.
        const result = await db
          .prepare(
            `INSERT INTO profile_blocks(blocker_id,blocked_id,block_id,saved_username)
          SELECT ?,p.user_id,?,p.username FROM account_profile_settings p JOIN auth_identities i ON i.user_id=p.user_id
          WHERE p.username=? AND p.user_id<>? AND p.public_profile=1 AND i.email_verified_at IS NOT NULL
          AND NOT EXISTS(SELECT 1 FROM account_deletion_requests d WHERE d.user_id=p.user_id AND d.cancelled_at IS NULL)
          AND (${flags})=1 AND (SELECT count(*) FROM profile_blocks WHERE blocker_id=?)<100
          ON CONFLICT(blocker_id,blocked_id) DO NOTHING`,
          )
          .bind(
            session.userId,
            crypto.randomUUID(),
            parsed.data.username,
            session.userId,
            "publicProfiles",
            session.userId,
          )
          .run();
        if (!result.success) return empty(503);
      } else {
        const parsed = unblock.safeParse(input);
        if (!parsed.success) return empty(400);
        await db
          .prepare("DELETE FROM profile_blocks WHERE blocker_id=? AND block_id=?")
          .bind(session.userId, parsed.data.blockId)
          .run();
      }
    }
    const blocked = await db
      .prepare(
        `SELECT block_id AS id,saved_username AS username FROM profile_blocks
      WHERE blocker_id=? ORDER BY saved_username LIMIT 100`,
      )
      .bind(session.userId)
      .all<{ id: string; username: string }>();
    return Response.json(
      {
        blocked: blocked.results,
        csrfToken: await browserSessionCsrf(token, purpose),
      },
      { headers },
    );
  } catch {
    return empty(503);
  }
}

export async function handlePublicProfile(
  request: Request,
  env: Env,
  environment: AppEnvironment,
  rawUsername: string,
  rawSlot?: string,
) {
  if (!(await previewOrigin(request, env, environment))) return empty(404);
  if (request.method !== "GET") return empty(405);
  const username = accountUsernameSchema.safeParse(rawUsername);
  const slot = rawSlot === undefined ? null : cosmeticSlotSchema.safeParse(rawSlot);
  if (!username.success || (slot && !slot.success)) return empty(404);
  const token = readWebAuthCookie(request);
  if (!token) return empty(404);
  try {
    const web = createAuthWebSessionStore(env.DB);
    const session = await web.findActive(token, new Date());
    if (!session) return empty(404);
    const db = env.DB.withSession("first-primary");
    const lookup = () =>
      db
        .prepare(
          `SELECT p.user_id,p.username,p.profile,p.visibility
      FROM account_profile_settings p JOIN auth_identities i ON i.user_id=p.user_id
      WHERE p.username=? AND p.public_profile=1 AND i.email_verified_at IS NOT NULL
          AND NOT EXISTS(SELECT 1 FROM account_deletion_requests d WHERE d.user_id=p.user_id AND d.cancelled_at IS NULL)
      AND ${noBlocks} AND (${flags})=1 AND (${flags})=1`,
        )
        .bind(username.data, session.userId, session.userId, "publicProfiles", "authEmailPassword")
        .first<{ user_id: string; username: string; profile: string; visibility: string }>();
    const row = await lookup();
    if (!row) return empty(404);
    const fields = profileFieldsSchema.parse(JSON.parse(row.profile));
    const visibility = profileVisibilitySchema.parse(JSON.parse(row.visibility));
    const projected = projectPublicProfile(fields, visibility, {
      profileIsPublic: true,
      publicProfilesEnabled: true,
      blocked: false,
    });
    if (slot?.success) {
      if (!env.PROFILE_MEDIA || visibility[slot.data] !== "public") return empty(404);
      const store = createProfileCosmeticStore(env.DB, env.PROFILE_MEDIA);
      const ids = await store.publicCatalogSelections(row.user_id);
      const id = ids[slot.data];
      const item = id ? findProfileCosmetic(id) : null; // Deliberately excludes personal uploads.
      const object = item?.slot === slot.data ? await store.asset(item) : null;
      const current = await lookup();
      if (
        !current ||
        current.user_id !== row.user_id ||
        profileVisibilitySchema.parse(JSON.parse(current.visibility))[slot.data] !== "public" ||
        !object
      )
        return empty(404);
      return new Response(object.body, {
        headers: {
          ...headers,
          "Content-Type": "image/png",
          "Content-Security-Policy": "sandbox; default-src 'none'",
        },
      });
    }

    const media: string[] = [];
    if (env.PROFILE_MEDIA) {
      const ids = await createProfileCosmeticStore(
        env.DB,
        env.PROFILE_MEDIA,
      ).publicCatalogSelections(row.user_id);
      for (const key of cosmeticSlotSchema.options) {
        const id = ids[key];
        if (id && visibility[key] === "public" && findProfileCosmetic(id)?.slot === key)
          media.push(key);
      }
      // Avoid returning an earlier projection after an R2 read if privacy changed.
      const current = await lookup();
      if (
        !current ||
        current.user_id !== row.user_id ||
        current.visibility !== row.visibility ||
        current.profile !== row.profile
      )
        return empty(404);
    }
    return Response.json({ username: row.username, fields: projected, media }, { headers });
  } catch {
    return empty(503);
  }
}
