import { AccountDeletionImpact } from "./AccountDeletionImpact";
import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  accountPreferencesResponseSchema,
  type AccountPreferences,
} from "@/shared/schemas/account-profile";

const responseShape = z.strictObject({
  settings: accountPreferencesResponseSchema,
  csrfToken: z.string(),
});
const path = "/api/v1/account/dev-preferences";

export function HostedDevPreferences() {
  const [current, setCurrent] = useState<z.infer<typeof responseShape>>();
  const [notice, setNotice] = useState("Loading synced preferences…");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { cache: "no-store", signal: controller.signal, redirect: "error" })
      .then(async (response) => {
        if (!response.ok) throw new Error(" unavailable");
        const next = responseShape.parse(await response.json());
        if (!controller.signal.aborted) {
          setCurrent(next);
          setNotice("Synced preferences loaded.");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setNotice("Hosted preference sync isn’t available yet.");
      });
    return () => controller.abort();
  }, []);
  async function change(patch?: Partial<AccountPreferences>) {
    if (busy || !current) return;
    setBusy(true);
    try {
      const response = await fetch(path, {
        method: patch ? "POST" : "GET",
        redirect: "error",
        cache: "no-store",
        ...(patch
          ? {
              headers: { "Content-Type": "application/json", "X-CSRF-Token": current.csrfToken },
              body: JSON.stringify(patch),
            }
          : {}),
      });
      if (!response.ok) throw new Error("Unable to sync");
      setCurrent(responseShape.parse(await response.json()));
      setNotice(patch ? "Synced preferences saved." : "Synced preferences loaded.");
    } catch {
      setNotice("Couldn’t sync. Check your development sign-in and try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="site-detail-card grid gap-3">
      <h1>Development preference sync</h1>
      <p>These settings belong to the test account and don’t change production.</p>
      <p role="status">{notice}</p>
      {current && (
        <>
          <label>
            <input
              type="checkbox"
              checked={current.settings.highContrast}
              disabled={busy}
              onChange={(e) => void change({ highContrast: e.target.checked })}
            />{" "}
            High contrast
          </label>
          <label>
            <input
              type="checkbox"
              checked={current.settings.reducedMotion}
              disabled={busy}
              onChange={(e) => void change({ reducedMotion: e.target.checked })}
            />{" "}
            Reduced motion
          </label>
          <Button disabled={busy} onClick={() => void change()}>
            Refresh preferences
          </Button>
          <section
            className="mt-4 grid gap-3 rounded border p-4"
            aria-labelledby="dev-account-data"
          >
            <h2 id="dev-account-data" className="font-heading text-xl">
              Account data preview
            </h2>
            <p>
              Read-only preview. Export, deletion requests and permanent deletion are off on hosted
              development.
            </p>
            <p>
              Data exports are available for 24 hours. A deletion request can be cancelled with its
              one-time recovery code before the 30-day deadline.
            </p>
            <AccountDeletionImpact />
          </section>
        </>
      )}
    </section>
  );
}
