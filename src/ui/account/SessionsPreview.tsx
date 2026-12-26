import { accountAppearanceChanged } from "./use-account-appearance";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";

const base = "/api/v1/auth/sessions";
const sessionShape = z.object({
  id: z.string(),
  kind: z.enum(["web", "native"]),
  createdAt: z.number(),
  expiresAt: z.number(),
  current: z.boolean(),
});
const payloadShape = z.strictObject({ sessions: z.array(sessionShape), hasMore: z.boolean() });
type Session = z.infer<typeof sessionShape>;
type Selection = Session | "all";

const display = (value: number) => new Date(value).toLocaleString();
async function post(path: string, body: unknown = {}, csrf?: string, signal?: AbortSignal) {
  return fetch(base + path, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    signal,
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    body: JSON.stringify(body),
  });
}
async function loadSessions(csrf: string, signal?: AbortSignal) {
  const result = await post("/list", {}, csrf, signal);
  return result.ok ? payloadShape.parse(await result.json()) : null;
}

export function SessionsPreview() {
  const [csrf, setCsrf] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Loading your local sessions…");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const header = await post("/csrf", {}, undefined, controller.signal);
        if (!header.ok) {
          setStatus("Sign in to an eligible local account to manage sessions.");
          return;
        }
        const { csrfToken } = z
          .strictObject({ csrfToken: z.string().regex(/^[0-9a-f]{64}$/) })
          .parse(await header.json());
        const current = await loadSessions(csrfToken, controller.signal);
        if (!current) throw new Error("Session list unavailable");
        setCsrf(csrfToken);
        setSessions(current.sessions);
        setHasMore(current.hasMore);
        setStatus("");
      } catch {
        if (!controller.signal.aborted) setStatus("The session list is unavailable.");
      }
    })();
    return () => controller.abort();
  }, []);

  async function revoke(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !csrf || !selection) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get("password") ?? "");
    const confirmed = data.get("confirm-all") === "on";
    if (selection === "all" && !confirmed) return;
    form.reset();
    setBusy(true);
    try {
      const result = await post(
        selection === "all" ? "/revoke-all" : "/revoke",
        selection === "all" ? { password } : { id: selection.id, kind: selection.kind, password },
        csrf,
      );
      if (result.status !== 204) {
        setStatus(
          "Couldn’t sign out the selected session. Check your password and current session.",
        );
        return;
      }
      if (selection === "all" || selection.current) {
        setSessions([]);
        setCsrf(null);
        setStatus("Signed out. Sign in again to manage sessions.");
        window.dispatchEvent(new Event(accountAppearanceChanged));
      } else {
        const current = await loadSessions(csrf);
        if (current) {
          setSessions(current.sessions);
          setHasMore(current.hasMore);
        }
        setStatus("Session signed out.");
      }
      setSelection(null);
    } catch {
      setStatus("Couldn’t complete the session change.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="site-detail-card grid gap-4" aria-labelledby="sessions-preview-title">
      <h1 id="sessions-preview-title" className="font-heading text-2xl">
        Active sessions
      </h1>
      <p>
        Local preview. Shows only sessions on your account. No precise locations are collected here.
      </p>
      {status && <p role="status">{status}</p>}
      {csrf && (
        <>
          {sessions.length === 0 ? (
            <p>No active sessions are visible.</p>
          ) : (
            <ul className="grid gap-3" aria-label="Your active sessions">
              {sessions.map((session) => (
                <li className="grid gap-2 rounded border p-3" key={session.kind + ":" + session.id}>
                  <p>
                    {session.current
                      ? "Current browser"
                      : session.kind === "web"
                        ? "Browser session"
                        : "Desktop or mobile session"}
                  </p>
                  <p>
                    Started {display(session.createdAt)}. Expires {display(session.expiresAt)}.
                  </p>
                  <Button
                    type="button"
                    className="w-fit"
                    variant="outline"
                    disabled={busy}
                    onClick={() => setSelection(session)}
                  >
                    {session.current ? "Sign out current browser" : "Sign out this session"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {hasMore && (
            <p>
              Only recent active sessions are shown. Signing out everywhere also ends other sessions
              on this account.
            </p>
          )}
          <Button
            type="button"
            className="w-fit"
            variant="outline"
            disabled={busy}
            onClick={() => setSelection("all")}
          >
            Sign out everywhere
          </Button>
          {selection && (
            <form onSubmit={revoke} className="grid max-w-sm gap-3">
              <label htmlFor="session-confirm-password">Confirm your password</label>
              <input
                id="session-confirm-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className="rounded border p-2"
              />
              {selection === "all" && (
                <label>
                  <input name="confirm-all" type="checkbox" required /> Sign out all browsers and
                  devices on my account
                </label>
              )}
              <Button type="submit" disabled={busy}>
                Confirm sign-out
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSelection(null)}
                disabled={busy}
              >
                Cancel
              </Button>
            </form>
          )}
        </>
      )}
      <a href="/account/passkey-preview">Manage your passkey</a>
      <a href="/account/connections-preview">Manage connected accounts</a>
    </section>
  );
}
