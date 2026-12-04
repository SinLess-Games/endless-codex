import { NativeCampaignSync } from "./NativeCampaignSync";
import { useEffect, useRef, useState } from "react";
import { AccountPresentationFields } from "./AccountPresentationFields";
import { accountReaderAttributes, readerNumber } from "./account-reader";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { builtInThemes, themeVariables } from "@/ui/themes/theme-engine";
import { Button } from "@/components/ui/button";
import {
  accountPreferencesResponseSchema,
  accountPreferencesSchema,
  type AccountPreferences,
} from "@/shared/schemas/account-profile";

export type NativePreferenceSession = { accessToken: string; accessExpiresAt: string };
type Client = "endless-codex-desktop" | "endless-codex-android";

export function NativePreferences({
  clientId,
  session,
  hosted = false,
}: {
  clientId: Client;
  session: NativePreferenceSession;
  hosted?: boolean;
}) {
  const [saved, setSaved] = useState<AccountPreferences>();
  const [extended, setExtended] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Loading synced preferences…");
  const active = useRef<AbortController | null>(null);

  async function load(patch?: Partial<AccountPreferences>) {
    active.current?.abort();
    const job = new AbortController();
    active.current = job;
    setBusy(true);
    try {
      if (Date.parse(session.accessExpiresAt) <= Date.now()) throw new Error("expired");
      const origin = hosted
        ? "https://dev.endless-codex.com"
        : clientId === "endless-codex-android"
          ? "http://localhost:4173"
          : "http://localhost:5173";
      const response = await fetch(origin + "/api/v1/auth/native/preferences", {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        signal: job.signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.accessToken,
        },
        body: JSON.stringify({ clientId, ...(patch ? { patch } : {}) }),
      });
      if (!response.ok) throw new Error(String(response.status));
      const payload: unknown = await response.json();
      const returned = accountPreferencesResponseSchema.parse(payload);
      if (job.signal.aborted) return;
      setSaved(returned);
      setExtended(accountPreferencesSchema.safeParse(payload).success);
      setNotice(patch ? "Synced preferences saved." : "Synced preferences loaded.");
    } catch (problem) {
      if (job.signal.aborted) return;
      const reason = problem instanceof Error ? problem.message : "";
      if (reason === "401" || reason === "expired") {
        setSaved(undefined);
        setNotice("Sign in again to sync preferences.");
      } else {
        setNotice("Preferences couldn’t sync. Try again.");
      }
    } finally {
      if (!job.signal.aborted) setBusy(false);
    }
  }

  const spanish = saved?.displayLanguage === "es";
  const theme =
    saved && saved.themePreset !== "device" ? builtInThemes[saved.themePreset] : undefined;
  return (
    <>
      <section aria-label="Native preference sync" className="grid max-w-md gap-3">
        <PreferenceInitialLoad start={() => void load()} stop={() => active.current?.abort()} />
        <h2>Synced accessibility preferences</h2>
        <p role="status">{notice}</p>
        {saved && (
          <>
            <label>
              <input
                type="checkbox"
                checked={saved.highContrast}
                disabled={busy}
                onChange={(event) => void load({ highContrast: event.target.checked })}
              />{" "}
              High contrast
            </label>
            <label>
              <input
                type="checkbox"
                checked={saved.reducedMotion}
                disabled={busy}
                onChange={(event) => void load({ reducedMotion: event.target.checked })}
              />{" "}
              Reduced motion
            </label>
            <fieldset disabled={busy} className="grid gap-3">
              <AccountPresentationFields
                value={saved}
                basic={!extended}
                onChange={(patch) => void load(patch)}
              />
            </fieldset>
            <DesignSurface
              surface="refined"
              scheme={theme?.scheme}
              personalVariables={theme && themeVariables(theme, saved)}
              highContrast={saved.highContrast}
              reducedMotion={saved.reducedMotion || saved.lowStimulation}
              className="account-workspace-theme rounded border p-3"
            >
              <p {...accountReaderAttributes(saved)} lang={spanish ? "es" : "en"}>
                {spanish ? "Vista de lectura" : "Reading preview"} · {readerNumber(1234.5, saved)}
              </p>
            </DesignSurface>
          </>
        )}
        <Button type="button" variant="outline" disabled={busy} onClick={() => void load()}>
          Refresh preferences
        </Button>
      </section>
      <NativeCampaignSync clientId={clientId} session={session} hosted={hosted} />
    </>
  );
}

function PreferenceInitialLoad({ start, stop }: { start: () => void; stop: () => void }) {
  const callbacks = useRef({ start, stop });
  useEffect(() => {
    const { start, stop } = callbacks.current;
    start();
    return stop;
  }, []);
  return null;
}
