type Stage = "token" | "profile";
export function discordFailureCategory(stage: Stage | null, status: number) {
  if (!stage) return "discord-pre-exchange";
  const category =
    status === 200
      ? "invalid"
      : status === 0
        ? "network"
        : [400, 401, 403, 429].includes(status)
          ? String(status)
          : "unexpected";
  return "discord-" + stage + "-" + category;
}

/** Only a fixed upstream origin and endpoint are allowed; never follow redirects. */
export function discordOAuthFetch(
  note: (stage: Stage, status: number) => void,
  send: typeof fetch = fetch,
): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://discord.com") throw new Error("Unexpected Discord OAuth origin");
    const stage =
      url.pathname === "/api/oauth2/token"
        ? "token"
        : url.pathname === "/api/users/@me"
          ? "profile"
          : null;
    if (!stage) throw new Error("Unexpected Discord OAuth endpoint");
    note(stage, 0);
    const response = await send(input, { ...init, redirect: "manual" });
    note(stage, response.status);
    return response;
  };
}
