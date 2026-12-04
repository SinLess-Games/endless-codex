import { campaignSocketHintSchema, campaignSocketPath } from "@/shared/schemas/campaign-live";
import { useCallback, useEffect, useRef } from "react";
import { campaignSyncStateSchema } from "@/shared/schemas/campaign-sync";
import type { CampaignPreviewCall } from "./CampaignWorldPreview";

const intervalMs = 15_000;

export function useCampaignSync(
  call: CampaignPreviewCall,
  campaignId: string,
  characterId: string | null,
  onChanged: () => void,
) {
  const check = useRef<() => void>(() => {});
  useEffect(() => {
    if (!campaignId) return;
    const scope = characterId
      ? { kind: "character", campaignId, characterId }
      : { kind: "campaign", campaignId };
    const controller = new AbortController();
    let marker: string | undefined;
    let pending = false;

    const localSocket = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
    let socket: WebSocket | undefined;
    let tryAfter = 0;
    let refreshAfterRequest = false;
    const closeSocket = () => {
      const current = socket;
      socket = undefined;
      if (current && current.readyState < WebSocket.CLOSING) current.close();
    };
    const connect = () => {
      if (
        !localSocket ||
        socket ||
        Date.now() < tryAfter ||
        !navigator.onLine ||
        document.visibilityState === "hidden" ||
        typeof WebSocket === "undefined"
      )
        return;
      tryAfter = Date.now() + 30_000;
      const endpoint = new URL(campaignSocketPath, window.location.origin);
      endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
      for (const [key, value] of Object.entries(scope))
        if (value !== undefined) endpoint.searchParams.set(key, value);
      const next = new WebSocket(endpoint);
      socket = next;
      next.addEventListener("open", () => {
        if (socket === next) void run();
      });
      next.addEventListener("message", (event: MessageEvent<unknown>) => {
        if (socket !== next || typeof event.data !== "string" || event.data.length > 100) return;
        try {
          if (!campaignSocketHintSchema.safeParse(JSON.parse(event.data)).success) return;
          if (pending) refreshAfterRequest = true;
          else void run();
        } catch {
          /* Ignore invalid frames; fall back to the protected query. */
        }
      });
      next.addEventListener("close", () => {
        if (socket === next) socket = undefined;
      });
    };
    const run = async () => {
      if (
        pending ||
        controller.signal.aborted ||
        !navigator.onLine ||
        document.visibilityState === "hidden"
      )
        return;
      pending = true;
      try {
        const response = await call("campaigns.syncState", scope, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const next = campaignSyncStateSchema.safeParse(response);
        if (!next.success) {
          marker = undefined;
          return;
        }
        if (marker === next.data.marker) return;
        marker = next.data.marker;
        // The first check also refreshes: data may have changed during initial loading.
        onChanged();
      } catch {
        // A failed request is not a change. Reconnect or the next check will retry.
      } finally {
        pending = false;
        if (refreshAfterRequest) {
          refreshAfterRequest = false;
          void run();
        }
      }
    };
    const trigger = () => {
      connect();
      void run();
    };
    const resume = () => {
      tryAfter = 0;
      trigger();
    };
    check.current = trigger;
    trigger();
    const timer = window.setInterval(trigger, intervalMs);
    window.addEventListener("online", resume);
    window.addEventListener("offline", closeSocket);
    document.addEventListener("visibilitychange", trigger);
    return () => {
      check.current = () => {};
      window.clearInterval(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", closeSocket);
      document.removeEventListener("visibilitychange", trigger);
      controller.abort();
      closeSocket();
    };
  }, [call, campaignId, characterId, onChanged]);
  return useCallback(() => check.current(), []);
}
