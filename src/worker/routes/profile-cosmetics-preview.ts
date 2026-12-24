import {
  cleanProfilePicturePng,
  readBoundedProfilePicture,
} from "@/worker/lib/profile-picture-png";
import { z } from "zod";
import {
  equipProfileCosmetic,
  findProfileCosmetic,
  personalPicture,
} from "@/shared/schemas/profile-cosmetics";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { createProfileCosmeticStore } from "@/worker/database/profile-cosmetics";
import { readLoopbackAuthOrigin } from "@/worker/lib/auth/preview-origin";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";

export const profileCosmeticsBase = "/api/v1/account/cosmetics-preview";
export const profileCosmeticActions = ["read", "equip", "purchase", "upload"] as const;
type Action = (typeof profileCosmeticActions)[number] | "asset";
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const empty = (status: number) => new Response(null, { status, headers });
const purchase = z.strictObject({ id: z.string().max(48) });

export async function handleProfileCosmeticsPreview(
  action: Action,
  request: Request,
  env: Env,
  environment: AppEnvironment,
  assetId?: string,
) {
  const vars = env as unknown as Record<string, unknown>;
  const origin = await readAuthPreviewOrigin(
    request,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const target = new URL(request.url);
  if (
    (environment !== "development" && environment !== "test") ||
    vars.AUTH_PROFILE_COSMETIC_PREVIEW_ENABLED !== "true" ||
    !origin ||
    target.origin !== origin ||
    !env.DB ||
    !env.PROFILE_MEDIA
  )
    return empty(404);
  if (request.method !== (action === "asset" ? "GET" : "POST")) return empty(405);
  if (target.search) return empty(400);
  if (action !== "asset") {
    if (request.headers.get("Origin") !== origin) return empty(403);
    if (
      request.headers.get("Content-Type")?.split(";")[0] !==
      (action === "upload" ? "image/png" : "application/json")
    )
      return empty(400);
  }
  const token = readWebAuthCookie(request);
  if (!token) return empty(401);
  try {
    const session = await createAuthWebSessionStore(env.DB).findActive(token, new Date());
    if (!session) return empty(401);
    const store = createProfileCosmeticStore(env.DB, env.PROFILE_MEDIA);
    if (action === "asset") {
      const item = assetId && findProfileCosmetic(assetId);
      const object =
        assetId === personalPicture
          ? await store.picture(session.userId)
          : item
            ? await store.asset(item)
            : null;
      return object
        ? new Response(object.body, {
            headers: {
              ...headers,
              "Content-Type": "image/png",
              "Content-Security-Policy": "sandbox; default-src 'none'",
            },
          })
        : empty(404);
    }
    const sandbox =
      !!readLoopbackAuthOrigin(origin) &&
      vars.AUTH_PROFILE_COSMETIC_TEST_PURCHASES_ENABLED === "true";
    if (action === "read") {
      if (sandbox) await store.openPreviewWallet(session.userId);
    } else {
      if (
        !(await verifyBrowserSessionCsrf(
          token,
          request.headers.get("X-CSRF-Token"),
          "profile-cosmetics",
        ))
      )
        return empty(403);
      if (action === "upload") {
        const provided = await readBoundedProfilePicture(request.body);
        const png = provided && (await cleanProfilePicturePng(provided));
        if (!png) return empty(415);
        await store.upload(session.userId, png);
      } else if (action === "equip") {
        const input: unknown = await request.json().catch(() => null);
        const cmd = equipProfileCosmetic.safeParse(input);
        if (!cmd.success) return empty(400);
        const result = await store.equip(session.userId, cmd.data.slot, cmd.data.id);
        if (result === "invalid") return empty(400);
        if (result === "locked") return empty(403);
        if (result === "missing") return empty(503);
        if (result === "conflict") return empty(409);
      } else {
        if (!sandbox) return empty(404);
        const parsed = purchase.safeParse(await request.json().catch(() => null));
        const item = parsed.success && findProfileCosmetic(parsed.data.id);
        if (!item) return empty(400);
        const result = await store.purchasePreview(session.userId, item);
        if (result === "missing") return empty(503);
        if (result === "insufficient") return empty(402);
      }
    }
    return Response.json(
      {
        ...(await store.status(session.userId)),
        purchasesEnabled: sandbox,
        csrfToken: await browserSessionCsrf(token, "profile-cosmetics"),
      },
      { headers },
    );
  } catch {
    return empty(503);
  }
}
