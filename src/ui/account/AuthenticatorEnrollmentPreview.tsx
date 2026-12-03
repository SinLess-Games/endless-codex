import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

const endpoint = "/api/v1/auth/mfa/enroll";
type Enrollment = { factorId: string; manualKey: string; matrix: string[] };

function readEnrollment(value: unknown): Enrollment | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<Enrollment>;
  if (
    typeof row.factorId !== "string" ||
    !/^[0-9a-f-]{36}$/.test(row.factorId) ||
    typeof row.manualKey !== "string" ||
    !/^[A-Z2-7]{32}$/.test(row.manualKey) ||
    !Array.isArray(row.matrix) ||
    row.matrix.length < 21 ||
    row.matrix.length > 177 ||
    !row.matrix.every(
      (item) =>
        typeof item === "string" && item.length === row.matrix?.length && /^[01]+$/.test(item),
    )
  )
    return null;
  return row as Enrollment;
}

async function postJson(path: string, body: unknown, csrf?: string, signal?: AbortSignal) {
  return fetch(endpoint + path, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    signal,
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    body: JSON.stringify(body),
  });
}

function QrCode({ matrix }: { matrix: string[] }) {
  const side = matrix.length + 8;
  const path = matrix
    .flatMap((row, y) =>
      Array.from(row, (value, x) =>
        value === "1" ? "M" + (x + 4) + " " + (y + 4) + "h1v1h-1z" : "",
      ),
    )
    .join("");
  return (
    <svg
      role="img"
      aria-label="Authenticator setup QR code"
      data-qr-size={matrix.length}
      viewBox={`0 0 ${side} ${side}`}
      className="w-60 max-w-full"
      shapeRendering="crispEdges"
    >
      <rect width={side} height={side} fill="#fff" />
      <path fill="#000" d={path} />
    </svg>
  );
}

export function AuthenticatorEnrollmentPreview() {
  const [csrf, setCsrf] = useState<string | null>(null);
  const [pending, setPending] = useState<Enrollment | null>(null);
  const [status, setStatus] = useState("Checking your local session…");
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      try {
        const response = await postJson("/csrf", {}, undefined, abort.signal);
        if (!response.ok) {
          setStatus("Sign in to an eligible local account before setting up an authenticator.");
          return;
        }
        const data = (await response.json()) as { csrfToken?: unknown };
        if (typeof data.csrfToken !== "string") throw new Error("Missing proof");
        setCsrf(data.csrfToken);
        setStatus("");
      } catch {
        if (!abort.signal.aborted) setStatus("Authenticator setup is unavailable.");
      }
    })();
    return () => abort.abort();
  }, []);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!csrf || busy) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get("password") ?? "");
    form.reset();
    setBusy(true);
    setStatus("");
    try {
      const result = await postJson("/start", { password }, csrf);
      if (!result.ok) {
        setStatus(
          result.status === 409
            ? "An authenticator is already configured or setup is in progress."
            : "Could not start setup. Check your password and try again.",
        );
        return;
      }
      const next = readEnrollment(await result.json());
      if (!next) throw new Error("Invalid enrollment response");
      setPending(next);
    } catch {
      setStatus("Could not open authenticator setup.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!csrf || !pending || busy) return;
    const form = event.currentTarget;
    const code = String(new FormData(form).get("code") ?? "");
    form.reset();
    setBusy(true);
    setStatus("");
    try {
      const result = await postJson("/confirm", { factorId: pending.factorId, code }, csrf);
      if (result.status !== 204) {
        setStatus("That code wasn’t accepted. Check your authenticator or restart setup.");
        return;
      }
      setPending(null);
      setCsrf(null);
      setComplete(true);
      setStatus(
        "Authenticator enabled. You’ve been signed out of existing sessions; sign in again with a fresh code.",
      );
    } catch {
      setStatus("Could not confirm authenticator setup.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="site-detail-card grid gap-4"
      aria-labelledby="authenticator-enrollment-title"
    >
      <h1 id="authenticator-enrollment-title" className="font-heading text-2xl">
        Authenticator setup
      </h1>
      <p>
        Local preview. Use a standard authenticator app. Your QR code and setup key are private.
      </p>
      {status && <p role="status">{status}</p>}
      {!complete && csrf && !pending && (
        <form onSubmit={start} className="grid max-w-sm gap-3">
          <label htmlFor="auth-enroll-password">Confirm your password</label>
          <input
            id="auth-enroll-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="rounded border p-2"
          />
          <Button type="submit" disabled={busy}>
            Set up authenticator
          </Button>
        </form>
      )}
      {pending && (
        <div className="grid gap-4">
          <p>Scan this code in your authenticator app, then enter the six-digit code it shows.</p>
          <QrCode matrix={pending.matrix} />
          <details>
            <summary>Enter a setup key instead</summary>
            <p>Type: time based, six digits, 30 seconds.</p>
            <code data-testid="authenticator-manual-key">{pending.manualKey}</code>
          </details>
          <form onSubmit={confirm} className="grid max-w-sm gap-3">
            <label htmlFor="auth-enroll-code">Authenticator code</label>
            <input
              id="auth-enroll-code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              className="rounded border p-2"
            />
            <Button type="submit" disabled={busy}>
              Confirm authenticator
            </Button>
          </form>
        </div>
      )}
      <a href="/account/passkey-preview">Set up or use a passkey</a>
    </section>
  );
}
