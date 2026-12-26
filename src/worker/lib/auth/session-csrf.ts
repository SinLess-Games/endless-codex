import { authTokenPattern } from "@/worker/lib/auth/opaque-token";

const encoder = new TextEncoder();

export function readUniqueAuthCookie(request: Request, name: string) {
  const values = (request.headers.get("Cookie") ?? "")
    .split(";")
    .map((item) => item.trim())
    .filter((item) => item.startsWith(name + "="));
  const cookie = values.length === 1 ? values[0].slice(name.length + 1) : "";
  return authTokenPattern.test(cookie) ? cookie : null;
}

export function readWebAuthCookie(request: Request) {
  const secure = new URL(request.url).protocol === "https:";
  return readUniqueAuthCookie(request, (secure ? "__Secure-" : "") + "authjs.session-token");
}

/** Possession of a session cookie is not enough for a state-changing request.
 * The caller additionally pins the request origin and checks the active
 * session. This proof is specific to a security operation and session. */
export async function browserSessionCsrf(
  token: string,
  purpose:
    | "connections"
    | "authenticator-enrollment"
    | "passkeys"
    | "session-management"
    | "campaign-authorization"
    | "staff-authorization"
    | "product-authorization"
    | "account-profile-preview"
    | "native-sign-in"
    | "profile-cosmetics"
    | "profile-blocking"
    | "account-data-export"
    | "account-deletion"
    | "stripe-checkout",
) {
  if (!authTokenPattern.test(token)) return null;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(token),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return Array.from(
    new Uint8Array(
      await crypto.subtle.sign(
        "HMAC",
        key,
        encoder.encode("endless-codex/auth/browser-csrf/v1/" + purpose),
      ),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function verifyBrowserSessionCsrf(
  token: string,
  supplied: string | null,
  purpose:
    | "connections"
    | "authenticator-enrollment"
    | "passkeys"
    | "session-management"
    | "campaign-authorization"
    | "staff-authorization"
    | "product-authorization"
    | "account-profile-preview"
    | "native-sign-in"
    | "profile-cosmetics"
    | "profile-blocking"
    | "account-data-export"
    | "account-deletion"
    | "stripe-checkout",
) {
  if (!supplied || !authTokenPattern.test(supplied)) return false;
  const expected = await browserSessionCsrf(token, purpose);
  if (!expected) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  return diff === 0;
}
