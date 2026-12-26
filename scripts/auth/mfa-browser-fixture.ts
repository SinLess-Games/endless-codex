import { createAuthPasskeyStore } from "@/worker/database/auth-passkeys";
import { createAuthNativeGrantStore } from "@/worker/database/auth-native-grants";
import { createAuthNativeSessionStore } from "@/worker/database/auth-native-sessions";
// Dedicated Miniflare fixture, never imported by the application Worker.
import { createAuthRecoveryCodeStore } from "@/worker/database/auth-recovery-codes";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthTotpChallengeStore } from "@/worker/database/auth-totp-challenges";
import { createAuthTotpFactorStore } from "@/worker/database/auth-totp-factors";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { createOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";

const email = "mfa-browser@example.test";
const nativeClient = {
  clientId: "synthetic-desktop",
  redirectUri: "http://127.0.0.1:49217/callback",
};
const password = "synthetic only browser password";
const terms = { termsVersion: "test-terms", privacyVersion: "test-privacy" };
type FixtureEnv = {
  DB: D1Database;
  ORIGIN: string;
  ENABLE_SYNTHETIC_FIXTURE: string;
  SEED_KEY: string;
};
const headers = { "Cache-Control": "no-store" };

const cookie = (name: string, token: string) =>
  name + "=" + token + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=300";
const readCookie = (request: Request, name: string) => {
  const value = request.headers
    .get("Cookie")
    ?.split("; ")
    .find((v) => v.startsWith(name + "="));
  return value?.slice(name.length + 1);
};

export default {
  async fetch(request: Request, env: FixtureEnv) {
    const url = new URL(request.url);
    if (
      env.ENABLE_SYNTHETIC_FIXTURE !== "true" ||
      url.origin !== env.ORIGIN ||
      !["127.0.0.1", "localhost"].includes(url.hostname)
    )
      return new Response(null, { status: 404, headers });
    if (request.method === "GET" && url.pathname === "/") {
      return new Response("<!doctype html><title>Synthetic MFA test fixture</title>", {
        headers: { ...headers, "Content-Type": "text/html" },
      });
    }
    if (request.method !== "POST" || request.headers.get("Origin") !== env.ORIGIN) {
      return new Response(null, { status: 403, headers });
    }

    const key = await crypto.subtle.importKey(
      "raw",
      Uint8Array.from(atob(env.SEED_KEY), (value) => value.charCodeAt(0)),
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"],
    );
    const readKey = async (version: number) => (version === 1 ? key : null);
    const credentials = createAuthCredentialStore(env.DB);
    const factors = createAuthTotpFactorStore(env.DB, readKey);
    const challenges = createAuthTotpChallengeStore(env.DB, readKey);
    const sessions = createAuthWebSessionStore(env.DB);
    const now = new Date();
    const data = await request.json<Record<string, unknown>>();
    if (url.pathname === "/fixture/enroll") {
      const { userId } = await credentials.register(
        {
          ...terms,
          email,
          password,
          displayName: "Synthetic browser fixture",
          acceptsTerms: true,
          acceptsPrivacy: true,
          ageAttested: true,
        },
        terms,
        now,
      );
      await env.DB.prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
        .bind(now.getTime(), userId)
        .run();
      const at = new Date(now.getTime() - 60_000);
      const enrollment = await factors.beginEnrollment(userId, 1, at);
      if (!enrollment) return new Response(null, { status: 400, headers });
      const { seed, factorId } = enrollment;
      return Response.json(
        { seed: Array.from(seed), factorId, userId, at: at.getTime() },
        { headers },
      );
    }
    if (url.pathname === "/fixture/confirm" && typeof data.at === "number") {
      const ok = await factors.confirmEnrollment(
        String(data.userId),
        String(data.factorId),
        String(data.code),
        new Date(data.at),
      );
      return new Response(null, { status: ok ? 204 : 400, headers });
    }
    if (url.pathname === "/fixture/start") {
      const proof = await credentials.verifyFirstFactor(String(data.email), String(data.password));
      const binding = createOpaqueAuthToken();
      const challenge = proof && (await challenges.begin(proof, binding, now));
      return challenge
        ? Response.json(
            { challenge: challenge.token },
            { headers: { ...headers, "Set-Cookie": cookie("fixture-mfa", binding) } },
          )
        : new Response(null, { status: 401, headers });
    }
    if (url.pathname === "/fixture/complete") {
      const binding = readCookie(request, "fixture-mfa");
      const session =
        binding &&
        (await challenges.complete(String(data.challenge), binding, String(data.code), now));
      return new Response(
        null,
        session
          ? {
              status: 204,
              headers: { ...headers, "Set-Cookie": cookie("fixture-session", session.token) },
            }
          : { status: 401, headers },
      );
    }
    if (url.pathname === "/fixture/recovery-codes") {
      const session = readCookie(request, "fixture-session");
      const codes = session && (await createAuthRecoveryCodeStore(env.DB).rotate(session, now));
      return codes
        ? Response.json({ codes }, { headers })
        : new Response(null, { status: 401, headers });
    }
    if (url.pathname === "/fixture/complete-recovery") {
      const binding = readCookie(request, "fixture-mfa");
      const session =
        binding &&
        (await challenges.completeWithRecovery(
          String(data.challenge),
          binding,
          String(data.code),
          now,
        ));
      return new Response(
        null,
        session
          ? {
              status: 204,
              headers: { ...headers, "Set-Cookie": cookie("fixture-session", session.token) },
            }
          : { status: 401, headers },
      );
    }
    if (url.pathname.startsWith("/fixture/native/")) {
      const grants = createAuthNativeGrantStore(env.DB);
      const native = createAuthNativeSessionStore(env.DB);
      if (url.pathname === "/fixture/native/issue") {
        const cookie = readCookie(request, "fixture-session");
        const grant =
          cookie && (await grants.issue(cookie, nativeClient, String(data.challenge), now));
        return grant
          ? Response.json(grant, { headers })
          : new Response(null, { status: 401, headers });
      }
      if (url.pathname === "/fixture/native/redeem") {
        const tokens = await grants.redeem(
          String(data.code),
          nativeClient,
          String(data.verifier),
          now,
        );
        return tokens
          ? Response.json(tokens, { headers })
          : new Response(null, { status: 401, headers });
      }
      if (url.pathname === "/fixture/native/refresh") {
        const tokens = await native.refresh(String(data.refreshToken), nativeClient.clientId, now);
        return tokens
          ? Response.json(tokens, { headers })
          : new Response(null, { status: 401, headers });
      }
      if (url.pathname === "/fixture/native/session") {
        const bearer = request.headers.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
        const session = bearer && (await native.findActive(bearer, nativeClient.clientId, now));
        return new Response(null, { status: session ? 204 : 401, headers });
      }
    }
    if (url.pathname.startsWith("/fixture/passkey/")) {
      const passkeys = createAuthPasskeyStore(env.DB);
      const target = { origin: env.ORIGIN, rpId: url.hostname };
      const fail = () => new Response(null, { status: 401, headers });
      if (url.pathname.endsWith("/registration")) {
        const authenticated = readCookie(request, "fixture-session");
        const session = authenticated && (await sessions.findActive(authenticated, now));
        const proof = await credentials.verifyFirstFactor(email, String(data.password));
        const nonce = createOpaqueAuthToken();
        const enrollment =
          session &&
          proof &&
          session.userId === proof.userId &&
          (await passkeys.beginRegistration(
            {
              userId: proof.userId,
              sessionId: session.id,
              passwordRevision: proof.credentialRevision,
            },
            nonce,
            target,
            now,
          ));
        return enrollment
          ? Response.json(enrollment, {
              headers: { ...headers, "Set-Cookie": cookie("fixture-passkey", nonce) },
            })
          : fail();
      }
      if (url.pathname.endsWith("/request")) {
        const nonce = createOpaqueAuthToken();
        const challenge = await passkeys.beginAuthentication(nonce, target, now);
        return challenge
          ? Response.json(
              { challenge },
              { headers: { ...headers, "Set-Cookie": cookie("fixture-passkey", nonce) } },
            )
          : fail();
      }
      const nonce = readCookie(request, "fixture-passkey");
      if (!nonce) return fail();
      if (url.pathname.endsWith("/stage")) {
        const result = await passkeys.stageRegistration(
          String(data.challenge),
          nonce,
          target,
          data.credential,
          now,
        );
        return result ? Response.json(result, { headers }) : fail();
      }
      const result = url.pathname.endsWith("/activate")
        ? await passkeys.activate(String(data.challenge), nonce, target, data.credential, now)
        : await passkeys.authenticate(String(data.challenge), nonce, target, data.credential, now);
      return new Response(null, { status: result ? 204 : 401, headers });
    }
    if (url.pathname === "/fixture/session") {
      const token = readCookie(request, "fixture-session");
      const active = token && (await sessions.findActive(token, now));
      return new Response(null, { status: active ? 204 : 401, headers });
    }
    return new Response(null, { status: 404, headers });
  },
};
