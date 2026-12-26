import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
export type TurnstileAction = "signup" | "password-signin" | "password-recovery";
import { DEVELOPMENT_ORIGIN, PRODUCTION_ORIGIN } from "@/shared/constants/application";
import { readLoopbackAuthOrigin } from "./preview-origin";
const hostedOrigin = (origin: string) =>
  origin === DEVELOPMENT_ORIGIN || origin === PRODUCTION_ORIGIN;

/** Protected hosted previews must verify a fresh token before any account work.
 * Loopback fixtures stay isolated; no public deployment may opt out. */
export async function verifyTurnstile(
  vars: Record<string, unknown>,
  origin: string,
  action: TurnstileAction,
  data: unknown,
  send: typeof fetch = fetch,
): Promise<{ ok: boolean; body: unknown }> {
  if (readLoopbackAuthOrigin(origin)) return { ok: true, body: data };
  const reject = { ok: false, body: null };
  if (!hostedOrigin(origin)) return reject;
  if (!data || typeof data !== "object" || Array.isArray(data)) return reject;
  const { turnstileToken, ...body } = data as Record<string, unknown>;
  const secret = vars.TURNSTILE_SECRET;
  if (
    typeof secret !== "string" ||
    !secret ||
    typeof turnstileToken !== "string" ||
    turnstileToken.length === 0 ||
    turnstileToken.length > 2048
  )
    return reject;
  try {
    const result = await send("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: turnstileToken }),
    });
    if (!result.ok) return reject;
    const check = (await result.json()) as {
      success?: unknown;
      action?: unknown;
      hostname?: unknown;
    } | null;
    if (
      check?.success !== true ||
      check.action !== action ||
      check.hostname !== new URL(origin).hostname
    )
      return reject;
    return { ok: true, body };
  } catch {
    return reject;
  }
}

export async function hostedAuthAdmission(
  vars: Record<string, unknown>,
  origin: string,
  request: Request,
  db: D1Database,
  email?: string,
) {
  if (readLoopbackAuthOrigin(origin)) return true;
  if (!hostedOrigin(origin)) return false;
  const secret = vars.AUTH_ADMISSION_KEY;
  const ip = request.headers.get("CF-Connecting-IP");
  if (typeof secret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(secret) || !ip) return false;
  const raw = Uint8Array.from(atob(secret.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) =>
    c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const store = createAuthAdmissionStore(db, key);
  const now = new Date();
  if (!(await store.consume("authIp", ip, now))) return false;
  return (
    !email ||
    ((await store.consume("registrationIp", ip, now)) &&
      (await store.consume("registration", email, now)))
  );
}
