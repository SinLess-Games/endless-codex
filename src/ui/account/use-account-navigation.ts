import { useEffect, useState } from "react";
import { accountAppearanceChanged } from "./use-account-appearance";

export function useAccountNavigation(enabled: boolean) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let pending: AbortController | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    function clear() {
      pending?.abort();
      clearTimeout(expiry);
    }
    function load() {
      clear();
      const request = new AbortController();
      pending = request;
      void fetch("/api/v1/auth/account-navigation", {
        credentials: "same-origin",
        cache: "no-store",
        signal: request.signal,
      })
        .then(async (response) => (response.ok ? await response.json() : null))
        .then((value: unknown) => {
          if (request.signal.aborted) return;
          if (
            value &&
            typeof value === "object" &&
            "signedIn" in value &&
            value.signedIn === true &&
            "expiresAt" in value &&
            typeof value.expiresAt === "number" &&
            Number.isFinite(value.expiresAt) &&
            value.expiresAt > Date.now()
          ) {
            setSignedIn(true);
            expiry = setTimeout(
              () => setSignedIn(false),
              Math.min(value.expiresAt - Date.now(), 2_147_483_647),
            );
          } else setSignedIn(false);
        })
        .catch(() => {
          if (!request.signal.aborted) setSignedIn(false);
        });
    }
    function hide() {
      clear();
      setSignedIn(null);
    }
    load();
    for (const event of ["focus", "pageshow", accountAppearanceChanged])
      window.addEventListener(event, load);
    window.addEventListener("pagehide", hide);
    return () => {
      clear();
      for (const event of ["focus", "pageshow", accountAppearanceChanged])
        window.removeEventListener(event, load);
      window.removeEventListener("pagehide", hide);
    };
  }, [enabled]);
  return enabled ? signedIn : null;
}
