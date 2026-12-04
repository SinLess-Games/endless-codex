import { DurableObject } from "cloudflare:workers";
import { z } from "zod";
import { campaignSocketHintSchema } from "@/shared/schemas/campaign-live";
import { campaignSyncScopeSchema } from "@/shared/schemas/campaign-sync";
import { createCampaignPersistenceStore } from "@/worker/database/campaign-persistence";
import type { CampaignLiveEnv } from "@/worker/routes/campaign-live";

const h = z.string().regex(/^[0-9a-f]{64}$/);
const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
const attached = z.strictObject({ tokenHash: h, scope: campaignSyncScopeSchema, marker: h });
const publish = z.strictObject({
  campaignId: key,
  target: z.union([z.literal("campaign"), z.strictObject({ characterId: key }), z.null()]),
});
const hint = JSON.stringify(campaignSocketHintSchema.parse({ version: 1, type: "check" }));

/** Private local prototype. There is no binding in the hosted Worker configuration. */
export class CampaignLiveRoom extends DurableObject<CampaignLiveEnv> {
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/connect") {
      if (this.ctx.getWebSockets().length >= 24) return new Response(null, { status: 429 });
      try {
        const data = attached.parse({
          tokenHash: request.headers.get("X-Sync-Session"),
          scope: JSON.parse(request.headers.get("X-Sync-Scope") ?? "null"),
          marker: request.headers.get("X-Sync-Marker"),
        });
        const [client, server] = Object.values(new WebSocketPair());
        if (!client || !server) return new Response(null, { status: 503 });
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment(data);
        return new Response(null, { status: 101, webSocket: client });
      } catch {
        return new Response(null, { status: 400 });
      }
    }
    if (request.method !== "POST" || path !== "/publish" || !this.env.DB)
      return new Response(null, { status: 404 });
    const change = publish.safeParse(await request.json());
    if (!change.success) return new Response(null, { status: 400 });
    const { campaignId, target } = change.data;
    const store = createCampaignPersistenceStore(this.env.DB);
    // Sends no sheet content, only an invalidation after a primary authorization check.
    for (const ws of this.ctx.getWebSockets()) {
      const entry = attached.safeParse(ws.deserializeAttachment());
      if (!entry.success) {
        ws.close(1008, "Invalid subscription");
        continue;
      }
      const { scope, tokenHash, marker } = entry.data;
      if (
        scope.campaignId !== campaignId ||
        (target === "campaign" && scope.kind !== "campaign") ||
        (target &&
          target !== "campaign" &&
          (scope.kind !== "character" || scope.characterId !== target.characterId))
      )
        continue;
      try {
        const current = await store.readSyncMarkerByHash(tokenHash, scope, new Date());
        if (!current) {
          ws.close(1008, "Access unavailable");
          continue;
        }
        if (current.marker === marker) continue;
        ws.send(hint);
        ws.serializeAttachment({ ...entry.data, marker: current.marker });
      } catch {
        /* The regular sync check covers a missed notification. */
      }
    }
    return new Response(null, { status: 204 });
  }

  webSocketClose(ws: WebSocket, code: number) {
    ws.close(code === 1005 || code === 1006 || code === 1015 ? 1000 : code);
  }

  webSocketMessage(ws: WebSocket) {
    ws.close(1008, "Read-only connection");
  }
}
