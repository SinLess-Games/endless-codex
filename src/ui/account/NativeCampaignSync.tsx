import { nativeDevAndroidIssuer } from "@/shared/auth/native-client-registry";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  campaignSyncStateSchema,
  nativeCampaignSyncListSchema,
  type NativeCampaignSyncRequest,
} from "@/shared/schemas/campaign-sync";
import type { NativePreferenceSession } from "./NativePreferences";
import type { z } from "zod";

type List = z.infer<typeof nativeCampaignSyncListSchema>;
type Client = "endless-codex-desktop" | "endless-codex-android";
const empty = { items: [], hasMore: false };

export function NativeCampaignSync({
  clientId,
  session,
  hosted = false,
}: {
  clientId: Client;
  session: NativePreferenceSession;
  hosted?: boolean;
}) {
  const [account, setAccount] = useState<NativePreferenceSession>();
  const [campaigns, setCampaigns] = useState<List>(empty);
  const [characters, setCharacters] = useState<List>(empty);
  const [campaignId, setCampaignId] = useState("");
  const [characterId, setCharacterId] = useState("");
  const [notice, setNotice] = useState("");
  const manualCheck = useRef<() => void>(() => {});

  const send = useCallback(
    async (request: NativeCampaignSyncRequest, signal: AbortSignal) => {
      if (Date.parse(session.accessExpiresAt) <= Date.now()) throw new Error("expired");
      const origin = hosted
        ? nativeDevAndroidIssuer
        : clientId === "endless-codex-android"
          ? "http://localhost:4173"
          : "http://localhost:5173";
      const response = await fetch(
        origin + "/api/v1/auth/native/" + (hosted ? "preferences" : "campaign-sync"),
        {
          method: "POST",
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + session.accessToken,
          },
          body: JSON.stringify(
            hosted ? { clientId, campaignSync: request } : { clientId, request },
          ),
        },
      );
      if (!response.ok) throw new Error(String(response.status));
      return (await response.json()) as unknown;
    },
    [clientId, hosted, session],
  );

  useEffect(() => {
    const controller = new AbortController();
    void send({ kind: "list-campaigns" }, controller.signal)
      .then((raw) => {
        if (controller.signal.aborted) return;
        setCampaigns(nativeCampaignSyncListSchema.parse(raw));
        setAccount(session);
        setCampaignId("");
        setCharacterId("");
        setNotice("");
      })
      .catch(() => {
        if (!controller.signal.aborted) setAccount(undefined);
      });
    return () => controller.abort();
  }, [send, session]);

  const current = account === session;
  useEffect(() => {
    if (!campaignId || !current) return;
    const controller = new AbortController();
    void send({ kind: "list-characters", campaignId }, controller.signal)
      .then((raw) => {
        if (!controller.signal.aborted) setCharacters(nativeCampaignSyncListSchema.parse(raw));
      })
      .catch(() => {
        if (!controller.signal.aborted) setCharacters(empty);
      });
    return () => controller.abort();
  }, [campaignId, current, send]);

  useEffect(() => {
    if (!campaignId || !current) return;
    const controller = new AbortController();
    const scope = characterId
      ? ({ kind: "character", campaignId, characterId } as const)
      : ({ kind: "campaign", campaignId } as const);
    let marker: string | undefined;
    let pending = false;
    const refresh = () => {
      if (pending || !navigator.onLine || document.visibilityState === "hidden") return;
      pending = true;
      void send(scope, controller.signal)
        .then((raw) => {
          if (controller.signal.aborted) return;
          const next = campaignSyncStateSchema.parse(raw).marker;
          if (marker && next !== marker)
            setNotice(
              characterId ? "Character sheet changed." : "Campaign world or details changed.",
            );
          else if (!marker) setNotice("Watching for changes.");
          marker = next;
        })
        .catch((problem: unknown) => {
          if (controller.signal.aborted) return;
          const reason = problem instanceof Error ? problem.message : "";
          if (reason === "expired" || reason === "401" || reason === "404") {
            setCampaigns(empty);
            setCharacters(empty);
            setCampaignId("");
            setCharacterId("");
            setNotice("Sync access is no longer available. Sign in again to reload campaigns.");
          } else {
            setNotice("Sync is temporarily unavailable. I’ll check again when the app reconnects.");
          }
        })
        .finally(() => {
          pending = false;
        });
    };
    // Manual checks do not replace the last marker.
    manualCheck.current = refresh;
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refresh, 15_000);
    refresh();
    return () => {
      controller.abort();
      window.clearInterval(timer);
      manualCheck.current = () => {};
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [campaignId, characterId, current, send]);

  if (!current) return null;
  return (
    <section className="grid max-w-md gap-3" aria-label="Native campaign sync">
      <h2>Campaign sync</h2>
      <label>
        <span id={clientId + "-campaign-picker"}>Sync campaign</span>
        <select
          aria-labelledby={clientId + "-campaign-picker"}
          value={campaignId}
          onChange={(event) => {
            setCampaignId(event.target.value);
            setCharacterId("");
            setCharacters(empty);
            setNotice("");
          }}
        >
          <option value="">Choose a campaign</option>
          {campaigns.items.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
      {hosted && campaigns.items.length === 0 && (
        <p>No hosted development campaigns have been staged for this account.</p>
      )}
      {campaigns.hasMore && <p>Showing the first 50 campaigns.</p>}
      {campaignId && (
        <>
          <label>
            <span id={clientId + "-character-picker"}>Sync character</span>
            <select
              aria-labelledby={clientId + "-character-picker"}
              value={characterId}
              onChange={(event) => {
                setCharacterId(event.target.value);
                setNotice("");
              }}
            >
              <option value="">Campaign only</option>
              {characters.items.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          {characters.hasMore && <p>Showing your first 50 characters.</p>}
          <Button
            type="button"
            className="w-fit"
            variant="outline"
            onClick={() => manualCheck.current()}
          >
            Check native sync
          </Button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
