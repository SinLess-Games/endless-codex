import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthSessionManagementStore } from "@/worker/database/auth-session-management";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { browserSessionCsrf } from "@/worker/lib/auth/session-csrf";
import { handleSessionManagementPreview } from "@/worker/routes/auth-session-management-preview";

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const migration = (name: string) =>
  readFileSync(new URL("../../../migrations/" + name, import.meta.url), "utf8");
const origin = "http://127.0.0.1:8787";
const password = "my synthetic session settings fixture password";
const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };

describe("account session management on local D1", () => {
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
            name: "d1-session-management",
            modules: true,
            script: "export default { fetch() { return new Response('local only'); } }",
            compatibilityDate: "2025-10-08",
            d1Databases: { DB: "session-management-test" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    db = await mf.getD1Database("DB");
    await db.batch(
      migration("0001_foundation.sql")
        .replace(/^--.*$/gm, "")
        .split(";")
        .map((sql) => sql.trim())
        .filter(Boolean)
        .map((sql) => db.prepare(sql)),
    );
    await db.exec(migration("0002_feature_flags.sql").replace(/\s+/g, " "));
    for (const file of [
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
      "0016_authorization_roles.sql",
    ]) {
      await db.batch(
        migration(file)
          .split("--> statement-breakpoint")
          .map((sql) => sql.trim())
          .filter(Boolean)
          .map((sql) => db.prepare(sql)),
      );
    }
    await db
      .prepare("INSERT INTO users (id, display_name) VALUES ('local-test', 'Local Test')")
      .run();
    await db
      .prepare(
        "INSERT INTO feature_flag_changes (key, revision, enabled, actor_id, reason) VALUES ('authEmailPassword', 1, 1, 'local-test', 'Synthetic preview')",
      )
      .run();
  }, 30_000);

  afterAll(async () => {
    await mf?.dispose();
  });

  it("lists minimal owned sessions, enforces origin, CSRF and fresh proof, and revokes web/native sessions exclusively", async () => {
    const now = new Date(Date.now() - 1000);
    const expires = new Date(now.getTime() + 60_000);
    const creds = createAuthCredentialStore(db);
    const web = createAuthWebSessionStore(db);
    async function register(email: string) {
      return (
        await creds.register(
          {
            ...policy,
            email,
            password,
            displayName: "Session fixture",
            ageAttested: true,
            acceptsTerms: true,
            acceptsPrivacy: true,
          },
          policy,
          now,
        )
      ).userId;
    }
    const owner = await register("owner@example.test");
    const other = await register("other@example.test");
    const current = await web.create(owner, now, expires);
    const second = await web.create(owner, now, expires);
    const foreign = await web.create(other, now, expires);
    const native = crypto.randomUUID();
    const remaining = crypto.randomUUID();
    await db.batch(
      [native, remaining].map((id) =>
        db
          .prepare(
            "INSERT INTO auth_native_session_families (id, user_id, client_id, created_at, expires_at) VALUES (?, ?, 'not-for-client-disclosure', ?, ?)",
          )
          .bind(id, owner, now.getTime(), expires.getTime()),
      ),
    );
    await web.create(owner, new Date(now.getTime() - 300_000), new Date(now.getTime() - 100_000));

    const env = {
      DB: db,
      AUTH_SESSION_MANAGEMENT_PREVIEW_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
      AUTH_ADMISSION_KEY: "A".repeat(43),
    } as unknown as Env;
    function request(
      action: "csrf" | "list" | "revoke" | "revoke-all",
      json = {},
      csrf = "",
      from = origin,
      environment: "test" | "production" = "test",
    ) {
      return handleSessionManagementPreview(
        action,
        new Request(origin + "/api/v1/auth/sessions/" + action, {
          method: "POST",
          body: JSON.stringify(json),
          headers: {
            "Content-Type": "application/json",
            Origin: from,
            "X-CSRF-Token": csrf,
            Cookie: "authjs.session-token=" + current.token,
          },
        }),
        env,
        environment,
      );
    }

    expect((await request("csrf")).status).toBe(401);
    await db
      .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id IN (?, ?)")
      .bind(now.getTime(), owner, other)
      .run();
    expect((await request("csrf", {}, "", "http://127.0.0.1:9988")).status).toBe(403);
    expect((await request("csrf", {}, "", origin, "production")).status).toBe(404);
    const { csrfToken } = (await (await request("csrf")).json()) as { csrfToken: string };
    const wrongPurpose = await browserSessionCsrf(current.token, "passkeys");
    expect((await request("list", {}, wrongPurpose!)).status).toBe(403);
    const response = await request("list", {}, csrfToken);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const raw = await response.text();
    expect(raw).not.toMatch(/example\.test|not-for-client-disclosure/);
    expect(raw).not.toContain(current.token);
    const { sessions } = JSON.parse(raw);
    expect(sessions[0]).toEqual({
      id: current.id,
      kind: "web",
      current: true,
      createdAt: now.getTime(),
      expiresAt: expires.getTime(),
    });
    expect(sessions.map((row: { id: string }) => row.id).sort()).toEqual(
      [current.id, second.id, native, remaining].sort(),
    );

    const store = createAuthSessionManagementStore(db);
    expect(await store.revoke(current.token, 2, new Date(), "all")).toBe(false);
    expect(
      (await request("revoke", { kind: "web", id: foreign.id, password }, csrfToken)).status,
    ).toBe(404);
    expect(
      (await request("revoke", { kind: "native", id: native, password: "wrong" }, csrfToken))
        .status,
    ).toBe(401);
    expect(
      (await request("revoke", { kind: "native", id: native, password }, csrfToken)).status,
    ).toBe(204);
    expect(
      (await request("revoke-all", { password }, csrfToken)).headers.get("Set-Cookie"),
    ).toContain("Max-Age=0");
    expect((await request("list", {}, csrfToken)).status).toBe(401);
    expect(await web.findActive(second.token, new Date())).toBeNull();
    expect(await web.findActive(foreign.token, new Date())).not.toBeNull();
    expect(
      await db
        .prepare(
          "SELECT COUNT(*) AS count FROM auth_native_session_families WHERE revoked_at IS NOT NULL AND user_id = ?",
        )
        .bind(owner)
        .first<number>("count"),
    ).toBe(2);
  }, 30_000);
});
