import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";

const auth = "/api/v1/auth";
const base = auth + "/connections";
const providers = { discord: "Discord", google: "Google", github: "GitHub" } as const;
const providerSchema = z.enum(["discord", "google", "github"]);
type Provider = z.infer<typeof providerSchema>;
type Selection = { provider: Provider; action: "link" | "unlink" };
const csrfShape = z.object({ csrfToken: z.string().min(1).max(1024) });
const connectionsShape = z.strictObject({ providers: z.array(providerSchema).max(3) });

async function request(path: string, body: unknown = {}, csrf?: string, signal?: AbortSignal) {
  return fetch(base + path, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    signal,
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    body: JSON.stringify(body),
  });
}
async function load(csrf: string, signal?: AbortSignal) {
  const response = await request("/list", {}, csrf, signal);
  if (!response.ok) throw new Error("Connections list unavailable");
  return connectionsShape.parse(await response.json()).providers;
}

export function ConnectionsPreview() {
  const hosted = window.location.origin === "https://dev.endless-codex.com";
  const [csrf, setCsrf] = useState<string | null>(null);
  const [linked, setLinked] = useState<Provider[]>([]);
  const [select, setSelect] = useState<Selection | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Loading your connected accounts…");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const get = await request("/csrf", {}, undefined, controller.signal);
        if (!get.ok) {
          setNotice("Sign in to your account to manage connections.");
          return;
        }
        const { csrfToken } = csrfShape.parse(await get.json());
        const current = await load(csrfToken, controller.signal);
        setLinked(current);
        setCsrf(csrfToken);
        const result = new URL(window.location.href).searchParams.get("connection");
        const discordFailure = result?.match(
          /^discord-(token|profile)-(invalid|network|400|401|403|429|unexpected)$/,
        );
        setNotice(
          discordFailure
            ? "Discord " +
                discordFailure[1] +
                " exchange failed (" +
                discordFailure[2] +
                "). Contact the site administrator."
            : result === "discord-pre-exchange"
              ? "Discord authorization could not be verified before the token exchange."
              : result === "provider-credentials"
                ? "The provider rejected the application credentials. Contact the site administrator."
                : result === "provider-grant" || result === "provider-session"
                  ? "The provider authorization expired or could not be verified. Start a new connection."
                  : result === "provider-denied"
                    ? "The provider did not authorize this connection."
                    : result === "provider-error" || result === "unavailable"
                      ? "The provider could not be linked. Review the current connections below and try again."
                      : "",
        );
      } catch {
        if (!controller.signal.aborted) setNotice("The connection list is unavailable.");
      }
    })();
    return () => controller.abort();
  }, []);

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!csrf || !select || busy) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get("password") ?? "");
    form.reset();
    setBusy(true);
    setNotice("");
    try {
      const response = await request(
        select.action === "link" ? "/begin" : "/unlink",
        {
          password,
          provider: select.provider,
        },
        csrf,
      );
      if (response.status === 429) {
        setNotice("Too many password confirmations. Wait up to 10 minutes before trying again.");
        return;
      }
      if (select.action === "unlink") {
        if (response.status === 409) {
          setNotice("Couldn’t unlink this provider. Keep at least one usable sign-in method.");
          return;
        }
        if (response.status !== 204) throw new Error("Unlink did not complete");
        setLinked(await load(csrf));
        setNotice(providers[select.provider] + " disconnected.");
        setSelect(null);
        return;
      }

      if (response.status === 409) {
        setNotice("Your session is nearly expired. Sign in again before connecting a provider.");
        return;
      }
      if (response.status !== 202) throw new Error("Linking was not approved");
      const get = await fetch(auth + "/csrf", { credentials: "same-origin", cache: "no-store" });
      if (!get.ok) throw new Error("OAuth form not ready");
      const { csrfToken } = csrfShape.parse(await get.json());
      const redirect = document.createElement("form");
      redirect.method = "POST";
      redirect.action = auth + "/signin/" + select.provider;
      const token = document.createElement("input");
      token.type = "hidden";
      token.name = "csrfToken";
      token.value = csrfToken;
      redirect.appendChild(token);
      document.body.appendChild(redirect);
      redirect.submit();
    } catch {
      setNotice("The connection change didn’t complete. Check your password and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="site-detail-card grid gap-4" aria-labelledby="connections-preview-title">
      <h1 id="connections-preview-title" className="font-heading text-2xl">
        Connected accounts
      </h1>
      <p>Linking Google or Discord never merges accounts based on email.</p>
      {notice && <p role="status">{notice}</p>}
      {csrf && (
        <ul className="grid gap-3" aria-label="Sign-in providers">
          {providerSchema.options
            .filter((provider) => !hosted || provider !== "github")
            .map((provider) => {
              const active = linked.includes(provider);
              return (
                <li key={provider} className="grid gap-2 rounded border p-3">
                  <p>
                    {providers[provider]}: {active ? "Connected" : "Not connected"}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-fit"
                    disabled={busy}
                    onClick={() => setSelect({ provider, action: active ? "unlink" : "link" })}
                  >
                    {active ? "Disconnect " : "Connect "}
                    {providers[provider]}
                  </Button>
                </li>
              );
            })}
        </ul>
      )}
      {select && (
        <form onSubmit={apply} className="grid max-w-sm gap-3">
          <label htmlFor="connections-confirm-password">Confirm your password</label>
          <input
            id="connections-confirm-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="rounded border p-2"
          />
          <Button type="submit" disabled={busy}>
            Confirm {select.action === "link" ? "connection" : "disconnect"}
          </Button>
          <Button type="button" variant="outline" onClick={() => setSelect(null)} disabled={busy}>
            Cancel
          </Button>
        </form>
      )}
      {hosted ? (
        <a href="/account">Back to My account</a>
      ) : (
        <a href="/account/profile-preview">Edit profile and preferences</a>
      )}
      <a href="/account/sessions-preview">View active sessions</a>
    </section>
  );
}
