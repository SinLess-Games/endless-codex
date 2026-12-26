import { useState } from "react";
import { Button } from "@/components/ui/button";
import { accountAppearanceChanged } from "./use-account-appearance";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function signOut() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const path = "/api/v1/auth/account-signout";
      const csrf = await fetch(path, { cache: "no-store", credentials: "same-origin" });
      if (!csrf.ok) throw new Error("Sign-out unavailable");
      const { csrfToken } = (await csrf.json()) as { csrfToken: string | null };
      const result = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: csrfToken ? { "X-CSRF-Token": csrfToken } : {},
      });
      if (result.status !== 204) throw new Error("Sign-out unavailable");
      window.dispatchEvent(new Event(accountAppearanceChanged));
      window.location.assign("/");
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <span>
      <Button type="button" variant="outline" disabled={busy} onClick={() => void signOut()}>
        Sign out
      </Button>
      {failed && <span role="status">Could not sign out. Try again.</span>}
    </span>
  );
}
