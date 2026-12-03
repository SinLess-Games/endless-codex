import { useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";

const prefix = "/api/v1/auth";
const base = prefix + "/passkey";
const challenge = z.strictObject({ challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const registerOptions = challenge.extend({
  label: z.string().max(254),
  userHandle: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
const activationOptions = challenge.extend({
  credentialId: z.string().regex(/^[A-Za-z0-9_-]{1,1400}$/),
});
const mfaPrompt = z.strictObject({ challenge: z.string().regex(/^[0-9a-f]{64}$/) });
type PendingPasskey = z.infer<typeof activationOptions> & { csrf: string };

function decode(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

async function post(path: string, body: unknown = {}, csrf?: string) {
  return fetch(path, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    body: JSON.stringify(body),
  });
}

function browserResult(result: Credential | null) {
  if (!(result instanceof PublicKeyCredential) || typeof result.toJSON !== "function")
    throw new Error("Passkey response not available");
  return result.toJSON();
}

async function assertionRequest(value: string, id?: string) {
  return browserResult(
    await navigator.credentials.get({
      publicKey: {
        challenge: decode(value),
        rpId: window.location.hostname,
        userVerification: "required",
        timeout: 60_000,
        ...(id ? { allowCredentials: [{ id: decode(id), type: "public-key" } as const] } : {}),
      },
    }),
  );
}

export function PasskeyPreview() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<PendingPasskey | null>(null);
  const [secondFactor, setSecondFactor] = useState<string | null>(null);
  const [method, setMethod] = useState<"authenticator" | "recoveryCode">("authenticator");
  const available =
    typeof window.PublicKeyCredential !== "undefined" && Boolean(navigator.credentials);
  async function run(operation: () => Promise<void>) {
    if (!available || busy) return;
    setBusy(true);
    setNotice("");
    try {
      await operation();
    } catch {
      setNotice(
        "The passkey operation didn’t complete. Check your session and authenticator, then try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!available || busy) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get("password") ?? "");
    form.reset();
    void run(async () => {
      setPending(null);
      const session = await post(base + "/csrf");
      if (!session.ok) {
        setNotice("Sign in to a verified local account before adding a passkey.");
        return;
      }
      const { csrfToken } = z
        .strictObject({ csrfToken: z.string().regex(/^[0-9a-f]{64}$/) })
        .parse(await session.json());
      const start = await post(base + "/register", { password }, csrfToken);
      if (!start.ok) {
        setNotice("Passkey setup didn’t start. Check the password and local setup.");
        return;
      }
      const options = registerOptions.parse(await start.json());
      const credential = browserResult(
        await navigator.credentials.create({
          publicKey: {
            challenge: decode(options.challenge),
            rp: { id: window.location.hostname, name: "Endless Codex" },
            user: {
              id: decode(options.userHandle),
              name: options.label,
              displayName: options.label,
            },
            authenticatorSelection: { residentKey: "required", userVerification: "required" },
            pubKeyCredParams: [{ type: "public-key", alg: -7 }],
            attestation: "none",
            timeout: 60_000,
          },
        }),
      );
      const staged = await post(
        base + "/stage",
        { challenge: options.challenge, credential },
        csrfToken,
      );
      if (!staged.ok) throw new Error("Passkey registration not staged");
      setPending({ ...activationOptions.parse(await staged.json()), csrf: csrfToken });
      setNotice("One more step. Use your new passkey to confirm it belongs to you.");
    });
  }

  function activate() {
    if (!pending) return;
    void run(async () => {
      const credential = await assertionRequest(pending.challenge, pending.credentialId);
      const response = await post(
        base + "/activate",
        { challenge: pending.challenge, credential },
        pending.csrf,
      );
      if (response.status !== 204) throw new Error("Passkey activation not accepted");
      setPending(null);
      setNotice("Passkey added.");
    });
  }

  function signIn() {
    void run(async () => {
      setSecondFactor(null);
      const request = await post(base + "/request");
      if (!request.ok) throw new Error("Passkey preview not available");
      const { challenge: value } = challenge.parse(await request.json());
      const credential = await assertionRequest(value);
      const checked = await post(base + "/verify", { challenge: value, credential });
      if (checked.status !== 202) throw new Error("Passkey sign-in proof not accepted");
      setSecondFactor(mfaPrompt.parse(await checked.json()).challenge);
      setNotice(
        "Passkey accepted. Enter your authenticator or recovery code to finish signing in.",
      );
    });
  }

  function verifyFactor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get("code") ?? "");
    form.reset();
    if (!secondFactor) return;
    void run(async () => {
      const result = await post(prefix + "/mfa/verify", { challenge: secondFactor, method, code });
      if (result.status !== 204) {
        setNotice("That code wasn’t accepted. Try a fresh code.");
        return;
      }
      setSecondFactor(null);
      setNotice("Signed in with your passkey and second factor.");
    });
  }

  return (
    <section className="site-detail-card grid gap-4" aria-labelledby="passkey-preview-title">
      <h1 id="passkey-preview-title" className="font-heading text-2xl">
        Passkey setup and sign-in
      </h1>
      <p>Local preview. Signing in with a passkey still requires a second factor.</p>
      {notice && <p role="status">{notice}</p>}
      {!available && <p>This browser does not support passkeys.</p>}
      <form onSubmit={register} className="grid max-w-sm gap-3">
        <label htmlFor="passkey-password">Confirm your password to add a passkey</label>
        <input
          id="passkey-password"
          className="rounded border p-2"
          name="password"
          type="password"
          required
          autoComplete="current-password"
        />
        <Button type="submit" disabled={!available || busy || Boolean(pending)}>
          Add passkey
        </Button>
      </form>
      {pending && (
        <Button type="button" className="w-fit" onClick={activate} disabled={busy}>
          Confirm new passkey
        </Button>
      )}
      <Button type="button" className="w-fit" onClick={signIn} disabled={!available || busy}>
        Sign in with a passkey
      </Button>
      {secondFactor && (
        <form onSubmit={verifyFactor} className="grid max-w-sm gap-3">
          <label htmlFor="passkey-second-factor-method">
            Use an authenticator or recovery code
          </label>
          <select
            id="passkey-second-factor-method"
            value={method}
            onChange={(event) =>
              setMethod(
                event.currentTarget.value === "recoveryCode" ? "recoveryCode" : "authenticator",
              )
            }
          >
            <option value="authenticator">Authenticator code</option>
            <option value="recoveryCode">Recovery code</option>
          </select>
          <label htmlFor="passkey-second-factor-code">Code</label>
          <input
            id="passkey-second-factor-code"
            name="code"
            className="rounded border p-2"
            required
            inputMode={method === "authenticator" ? "numeric" : "text"}
            autoComplete="one-time-code"
            maxLength={35}
          />
          <Button type="submit" disabled={busy}>
            Finish sign-in
          </Button>
        </form>
      )}
      <a href="/account/authenticator-preview">Set up an authenticator</a>
      <a href="/account/sessions-preview">View active sessions</a>
    </section>
  );
}
