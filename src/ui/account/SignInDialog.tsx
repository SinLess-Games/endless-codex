import { TurnstileChallenge } from "./TurnstileChallenge";
import { hostedTurnstile } from "./turnstile-host";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";

const auth = "/api/v1/auth";
const providers = {
  discord: { label: "Discord", origin: "https://discord.com" },
  google: { label: "Google", origin: "https://accounts.google.com" },
  github: { label: "GitHub", origin: "https://github.com" },
} as const;
type Provider = keyof typeof providers;
const providerIds = Object.keys(providers) as Provider[];

function SignInForm() {
  const [available, setAvailable] = useState<Provider[] | null>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const [method, setMethod] = useState<"authenticator" | "recoveryCode">("authenticator");
  const [pending, setPending] = useState(false);
  const [botToken, setBotToken] = useState<string | null>(null);
  const [botAttempt, setBotAttempt] = useState(0);
  const protect = hostedTurnstile() && !challenge;
  const [notice, setNotice] = useState("");
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(auth + "/providers", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return [];
        const data: unknown = await response.json();
        return data && typeof data === "object"
          ? providerIds.filter(
              (id) =>
                Object.hasOwn(data, id) &&
                (window.location.origin !== "https://dev.endless-codex.com" || id !== "github"),
            )
          : [];
      })
      .then((value) => {
        if (!controller.signal.aborted) setAvailable(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvailable([]);
      });
    return () => {
      controller.abort();
      active.current?.abort();
    };
  }, []);

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setPending(true);
    setNotice("");
    try {
      await action(request.signal);
    } catch {
      if (!request.signal.aborted) setNotice("Couldn’t complete sign-in. Please try again.");
    } finally {
      if (!request.signal.aborted) setPending(false);
      active.current = null;
    }
  }

  function credentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (protect && !botToken) {
      setNotice("Please complete bot verification first.");
      return;
    }
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body = challenge
      ? { challenge, method, code: String(fields.get("code") ?? "").trim() }
      : { email: fields.get("email"), password: fields.get("password") };
    form.reset();
    void run(async (signal) => {
      const response = await fetch(auth + (challenge ? "/mfa/verify" : "/mfa/password"), {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify(protect ? { ...body, turnstileToken: botToken } : body),
        signal,
      });
      if (protect) {
        setBotToken(null);
        setBotAttempt((v) => v + 1);
      }
      if (signal.aborted) return;
      if (response.status === 403 && protect) {
        setNotice("Bot verification failed. Please try again.");
        return;
      }
      if (response.status === 204) {
        window.location.assign(
          window.location.origin === "https://dev.endless-codex.com"
            ? "/account"
            : "/account/connections-preview",
        );
      } else if (response.status === 202 && !challenge) {
        const data = (await response.json()) as { challenge?: unknown };
        if (typeof data.challenge !== "string" || !/^[a-f0-9]{64}$/.test(data.challenge))
          throw new Error("Invalid sign-in challenge");
        if (!signal.aborted) setChallenge(data.challenge);
      } else {
        setNotice(
          response.status === 401
            ? challenge
              ? "That code didn’t work. Try a fresh code or start over."
              : "Couldn’t sign in. Check your email and password and make sure you’ve verified your email."
            : "Email and password sign-in is unavailable in this preview.",
        );
      }
    });
  }

  function oauth(id: Provider) {
    void run(async (signal) => {
      const csrf = await fetch(auth + "/csrf", { signal, cache: "no-store" });
      if (!csrf.ok) throw new Error("Sign-in unavailable");
      const { csrfToken } = (await csrf.json()) as { csrfToken?: unknown };
      if (typeof csrfToken !== "string" || !csrfToken) throw new Error("Sign-in unavailable");
      const response = await fetch(auth + "/signin/" + id, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "X-Auth-Return-Redirect": "1" },
        body: new URLSearchParams({
          csrfToken,
          callbackUrl:
            window.location.origin +
            (window.location.origin === "https://dev.endless-codex.com"
              ? "/account"
              : "/account/connections-preview"),
        }),
        signal,
      });
      if (!response.ok) throw new Error("Couldn’t start sign-in");
      const body = (await response.json()) as { url?: unknown };
      if (typeof body.url !== "string") throw new Error("Missing redirect");
      const target = new URL(body.url, window.location.origin);
      if (target.origin !== providers[id].origin) {
        setNotice(`Couldn’t start ${providers[id].label} sign-in. Check the provider setup.`);
        return;
      }
      if (!signal.aborted) window.location.assign(target.href);
    });
  }

  return (
    <>
      <form className="grid gap-3" key={challenge ? "factor" : "password"} onSubmit={credentials}>
        <fieldset className="grid gap-3" disabled={pending}>
          {challenge ? (
            <>
              <p>Enter a code to finish signing in.</p>
              <label>
                Code type
                <select
                  className="block w-full rounded border bg-background p-2"
                  value={method}
                  onChange={(event) =>
                    setMethod(
                      event.target.value === "recoveryCode" ? "recoveryCode" : "authenticator",
                    )
                  }
                >
                  <option value="authenticator">Authenticator app</option>
                  <option value="recoveryCode">Recovery code</option>
                </select>
              </label>
              <label>
                {method === "authenticator" ? "Authenticator code" : "Recovery code"}
                <input
                  name="code"
                  className="block w-full rounded border p-2"
                  required
                  autoComplete="one-time-code"
                  maxLength={method === "authenticator" ? 6 : 35}
                  inputMode={method === "authenticator" ? "numeric" : "text"}
                  pattern={method === "authenticator" ? "[0-9]{6}" : undefined}
                />
              </label>
              <Button type="submit">Verify and sign in</Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setChallenge(null);
                  setNotice("");
                  setMethod("authenticator");
                }}
              >
                Start over
              </Button>
            </>
          ) : (
            <>
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                  maxLength={254}
                  className="block w-full rounded border p-2"
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  maxLength={1024}
                  className="block w-full rounded border p-2"
                />
              </label>
              {protect && (
                <TurnstileChallenge
                  action="password-signin"
                  onToken={setBotToken}
                  attempt={botAttempt}
                />
              )}
              <Button type="submit" disabled={protect && !botToken}>
                Sign in with email
              </Button>
            </>
          )}
        </fieldset>
      </form>
      <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
        {pending ? "Signing in…" : notice}
      </p>
      {!challenge && (
        <>
          {available === null ? (
            <p className="text-sm">Checking other sign-in options…</p>
          ) : (
            available.length > 0 && (
              <section
                className="grid gap-2 border-t pt-3"
                aria-label="Connected sign-in providers"
              >
                <p className="text-sm text-muted-foreground">Or use a previously linked account:</p>
                {available.map((id) => (
                  <Button
                    key={id}
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => oauth(id)}
                  >
                    Continue with {providers[id].label}
                  </Button>
                ))}
              </section>
            )
          )}
          <nav className="flex flex-wrap gap-3 text-sm underline" aria-label="Account help">
            <a href="/account/register-preview">Sign up</a>
            <a href="/account/recovery-preview">Forgot password?</a>
            <a href="/account/resend-verification">Resend verification</a>
          </nav>
        </>
      )}
    </>
  );
}

export function SignInDialog() {
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline">
          Sign in
        </Button>
      </DialogTrigger>
      <DialogContent
        ref={content}
        onOpenAutoFocus={(event) => {
          const email = content.current?.querySelector<HTMLInputElement>('input[name="email"]');
          if (email) {
            event.preventDefault();
            email.focus();
          }
        }}
        heading="Sign in to Endless Codex"
        description="Use your email and password or a linked account."
      >
        {open && <SignInForm />}
      </DialogContent>
    </Dialog>
  );
}
