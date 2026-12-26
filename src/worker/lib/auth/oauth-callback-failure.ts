/** Fixed, nonsecret categories only. Never forward raw provider error text. */
export function oauthCallbackFailure(error: unknown) {
  if (!error || typeof error !== "object") return null;
  const outer = error as Record<string, unknown>;
  const cause = outer.cause;
  const inner =
    cause &&
    typeof cause === "object" &&
    "err" in cause &&
    cause.err &&
    typeof cause.err === "object"
      ? (cause.err as Record<string, unknown>)
      : {};
  if (inner.error === "invalid_client" || inner.error === "unauthorized_client")
    return "provider-credentials";
  if (inner.error === "invalid_grant") return "provider-grant";
  if (outer.type === "InvalidCheck") return "provider-session";
  if (outer.type === "OAuthCallbackError") return "provider-denied";
  return "provider-error";
}
