import { campaignSyncScopeSchema } from "@/shared/schemas/campaign-sync";
import { campaignSocketPath } from "@/shared/schemas/campaign-live";
import { createCampaignPersistenceStore } from "@/worker/database/campaign-persistence";
import { sessionArgs } from "@/worker/database/authorization";
import { readLoopbackAuthOrigin } from "@/worker/lib/auth/preview-origin";
import { readWebAuthCookie } from "@/worker/lib/auth/session-csrf";
import type { RequestContext } from "@/worker/lib/request/context";

export type CampaignLiveEnv = Partial<Env> & { CAMPAIGN_LIVE?: DurableObjectNamespace };
const denied = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });

function binding(env: CampaignLiveEnv) {
  const flags = env as Record<string, unknown>;
  if (
    (flags.APP_ENV !== "development" && flags.APP_ENV !== "test") ||
    flags.AUTH_CAMPAIGN_LIVE_LOCAL_ENABLED !== "true" ||
    flags.AUTH_PRODUCT_ROUTES_ENABLED !== "true" ||
    flags.AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED !== "true"
  )
    return;
  return env.CAMPAIGN_LIVE;
}

export async function acceptCampaignLive(
  request: Request,
  env: CampaignLiveEnv,
): Promise<Response | undefined> {
  const url = new URL(request.url);
  if (url.pathname !== campaignSocketPath) return;
  const namespace = binding(env);
  const origin = readLoopbackAuthOrigin((env as Record<string, unknown>).AUTH_OAUTH_PREVIEW_ORIGIN);
  if (!namespace || !env.DB || !origin || url.origin !== origin) return denied(404);
  if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
    return denied(426);
  if (request.headers.get("Origin") !== origin || request.headers.has("Authorization"))
    return denied(403);
  const cookie = readWebAuthCookie(request);
  const now = new Date();
  const args = cookie ? await sessionArgs(cookie, now) : null;
  if (!args) return denied(401);
  const raw = Object.fromEntries(url.searchParams);
  if (Object.keys(raw).length !== url.searchParams.size) return denied(400);
  const scope = campaignSyncScopeSchema.safeParse(raw);
  if (!scope.success) return denied(400);
  const marker = await createCampaignPersistenceStore(env.DB).readSyncMarkerByHash(
    args[0],
    scope.data,
    now,
  );
  if (!marker) return denied(404);
  const stub = namespace.get(namespace.idFromName(scope.data.campaignId));
  return stub.fetch("https://campaign-live.internal/connect", {
    headers: {
      Upgrade: "websocket",
      "X-Sync-Session": args[0],
      "X-Sync-Scope": JSON.stringify(scope.data),
      "X-Sync-Marker": marker.marker,
    },
  });
}

export function publishCampaignLive(
  ctx: RequestContext,
  campaignId: string,
  target?: "campaign" | { characterId: string },
) {
  const ns = binding(ctx.env);
  if (!ns || !ctx.executionCtx) return;
  const task = Promise.resolve()
    .then(() =>
      ns.get(ns.idFromName(campaignId)).fetch("https://campaign-live.internal/publish", {
        method: "POST",
        body: JSON.stringify({ campaignId, target: target ?? null }),
      }),
    )
    .catch(() => undefined);
  ctx.executionCtx.waitUntil(task);
}
