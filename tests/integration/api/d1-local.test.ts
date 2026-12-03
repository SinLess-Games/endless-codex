import { createAuthConnectionStore } from "@/worker/database/auth-connections";
import { createAuthEmailCodeStore } from "@/worker/database/auth-email-codes";
import { createAuthNativeSessionStore } from "@/worker/database/auth-native-sessions";
import { createAuthNativeGrantStore } from "@/worker/database/auth-native-grants";
import { createPkcePair } from "@/worker/lib/auth/pkce";
import { createPasswordRecoveryProcessor } from "@/worker/lib/auth/password-recovery";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAccountEmailService } from "@/worker/lib/auth/account-email-service";
import { createAuthRecoveryCodeStore } from "@/worker/database/auth-recovery-codes";
import { createAuthTotpChallengeStore } from "@/worker/database/auth-totp-challenges";
import { createAuthTotpFactorStore } from "@/worker/database/auth-totp-factors";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { verifyPassword } from "@/worker/lib/auth/password";
import { createAuthActionTokenStore } from "@/worker/database/auth-action-tokens";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { createDatabase } from "@/worker/database/connection";
import { createFeatureFlagRepository } from "@/worker/database/feature-flags";
import { createRepositories } from "@/worker/database/repositories";
import { createApp } from "@/worker/app";

// The pinned Wrangler dependency supplies the local workerd/D1 emulator.
// No production ID, credentials, persistent database, or outbound calls.
const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const migration = readFileSync(
  new URL("../../../migrations/0001_foundation.sql", import.meta.url),
  "utf8",
);
const statements = migration
  .replace(/^--.*$/gm, "")
  .split(";")
  .map((sql) => sql.trim())
  .filter(Boolean);

const syntheticTotp = (seed: Uint8Array, when: Date) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(when.getTime() / 30_000)));
  const mac = createHmac("sha1", seed).update(counter).digest();
  const offset = mac.at(-1)! & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
};

describe("Phase 2.7 real local D1 repository integration", () => {
  let mf: InstanceType<typeof Miniflare>;
  let binding: D1Database;
  let isolated: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        port: 0,
        cf: false,
        workers: [
          {
            name: "d1-foundation-test",
            modules: true,
            script: "export default { fetch() { return new Response('local test'); } }",
            compatibilityDate: "2025-10-08",
            compatibilityFlags: ["nodejs_compat", "enable_request_signal"],
            d1Databases: { DB: "foundation-test", ISOLATED: "foundation-isolated" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    binding = await mf.getD1Database("DB");
    isolated = await mf.getD1Database("ISOLATED");
    await binding.batch(statements.map((sql) => binding.prepare(sql)));
    await binding.exec(
      readFileSync(
        new URL("../../../migrations/0002_feature_flags.sql", import.meta.url),
        "utf8",
      ).replace(/\s+/g, " "),
    );
    for (const name of [
      "0003_auth_foundation.sql",
      "0004_auth_action_tokens.sql",
      "0005_auth_credentials.sql",
      "0006_auth_totp.sql",
      "0007_auth_totp_challenges.sql",
      "0008_auth_recovery_codes.sql",
      "0009_auth_admission.sql",
      "0010_auth_native_grants.sql",
      "0011_auth_native_sessions.sql",
      "0012_auth_email_codes.sql",
      "0013_auth_mfa_enrollment.sql",
      "0014_auth_passkeys.sql",
      "0015_auth_account_connections.sql",
    ]) {
      const authMigration = readFileSync(
        new URL("../../../migrations/" + name, import.meta.url),
        "utf8",
      );
      await binding.batch(
        authMigration
          .split("--> statement-breakpoint")
          .map((statement) => binding.prepare(statement.trim())),
      );
    }
  }, 30_000);

  afterAll(async () => {
    await mf?.dispose();
  });

  it("ties identities and OAuth accounts to canonical users without merging duplicate email", async () => {
    const createUser = (id: string) =>
      binding.prepare("INSERT INTO users (id, display_name) VALUES (?, ?)").bind(id, id).run();
    const addIdentity = (id: string, email: string) =>
      binding
        .prepare("INSERT INTO auth_identities (user_id, email) VALUES (?, ?)")
        .bind(id, email)
        .run();
    const link = (id: string, provider: string, externalId: string) =>
      binding
        .prepare(
          "INSERT INTO auth_provider_accounts (user_id, provider, provider_account_id) VALUES (?, ?, ?)",
        )
        .bind(id, provider, externalId)
        .run();

    await expect(addIdentity("auth-missing", "missing@example.test")).rejects.toThrow();
    await createUser("auth-a");
    await createUser("auth-b");
    await expect(addIdentity("auth-a", "Mixed@example.test")).rejects.toThrow();
    await addIdentity("auth-a", "first@example.test");
    await expect(addIdentity("auth-b", "first@example.test")).rejects.toThrow();
    await addIdentity("auth-b", "second@example.test");
    await link("auth-a", "github", "external");
    await expect(link("auth-b", "github", "external")).rejects.toThrow();
    await link("auth-b", "google", "external");
    await expect(link("auth-b", "unapproved", "external-two")).rejects.toThrow();
  });

  it("stores browser session digests and enforces expiry and per-account revocation", async () => {
    for (const id of ["session-a", "session-b"]) {
      await binding
        .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
        .bind(id, id)
        .run();
      await binding
        .prepare("INSERT INTO auth_identities (user_id, email) VALUES (?, ?)")
        .bind(id, id + "@example.test")
        .run();
    }

    const store = createAuthWebSessionStore(binding);
    const start = new Date("2026-01-01T00:00:00Z");
    const end = new Date("2026-01-01T01:00:00Z");
    const first = await store.create("session-a", start, end);
    const second = await store.create("session-a", start, end);
    const other = await store.create("session-b", start, end);
    const saved = await binding
      .prepare("SELECT token_hash FROM auth_web_sessions WHERE id = ?")
      .bind(first.id)
      .first<string>("token_hash");
    expect(saved).toMatch(/^[0-9a-f]{64}$/);
    expect(saved).not.toBe(first.token);
    await expect(store.create("session-a", end, start)).rejects.toThrow(RangeError);
    await expect(store.create("missing-identity", start, end)).rejects.toThrow();
    expect(await store.findActive(first.token, new Date(start.getTime() - 1))).toBeNull();
    expect(await store.findActive(first.token, end)).toBeNull();
    expect(await store.findActive("invalid", start)).toBeNull();
    expect(await store.findActive(first.token, start)).toEqual({
      id: first.id,
      userId: "session-a",
      createdAt: start,
      expiresAt: end,
    });
    expect(await store.revoke(first.token, start)).toBe(true);
    expect(await store.revoke(first.token, start)).toBe(false);
    expect(await store.revoke("invalid", start)).toBe(false);
    expect(await store.findActive(first.token, start)).toBeNull();
    expect(await store.revokeAllForUser("session-a", start)).toBe(1);
    expect(await store.findActive(second.token, start)).toBeNull();
    expect(await store.findActive(other.token, start)).toMatchObject({ userId: "session-b" });
    await expect(store.revokeAllForUser("session-a", new Date(NaN))).rejects.toThrow(RangeError);
  });

  it("makes recovery and verification tokens single-use, time-limited and account-bound", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const tokenStore = createAuthActionTokenStore(binding);
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES ('actions-user', 'Actions')")
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_identities (user_id, email) VALUES ('actions-user', 'actions@example.test')",
      )
      .run();

    expect(await tokenStore.issue("unknown-user", "verify_email", now)).toBeNull();
    expect(await tokenStore.issue("actions-user", "reset_password", now)).toBeNull();
    await expect(tokenStore.issue("actions-user", "verify_email", new Date(NaN))).rejects.toThrow(
      RangeError,
    );
    const verify = await tokenStore.issue("actions-user", "verify_email", now);
    expect(verify).toMatch(/^[0-9a-f]{64}$/);
    if (!verify) throw new Error("Expected verification token");
    expect(await tokenStore.consume(verify, "magic_sign_in", now)).toBeNull();
    expect(await tokenStore.consume("invalid", "verify_email", now)).toBeNull();
    expect(
      await tokenStore.consume(verify, "verify_email", new Date(now.getTime() - 1)),
    ).toBeNull();
    const competing = await Promise.all([
      tokenStore.consume(verify, "verify_email", now),
      tokenStore.consume(verify, "verify_email", now),
    ]);
    expect(competing.filter(Boolean)).toEqual(["actions-user"]);
    expect(await tokenStore.consume(verify, "verify_email", now)).toBeNull();

    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = 1 WHERE user_id = 'actions-user'")
      .run();
    expect(await tokenStore.issue("actions-user", "verify_email", now)).toBeNull();
    const reset = await tokenStore.issue("actions-user", "reset_password", now);
    const magic = await tokenStore.issue("actions-user", "magic_sign_in", now);
    if (!reset || !magic) throw new Error("Expected reset and magic tokens");
    expect(
      await tokenStore.consume(reset, "reset_password", new Date(now.getTime() + 900000)),
    ).toBeNull();
    await binding
      .prepare(
        "UPDATE auth_identities SET email = 'new@example.test' WHERE user_id = 'actions-user'",
      )
      .run();
    expect(await tokenStore.consume(magic, "magic_sign_in", now)).toBeNull();
  });

  it("takes the account email from D1 and keeps issued credentials out of its receipt", async () => {
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES ('mail-service', 'Mail')")
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_identities (user_id, email) VALUES ('mail-service', 'account@example.test')",
      )
      .run();
    const deliver = vi.fn(async () => ({ providerId: "synthetic-receipt" }));
    const service = createAccountEmailService(binding, deliver);
    const now = new Date("2026-01-01T00:00:00Z");
    expect(await service.issueForAuthorizedAccount("mail-service", "reset_password", now)).toEqual({
      status: "not_eligible",
    });
    expect(deliver).not.toHaveBeenCalled();
    expect(await service.issueForAuthorizedAccount("mail-service", "verify_email", now)).toEqual({
      status: "accepted",
      providerId: "synthetic-receipt",
    });
    expect(deliver).toHaveBeenCalledExactlyOnceWith(
      "verify_email",
      "account@example.test",
      expect.stringMatching(/^[0-9a-f]{64}$/),
    );
  });

  it("verifies the address and consumes its token in one D1 batch", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const store = createAuthActionTokenStore(binding);
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES ('verify-user', 'Verify')")
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_identities (user_id, email) VALUES ('verify-user', 'verify@example.test')",
      )
      .run();
    const token = await store.issue("verify-user", "verify_email", now);
    if (!token) throw new Error("Expected verification token");
    expect(await store.verifyEmail("malformed", now)).toBe(false);
    const results = await Promise.all([
      store.verifyEmail(token, now),
      store.verifyEmail(token, now),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await store.verifyEmail(token, now)).toBe(false);
    const row = await binding
      .prepare("SELECT email_verified_at FROM auth_identities WHERE user_id = 'verify-user'")
      .first<number>("email_verified_at");
    expect(row).toBe(now.getTime());
    const tokens = await binding
      .prepare("SELECT consumed_at FROM auth_action_tokens WHERE user_id = 'verify-user'")
      .first<number>("consumed_at");
    expect(tokens).toBe(now.getTime());
  });

  it("only redeems email verification through a local, same-origin JSON POST", async () => {
    const origin = "http://localhost:8787";
    const url = origin + "/api/v1/auth/verify-email";
    const env = {
      DB: binding,
      APP_ENV: "test",
      AUTH_EMAIL_VERIFICATION_PREVIEW_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
    } as unknown as Env;
    const app = createApp(undefined, () => undefined);
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES ('verify-route', 'Verify')")
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_identities (user_id, email) VALUES ('verify-route', 'verify-route@example.test')",
      )
      .run();
    const token = await createAuthActionTokenStore(binding).issue(
      "verify-route",
      "verify_email",
      new Date(),
    );
    if (!token) throw new Error("Expected verification token");
    const request = (
      where: string,
      token: string,
      headers = { origin, "content-type": "application/json" },
      target = env,
    ) => app.request(where, { method: "POST", headers, body: JSON.stringify({ token }) }, target);

    const off = { ...env, AUTH_EMAIL_VERIFICATION_PREVIEW_ENABLED: "false" } as unknown as Env;
    expect((await request(url, token, undefined, off)).status).toBe(404);
    expect((await app.request(url, {}, env)).status).toBe(405);
    expect(
      (
        await request(url, token, {
          origin: "https://outside.example.test",
          "content-type": "application/json",
        })
      ).status,
    ).toBe(403);
    expect((await request(url + "?tracking=1", token)).status).toBe(400);
    expect((await request(url, "invalid")).status).toBe(400);
    const success = await request(url, token);
    expect(success.status).toBe(204);
    expect(success.headers.get("cache-control")).toBe("no-store");
    expect(success.headers.get("referrer-policy")).toBe("no-referrer");
    expect((await request(url, token)).status).toBe(400);
  });

  it("creates registration records atomically and only accepts current legal versions", async () => {
    const store = createAuthCredentialStore(binding);
    const now = new Date("2026-01-01T00:00:00Z");
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const input = {
      ...policy,
      displayName: " New Player ",
      email: " REGISTRATION-FIXTURE@example.test ",
      password: "synthetic registration password",
      ageAttested: true,
      acceptsTerms: true,
      acceptsPrivacy: true,
    };
    await expect(store.register({ ...input, termsVersion: "old" }, policy, now)).rejects.toThrow(
      "Registration policy",
    );
    await expect(store.register({ ...input, ageAttested: false }, policy, now)).rejects.toThrow();
    const { userId } = await store.register(input, policy, now);
    await expect(
      store.register({ ...input, displayName: "Duplicate Player" }, policy, now),
    ).rejects.toThrow();
    expect(
      await binding.prepare("SELECT id FROM users WHERE display_name = 'Duplicate Player'").first(),
    ).toBeNull();
    expect(
      await binding
        .prepare("SELECT email,email_verified_at FROM auth_identities WHERE user_id = ?")
        .bind(userId)
        .first(),
    ).toEqual({ email: "registration-fixture@example.test", email_verified_at: null });
    expect(
      await binding
        .prepare(
          "SELECT terms_version,privacy_version,age_attested FROM auth_registration_acceptances WHERE user_id = ?",
        )
        .bind(userId)
        .first(),
    ).toEqual({
      terms_version: policy.termsVersion,
      privacy_version: policy.privacyVersion,
      age_attested: 1,
    });
    expect(
      await binding
        .prepare("SELECT id FROM auth_web_sessions WHERE user_id = ?")
        .bind(userId)
        .first(),
    ).toBeNull();
  });

  it("uses a reset token only once and revokes the affected account's existing browser sessions", async () => {
    const store = createAuthCredentialStore(binding);
    const actions = createAuthActionTokenStore(binding);
    const sessions = createAuthWebSessionStore(binding);
    const now = new Date("2026-01-01T00:00:00Z");
    const end = new Date(now.getTime() + 3600000);
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const input = {
      ...policy,
      displayName: "Reset Fixture",
      email: "reset-fixture@example.test",
      password: "synthetic original password",
      ageAttested: true,
      acceptsTerms: true,
      acceptsPrivacy: true,
    };
    const { userId } = await store.register(input, policy, now);
    expect(await store.verifyFirstFactor(input.email, input.password)).toBeNull();
    expect(await store.verifyFirstFactor("unknown@example.test", input.password)).toBeNull();
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
      .bind(now.getTime(), userId)
      .run();
    expect(await store.verifyFirstFactor(input.email, "incorrect fixture password")).toBeNull();
    expect(await store.verifyFirstFactor(" RESET-FIXTURE@example.test ", input.password)).toEqual({
      userId,
      credentialRevision: 1,
    });
    const issued = await actions.issue(userId, "reset_password", now);
    const backup = await actions.issue(userId, "reset_password", now);
    const magic = await actions.issue(userId, "magic_sign_in", now);
    if (!issued || !backup || !magic) throw new Error("Expected reset and magic tokens");
    const s = await sessions.create(userId, now, end);
    const nativeClient = {
      clientId: "reset-desktop",
      redirectUri: "http://127.0.0.1:51732/callback",
    };
    const nativeSessions = createAuthNativeSessionStore(binding);
    const grants = createAuthNativeGrantStore(binding);
    const pkce = await createPkcePair();
    const deviceGrant = await grants.issue(s.token, nativeClient, pkce.challenge, now);
    if (!deviceGrant) throw new Error("Expected native reset fixture grant");
    const native = await grants.redeem(deviceGrant.code, nativeClient, pkce.verifier, now);
    if (!native) throw new Error("Expected native token family before reset");
    expect(
      await nativeSessions.findActive(native.accessToken, nativeClient.clientId, now),
    ).toMatchObject({ userId });
    const replacement = "synthetic replacement password";
    expect(await store.resetPassword(magic, replacement, now)).toBe(false);
    expect(await store.resetPassword(issued, replacement, new Date(now.getTime() + 900000))).toBe(
      false,
    );
    const updates = await Promise.all([
      store.resetPassword(issued, replacement, now),
      store.resetPassword(issued, replacement, now),
    ]);
    expect(updates.filter(Boolean)).toHaveLength(1);
    expect(await store.resetPassword(backup, replacement, now)).toBe(false);
    expect(await actions.consume(magic, "magic_sign_in", now)).toBeNull();
    expect(await sessions.findActive(s.token, now)).toBeNull();
    expect(
      await nativeSessions.findActive(native.accessToken, nativeClient.clientId, now),
    ).toBeNull();
    expect(
      await nativeSessions.refresh(native.refreshToken, nativeClient.clientId, now),
    ).toBeNull();
    const credential = await binding
      .prepare("SELECT password_hash,revision FROM auth_password_credentials WHERE user_id = ?")
      .bind(userId)
      .first<{ password_hash: string; revision: number }>();
    expect(credential?.revision).toBe(2);
    expect(await store.verifyFirstFactor(input.email, input.password)).toBeNull();
    expect(await store.verifyFirstFactor(input.email, replacement)).toEqual({
      userId,
      credentialRevision: 2,
    });
    expect(await verifyPassword(replacement, credential?.password_hash ?? "")).toBe(true);
    expect(await verifyPassword(input.password, credential?.password_hash ?? "")).toBe(false);
    expect(
      await sessions.findActive((await sessions.create(userId, now, end)).token, now),
    ).toMatchObject({ userId });
  });

  it("encrypts authenticator enrollment, rejects account mismatch, and atomically blocks replay", async () => {
    const user = "totp-d1-fixture";
    const other = "totp-other-fixture";
    const now = new Date("2026-01-01T00:00:00Z");
    const following = new Date(now.getTime() + 60_000);
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    const store = createAuthTotpFactorStore(binding, async (version) =>
      version === 1 ? key : null,
    );

    await binding.batch([
      binding
        .prepare("INSERT INTO users (id,display_name) VALUES (?, 'Authenticator'), (?, 'Other')")
        .bind(user, other),
      binding
        .prepare(
          "INSERT INTO auth_identities (user_id,email,email_verified_at) VALUES (?, 'totp-fixture@example.test', 1), (?, 'totp-other@example.test', NULL)",
        )
        .bind(user, other),
    ]);
    expect(await store.beginEnrollment(other, 1, now)).toBeNull();
    expect(await store.beginEnrollment(user, 2, now)).toBeNull();
    const enrollment = await store.beginEnrollment(user, 1, now);
    if (!enrollment) throw new Error("Expected a pending enrollment");
    const { factorId, seed, expiresAt } = enrollment;
    expect(await store.beginEnrollment(user, 1, now)).toBeNull();
    expect(await store.consumeCode(user, factorId, syntheticTotp(seed, now), now)).toBe(false);
    const stored = await binding
      .prepare("SELECT sealed_seed FROM auth_totp_factors WHERE user_id = ?")
      .bind(user)
      .first<string>("sealed_seed");
    expect(stored).toMatch(/^[a-f0-9]{96}$/);
    expect(stored).not.toContain(Buffer.from(seed).toString("hex"));
    expect(await store.confirmEnrollment(other, factorId, syntheticTotp(seed, now), now)).toBe(
      false,
    );
    expect(
      await store.confirmEnrollment(user, factorId, syntheticTotp(seed, expiresAt), expiresAt),
    ).toBe(false);

    const onTimeCode = syntheticTotp(seed, now);
    const confirmed = await Promise.all([
      store.confirmEnrollment(user, factorId, onTimeCode, now),
      store.confirmEnrollment(user, factorId, onTimeCode, now),
    ]);
    expect(confirmed.filter(Boolean)).toHaveLength(1);
    const web = createAuthWebSessionStore(binding);
    expect(await web.hasActiveAuthenticator(user)).toBe(true);
    const oauthToken = "8".repeat(64);
    expect(await web.saveVerifiedOAuth(oauthToken, user, now, following)).toBe(false);
    expect(await web.findActive(oauthToken, now)).toBeNull();
    expect(await store.consumeCode(user, factorId, onTimeCode, now)).toBe(false);
    const nextCode = syntheticTotp(seed, following);
    const consumed = await Promise.all([
      store.consumeCode(user, factorId, nextCode, following),
      store.consumeCode(user, factorId, nextCode, following),
    ]);
    expect(consumed.filter(Boolean)).toHaveLength(1);
    expect(await store.beginEnrollment(user, 1, expiresAt)).toBeNull();
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = NULL WHERE user_id = ?")
      .bind(user)
      .run();
    expect(await store.consumeCode(user, factorId, syntheticTotp(seed, expiresAt), expiresAt)).toBe(
      false,
    );
  });

  it("binds MFA to the initiating browser and password revision and issues only one session", async () => {
    const credentials = createAuthCredentialStore(binding);
    const sessions = createAuthWebSessionStore(binding);
    const now = new Date("2026-01-01T00:00:00Z");
    const following = new Date(now.getTime() + 60_000);
    const later = new Date(following.getTime() + 60_000);
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const email = "totp-challenge@example.test";
    const password = "synthetic two factor password";
    const { userId } = await credentials.register(
      {
        ...policy,
        displayName: "MFA test",
        email,
        password,
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
      .bind(now.getTime(), userId)
      .run();
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    const keyReader = async (version: number) => (version === 1 ? key : null);
    const factors = createAuthTotpFactorStore(binding, keyReader);
    const challenges = createAuthTotpChallengeStore(binding, keyReader);
    const proof = await credentials.verifyFirstFactor(email, password);
    if (!proof) throw new Error("Expected verified password proof");
    const browser = "a".repeat(64);
    expect(await challenges.begin(proof, browser, now)).toBeNull();
    const pending = await factors.beginEnrollment(userId, 1, now);
    if (!pending) throw new Error("Expected a pending authenticator");
    const { factorId, seed } = pending;
    expect(await factors.confirmEnrollment(userId, factorId, syntheticTotp(seed, now), now)).toBe(
      true,
    );
    const a = await challenges.begin(proof, browser, now);
    const b = await challenges.begin(proof, browser, now);
    if (!a || !b) throw new Error("Expected active MFA challenges");
    const code = syntheticTotp(seed, following);
    expect(await challenges.complete(a.token, "b".repeat(64), code, following)).toBeNull();
    expect(await challenges.complete(a.token, browser, code, a.expiresAt)).toBeNull();
    const result = await Promise.all([
      challenges.complete(a.token, browser, code, following),
      challenges.complete(a.token, browser, code, following),
      challenges.complete(b.token, browser, code, following),
    ]);
    const successful = result.filter((value) => value !== null);
    expect(successful).toHaveLength(1);
    const authenticated = successful[0];
    if (!authenticated) throw new Error("Expected one authenticated session");
    expect(await sessions.findActive(authenticated.token, following)).toMatchObject({ userId });
    expect(await challenges.complete(a.token, browser, code, following)).toBeNull();
    expect(await challenges.complete(b.token, browser, code, following)).toBeNull();

    const recovery = createAuthRecoveryCodeStore(binding);
    const ordinary = await sessions.create(
      userId,
      following,
      new Date(following.getTime() + 900_000),
    );
    expect(await recovery.rotate(ordinary.token, following)).toBeNull();
    const older = await recovery.rotate(authenticated.token, following);
    const replacement = await recovery.rotate(authenticated.token, following);
    if (!older || !replacement) throw new Error("Expected recovery codes after authenticator MFA");
    expect(new Set(replacement).size).toBe(10);
    const r1 = await challenges.begin(proof, browser, following);
    const r2 = await challenges.begin(proof, browser, following);
    if (!r1 || !r2) throw new Error("Expected recovery challenges");
    expect(
      await challenges.completeWithRecovery(r1.token, browser, older[0], following),
    ).toBeNull();
    expect(
      await challenges.completeWithRecovery(r1.token, "c".repeat(64), replacement[0], following),
    ).toBeNull();
    const results = await Promise.all([
      challenges.completeWithRecovery(r1.token, browser, replacement[0].toLowerCase(), following),
      challenges.completeWithRecovery(r2.token, browser, replacement[0], following),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const recovered = results.find(Boolean);
    if (!recovered) throw new Error("Expected one recovery session");
    expect(await sessions.findActive(recovered.token, following)).toMatchObject({ userId });
    expect(await recovery.rotate(recovered.token, following)).toBeNull();
    expect(
      await recovery.rotate(authenticated.token, new Date(following.getTime() + 300_000)),
    ).toBeNull();
    const persistedCodes = await binding
      .prepare("SELECT code_hash, consumed_at FROM auth_recovery_codes WHERE user_id = ?")
      .bind(userId)
      .all<{ code_hash: string; consumed_at: number | null }>();
    expect(persistedCodes.results).toHaveLength(10);
    expect(persistedCodes.results.filter((row) => row.consumed_at !== null)).toHaveLength(1);
    expect(persistedCodes.results.every((row) => /^[0-9a-f]{64}$/.test(row.code_hash))).toBe(true);

    const stale = await challenges.begin(proof, browser, following);
    const reset = await createAuthActionTokenStore(binding).issue(
      userId,
      "reset_password",
      following,
    );
    if (!stale || !reset) throw new Error("Expected a challenge and password reset");
    expect(
      await credentials.resetPassword(reset, "another synthetic two factor password", later),
    ).toBe(true);
    expect(await challenges.begin(proof, browser, later)).toBeNull();
    expect(
      await challenges.complete(stale.token, browser, syntheticTotp(seed, later), later),
    ).toBeNull();
    expect(await sessions.findActive(authenticated.token, later)).toBeNull();
  });

  it("enforces account admission limits atomically without storing the identifier", async () => {
    const key = await crypto.subtle.generateKey(
      { name: "HMAC", hash: "SHA-256", length: 256 },
      false,
      ["sign"],
    );
    const admission = createAuthAdmissionStore(binding, key);
    const address = "admission-synthetic@example.test";
    const now = new Date("2026-01-01T00:00:00Z");
    expect(await admission.consume("password", "", now)).toBe(false);
    const simultaneous = await Promise.all(
      Array.from({ length: 12 }, () => admission.consume("password", address, now)),
    );
    expect(simultaneous.filter(Boolean)).toHaveLength(6);
    expect(await admission.consume("password", address, new Date(now.getTime() + 599_999))).toBe(
      false,
    );
    expect(await admission.consume("password", address, new Date(now.getTime() + 600_000))).toBe(
      true,
    );
    expect(await admission.consume("password", address, now)).toBe(false);
    expect(await admission.consume("password", "another-address@example.test", now)).toBe(true);
    const mail = await Promise.all(
      Array.from({ length: 7 }, () => admission.consume("recoveryEmail", address, now)),
    );
    expect(mail.filter(Boolean)).toHaveLength(3);
    const stored = await binding
      .prepare("SELECT scope_hash FROM auth_admission_buckets")
      .all<{ scope_hash: string }>();
    expect(stored.results).toHaveLength(3);
    expect(stored.results.every((entry) => /^[0-9a-f]{64}$/.test(entry.scope_hash))).toBe(true);
    expect(await admission.purgeExpired(new Date(now.getTime() + 600_000))).toBe(1);
    expect(await admission.purgeExpired(new Date(now.getTime() + 1_800_000))).toBe(2);
  });

  it("sends password recovery only for admitted verified accounts with a stored password", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const email = "worker-password-recovery@example.test";
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const credentials = createAuthCredentialStore(binding);
    const { userId } = await credentials.register(
      {
        ...policy,
        email,
        displayName: "Recovery request fixture",
        password: "synthetic password request fixture",
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    const admission = { consume: vi.fn(async () => true) };
    const deliver = vi.fn(async () => ({ providerId: "synthetic-recovery-mail" }));
    const process = createPasswordRecoveryProcessor(binding, admission, deliver);
    await process({ email, recipient: "not-the-account@example.test" }, now);
    expect(admission.consume).not.toHaveBeenCalled();
    await process({ email: "missing-user@example.test" }, now);
    await process({ email }, now);
    expect(deliver).not.toHaveBeenCalled();
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
      .bind(now.getTime(), userId)
      .run();
    admission.consume.mockResolvedValueOnce(false);
    await process({ email }, now);
    expect(deliver).not.toHaveBeenCalled();
    await expect(
      process({ email: " WORKER-PASSWORD-RECOVERY@example.test " }, now),
    ).resolves.toBeUndefined();
    expect(admission.consume).toHaveBeenLastCalledWith("recoveryEmail", email, now);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledWith(
      "reset_password",
      email,
      expect.stringMatching(/^[0-9a-f]{64}$/),
    );
  });

  it("redeems a native grant once with S256 and a matching registered redirect", async () => {
    const userId = "native-grant-fixture";
    const now = new Date("2026-01-01T00:00:00Z");
    const sessions = createAuthWebSessionStore(binding);
    const grants = createAuthNativeGrantStore(binding);
    const client = {
      clientId: "synthetic-desktop",
      redirectUri: "http://127.0.0.1:47637/callback",
    };
    await binding.batch([
      binding
        .prepare("INSERT INTO users(id,display_name) VALUES (?, 'Native fixture')")
        .bind(userId),
      binding
        .prepare(
          "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,'native-grant@example.test',1)",
        )
        .bind(userId),
    ]);
    const a = await createPkcePair();
    const b = await createPkcePair();
    const session = await sessions.create(userId, now, new Date(now.getTime() + 900_000));
    expect(
      await grants.issue(
        session.token,
        { ...client, redirectUri: "http://localhost:47637/callback" },
        a.challenge,
        now,
      ),
    ).toBeNull();
    expect(await grants.issue(session.token, client, a.challenge + "=", now)).toBeNull();
    const grant = await grants.issue(session.token, client, a.challenge, now);
    if (!grant) throw new Error("Expected native grant");
    expect(
      await grants.redeem(grant.code, { ...client, clientId: "other-fixture" }, a.verifier, now),
    ).toBeNull();
    expect(
      await grants.redeem(
        grant.code,
        { ...client, redirectUri: "http://127.0.0.1:47638/callback" },
        a.verifier,
        now,
      ),
    ).toBeNull();
    expect(await grants.redeem(grant.code, client, b.verifier, now)).toBeNull();
    expect(await grants.redeem(grant.code, client, a.challenge, now)).toBeNull();
    expect(await grants.redeem(grant.code, client, a.verifier, grant.expiresAt)).toBeNull();
    const attempts = await Promise.all(
      Array.from({ length: 3 }, () => grants.redeem(grant.code, client, a.verifier, now)),
    );
    const signedIn = attempts.filter((attempt) => attempt !== null);
    expect(signedIn).toHaveLength(1);
    const token = signedIn[0];
    const nativeSessions = createAuthNativeSessionStore(binding);
    const authenticated = await nativeSessions.findActive(token.accessToken, client.clientId, now);
    expect(authenticated).toMatchObject({ userId });
    expect(
      await nativeSessions.findActive(token.accessToken, client.clientId, token.accessExpiresAt),
    ).toBeNull();
    expect(await nativeSessions.findActive(token.refreshToken, client.clientId, now)).toBeNull();
    const minute = new Date(now.getTime() + 60_000);
    expect(await nativeSessions.refresh(token.refreshToken, "other-client", minute)).toBeNull();
    const rotation = await nativeSessions.refresh(token.refreshToken, client.clientId, minute);
    if (!rotation) throw new Error("Expected token rotation");
    expect(await nativeSessions.findActive(token.accessToken, client.clientId, minute)).toBeNull();
    expect(await nativeSessions.findActive(rotation.accessToken, client.clientId, minute)).toEqual(
      authenticated,
    );
    expect(await nativeSessions.refresh(token.refreshToken, client.clientId, minute)).toBeNull();
    expect(
      await nativeSessions.findActive(rotation.accessToken, client.clientId, minute),
    ).toBeNull();
    expect(await nativeSessions.refresh(rotation.refreshToken, client.clientId, minute)).toBeNull();

    const freshPair = await createPkcePair();
    const edgeGrant = await grants.issue(session.token, client, freshPair.challenge, now);
    if (!edgeGrant) throw new Error("Expected grant for family expiry test");
    const edgeTokens = await grants.redeem(edgeGrant.code, client, freshPair.verifier, now);
    if (!edgeTokens) throw new Error("Expected family for expiry test");
    const edge = await nativeSessions.refresh(
      edgeTokens.refreshToken,
      client.clientId,
      new Date(edgeTokens.refreshExpiresAt.getTime() - 5000),
    );
    expect(edge?.accessExpiresAt).toEqual(edgeTokens.refreshExpiresAt);
    expect(
      await nativeSessions.refresh(
        edgeTokens.refreshToken,
        client.clientId,
        edgeTokens.refreshExpiresAt,
      ),
    ).toBeNull();
    const stillPending = await grants.issue(session.token, client, b.challenge, now);
    if (!stillPending) throw new Error("Expected second native grant");
    await sessions.revoke(session.token, now);
    expect(await grants.redeem(stillPending.code, client, b.verifier, now)).toBeNull();
  });

  it("checks email passcodes atomically with expiration, browser binding, and a five-guess limit", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const email = "mfa-email-code@example.test";
    const userId = "email-otp-fixture";
    const key = await crypto.subtle.generateKey(
      { name: "HMAC", hash: "SHA-256", length: 256 },
      false,
      ["sign"],
    );
    const codes = createAuthEmailCodeStore(binding, key);
    const browser = "e".repeat(64);
    await binding.batch([
      binding
        .prepare("INSERT INTO users(id,display_name) VALUES (?, 'Email passcode fixture')")
        .bind(userId),
      binding
        .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,?,NULL)")
        .bind(userId, email),
    ]);
    expect(await codes.issue(email, browser, now)).toBeNull();
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
      .bind(now.getTime(), userId)
      .run();
    const issued = await codes.issue(email, browser, now);
    const guess = await codes.issue(email, "f".repeat(64), now);
    if (!issued || !guess) throw new Error("Expected verified email passcodes");
    expect(issued.address).toBe(email);
    expect(issued.code).toMatch(/^[0-9]{6}$/);
    expect(await codes.issue(email, browser, now)).toBeNull();
    expect(await codes.verify("d".repeat(64), issued.code, now)).toBeNull();
    expect(await codes.verify(browser, issued.code, new Date(now.getTime() + 600_000))).toBeNull();
    const race = await Promise.all([
      codes.verify(browser, issued.code, now),
      codes.verify(browser, issued.code, now),
    ]);
    expect(race.filter(Boolean)).toEqual([{ userId }]);
    const wrong = guess.code === "000000" ? "000001" : "000000";
    for (let count = 0; count < 5; count++)
      expect(await codes.verify("f".repeat(64), wrong, now)).toBeNull();
    expect(await codes.verify("f".repeat(64), guess.code, now)).toBeNull();
    const verified = await binding
      .prepare("SELECT code_mac,attempts FROM auth_email_codes WHERE user_id = ?")
      .bind(userId)
      .all<{ code_mac: string; attempts: number }>();
    expect(verified.results.map(({ attempts }) => attempts).sort()).toEqual([1, 5]);
    expect(verified.results.every(({ code_mac }) => /^[0-9a-f]{64}$/.test(code_mac))).toBe(true);
    expect(
      await binding
        .prepare("SELECT id FROM auth_web_sessions WHERE user_id = ?")
        .bind(userId)
        .first(),
    ).toBeNull();
  });

  it("links only the selected provider to the current verified browser once and never transfers an identity", async () => {
    const credentials = createAuthCredentialStore(binding);
    const sessions = createAuthWebSessionStore(binding);
    const connections = createAuthConnectionStore(binding);
    const now = new Date("2026-01-01T00:00:00Z");
    const expires = new Date(now.getTime() + 900_000);
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const email = "account-connections@example.test";
    const password = "synthetic connection password";
    const { userId } = await credentials.register(
      {
        ...policy,
        email,
        password,
        displayName: "Connection fixture",
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at=? WHERE user_id=?")
      .bind(now.getTime(), userId)
      .run();
    const proof = await credentials.verifyFirstFactor(email, password);
    if (!proof) throw new Error("Expected verified password proof");
    const browser = await sessions.create(userId, now, expires);
    const other = await sessions.create(userId, now, expires);
    const providers = ["discord", "google", "github"] as const;
    for (const provider of providers) {
      const state = "fixture.oauth-state." + provider.repeat(6);
      const intent = await connections.begin(proof, browser.token, provider, now);
      if (!intent) throw new Error("Expected link intent");
      const subject = provider + "-external-1";
      expect(await connections.complete(intent, browser.token, provider, state, subject, now)).toBe(
        false,
      );
      expect(await connections.bindOAuthState(intent, other.token, provider, state, now)).toBe(
        false,
      );
      expect(await connections.bindOAuthState(intent, browser.token, provider, state, now)).toBe(
        true,
      );
      expect(
        await connections.complete(intent, browser.token, provider, state + "-wrong", subject, now),
      ).toBe(false);
      expect(await connections.complete(intent, other.token, provider, state, subject, now)).toBe(
        false,
      );
      const attempts = await Promise.all([
        connections.complete(intent, browser.token, provider, state, subject, now),
        connections.complete(intent, browser.token, provider, state, subject, now),
      ]);
      expect(attempts.filter(Boolean)).toHaveLength(1);
      expect(await connections.complete(intent, browser.token, provider, state, subject, now)).toBe(
        false,
      );
    }
    const record = await binding
      .prepare(
        "SELECT provider,action FROM auth_connection_events WHERE user_id=? ORDER BY provider",
      )
      .bind(userId)
      .all();
    expect(record.results).toEqual(
      [...providers].sort().map((provider) => ({ provider, action: "linked" })),
    );

    const otherEmail = "no-transfer@example.test";
    const second = await credentials.register(
      {
        ...policy,
        email: otherEmail,
        password,
        displayName: "No transfer fixture",
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at=? WHERE user_id=?")
      .bind(now.getTime(), second.userId)
      .run();
    const otherProof = await credentials.verifyFirstFactor(otherEmail, password);
    if (!otherProof) throw new Error("Expected separate account proof");
    const otherBrowser = await sessions.create(second.userId, now, expires);
    const collision = await connections.begin(otherProof, otherBrowser.token, "github", now);
    if (!collision) throw new Error("Expected link attempt by second user");
    const state = "synthetic.oauth.state.two.collision";
    expect(
      await connections.bindOAuthState(collision, otherBrowser.token, "github", state, now),
    ).toBe(true);
    expect(
      await connections.complete(
        collision,
        otherBrowser.token,
        "github",
        state,
        "github-external-1",
        now,
      ),
    ).toBe(false);
    expect(
      await binding
        .prepare(
          "SELECT user_id FROM auth_provider_accounts WHERE provider='github' AND provider_account_id='github-external-1'",
        )
        .first("user_id"),
    ).toBe(userId);
    await sessions.revoke(otherBrowser.token, now);
    expect(
      await connections.complete(
        collision,
        otherBrowser.token,
        "github",
        state,
        "unique-callback",
        now,
      ),
    ).toBe(false);
  });

  it("gates the Auth.js preview and completes a prelinked GitHub OAuth flow with a mock provider", async () => {
    const origin = "http://localhost:8787";
    const base = origin + "/api/v1/auth";
    const env = {
      DB: binding,
      APP_ENV: "test",
      AUTH_OAUTH_PREVIEW_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
      AUTH_SECRET: "only-a-synthetic-test-secret-at-least-thirty-two-bytes",
      AUTH_GITHUB_ID: "synthetic-id",
      AUTH_GITHUB_SECRET: "synthetic-secret",
    } as unknown as Env;
    const app = createApp(undefined, () => undefined);
    expect((await app.request(base + "/providers", {}, env)).status).toBe(404);
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
      .bind("oauth-preview", "Preview")
      .run();
    await binding
      .prepare("INSERT INTO auth_identities (user_id, email, email_verified_at) VALUES (?, ?, ?)")
      .bind("oauth-preview", "local@example.test", 1)
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_provider_accounts (user_id, provider, provider_account_id) VALUES (?, ?, ?)",
      )
      .bind("oauth-preview", "github", "123")
      .run();
    await binding
      .prepare(
        "INSERT INTO feature_flag_changes (key, revision, enabled, actor_id, reason) VALUES ('authGitHub', 1, 1, 'oauth-preview', 'Synthetic preview')",
      )
      .run();

    const list = await app.request(base + "/providers", {}, env);
    expect(list.status).toBe(200);
    expect(list.headers.get("cache-control")).toBe("no-store");
    expect(list.headers.get("referrer-policy")).toBe("no-referrer");
    const signInPage = await app.request(base + "/signin", {}, env);
    expect(signInPage.status).toBe(200);
    expect(signInPage.headers.get("referrer-policy")).toBe("strict-origin");
    expect(Object.keys((await list.json()) as object)).toEqual(["github"]);
    expect(
      (await app.request("http://other.example.test/api/v1/auth/providers", {}, env)).status,
    ).toBe(404);
    const production = {
      ...env,
      APP_ENV: "production",
      ANONYMOUS_RATE_LIMITER: {
        async limit() {
          return { success: true };
        },
      },
    } as unknown as Env;
    expect(
      (
        await app.request(
          base + "/providers",
          { headers: { "cf-connecting-ip": "192.0.2.1" } },
          production,
        )
      ).status,
    ).toBe(404);

    const jar = new Map<string, string>();
    const acceptCookies = (response: Response) => {
      for (const value of response.headers.getSetCookie()) {
        const part = value.split(";", 1)[0];
        const at = part.indexOf("=");
        if (at >= 0) jar.set(part.slice(0, at), part.slice(at + 1));
      }
    };
    const headers = () => ({ origin, cookie: [...jar].map(([k, v]) => k + "=" + v).join("; ") });
    const csrf = await app.request(base + "/csrf", {}, env);
    acceptCookies(csrf);
    const { csrfToken } = (await csrf.json()) as { csrfToken: string };
    expect(csrfToken).toBeTruthy();
    const badStart = await app.request(
      base + "/signin/github",
      { method: "POST", headers: headers(), body: new URLSearchParams({ csrfToken: "wrong" }) },
      env,
    );
    expect(badStart.headers.get("location") ?? "").not.toContain("github.com");

    const originalFetch = globalThis.fetch;
    const providerCalls: string[] = [];
    let externalId = 123;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
        return originalFetch(input, init);
      providerCalls.push(url.hostname + url.pathname);
      if (url.hostname === "github.com" && url.pathname === "/login/oauth/access_token") {
        return Response.json({ access_token: "synthetic-provider-token", token_type: "Bearer" });
      }
      if (url.hostname === "api.github.com" && url.pathname === "/user") {
        return Response.json({
          id: externalId,
          login: "synthetic-user",
          name: "External",
          email: "local@example.test",
        });
      }
      throw new Error("Unexpected OAuth network destination");
    });
    try {
      const callback = async () => {
        const start = await app.request(
          base + "/signin/github",
          {
            method: "POST",
            headers: headers(),
            body: new URLSearchParams({ csrfToken, callbackUrl: origin }),
          },
          env,
        );
        expect(
          start.headers.get("location"),
          "OAuth initiation status " +
            start.status +
            ": " +
            (await start.clone().text()).slice(0, 160),
        ).toBeTruthy();
        const authorize = new URL(start.headers.get("location") ?? "");
        expect(authorize.hostname).toBe("github.com");
        acceptCookies(start);
        const qp = new URLSearchParams({ code: "synthetic-code" });
        const state = authorize.searchParams.get("state");
        if (state) qp.set("state", state);
        return app.request(base + "/callback/github?" + qp, { headers: headers() }, env);
      };

      // The same email from a different GitHub identity must not link or sign in.
      externalId = 999;
      const denied = await callback();
      expect(
        denied.headers.get("location") ?? "",
        "OAuth refusal status " +
          denied.status +
          ": " +
          (await denied.clone().text()).slice(0, 180) +
          " calls " +
          providerCalls.join(","),
      ).toContain("AccessDenied");
      expect(denied.headers.getSetCookie().some((v) => v.startsWith("authjs.session-token="))).toBe(
        false,
      );
      acceptCookies(denied);

      externalId = 123;
      const signedIn = await callback();
      expect(new URL(signedIn.headers.get("location") ?? "").href).toBe(origin + "/");
      acceptCookies(signedIn);
      expect(jar.get("authjs.session-token")).toMatch(/^[0-9a-f]{64}$/);
      const session = await app.request(base + "/session", { headers: headers() }, env);
      expect(await session.json()).toMatchObject({
        user: { id: "oauth-preview", name: "Preview" },
      });
      const signout = await app.request(
        base + "/signout",
        {
          method: "POST",
          headers: headers(),
          body: new URLSearchParams({ csrfToken, callbackUrl: origin }),
        },
        env,
      );
      expect(signout.status).toBe(302);
      expect(
        await (await app.request(base + "/session", { headers: headers() }, env)).json(),
      ).toBeNull();
      expect(providerCalls).toEqual([
        "github.com/login/oauth/access_token",
        "api.github.com/user",
        "github.com/login/oauth/access_token",
        "api.github.com/user",
      ]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("persists flag changes and audit history, rejects stale edits and concurrent writes", async () => {
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
      .bind("flag-actor", "Test administrator")
      .run();
    const repo = createFeatureFlagRepository(createDatabase(binding));
    expect(await repo.read("billing")).toEqual({ key: "billing", enabled: false, revision: 0 });
    const change = {
      key: "billing" as const,
      enabled: true,
      expectedRevision: 0,
      reason: "Release review",
    };
    const writes = await Promise.all([
      repo.append(change, "flag-actor"),
      repo.append(change, "flag-actor"),
    ]);
    expect(writes.filter(Boolean)).toHaveLength(1);
    expect(await repo.read("billing")).toEqual({ key: "billing", enabled: true, revision: 1 });
    expect(await repo.append(change, "flag-actor")).toBeNull();
    expect(await repo.append({ ...change, expectedRevision: 1 }, "flag-actor")).toBeNull();
    await expect(
      repo.append({ ...change, enabled: false, expectedRevision: 1 }, "missing-actor"),
    ).rejects.toThrow();
    expect(
      await repo.append({ ...change, enabled: false, expectedRevision: 1 }, "flag-actor"),
    ).toEqual({ key: "billing", enabled: false, revision: 2 });
    const history = await binding
      .prepare(
        "SELECT revision, enabled, actor_id, reason FROM feature_flag_changes WHERE key = ? ORDER BY revision",
      )
      .bind("billing")
      .all();
    expect(history.results).toEqual([
      { revision: 1, enabled: 1, actor_id: "flag-actor", reason: "Release review" },
      { revision: 2, enabled: 0, actor_id: "flag-actor", reason: "Release review" },
    ]);
  });

  it("enforces relational integrity and rolls back a failed D1 batch", async () => {
    await expect(
      binding.batch([
        binding
          .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
          .bind("rollback", "Test"),
        binding
          .prepare("INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)")
          .bind("orphan", "missing", "rollback", "Test"),
      ]),
    ).rejects.toThrow();
    expect(await createRepositories(createDatabase(binding)).users.findById("rollback")).toBeNull();
    expect((await binding.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  });

  it("reads real Drizzle rows and hides soft-deleted campaigns and characters without destroying inventory", async () => {
    await binding.batch([
      binding
        .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
        .bind("u", "Test player"),
      binding
        .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
        .bind("other", "Other player"),
      binding
        .prepare("INSERT INTO campaigns (id, owner_id, name) VALUES (?, ?, ?)")
        .bind("c", "u", "Test campaign"),
      binding
        .prepare("INSERT INTO campaigns (id, owner_id, name) VALUES (?, ?, ?)")
        .bind("other-c", "other", "Other campaign"),
      binding
        .prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES (?, ?)")
        .bind("c", "u"),
      binding
        .prepare("INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)")
        .bind("ch", "c", "u", "Test character"),
      binding.prepare("INSERT INTO items (id, name) VALUES (?, ?)").bind("i", "Test item"),
      binding
        .prepare(
          "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES (?, ?, ?, ?)",
        )
        .bind("inv", "ch", "i", 2),
    ]);
    const repos = createRepositories(createDatabase(binding));
    expect(await repos.users.findById("u")).toEqual({ id: "u", displayName: "Test player" });
    expect(await repos.users.findById("absent")).toBeNull();
    expect((await repos.campaigns.listActiveForOwner("u")).map((row) => row.id)).toEqual(["c"]);
    expect((await repos.campaigns.findActiveById("c"))?.deletedAt).toBeNull();
    expect((await repos.characters.listActiveForCampaign("c")).map((row) => row.id)).toEqual([
      "ch",
    ]);
    expect((await repos.characters.findActiveById("ch"))?.campaignId).toBe("c");
    expect(await repos.inventory.listForActiveCharacter("ch")).toEqual([
      { id: "inv", characterId: "ch", itemId: "i", quantity: 2 },
    ]);
    await expect(
      binding
        .prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES ('c', 'u')")
        .run(),
    ).rejects.toThrow();
    await expect(
      binding
        .prepare(
          "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES ('bad', 'ch', 'i', 0)",
        )
        .run(),
    ).rejects.toThrow();
    await expect(binding.prepare("DELETE FROM campaigns WHERE id = 'c'").run()).rejects.toThrow();
    const at = new Date("2026-01-01T00:00:00Z");
    expect(await repos.campaigns.softDelete("c", at)).toBe(true);
    expect(await repos.campaigns.softDelete("c", at)).toBe(false);
    expect(await repos.campaigns.findActiveById("c")).toBeNull();
    expect(await repos.characters.findActiveById("ch")).toBeNull();
    expect(await repos.characters.listActiveForCampaign("c")).toEqual([]);
    expect(await repos.inventory.listForActiveCharacter("ch")).toEqual([]);
    expect(
      await binding
        .prepare("SELECT quantity FROM character_inventory WHERE id = 'inv'")
        .first("quantity"),
    ).toBe(2);
    // Local recovery simulation only; no application restore API is authorized.
    await binding.prepare("UPDATE campaigns SET deleted_at = NULL WHERE id = 'c'").run();
    expect((await repos.inventory.listForActiveCharacter("ch")).length).toBe(1);
    expect(await repos.characters.softDelete("ch", at)).toBe(true);
    expect(await repos.characters.softDelete("ch", at)).toBe(false);
    expect(await repos.characters.findActiveById("ch")).toBeNull();
    expect(await repos.inventory.listForActiveCharacter("ch")).toEqual([]);
    expect(
      await binding
        .prepare("SELECT deleted_at FROM characters WHERE id = 'ch'")
        .first("deleted_at"),
    ).toBe(at.getTime());
  });

  it("propagates query failures and isolates databases", async () => {
    const repos = createRepositories(createDatabase(isolated));
    await expect(repos.users.findById("u")).rejects.toThrow();
    await isolated.batch(statements.map((sql) => isolated.prepare(sql)));
    expect(await repos.users.findById("u")).toBeNull();
  });

  it("reports local D1 readiness through the Hono health endpoint", async () => {
    const response = await createApp().request(
      "https://endless-codex.com/api/v1/health/detailed",
      {},
      { APP_ENV: "test", LOG_LEVEL: "error", DB: binding } as never,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as { checks: { database: { status: string } } };
    expect(body.checks.database.status).toBe("ok");
  });
});
