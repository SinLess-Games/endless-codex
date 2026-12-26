import { useEffect, useState } from "react";
import {
  accountPreferencesResponseSchema,
  type AccountPreferences,
} from "@/shared/schemas/account-profile";

export const accountAppearanceChanged = "endless-codex:account-appearance";

/** Never persist private preferences in storage shared by browser accounts. */
export function useAccountAppearance(enabled: boolean) {
  const [appearance, setAppearance] = useState<AccountPreferences>();
  useEffect(() => {
    if (!enabled) return;
    let pending: AbortController | undefined;
    function load() {
      pending?.abort();
      const request = new AbortController();
      pending = request;
      void fetch("/api/v1/account/profile-preview/preferences", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: "{}",
      })
        .then(async (response) => {
          const value = response.ok
            ? accountPreferencesResponseSchema.parse(await response.json())
            : undefined;
          if (!request.signal.aborted) setAppearance(value);
        })
        .catch(() => {
          if (!request.signal.aborted) setAppearance(undefined);
        });
    }
    function hide() {
      pending?.abort();
      setAppearance(undefined);
    }
    load();
    window.addEventListener(accountAppearanceChanged, load);
    window.addEventListener("focus", load);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", load);
    return () => {
      pending?.abort();
      window.removeEventListener(accountAppearanceChanged, load);
      window.removeEventListener("focus", load);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", load);
    };
  }, [enabled]);
  return enabled ? appearance : undefined;
}
