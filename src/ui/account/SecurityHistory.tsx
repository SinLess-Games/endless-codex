import { useEffect, useState } from "react";
import { z } from "zod";
const labels: Record<string, string> = {
  registered: "Account registered",
  "email-verified": "Email verified",
  "password-reset": "Password changed",
  "browser-signin": "Browser sign-in",
  "native-signin": "Device sign-in",
  "session-revoked": "Browser signed out",
  "native-revoked": "Device signed out",
  "provider-linked": "Provider connected",
  "provider-unlinked": "Provider disconnected",
  "mfa-enrolled": "Authenticator enabled",
  "passkey-enrolled": "Passkey added",
  "passkey-revoked": "Passkey removed",
  "recovery-codes-changed": "Recovery codes replaced",
  "signin-failed": "Sign-in failed",
  "locked-out": "Temporary sign-in limit reached",
};
const response = z.object({
  events: z.array(z.object({ kind: z.string(), created_at: z.number() })),
});
export function SecurityHistory() {
  const [events, setEvents] = useState<z.infer<typeof response>["events"] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/auth/security-history", {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error("History unavailable");
        const parsed = response.parse(await r.json());
        if (!controller.signal.aborted) setEvents(parsed.events);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-4">
      <h2 className="font-heading text-lg">Recent security activity</h2>
      <p className="text-muted-foreground">
        Up to 100 recent events for your own account. Ordinary security history is retained for 90
        days; records subject to a legal hold may be kept longer.
      </p>
      {failed ? (
        <p role="status">Security history is unavailable.</p>
      ) : events === null ? (
        <p role="status">Loading history…</p>
      ) : events.length === 0 ? (
        <p>No recent security events.</p>
      ) : (
        <ul className="grid gap-2 max-h-64 overflow-auto">
          {events.map((event, index) => (
            <li key={event.created_at + ":" + index} className="rounded border p-2">
              {labels[event.kind] ?? "Account security event"}{" "}
              <time
                className="block text-sm text-muted-foreground"
                dateTime={new Date(event.created_at).toISOString()}
              >
                {new Date(event.created_at).toLocaleString()}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
