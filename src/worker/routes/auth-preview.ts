import { oauthCallbackFailure } from "@/worker/lib/auth/oauth-callback-failure";
import { oauthProviderCredentials } from "@/worker/lib/auth/oauth-provider-secrets";
import {
  createAuthConnectionStore,
  isConnectionProvider,
} from "@/worker/database/auth-connections";
import {
  AUTH_CONNECTIONS_COOKIE,
  authConnectionCookie,
  authConnectionsEnabled,
} from "@/worker/routes/auth-connections-preview";
import { readUniqueAuthCookie, readWebAuthCookie } from "@/worker/lib/auth/session-csrf";
import { Auth, customFetch, type AuthConfig } from "@auth/core";
import type { Adapter, AdapterUser } from "@auth/core/adapters";
import Discord from "@auth/core/providers/discord";
import GitHub from "@auth/core/providers/github";
import Google from "@auth/core/providers/google";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import { createOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import type { AppEnvironment } from "@/worker/config/environment";
import type { FeatureFlagKey } from "@/shared/schemas/feature-flags";

export const AUTH_PREVIEW_PATH = "/api/v1/auth";
const PREVIEW_SESSION_SECONDS = 900;
type OAuthOptions = {
  clientId: string;
  clientSecret: string;
  allowDangerousEmailAccountLinking: false;
  [customFetch]?: typeof fetch;
};
const providers = [
  {
    id: "discord",
    flag: "authDiscord",
    load: (options: OAuthOptions) =>
      Discord({
        ...options,
        checks: ["pkce", "state"],
        client: { token_endpoint_auth_method: "client_secret_post" },
      }),
  },
  {
    id: "github",
    flag: "authGitHub",
    load: (options: OAuthOptions) => GitHub({ ...options, checks: ["pkce", "state"] }),
  },
  {
    id: "google",
    flag: "authGoogle",
    load: (options: OAuthOptions) => Google({ ...options, checks: ["pkce", "state", "nonce"] }),
  },
] as const satisfies readonly {
  id: string;
  flag: FeatureFlagKey;
  load: (options: OAuthOptions) => AuthConfig["providers"][number];
}[];
const allowedIds = new Set<string>(providers.map(({ id }) => id));

type UserRow = {
  id: string;
  name: string;
  email: string;
  verified_at: number;
};

export function createExistingAccountAdapter(binding: D1Database): Adapter {
  const sessions = createAuthWebSessionStore(binding);
  const identityQuery =
    "SELECT u.id, u.display_name AS name, a.email, a.email_verified_at AS verified_at " +
    "FROM auth_identities a JOIN users u ON u.id = a.user_id ";
  async function verifiedUser(where: string, ...params: string[]): Promise<AdapterUser | null> {
    const row = await binding
      .withSession("first-primary")
      .prepare(identityQuery + where + " AND a.email_verified_at IS NOT NULL")
      .bind(...params)
      .first<UserRow>();
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      emailVerified: new Date(row.verified_at),
    };
  }
  const getUser = (id: string) => verifiedUser("WHERE u.id = ?", id);
  const denyEnrollment = async () => {
    throw new Error("Account enrollment is not available in this preview");
  };

  return {
    getUser,
    getUserByEmail(email) {
      return verifiedUser("WHERE a.email = ?", email);
    },
    async getUserByAccount({ provider, providerAccountId }) {
      if (!allowedIds.has(provider)) return null;
      return verifiedUser(
        "JOIN auth_provider_accounts p ON p.user_id = a.user_id WHERE p.provider = ? AND p.provider_account_id = ?",
        provider,
        providerAccountId,
      );
    },
    createUser: denyEnrollment,
    updateUser: denyEnrollment,
    linkAccount: denyEnrollment,
    async createSession(session) {
      if (
        !(await sessions.saveVerifiedOAuth(
          session.sessionToken,
          session.userId,
          new Date(),
          session.expires,
        ))
      )
        throw new Error("OAuth preview session not permitted");
      return session;
    },
    async getSessionAndUser(token) {
      const record = await sessions.findActive(token, new Date());
      if (!record) return null;
      const user = await getUser(record.userId);
      if (!user) return null;
      return {
        session: { sessionToken: token, userId: record.userId, expires: record.expiresAt },
        user,
      };
    },
    async updateSession({ sessionToken }) {
      // A read or client-supplied update cannot extend the absolute expiry.
      const record = await sessions.findActive(sessionToken, new Date());
      return record ? { sessionToken, userId: record.userId, expires: record.expiresAt } : null;
    },
    async deleteSession(sessionToken) {
      await sessions.revoke(sessionToken, new Date());
    },
  };
}

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const unavailable = () => new Response(null, { status: 404, headers });

export async function handleAuthPreview(
  incoming: Request,
  env: Env,
  environment: AppEnvironment,
): Promise<Response> {
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (
    (environment !== "development" && environment !== "test") ||
    vars?.AUTH_OAUTH_PREVIEW_ENABLED !== "true"
  ) {
    return unavailable();
  }

  const origin = await readAuthPreviewOrigin(
    incoming,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const secret = vars.AUTH_SECRET;
  const target = new URL(incoming.url);
  if (
    !origin ||
    target.origin !== origin ||
    typeof secret !== "string" ||
    secret.trim().length < 32 ||
    !env.DB
  ) {
    return unavailable();
  }
  if (incoming.method !== "GET" && incoming.method !== "POST") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST" } });
  }

  // No provider-specific operation is reachable without its D1 release flag
  // and server-only configuration. Read from the primary, never a shared cache.
  const primary = env.DB.withSession("first-primary");
  const enabled: AuthConfig["providers"] = [];
  // Per-request, transient diagnostic state. No response bodies, secrets or
  // provider credentials are logged or retained.
  let discordStage: "token" | "profile" | null = null;
  let discordStatus = 0;
  const discordFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://discord.com") throw new Error("Unexpected Discord OAuth origin");
    if (url.pathname === "/api/oauth2/token") discordStage = "token";
    else if (url.pathname === "/api/users/@me") discordStage = "profile";
    else throw new Error("Unexpected Discord OAuth endpoint");
    discordStatus = 0;
    const result = await fetch(input, { ...init, redirect: "manual" });
    discordStatus = result.status;
    return result;
  };
  for (const spec of providers) {
    if (origin === "https://dev.endless-codex.com" && spec.id === "github") continue;
    const credentials = await oauthProviderCredentials(vars, spec.id);
    if (!credentials) continue;

    const flag = await primary
      .prepare(
        "SELECT enabled FROM feature_flag_changes WHERE key = ? ORDER BY revision DESC LIMIT 1",
      )
      .bind(spec.flag)
      .first<number>("enabled");
    if (flag === 1)
      enabled.push(
        spec.load({
          ...credentials,
          allowDangerousEmailAccountLinking: false,
          ...(spec.id === "discord" ? { [customFetch]: discordFetch } : {}),
        }),
      );
  }
  if (enabled.length === 0) return unavailable();

  const linkRoute = target.pathname.match(
    /^\/api\/v1\/auth\/(signin|callback)\/(discord|google|github)$/,
  );
  const linkProvider = linkRoute?.[2];
  const linkPresent =
    linkRoute &&
    (incoming.headers.get("Cookie") ?? "")
      .split(";")
      .some((entry) => entry.trim().startsWith(AUTH_CONNECTIONS_COOKIE + "="));
  const linkIntent = linkPresent ? readUniqueAuthCookie(incoming, AUTH_CONNECTIONS_COOKIE) : null;
  const linkSession = linkPresent ? readWebAuthCookie(incoming) : null;
  const linking = linkIntent && linkSession && (await authConnectionsEnabled(env));
  const connections = createAuthConnectionStore(env.DB);

  const adapter = createExistingAccountAdapter(env.DB);
  const request = new Request(incoming);
  request.headers.delete("Forwarded");
  request.headers.delete("X-Forwarded-Host");
  request.headers.delete("X-Forwarded-Proto");
  let callbackFailure: string | null = null;
  const response = await Auth(request, {
    basePath: AUTH_PREVIEW_PATH,
    adapter,
    providers: enabled,
    secret,
    trustHost: true, // The incoming origin is pinned and hosted development requires a verified Access assertion.
    session: {
      strategy: "database",
      maxAge: PREVIEW_SESSION_SECONDS,
      updateAge: PREVIEW_SESSION_SECONDS,
      generateSessionToken: createOpaqueAuthToken,
    },
    callbacks: {
      async signIn({ account }) {
        if (!account || !allowedIds.has(account.provider)) return false;
        if (linkPresent && linkRoute?.[1] === "callback") {
          const state = target.searchParams.getAll("state");
          if (
            !linking ||
            !linkIntent ||
            !linkSession ||
            state.length !== 1 ||
            account.provider !== linkProvider ||
            !isConnectionProvider(account.provider)
          )
            return false;
          const linked = await connections.complete(
            linkIntent,
            linkSession,
            account.provider,
            state[0],
            account.providerAccountId,
            new Date(),
          );
          // An explicit URL ends Auth.js processing before its normal
          // login/link behavior. Do not create a new session or call its adapter linker.
          return new URL(
            linked
              ? "/account/connections-preview?connection=linked"
              : "/account/connections-preview?connection=unavailable",
            origin,
          ).href;
        }

        const linked = await adapter.getUserByAccount?.({
          provider: account.provider,
          providerAccountId: account.providerAccountId,
        });
        return Boolean(
          linked?.emailVerified &&
          !(await createAuthWebSessionStore(env.DB).requiresMfa(linked.id)),
        );
      },
      session({ user, session }) {
        // Never include the raw database session token or provider tokens.
        return { expires: session.expires, user: { id: user.id, name: user.name } };
      },
    },
    logger: {
      error(error) {
        // Classify a failed linking callback without logging provider responses,
        // tokens, URLs, account data, messages or stack traces.
        if (linkRoute?.[1] === "callback") {
          callbackFailure = oauthCallbackFailure(error);
          if (linkProvider === "discord" && callbackFailure === "provider-error") {
            callbackFailure = discordStage
              ? "discord-" +
                discordStage +
                "-" +
                (discordStatus === 200
                  ? "invalid"
                  : discordStatus === 0
                    ? "network"
                    : discordStatus === 401 ||
                        discordStatus === 403 ||
                        discordStatus === 429 ||
                        discordStatus === 400
                      ? String(discordStatus)
                      : "unexpected")
              : "discord-pre-exchange";
          }
        }
      },
      warn() {},
      debug() {},
    },
  });
  // Auth.js may return an immutable Response.redirect() on denied callbacks.
  // Copy the Headers object rather than flattening multiple Set-Cookie values.
  const safeHeaders = new Headers(response.headers);
  if (linkPresent && linkRoute?.[1] === "signin" && incoming.method === "POST") {
    const location = safeHeaders.get("Location");
    if (
      !linking ||
      !linkSession ||
      !linkIntent ||
      !linkProvider ||
      !isConnectionProvider(linkProvider) ||
      !location ||
      response.status !== 302
    )
      return new Response(null, { status: 403, headers });
    let state: string[];
    try {
      state = new URL(location, origin).searchParams.getAll("state");
    } catch {
      return new Response(null, { status: 403, headers });
    }
    if (
      state.length !== 1 ||
      !(await connections.bindOAuthState(
        linkIntent,
        linkSession,
        linkProvider,
        state[0],
        new Date(),
      ))
    )
      return new Response(null, { status: 403, headers });
  }
  if (linkPresent && linkRoute?.[1] === "callback") {
    safeHeaders.append("Set-Cookie", authConnectionCookie("", 0, target.protocol === "https:"));
  }
  if (linkRoute?.[1] === "callback" && callbackFailure) {
    safeHeaders.set(
      "Location",
      new URL("/account/connections-preview?connection=" + callbackFailure, origin).href,
    );
    safeHeaders.set("Cache-Control", "no-store");
    safeHeaders.set("Referrer-Policy", "no-referrer");
    return new Response(null, { status: 302, headers: safeHeaders });
  }

  safeHeaders.set("Cache-Control", "no-store");
  // Chrome serializes the Origin of a same-origin form navigation as null
  // under no-referrer, which correctly fails the app's CSRF origin guard.
  // This exact-origin HTML page can disclose only its origin, never
  // its path or query. Keep no-referrer on callbacks and all other responses.
  const signInPage =
    incoming.method === "GET" &&
    target.pathname === AUTH_PREVIEW_PATH + "/signin" &&
    response.ok &&
    safeHeaders.get("Content-Type")?.startsWith("text/html");
  safeHeaders.set("Referrer-Policy", signInPage ? "strict-origin" : "no-referrer");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: safeHeaders,
  });
}
