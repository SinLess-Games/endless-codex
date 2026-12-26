import { createHmac } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createAuthConnectionStore } from "@/worker/database/auth-connections";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { browserSessionCsrf } from "@/worker/lib/auth/session-csrf";
import { encodeTotpEnvelope, sealTotpSeed } from "@/worker/lib/auth/totp-seal";
import {
  AUTH_CONNECTIONS_LIST,
  AUTH_CONNECTIONS_UNLINK,
  handleAuthConnectionsPreview,
} from "@/worker/routes/auth-connections-preview";

import {
  AUTH_MFA_PASSWORD_PATH,
  AUTH_MFA_VERIFY_PATH,
  handleMfaPreview,
} from "@/worker/routes/auth-mfa-preview";

const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");

describe("local D1 account unlink", () => {
  let mf: InstanceType<typeof Miniflare>;
  let db: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        port: 0,
        cf: false,
        workers: [
          {
            name: "account-unlink-test",
            modules: true,
            script: "export default { fetch() { return new Response('local test'); } }",
            compatibilityDate: "2025-10-08",
            compatibilityFlags: ["nodejs_compat", "enable_request_signal"],
            d1Databases: { DB: "synthetic-unlink" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    db = await mf.getD1Database("DB");
    const dir = new URL("../../../migrations/", import.meta.url);
    for (const name of readdirSync(dir)
      .sort()
      .filter((file) => /^\d{4}_.*\.sql$/.test(file))) {
      const sql = readFileSync(new URL(name, dir), "utf8").replace(/^--(?!>).*$/gm, "");
      const statements = (
        sql.includes("--> statement-breakpoint")
          ? sql.split("--> statement-breakpoint")
          : sql.split(";")
      )
        .map((part) => part.trim())
        .filter(Boolean);
      await db.batch(statements.map((statement) => db.prepare(statement)));
    }
  });

  afterAll(async () => {
    await mf?.dispose();
  });

  it("requires local session, CSRF and password, and atomically unlinks once without deleting the fallback", async () => {
    const origin = "http://localhost:4173";
    const now = new Date(Date.now() - 1000);
    const timestamp = now.getTime();
    const expires = new Date(timestamp + 900_000);
    const password = "test only secure account password";
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const email = "account-unlink@example.test";
    const store = createAuthCredentialStore(db);
    const { userId } = await store.register(
      {
        ...policy,
        email,
        password,
        displayName: "Unlink fixture",
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    const seed = new Uint8Array(20).fill(4);
    const keyBytes = new Uint8Array(32).fill(7);
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
    const factorId = "unlink-fixture-factor";
    const packed = await sealTotpSeed(key, { userId, factorId, keyVersion: 1 }, seed);
    const session = await createAuthWebSessionStore(db).create(userId, now, expires);
    const secondSession = await createAuthWebSessionStore(db).create(userId, now, expires);
    await db.batch([
      db
        .prepare("UPDATE auth_identities SET email_verified_at=? WHERE user_id=?")
        .bind(timestamp, userId),
      db
        .prepare(
          "INSERT INTO feature_flag_changes (key,revision,enabled,actor_id,reason) VALUES ('authAccountLinking',1,1,?,'fixture'),('authEmailPassword',1,0,?,'fixture')",
        )
        .bind(userId, userId),
      db
        .prepare(
          "INSERT INTO auth_totp_factors(user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES(?,?,?,1,?,?,?,0)",
        )
        .bind(
          userId,
          factorId,
          encodeTotpEnvelope(packed),
          timestamp,
          timestamp + 60_000,
          timestamp,
        ),
      db
        .prepare("UPDATE auth_web_sessions SET mfa_verified_factor_id=? WHERE id=?")
        .bind(factorId, session.id),
      db
        .prepare(
          "INSERT INTO auth_provider_accounts(provider,provider_account_id,user_id) VALUES('discord','fixture-subject',?),('google','fixture-google',?)",
        )
        .bind(userId, userId),
    ]);
    const proof = await store.verifyFirstFactor(email, password);
    if (!proof) throw new Error("Expected password proof");
    const connections = createAuthConnectionStore(db);
    const intent = await connections.begin(proof, session.token, "discord", now);
    if (!intent) throw new Error("Expected open intent");
    const state = "fixture-only-0123456789-012345";
    expect(await connections.bindOAuthState(intent, session.token, "discord", state, now)).toBe(
      true,
    );
    const env = {
      DB: db,
      AUTH_ACCOUNT_LINKING_PREVIEW_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
      AUTH_MFA_PREVIEW_ENABLED: "true",
      AUTH_ADMISSION_KEY: Buffer.alloc(32, 8).toString("base64url"),
      AUTH_TOTP_PREVIEW_KEY: Buffer.from(keyBytes).toString("base64url"),
    } as unknown as Env;
    const validCsrf = (await browserSessionCsrf(session.token, "connections"))!;
    const wrongCsrf = (await browserSessionCsrf(secondSession.token, "connections"))!;
    const list = (token: string, csrf: string, body = "{}") =>
      handleAuthConnectionsPreview(
        "list",
        new Request(origin + AUTH_CONNECTIONS_LIST, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: "authjs.session-token=" + token,
            Origin: origin,
            "X-CSRF-Token": csrf,
          },
          body,
        }),
        env,
        "test",
      );
    expect((await list(session.token, wrongCsrf)).status).toBe(403);
    expect((await list(secondSession.token, wrongCsrf)).status).toBe(401);
    expect((await list(session.token, validCsrf, '{"userId":"other"}')).status).toBe(400);
    const listed = await list(session.token, validCsrf);
    expect(listed.headers.get("Cache-Control")).toBe("no-store");
    expect(await listed.json()).toEqual({ providers: ["discord", "google"] });

    const call = (
      options: {
        csrf?: string;
        origin?: string;
        password?: string;
        env?: Env;
        production?: boolean;
      } = {},
    ) =>
      handleAuthConnectionsPreview(
        "unlink",
        new Request(origin + AUTH_CONNECTIONS_UNLINK, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: "authjs.session-token=" + session.token,
            Origin: options.origin ?? origin,
            "X-CSRF-Token": options.csrf ?? validCsrf,
          },
          body: JSON.stringify({ provider: "discord", password: options.password ?? password }),
        }),
        options.env ?? env,
        options.production ? "production" : "test",
      );
    const auditCount = () =>
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM auth_connection_events WHERE user_id=? AND action='unlinked'",
        )
        .bind(userId)
        .first<number>("n");
    expect((await call({ production: true })).status).toBe(404);
    expect((await call({ origin: "http://localhost:4174" })).status).toBe(403);
    expect((await call({ csrf: wrongCsrf })).status).toBe(403);
    expect((await call({ password: "incorrect password" })).status).toBe(401);
    expect((await call()).status).toBe(409);
    expect(await auditCount()).toBe(0);
    await db
      .prepare(
        "INSERT INTO feature_flag_changes (key,revision,enabled,actor_id,reason) VALUES ('authEmailPassword',2,1,?,'fixture')",
      )
      .bind(userId)
      .run();
    const wrongKey = {
      ...env,
      AUTH_TOTP_PREVIEW_KEY: Buffer.alloc(32, 9).toString("base64url"),
    } as Env;
    expect((await call({ env: wrongKey })).status).toBe(409);
    expect(await connections.unlink(proof, secondSession.token, "discord", key, now)).toBe(false);
    expect(
      await connections.unlink(
        { ...proof, credentialRevision: proof.credentialRevision + 1 },
        session.token,
        "discord",
        key,
        now,
      ),
    ).toBe(false);
    expect(await auditCount()).toBe(0);
    const results = await Promise.all([call(), call()]);
    expect(results.map((result) => result.status).sort()).toEqual([204, 409]);
    const success = results.find((result) => result.status === 204);
    expect(success?.headers.get("Cache-Control")).toBe("no-store");
    expect(await auditCount()).toBe(1);
    expect(await (await list(session.token, validCsrf)).json()).toEqual({ providers: ["google"] });

    const mfaRequest = (path: string, body: object, cookie?: string) =>
      new Request(origin + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify(body),
      });
    const mfa = await handleMfaPreview(
      "password",
      mfaRequest(AUTH_MFA_PASSWORD_PATH, { email, password }),
      env,
      "test",
    );
    expect(mfa.status).toBe(202);
    const mfaCookie = mfa.headers.get("Set-Cookie")!.split(";")[0];
    const { challenge } = (await mfa.json()) as { challenge: string };
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const mac = createHmac("sha1", seed).update(counter).digest();
    const offset = mac.at(-1)! & 15;
    const code = String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
    const wrongCode = code === "000000" ? "111111" : "000000";
    expect(
      (
        await handleMfaPreview(
          "verify",
          mfaRequest(
            AUTH_MFA_VERIFY_PATH,
            { challenge, method: "authenticator", code: wrongCode },
            mfaCookie,
          ),
          env,
          "test",
        )
      ).status,
    ).toBe(401);
    expect(
      await db
        .prepare(
          "SELECT count(*) AS n FROM auth_security_events WHERE user_id=? AND kind='signin-failed'",
        )
        .bind(userId)
        .first<number>("n"),
    ).toBe(1);
    const attemptKey = await crypto.subtle.importKey(
      "raw",
      Buffer.alloc(32, 8),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const admission = createAuthAdmissionStore(db, attemptKey);
    for (let i = 0; i < 5; i++)
      expect(await admission.consume("recoveryCode", userId, new Date())).toBe(true);
    expect(
      (
        await handleMfaPreview(
          "verify",
          mfaRequest(
            AUTH_MFA_VERIFY_PATH,
            { challenge, method: "recoveryCode", code: "ABCD-EFGH-IJKL-MNOP" },
            mfaCookie,
          ),
          env,
          "test",
        )
      ).status,
    ).toBe(401);
    expect(
      await db
        .prepare(
          "SELECT count(*) AS n FROM auth_security_events WHERE user_id=? AND kind='locked-out'",
        )
        .bind(userId)
        .first<number>("n"),
    ).toBe(1);
    const fallback = await handleMfaPreview(
      "verify",
      mfaRequest(AUTH_MFA_VERIFY_PATH, { challenge, method: "authenticator", code }, mfaCookie),
      env,
      "test",
    );
    expect(fallback.status).toBe(204);
    expect(fallback.headers.get("Set-Cookie")).toContain("authjs.session-token=");

    expect(
      await db
        .prepare(
          "SELECT count(*) AS n FROM auth_security_events WHERE user_id=? AND kind='locked-out'",
        )
        .bind(userId)
        .first<number>("n"),
    ).toBe(1);

    expect(
      await db
        .prepare("SELECT provider FROM auth_provider_accounts WHERE user_id=?")
        .bind(userId)
        .all(),
    ).toMatchObject({ results: [{ provider: "google" }] });
    expect(
      await connections.complete(intent, session.token, "discord", state, "fixture-subject", now),
    ).toBe(false);
    expect(
      await db
        .prepare("SELECT factor_id FROM auth_totp_factors WHERE user_id=?")
        .bind(userId)
        .first("factor_id"),
    ).toBe(factorId);
  }, 15_000);
});
