export type TurnstileAction = "signup" | "password-signin" | "password-recovery";
const hostedOrigin = "https://dev.endless-codex.com";

/** Protected hosted previews must verify a fresh token before any account work.
 * Loopback fixtures stay isolated; no public deployment may opt out. */
export async function verifyTurnstile(
  vars: Record<string, unknown>,
  origin: string,
  action: TurnstileAction,
  data: unknown,
  send: typeof fetch = fetch,
): Promise<{ ok: boolean; body: unknown }> {
  if (origin !== hostedOrigin) return { ok: true, body: data };
  const reject = { ok: false, body: null };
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
