import { cleanupAuthorizationRetention } from "@/worker/database/authorization-retention";
import { hostedAuthAdmission } from "@/worker/lib/auth/turnstile";
import {
  createAuthSecurityHistory,
  securityRetentionMs,
} from "@/worker/database/auth-security-history";
import { securityHistory } from "@/worker/routes/auth-security-history";
import { accountSignOut } from "@/worker/routes/auth-account-navigation";
import { acceptCampaignLive, publishCampaignLive } from "@/worker/routes/campaign-live";
import { campaignSocketPath } from "@/shared/schemas/campaign-live";
import type { RequestContext } from "@/worker/lib/request/context";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "@/worker/database/schema";
import { handleNativeAuthPreview } from "@/worker/routes/auth-native-preview";
import {
  handleHostedDevAndroid,
  hostedDevWebPreferences,
  hostedDevAndroidAssetLinks,
} from "@/worker/routes/auth-android-hosted-dev";
import { handleAccountProfilePreview } from "@/worker/routes/account-profile-preview";
import { handleAuthPreview, createExistingAccountAdapter } from "@/worker/routes/auth-preview";
import { handleAuthorizationCampaignPreview } from "@/worker/routes/authorization-preview";
import { createPkcePair } from "@/worker/lib/auth/pkce";
import {
  nativeDevAndroidIssuer,
  nativeDevAndroidReceiver,
  nativeAndroidReceiver,
} from "@/shared/auth/native-client-registry";
import { hostedDevAccountId } from "@/worker/database/hosted-dev-account";
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { browserSessionCsrf } from "@/worker/lib/auth/session-csrf";
import { handleAccountExportPreview } from "@/worker/routes/account-export-preview";
import { handleAccountDeletionPreview } from "@/worker/routes/account-deletion-preview";
import { handleProfileBlocking, handlePublicProfile } from "@/worker/routes/public-profile-preview";
import { handleProfileCosmeticsPreview } from "@/worker/routes/profile-cosmetics-preview";
import { handleAuthenticatorEnrollment } from "@/worker/routes/auth-enrollment-preview";
import { handlePasskeyPreview } from "@/worker/routes/auth-passkey-preview";
import { handleEmailCodePreview } from "@/worker/routes/auth-email-code-preview";
import { profileCosmeticAsset, profileCosmeticCatalog } from "@/shared/schemas/profile-cosmetics";
import { createApp } from "@/worker/app";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const origin = "http://localhost:8787";
const password = "synthetic-only coverage fixture password";
const cookie = (token: string) => "authjs.session-token=" + token;

describe("account and campaign security boundaries on isolated local D1/R2", () => {
  let mf: InstanceType<typeof Miniflare>;
  let db: D1Database;
  let media: R2Bucket;
  let env: Env;
  let owner: { id: string; token: string };
  let visitor: { id: string; token: string };
  let credential: { id: string; token: string };
  let stale: { id: string; token: string };
  const run = (sql: string, ...args: (string | number | null)[]) =>
    db
      .prepare(sql)
      .bind(...args)
      .run();
  async function flag(key: string, enabled: number) {
    await run(
      "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT ?,coalesce(max(revision),0)+1,?,?,'Synthetic route coverage' FROM feature_flag_changes WHERE key=?",
      key,
      enabled,
      owner.id,
      key,
    );
  }
  async function user(id: string, age = 1000) {
    const now = Date.now();
    await run("INSERT INTO users(id,display_name) VALUES(?,?)", id, id);
    await run(
      "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)",
      id,
      id + "@example.test",
      now - 500000,
    );
    const session = await createAuthWebSessionStore(db).create(
      id,
      new Date(now - age),
      new Date(now + 900000),
    );
    return { id, token: session.token };
  }
  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        port: 0,
        cf: false,
        workers: [
          {
            name: "security-route-coverage",
            modules: true,
            script: "export default { fetch() { return new Response('local'); } }",
            compatibilityDate: "2025-10-08",
            d1Databases: { DB: "security-coverage" },
            r2Buckets: { MEDIA: "security-media" },
            outboundService: () => {
              throw new Error("Network forbidden in fixture");
            },
          },
        ],
      }),
    );
    db = await mf.getD1Database("DB");
    media = await mf.getR2Bucket("MEDIA");
    const dir = new URL("../../../migrations/", import.meta.url);
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      const source = readFileSync(new URL(file, dir), "utf8");
      if (file.startsWith("0001_"))
        await db.batch(
          source
            .replace(/^--.*$/gm, "")
            .split(";")
            .map((x) => x.trim())
            .filter(Boolean)
            .map((x) => db.prepare(x)),
        );
      else if (file.startsWith("0002_")) await db.exec(source.replace(/\s+/g, " "));
      else
        await db.batch(
          source
            .split("--> statement-breakpoint")
            .map((x) => x.trim())
            .filter(Boolean)
            .map((x) => db.prepare(x)),
        );
    }
    owner = await user("coverage-owner");
    visitor = await user("coverage-visitor");
    await run(
      "INSERT INTO account_profile_settings(user_id,username,profile,visibility,public_profile,preferences) VALUES(?,?,?,?,1,'{}')",
      visitor.id,
      "coveragevisitor",
      JSON.stringify({ displayName: "Visible", biography: "Private biography" }),
      JSON.stringify({ displayName: "public", picture: "public" }),
    );
    stale = await user("coverage-stale", 400000);
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const now = new Date(Date.now() - 1000);
    const registered = await createAuthCredentialStore(db).register(
      {
        ...policy,
        email: "coverage-password@example.test",
        password,
        displayName: "Synthetic account",
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    await run(
      "UPDATE auth_identities SET email_verified_at=? WHERE user_id=?",
      now.getTime(),
      registered.userId,
    );
    credential = {
      id: registered.userId,
      token: (
        await createAuthWebSessionStore(db).create(
          registered.userId,
          now,
          new Date(Date.now() + 900000),
        )
      ).token,
    };
    for (const key of [
      "authEmailPassword",
      "authPasskey",
      "authEmailCode",
      "publicProfiles",
      "campaigns",
      "characters",
      "inventory",
      "adminConsole",
      "adminUsers",
    ])
      await flag(key, 1);
    env = {
      DB: db,
      PROFILE_MEDIA: media,
      APP_ENV: "test",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
      AUTH_ACCOUNT_EXPORT_PREVIEW_ENABLED: "true",
      AUTH_ACCOUNT_DELETION_PREVIEW_ENABLED: "true",
      AUTH_PUBLIC_PROFILE_PREVIEW_ENABLED: "true",
      AUTH_PROFILE_COSMETIC_PREVIEW_ENABLED: "true",
      AUTH_PROFILE_COSMETIC_TEST_PURCHASES_ENABLED: "true",
      AUTH_PASSKEY_PREVIEW_ENABLED: "true",
      AUTH_MFA_PREVIEW_ENABLED: "true",
      AUTH_MFA_ENROLLMENT_PREVIEW_ENABLED: "true",
      AUTH_EMAIL_CODE_PREVIEW_ENABLED: "true",
      AUTH_PRODUCT_ROUTES_ENABLED: "true",
      AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "true",
      AUTH_ADMISSION_KEY: "A".repeat(43),
      AUTH_TOTP_PREVIEW_KEY: "B".repeat(43),
      AUTH_EMAIL_CODE_KEY: "C".repeat(43),
      ANONYMOUS_RATE_LIMITER: { limit: async () => ({ success: true }) },
    } as unknown as Env;
  }, 60000);
  afterAll(async () => {
    await mf?.dispose();
  });
  function req(
    token: string | undefined = owner.token,
    body: unknown = {},
    proof = "",
    opts: {
      method?: string;
      from?: string;
      mime?: string;
      url?: string;
      extraCookie?: string;
    } = {},
  ) {
    const method = opts.method ?? "POST";
    return new Request(opts.url ?? origin + "/fixture", {
      method,
      headers: {
        Origin: opts.from ?? origin,
        "Content-Type": opts.mime ?? "application/json",
        "X-CSRF-Token": proof,
        ...(token
          ? { Cookie: cookie(token) + (opts.extraCookie ? "; " + opts.extraCookie : "") }
          : opts.extraCookie
            ? { Cookie: opts.extraCookie }
            : {}),
      },
      ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
    });
  }
  it("denies wrong environment, disabled preview, origin, method, media type, and absent session for account routes", async () => {
    const endpoints = [
      (r: Request, e: Env, mode: "test" | "production") =>
        handleAccountExportPreview("csrf", r, e, mode),
      (r: Request, e: Env, mode: "test" | "production") =>
        handleAccountDeletionPreview("status", r, e, mode),
      (r: Request, e: Env, mode: "test" | "production") =>
        handleProfileBlocking("read", r, e, mode),
      (r: Request, e: Env, mode: "test" | "production") =>
        handleProfileCosmeticsPreview("read", r, e, mode),
      (r: Request, e: Env, mode: "test" | "production") => handlePasskeyPreview("csrf", r, e, mode),
      (r: Request, e: Env, mode: "test" | "production") =>
        handleAuthenticatorEnrollment("csrf", r, e, mode),
    ];
    const gates = [
      "AUTH_ACCOUNT_EXPORT_PREVIEW_ENABLED",
      "AUTH_ACCOUNT_DELETION_PREVIEW_ENABLED",
      "AUTH_PUBLIC_PROFILE_PREVIEW_ENABLED",
      "AUTH_PROFILE_COSMETIC_PREVIEW_ENABLED",
      "AUTH_PASSKEY_PREVIEW_ENABLED",
      "AUTH_MFA_ENROLLMENT_PREVIEW_ENABLED",
    ];
    for (const [index, endpoint] of endpoints.entries()) {
      expect(
        (await endpoint(req(), { ...env, [gates[index]]: "false" } as Env, "test")).status,
      ).toBe(404);
      expect((await endpoint(req(), env, "production")).status).toBe(404);
      expect(
        (await endpoint(req(), { ...env, DB: undefined } as unknown as Env, "test")).status,
      ).toBe(404);
      expect(
        (await endpoint(req(owner.token, {}, "", { method: "GET" }), env, "test")).status,
      ).toBe(405);
      expect(
        (await endpoint(req(owner.token, {}, "", { from: "https://other.example" }), env, "test"))
          .status,
      ).toBe(403);
      expect(
        (await endpoint(req(owner.token, {}, "", { mime: "text/plain" }), env, "test")).status,
      ).toBe(400);
      expect((await endpoint(req(""), env, "test")).status).toBe(401);
      expect((await endpoint(req("f".repeat(64)), env, "test")).status).toBe(401);
    }
  });
  it("projects only public fields and enforces symmetric blocking, private profiles, flag revocation and valid assets", async () => {
    const lookup = (token = owner.token, username = "coveragevisitor", slot?: string) =>
      handlePublicProfile(req(token, {}, "", { method: "GET" }), env, "test", username, slot);
    const publicResponse = await lookup();
    expect(publicResponse.status).toBe(200);
    expect(await publicResponse.json()).toEqual({
      username: "coveragevisitor",
      fields: { displayName: "Visible" },
      media: [],
    });
    expect((await lookup("")).status).toBe(404);
    expect((await lookup(owner.token, "admin")).status).toBe(404);
    expect((await lookup(owner.token, "coveragevisitor", "invalid")).status).toBe(404);
    expect((await lookup(owner.token, "coveragevisitor", "picture")).status).toBe(404);
    const block = (action: "read" | "block" | "unblock", body: unknown = {}, proof = "") =>
      handleProfileBlocking(action, req(owner.token, body, proof), env, "test");
    const { csrfToken } = (await (await block("read")).json()) as { csrfToken: string };
    expect((await block("block", { username: "coveragevisitor" })).status).toBe(403);
    expect((await block("block", { username: "admin" }, csrfToken)).status).toBe(400);
    const blocked = (await (
      await block("block", { username: "coveragevisitor" }, csrfToken)
    ).json()) as { blocked: { id: string; username: string }[] };
    expect(blocked.blocked).toHaveLength(1);
    expect(blocked.blocked[0].username).toBe("coveragevisitor");
    expect((await lookup()).status).toBe(404);
    expect((await block("unblock", { blockId: "invalid" }, csrfToken)).status).toBe(400);
    expect(
      await (await block("unblock", { blockId: blocked.blocked[0].id }, csrfToken)).json(),
    ).toMatchObject({ blocked: [] });
    expect((await lookup()).status).toBe(200);
    await flag("publicProfiles", 0);
    expect((await lookup()).status).toBe(404);
    await flag("publicProfiles", 1);
    await run("UPDATE account_profile_settings SET public_profile=0 WHERE user_id=?", visitor.id);
    expect((await lookup()).status).toBe(404);
    await run("UPDATE account_profile_settings SET public_profile=1 WHERE user_id=?", visitor.id);
  });
  it("isolates preview cosmetic wallets, validates selections and charges an idempotent test purchase", async () => {
    for (const item of profileCosmeticCatalog)
      await media.put(
        profileCosmeticAsset(item),
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=",
          "base64",
        ),
        {
          httpMetadata: { contentType: "image/png" },
        },
      );
    const call = (
      action: "read" | "equip" | "purchase" | "upload" | "asset",
      body: unknown = {},
      proof = "",
      token = visitor.token,
      asset?: string,
      e = env,
    ) =>
      handleProfileCosmeticsPreview(
        action,
        req(token, body, proof, {
          method: action === "asset" ? "GET" : "POST",
          mime: action === "upload" ? "image/png" : "application/json",
        }),
        e,
        "test",
        asset,
      );
    const first = (await (await call("read")).json()) as { csrfToken: string; testBalance: number };
    expect(first.testBalance).toBe(50);
    const proof = first.csrfToken;
    expect((await call("equip", { slot: "frame", id: "codex-mark" }, proof)).status).toBe(400);
    expect((await call("equip", { slot: "picture", id: "violet-orb" }, proof)).status).toBe(403);
    expect((await call("purchase", { id: "no-such-item" }, proof)).status).toBe(400);
    expect(
      (
        await call("purchase", { id: "violet-orb" }, proof, visitor.token, undefined, {
          ...env,
          AUTH_PROFILE_COSMETIC_TEST_PURCHASES_ENABLED: "false",
        } as Env)
      ).status,
    ).toBe(404);
    expect(await (await call("purchase", { id: "violet-orb" }, proof)).json()).toMatchObject({
      testBalance: 40,
      owned: ["violet-orb"],
    });
    expect(await (await call("purchase", { id: "violet-orb" }, proof)).json()).toMatchObject({
      testBalance: 40,
    });
    expect(
      await (await call("equip", { slot: "picture", id: "violet-orb" }, proof)).json(),
    ).toMatchObject({ equipped: { picture: "violet-orb" } });
    expect(
      (await call("asset", {}, "", visitor.token, "violet-orb")).headers.get("Content-Type"),
    ).toBe("image/png");
    expect((await call("asset", {}, "", visitor.token, "unknown")).status).toBe(404);
    expect((await call("equip", { slot: "picture", id: "uploaded-picture" }, proof)).status).toBe(
      503,
    );
    expect((await call("upload", {}, proof)).status).toBe(415);
    expect(await (await call("read", {}, "", owner.token)).json()).toMatchObject({
      testBalance: 50,
      owned: [],
    });
    const visible = await handlePublicProfile(
      req(owner.token, {}, "", { method: "GET" }),
      env,
      "test",
      "coveragevisitor",
      "picture",
    );
    expect(visible.status).toBe(200);
    expect(visible.headers.get("Content-Security-Policy")).toContain("sandbox");
    expect(
      await (
        await handlePublicProfile(
          req(owner.token, {}, "", { method: "GET" }),
          env,
          "test",
          "coveragevisitor",
        )
      ).json(),
    ).toMatchObject({ media: ["picture"] });
    expect(await (await call("equip", { slot: "picture", id: null }, proof)).json()).toMatchObject({
      equipped: { picture: null },
    });
    // An actual private upload must be readable only by its owner and never
    // returned as a public catalog asset.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=",
      "base64",
    );
    const uploaded = await handleProfileCosmeticsPreview(
      "upload",
      new Request(origin + "/fixture", {
        method: "POST",
        headers: {
          Origin: origin,
          Cookie: cookie(visitor.token),
          "Content-Type": "image/png",
          "X-CSRF-Token": proof,
        },
        body: png,
      }),
      env,
      "test",
    );
    expect(uploaded.status).toBe(200);
    expect(await uploaded.json()).toMatchObject({ hasUpload: true });
    expect((await call("asset", {}, "", owner.token, "uploaded-picture")).status).toBe(404);
    expect((await call("asset", {}, "", visitor.token, "uploaded-picture")).status).toBe(200);
    expect(
      await (await call("equip", { slot: "picture", id: "uploaded-picture" }, proof)).json(),
    ).toMatchObject({ equipped: { picture: "uploaded-picture" } });
    expect(
      (
        await handlePublicProfile(
          req(owner.token, {}, "", { method: "GET" }),
          env,
          "test",
          "coveragevisitor",
          "picture",
        )
      ).status,
    ).toBe(404);
    expect((await call("equip", { slot: "frame", id: "uploaded-picture" }, proof)).status).toBe(
      400,
    );
    expect((await call("equip", { slot: "frame", id: "silver-border" }, proof)).status).toBe(200);
    expect((await call("purchase", { id: "codex-mark" }, proof)).status).toBe(200);
    await run("UPDATE profile_cosmetic_preview_credits SET balance=0 WHERE user_id=?", visitor.id);
    expect((await call("purchase", { id: "astral-road" }, proof)).status).toBe(402);
    const catalogItem = profileCosmeticCatalog.find((item) => item.id === "gilded-veil")!;
    await media.delete(profileCosmeticAsset(catalogItem));
    expect((await call("purchase", { id: "gilded-veil" }, proof)).status).toBe(503);
    expect((await call("asset", {}, "", visitor.token, "gilded-veil")).status).toBe(404);
    await media.put(profileCosmeticAsset(catalogItem), "invalid", {
      httpMetadata: { contentType: "text/plain" },
    });
    expect((await call("asset", {}, "", visitor.token, "gilded-veil")).status).toBe(404);
    expect(
      (
        await call("read", {}, "", visitor.token, undefined, {
          ...env,
          PROFILE_MEDIA: undefined,
        } as unknown as Env)
      ).status,
    ).toBe(404);
  });
  it("requires fresh proof for exports, processes an isolated export and excludes other account data", async () => {
    const tasks: Promise<unknown>[] = [];
    const call = (
      action: "csrf" | "status" | "request" | "download",
      token = owner.token,
      body: unknown = {},
      proof = "",
    ) =>
      handleAccountExportPreview(action, req(token, body, proof), env, "test", (task) => {
        tasks.push(task());
      });
    const old = (await (await call("csrf", stale.token)).json()) as {
      csrfToken: string;
      confirmation: string;
    };
    expect(old.confirmation).toBe("sign-in-again");
    expect((await call("request", stale.token, {}, old.csrfToken)).status).toBe(401);
    const fresh = (await (await call("csrf")).json()) as {
      csrfToken: string;
      confirmation: string;
    };
    expect(fresh.confirmation).toBe("recent-sign-in");
    expect((await call("status")).status).toBe(403);
    expect(await (await call("status", owner.token, {}, fresh.csrfToken)).json()).toMatchObject({
      state: "idle",
    });
    expect((await call("request", owner.token, { unexpected: true }, fresh.csrfToken)).status).toBe(
      400,
    );
    expect((await call("download", owner.token, {}, fresh.csrfToken)).status).toBe(404);
    expect((await call("request", owner.token, {}, fresh.csrfToken)).status).toBe(202);
    await Promise.all(tasks);
    expect(await (await call("status", owner.token, {}, fresh.csrfToken)).json()).toMatchObject({
      state: "ready",
    });
    const file = await call("download", owner.token, {}, fresh.csrfToken);
    expect(file.status).toBe(200);
    expect(file.headers.get("Content-Disposition")).toContain("attachment");
    const data = await file.text();
    expect(data).toContain("coverage-owner@example.test");
    expect(data).not.toContain("coverage-visitor@example.test");
    const pass = (await (await call("csrf", credential.token)).json()) as {
      csrfToken: string;
      confirmation: string;
    };
    expect(pass.confirmation).toBe("password");
    expect(
      (await call("request", credential.token, { password: "incorrect" }, pass.csrfToken)).status,
    ).toBe(401);
  }, 30000);
  it("fails closed when privacy release flags, proofs or storage are unavailable", async () => {
    const u = await user("coverage-privacy-blocked");
    const e = (
      action: "csrf" | "request" | "status" | "download",
      body: unknown = {},
      proof = "",
      token = u.token,
      binding = env,
      opts: Parameters<typeof req>[3] = {},
    ) => handleAccountExportPreview(action, req(token, body, proof, opts), binding, "test");
    const d = (
      action: "status" | "schedule" | "cancel",
      body: unknown = {},
      proof = "",
      token = u.token,
      binding = env,
      opts: Parameters<typeof req>[3] = {},
    ) => handleAccountDeletionPreview(action, req(token, body, proof, opts), binding, "test");
    const eProof = ((await (await e("csrf")).json()) as { csrfToken: string }).csrfToken;
    const dProof = ((await (await d("status")).json()) as { csrfToken: string }).csrfToken;
    expect(
      (await e("csrf", {}, "", u.token, { ...env, PROFILE_MEDIA: undefined } as unknown as Env))
        .status,
    ).toBe(404);
    expect((await e("csrf", {}, "", u.token, env, { url: origin + "/fixture?x=1" })).status).toBe(
      400,
    );
    expect((await d("status", {}, "", u.token, env, { url: origin + "/fixture?x=1" })).status).toBe(
      400,
    );
    await flag("authEmailPassword", 0);
    expect((await e("csrf")).status).toBe(404);
    expect((await d("status")).status).toBe(404);
    await flag("authEmailPassword", 1);
    expect(
      (await e("request", {}, eProof, u.token, { ...env, AUTH_ADMISSION_KEY: "invalid" } as Env))
        .status,
    ).toBe(503);
    expect(
      (
        await d("schedule", { confirmation: "DELETE MY ACCOUNT" }, dProof, u.token, {
          ...env,
          AUTH_ADMISSION_KEY: "invalid",
        } as Env)
      ).status,
    ).toBe(503);
    expect((await d("cancel", { email: "invalid", code: "bad" })).status).toBe(400);
    expect(
      (
        await d(
          "cancel",
          { email: "coverage-privacy-blocked@example.test", code: "f".repeat(64) },
          "",
          "",
          { ...env, AUTH_ADMISSION_KEY: "invalid" } as Env,
        )
      ).status,
    ).toBe(503);
    const oldProof = (await (await d("status", {}, "", stale.token)).json()) as {
      csrfToken: string;
      confirmation: string;
    };
    expect(oldProof.confirmation).toBe("sign-in-again");
    expect(
      (await d("schedule", { confirmation: "DELETE MY ACCOUNT" }, oldProof.csrfToken, stale.token))
        .status,
    ).toBe(401);
    expect(
      (await d("schedule", { confirmation: "DELETE MY ACCOUNT", password: "unexpected" }, dProof))
        .status,
    ).toBe(401);
    const credentialProof = (await (await d("status", {}, "", credential.token)).json()) as {
      csrfToken: string;
      confirmation: string;
    };
    expect(credentialProof.confirmation).toBe("password");
    expect(
      (
        await d(
          "schedule",
          { confirmation: "DELETE MY ACCOUNT" },
          credentialProof.csrfToken,
          credential.token,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await d(
          "schedule",
          { confirmation: "DELETE MY ACCOUNT", password: "incorrect" },
          credentialProof.csrfToken,
          credential.token,
        )
      ).status,
    ).toBe(401);
    expect((await e("request", { password: "unexpected" }, eProof)).status).toBe(401);
    expect((await e("request", {}, eProof)).status).toBe(202);
    expect(await (await e("status", {}, eProof)).json()).toMatchObject({ state: "pending" });
    // Failed provider/storage access is reported as unavailable rather than
    // leaking the underlying exception.
    const broken = {
      ...env,
      DB: {
        withSession() {
          throw new Error("synthetic storage failure");
        },
      },
    } as unknown as Env;
    expect((await e("csrf", {}, "", u.token, broken)).status).toBe(503);
    expect((await d("status", {}, "", u.token, broken)).status).toBe(503);
  }, 30000);
  it("requires fresh deletion proof and allows one recovery only without exposing other accounts", async () => {
    const u = await user("coverage-delete");
    const call = (
      action: "status" | "schedule" | "cancel",
      token = u.token,
      body: unknown = {},
      proof = "",
    ) => handleAccountDeletionPreview(action, req(token, body, proof), env, "test");
    const status = (await (await call("status")).json()) as {
      csrfToken: string;
      confirmation: string;
    };
    expect(status.confirmation).toBe("recent-sign-in");
    expect((await call("schedule", u.token, { confirmation: "DELETE MY ACCOUNT" })).status).toBe(
      403,
    );
    expect(
      (await call("schedule", u.token, { confirmation: "WRONG" }, status.csrfToken)).status,
    ).toBe(400);
    const scheduled = await call(
      "schedule",
      u.token,
      { confirmation: "DELETE MY ACCOUNT" },
      status.csrfToken,
    );
    expect(scheduled.status).toBe(202);
    expect(scheduled.headers.get("Set-Cookie")).toContain("Max-Age=0");
    const { recoveryCode } = (await scheduled.json()) as { recoveryCode: string };
    expect(
      (await call("cancel", "", { email: "coverage-visitor@example.test", code: recoveryCode }))
        .status,
    ).toBe(404);
    expect(
      (await call("cancel", "", { email: "coverage-delete@example.test", code: recoveryCode }))
        .status,
    ).toBe(204);
    expect(
      (await call("cancel", "", { email: "coverage-delete@example.test", code: recoveryCode }))
        .status,
    ).toBe(404);
  });
  it("requires CSRF and password proof before passkey enrollment and rejects invalid credentials", async () => {
    const call = (
      action: "csrf" | "register" | "stage" | "activate" | "request" | "verify",
      body: unknown = {},
      proof = "",
      extraCookie?: string,
    ) =>
      handlePasskeyPreview(
        action,
        req(credential.token, body, proof, { extraCookie }),
        env,
        "test",
      );
    const { csrfToken } = (await (await call("csrf")).json()) as { csrfToken: string };
    expect((await call("register", { password })).status).toBe(403);
    expect((await call("register", {}, csrfToken)).status).toBe(400);
    expect((await call("register", { password: "bad" }, csrfToken)).status).toBe(401);
    const registration = await call("register", { password }, csrfToken);
    expect(registration.status).toBe(200);
    const challenge = (await registration.json()) as { challenge: string };
    const binding = registration.headers.get("Set-Cookie")?.split(";")[0];
    expect(binding).toContain("ec-passkey-enroll=");
    expect(
      (await call("stage", { challenge: challenge.challenge, credential: {} }, csrfToken, binding))
        .status,
    ).toBe(401);
    expect(
      (
        await call(
          "activate",
          { challenge: challenge.challenge, credential: {} },
          csrfToken,
          binding,
        )
      ).status,
    ).toBe(401);
    const auth = await call("request");
    expect(auth.status).toBe(200);
    const authBody = (await auth.json()) as { challenge: string };
    expect(
      (
        await call(
          "verify",
          { challenge: authBody.challenge, credential: {} },
          "",
          auth.headers.get("Set-Cookie")?.split(";")[0],
        )
      ).status,
    ).toBe(401);
    expect((await call("verify", {})).status).toBe(401);
  }, 30000);
  it("enrollment returns a local QR matrix only after verified password and rejects an invalid authenticator response", async () => {
    const call = (action: "csrf" | "start" | "confirm", body: unknown = {}, proof = "") =>
      handleAuthenticatorEnrollment(action, req(credential.token, body, proof), env, "test");
    const { csrfToken } = (await (await call("csrf")).json()) as { csrfToken: string };
    expect((await call("start", { password })).status).toBe(403);
    expect((await call("start", {}, csrfToken)).status).toBe(400);
    const start = await call("start", { password }, csrfToken);
    expect(start.status).toBe(201);
    const setup = (await start.json()) as { manualKey: string; matrix: string[]; factorId: string };
    expect(setup.manualKey).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.matrix.length).toBeGreaterThan(20);
    expect(
      (await call("confirm", { factorId: setup.factorId, code: "bad" }, csrfToken)).status,
    ).toBe(400);
    expect(
      (await call("confirm", { factorId: crypto.randomUUID(), code: "000000" }, csrfToken)).status,
    ).toBe(401);
  }, 30000);
  it("executes campaign persistence through real HTTP procedures with ownership, feature and revision checks", async () => {
    const app = createApp();
    const proof = await browserSessionCsrf(owner.token, "product-authorization");
    const visitorProof = await browserSessionCsrf(visitor.token, "product-authorization");
    async function rpc(
      name: string,
      input: unknown,
      method: "GET" | "POST" = "GET",
      token = owner.token,
      expected = 200,
      override?: Env,
    ) {
      const query =
        method === "GET" && input !== undefined
          ? "?input=" + encodeURIComponent(JSON.stringify(input))
          : "";
      const r = await app.request(
        origin + "/api/v1/trpc/" + name + query,
        {
          method,
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            Cookie: cookie(token),
            "X-CSRF-Token": (token === owner.token ? proof : visitorProof) ?? "",
            "CF-Connecting-IP": "192.0.2.9",
          },
          ...(method === "POST" ? { body: JSON.stringify(input) } : {}),
        },
        override ?? env,
      );
      expect(r.status, name + " status").toBe(expected);
      const body = (await r.json()) as { result?: { data: unknown }; error?: { data: unknown } };
      return body.result?.data;
    }
    expect(await rpc("campaigns.persistencePreview", undefined)).toBe(true);
    const c = (await rpc(
      "campaigns.create",
      { name: "Coverage campaign", system: CampaignSystem.Dnd35 },
      "POST",
    )) as { id: string };
    const scope = { campaignId: c.id };
    const memory = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      key: "story-opening",
      kind: "story-event",
      audience: "party",
      title: "Test opening",
      summary: "A fictional opening scene",
    };
    expect(await rpc("campaigns.memories", scope)).toEqual({ branch: 0, memories: [] });
    expect(await rpc("campaigns.remember", { ...scope, ...memory }, "POST")).toMatchObject({
      sequence: 1,
      branch: 0,
    });
    expect(await rpc("campaigns.remember", { ...scope, ...memory }, "POST")).toMatchObject({
      sequence: 1,
    });
    expect(await rpc("campaigns.memories", scope)).toMatchObject({
      branch: 0,
      memories: [{ ...memory, sequence: 1 }],
    });
    await rpc(
      "campaigns.remember",
      { ...scope, ...memory, summary: "Conflicting retry" },
      "POST",
      owner.token,
      404,
    );
    await rpc("campaigns.remember", { ...scope, ...memory }, "POST", visitor.token, 404);
    await rpc("campaigns.memories", scope, "GET", visitor.token, 404);
    const aiInput = {
      ...scope,
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      action: "Describe the fictional crossroads",
    };
    const model = vi.fn(async (name: string) =>
      name.includes("bge")
        ? { data: [Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0))] }
        : {
            choices: [
              {
                message: {
                  content:
                    "Snow falls over the ancient crossroads. A lantern flickers beside the eastern road.",
                },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 90, completion_tokens: 20 },
          },
    );
    const aiEnv = {
      ...env,
      AUTH_AI_NARRATOR_DEV_ENABLED: "true",
      RULESET_EMBEDDINGS: { run: model },
      RULESET_PLUGIN_INDEX: { query: vi.fn(async () => ({ matches: [], count: 0 })) },
    } as unknown as Env;
    await rpc("ai.narrate", aiInput, "POST", owner.token, 404);
    await rpc("ai.narrate", aiInput, "POST", visitor.token, 404, aiEnv);
    await rpc("ai.narrate", { ...aiInput, expectedBranch: 1 }, "POST", owner.token, 409, aiEnv);
    await rpc("ai.narrate", aiInput, "POST", owner.token, 503, {
      ...aiEnv,
      RULESET_EMBEDDINGS: undefined,
    });
    expect(model).not.toHaveBeenCalled();
    expect(await rpc("ai.narrate", aiInput, "POST", owner.token, 200, aiEnv)).toMatchObject({
      state: "proposed",
      branch: 0,
      model: "@cf/openai/gpt-oss-120b",
      usage: { inputTokens: 90, outputTokens: 20 },
    });
    const count = model.mock.calls.length;
    await rpc("ai.narrate", aiInput, "POST", owner.token, 429, aiEnv);
    expect(model.mock.calls.length).toBe(count);
    await rpc(
      "ai.narrate",
      { ...aiInput, operationId: crypto.randomUUID() },
      "POST",
      owner.token,
      502,
      {
        ...aiEnv,
        RULESET_EMBEDDINGS: {
          run: vi.fn().mockRejectedValue(new Error("fixture outage")),
        } as unknown as Ai,
      },
    );
    expect(
      await db
        .prepare(
          "SELECT state,input_tokens,output_tokens FROM ai_development_runs WHERE campaign_id=? AND operation_id=?",
        )
        .bind(c.id, aiInput.operationId)
        .first(),
    ).toEqual({ state: "completed", input_tokens: 90, output_tokens: 20 });

    expect(await rpc("campaigns.ruleset", scope)).toMatchObject({ system: CampaignSystem.Dnd35 });
    await rpc("campaigns.ruleset", scope, "GET", visitor.token, 404);
    await rpc("campaigns.world", scope, "GET", owner.token, 404, {
      ...env,
      AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "false",
    } as Env);
    expect(await rpc("campaigns.world", scope)).toMatchObject({ canEdit: true });
    const draft = { name: "Coverage world", premise: "A synthetic quest", startingLocation: "Inn" };
    await rpc("campaigns.saveWorld", { ...scope, revision: 0, world: draft }, "POST");
    await rpc(
      "campaigns.saveWorld",
      { ...scope, revision: 0, world: draft },
      "POST",
      owner.token,
      409,
    );
    await rpc(
      "campaigns.saveWorld",
      { ...scope, revision: 0, world: draft },
      "POST",
      visitor.token,
      404,
    );
    expect(await rpc("campaigns.syncState", { ...scope, kind: "campaign" })).toMatchObject({
      version: 1,
    });
    await rpc("campaigns.equipmentCatalog", { ...scope, query: "rope" });
    const hero = (await rpc("characters.create", { ...scope, name: "Coverage hero" }, "POST")) as {
      id: string;
    };
    const h = { ...scope, characterId: hero.id };
    const action = {
      ...h,
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedRevision: 1,
      statistic: "ability.str.modifier",
      action: "Lift the fictional stone",
    };
    const approval = { ...scope, operationId: action.operationId, difficulty: 10 };
    const resolution = { ...scope, operationId: action.operationId };
    const malformedAttack = {
      ...scope,
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: hero.id,
      targetId: hero.id,
      attackerRevision: 1,
      targetRevision: 1,
      attackId: "unknown",
    };
    await rpc("campaigns.resolveAttack", malformedAttack, "POST", owner.token, 404);
    await rpc("campaigns.resolveAttack", malformedAttack, "POST", visitor.token, 404);
    await rpc(
      "campaigns.castAreaSpell",
      {
        ...scope,
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        casterId: hero.id,
        casterRevision: 1,
        sourceId: "wizard",
        spellId: "unknown",
        spellRevision: 1,
        level: 1,
        targets: [{ targetId: hero.id, targetRevision: 1 }],
      },
      "POST",
      owner.token,
      404,
    );
    await rpc(
      "campaigns.concentration",
      {
        ...scope,
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        characterId: hero.id,
        expectedRevision: 1,
        encounterId: crypto.randomUUID(),
        encounterVersion: 1,
        action: "maintain",
      },
      "POST",
      owner.token,
      404,
    );

    await rpc(
      "campaigns.castSpell",
      {
        ...scope,
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        casterId: hero.id,
        targetId: hero.id,
        casterRevision: 1,
        targetRevision: 1,
        sourceId: "cleric",
        spellId: "unknown",
        spellRevision: 1,
        level: 1,
      },
      "POST",
      owner.token,
      404,
    );

    expect(await rpc("campaigns.encounter", scope)).toMatchObject({ version: 0, encounter: null });
    await rpc("campaigns.encounter", scope, "GET", visitor.token, 404);
    const encounterStart = {
      ...scope,
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedVersion: 0,
      participants: [
        { characterId: hero.id, sheetRevision: 1 },
        { characterId: hero.id, sheetRevision: 1 },
      ],
    };
    await rpc("campaigns.startEncounter", encounterStart, "POST", owner.token, 404);
    await rpc("campaigns.startEncounter", encounterStart, "POST", visitor.token, 404);
    await rpc(
      "campaigns.advanceEncounter",
      {
        ...scope,
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: 0,
        action: "advance",
      },
      "POST",
      owner.token,
      404,
    );

    expect(await rpc("campaigns.pendingActions", scope)).toEqual([]);
    expect(await rpc("campaigns.submitAction", action, "POST")).toMatchObject({
      operationId: action.operationId,
      difficulty: null,
    });
    expect(await rpc("campaigns.pendingActions", scope)).toHaveLength(1);
    await rpc("campaigns.resolveAction", resolution, "POST", owner.token, 404);
    await rpc("campaigns.approveAction", approval, "POST", visitor.token, 404);
    expect(await rpc("campaigns.approveAction", approval, "POST")).toMatchObject({
      difficulty: 10,
    });
    await rpc("campaigns.approveAction", { ...approval, difficulty: 11 }, "POST", owner.token, 404);
    const outcome = await rpc("campaigns.resolveAction", resolution, "POST");
    expect(outcome).toMatchObject({ operationId: action.operationId, modifier: 0, difficulty: 10 });
    expect(await rpc("campaigns.resolveAction", resolution, "POST")).toEqual(outcome);
    expect(await rpc("campaigns.pendingActions", scope)).toEqual([]);
    expect(await rpc("campaigns.memories", scope)).toMatchObject({
      memories: expect.arrayContaining([
        expect.objectContaining({
          operationId: action.operationId,
          title: "Confirmed gameplay check",
        }),
      ]),
    });
    await rpc("campaigns.resolveAction", resolution, "POST", visitor.token, 404);
    await rpc(
      "campaigns.submitAction",
      { ...action, operationId: crypto.randomUUID(), expectedRevision: 2 },
      "POST",
      owner.token,
      404,
    );

    // Exercise authorization at the room boundary. The namespace stub records
    // forwarding only; actual WebSocket/DO execution has a separate Worker gate.
    const internal = vi.fn(async () => new Response(null, { status: 204 }));
    const idFromName = vi.fn((name: string) => name);
    const room = { idFromName, get: vi.fn(() => ({ fetch: internal })) };
    const liveEnv = {
      ...env,
      AUTH_CAMPAIGN_LIVE_LOCAL_ENABLED: "true",
      CAMPAIGN_LIVE: room,
    } as unknown as Parameters<typeof acceptCampaignLive>[1];
    const liveQuery = new URLSearchParams({ kind: "campaign", campaignId: c.id }).toString();
    const socket = (
      options: {
        method?: string;
        upgrade?: string;
        from?: string;
        token?: string;
        query?: string;
        path?: string;
        authorization?: boolean;
      } = {},
    ) =>
      new Request(
        origin + (options.path ?? campaignSocketPath) + "?" + (options.query ?? liveQuery),
        {
          method: options.method ?? "GET",
          headers: {
            Origin: options.from ?? origin,
            Upgrade: options.upgrade ?? "websocket",
            Cookie: cookie(options.token ?? owner.token),
            ...(options.authorization ? { Authorization: "Bearer fixture" } : {}),
          },
        },
      );
    expect(await acceptCampaignLive(socket({ path: "/other" }), liveEnv)).toBeUndefined();
    for (const patch of [
      { APP_ENV: "production" },
      { AUTH_CAMPAIGN_LIVE_LOCAL_ENABLED: "false" },
      { AUTH_PRODUCT_ROUTES_ENABLED: "false" },
      { AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "false" },
      { CAMPAIGN_LIVE: undefined },
      { DB: undefined },
      { AUTH_OAUTH_PREVIEW_ORIGIN: "https://other.test" },
    ]) {
      expect((await acceptCampaignLive(socket(), { ...liveEnv, ...patch }))?.status).toBe(404);
    }
    expect((await acceptCampaignLive(socket({ method: "POST" }), liveEnv))?.status).toBe(426);
    expect((await acceptCampaignLive(socket({ upgrade: "h2" }), liveEnv))?.status).toBe(426);
    expect(
      (await acceptCampaignLive(socket({ from: "https://other.test" }), liveEnv))?.status,
    ).toBe(403);
    expect((await acceptCampaignLive(socket({ authorization: true }), liveEnv))?.status).toBe(403);
    expect((await acceptCampaignLive(socket({ token: "" }), liveEnv))?.status).toBe(401);
    expect(
      (await acceptCampaignLive(socket({ query: liveQuery + "&kind=campaign" }), liveEnv))?.status,
    ).toBe(400);
    expect((await acceptCampaignLive(socket({ query: "kind=invalid" }), liveEnv))?.status).toBe(
      400,
    );
    expect((await acceptCampaignLive(socket({ token: visitor.token }), liveEnv))?.status).toBe(404);
    expect(internal).not.toHaveBeenCalled();
    expect((await acceptCampaignLive(socket(), liveEnv))?.status).toBe(204);
    expect(idFromName).toHaveBeenCalledWith(c.id);
    expect(internal).toHaveBeenCalledWith("https://campaign-live.internal/connect", {
      headers: expect.objectContaining({
        "X-Sync-Session": expect.stringMatching(/^[0-9a-f]{64}$/),
        "X-Sync-Scope": JSON.stringify({ kind: "campaign", campaignId: c.id }),
        "X-Sync-Marker": expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    });
    const tasks: Promise<unknown>[] = [];
    const context = {
      env: liveEnv,
      executionCtx: { waitUntil: (task: Promise<unknown>) => tasks.push(task) },
    } as unknown as RequestContext;
    publishCampaignLive({ ...context, env: { ...env } } as RequestContext, c.id);
    publishCampaignLive({ ...context, executionCtx: undefined }, c.id);
    expect(tasks).toHaveLength(0);
    publishCampaignLive(context, c.id);
    publishCampaignLive(context, c.id, "campaign");
    publishCampaignLive(context, c.id, { characterId: hero.id });
    await Promise.all(tasks);
    for (const target of [null, "campaign", { characterId: hero.id }])
      expect(internal).toHaveBeenCalledWith("https://campaign-live.internal/publish", {
        method: "POST",
        body: JSON.stringify({ campaignId: c.id, target }),
      });
    internal.mockRejectedValueOnce(new Error("synthetic unavailable"));
    publishCampaignLive(context, c.id);
    await expect(tasks.at(-1)).resolves.toBeUndefined();
    const sheet = newBuiltInSheet(CampaignSystem.Dnd35);
    expect(await rpc("characters.sheet", h)).toMatchObject({ sheet, revision: 1 });
    expect(await rpc("characters.evaluateSheet", h)).toMatchObject({
      revision: 1,
      ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
      statistics: expect.arrayContaining([
        expect.objectContaining({ key: "ability.str.modifier", value: 0 }),
      ]),
    });
    await rpc("characters.evaluateSheet", h, "GET", visitor.token, 404);
    expect(await rpc("characters.entity", h)).toMatchObject({
      kind: "character-sheet",
      id: hero.id,
      revision: 1,
      ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
      data: { experience: 0, abilities: { str: { score: 10 } }, recordedSheet: sheet },
    });
    await rpc("characters.entity", h, "GET", visitor.token, 404);
    await rpc("characters.entity", h, "GET", owner.token, 404, {
      ...env,
      AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "false",
    } as Env);

    await rpc("characters.evaluateSheet", h, "GET", owner.token, 404, {
      ...env,
      AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "false",
    } as Env);

    await rpc("characters.saveSheet", { ...h, revision: 1, sheet }, "POST");
    await rpc("characters.saveSheet", { ...h, revision: 1, sheet }, "POST", owner.token, 409);
    await rpc(
      "characters.saveSheet",
      { ...h, revision: 2, sheet: newBuiltInSheet(CampaignSystem.Pathfinder2eRemaster) },
      "POST",
      owner.token,
      400,
    );
    await rpc("characters.saveSheet", { ...h, revision: 2, sheet }, "POST", visitor.token, 404);
    await rpc("campaigns.rewardTargets", scope);
    const reward = { ...h, operationId: crypto.randomUUID(), amount: 10 };
    expect(await rpc("campaigns.grantExperience", reward, "POST")).toMatchObject({
      state: "granted",
    });
    expect(await rpc("campaigns.grantExperience", reward, "POST")).toMatchObject({
      state: "already-granted",
    });
    await rpc("campaigns.grantExperience", { ...reward, amount: 11 }, "POST", owner.token, 409);
    await rpc("campaigns.grantExperience", reward, "POST", visitor.token, 404);
    const coins = { ...h, operationId: crypto.randomUUID(), amount: 2, denomination: "gp" };
    await rpc("campaigns.grantCurrency", coins, "POST");
    await rpc("campaigns.grantCurrency", { ...coins, amount: 3 }, "POST", owner.token, 409);
    await rpc("campaigns.grantCurrency", coins, "POST", visitor.token, 404);
    const item = {
      ...h,
      operationId: crypto.randomUUID(),
      amount: 1,
      itemId: "dnd35-starter-rope",
    };
    await rpc("campaigns.grantItem", item, "POST");
    await rpc("campaigns.grantItem", { ...item, amount: 2 }, "POST", owner.token, 409);
    await rpc("campaigns.grantItem", item, "POST", visitor.token, 404);
    await rpc("inventory.coins", h);
    await rpc("campaigns.gameplayJournal", scope);
    await rpc("campaigns.recentGameplayJournal", scope);
    await rpc("campaigns.progress", scope);
    const progress = { ...scope, revision: 0, document: { quests: [], encounters: [] } };
    await rpc("campaigns.saveProgress", progress, "POST");
    await rpc("campaigns.saveProgress", progress, "POST", owner.token, 409);
    await rpc("campaigns.saveProgress", progress, "POST", visitor.token, 404);
    await rpc("campaigns.playSession", scope);
    const sessionId = crypto.randomUUID();
    await rpc("campaigns.startPlaySession", { ...scope, sessionId }, "POST");
    await rpc(
      "campaigns.startPlaySession",
      { ...scope, sessionId: crypto.randomUUID() },
      "POST",
      owner.token,
      409,
    );
    const checkpointId = crypto.randomUUID();
    await rpc(
      "campaigns.createCheckpoint",
      { ...scope, checkpointId, name: "Before coverage restore" },
      "POST",
    );
    await rpc("campaigns.checkpoints", scope);
    await rpc("campaigns.previewCheckpoint", { ...scope, checkpointId });
    await rpc("campaigns.pinCheckpoint", { ...scope, checkpointId, pinned: true }, "POST");
    await rpc("campaigns.endPlaySession", { ...scope, sessionId }, "POST");
    await rpc("campaigns.restoreQueue", scope);
    await rpc("campaigns.recoveryBin", {});
    await rpc("campaigns.characterRecoveryBin", scope);
    await rpc(
      "campaigns.changeCharacterLifecycle",
      { ...h, action: "delete", confirm: true },
      "POST",
    );
    await rpc(
      "campaigns.changeCharacterLifecycle",
      { ...h, action: "recover", confirm: true },
      "POST",
    );
    await rpc("campaigns.changeLifecycle", { ...scope, action: "delete", confirm: true }, "POST");
    await rpc("campaigns.changeLifecycle", { ...scope, action: "recover", confirm: true }, "POST");
    await rpc("campaigns.access", scope);
    await rpc("campaigns.offer", scope, "GET", owner.token, 404);
    await rpc("campaigns.disputes", scope);
    await rpc("campaigns.inbox", undefined);
    expect(await rpc("authorization.canManageStaff", undefined)).toBe(false);
  }, 60000);
  it("email-code preview never issues a session on malformed or unbound requests", async () => {
    const call = (
      action: "request" | "verify",
      r: Request,
      e = env,
      mode: "production" | "test" = "test",
    ) => handleEmailCodePreview(action, r, e, mode, undefined);
    expect((await call("request", req(), env, "production")).status).toBe(404);
    expect(
      (await call("request", req(), { ...env, AUTH_EMAIL_CODE_PREVIEW_ENABLED: "false" } as Env))
        .status,
    ).toBe(404);
    expect((await call("request", req(owner.token, {}, "", { method: "GET" }))).status).toBe(405);
    expect(
      (await call("request", req(owner.token, {}, "", { from: "https://other.example" }))).status,
    ).toBe(403);
    expect((await call("request", req(owner.token, {}, "", { mime: "text/plain" }))).status).toBe(
      400,
    );
    expect((await call("request", req())).status).toBe(503);
    expect((await call("verify", req(owner.token, { code: "123456" }))).status).toBe(400);
  });
  it("keeps every declared Drizzle table and column backed by migrated SQLite schema", async () => {
    for (const table of Object.values(schema).filter(
      (v): v is SQLiteTable => v instanceof SQLiteTable,
    )) {
      const config = getTableConfig(table);
      const columns = await db
        .prepare("SELECT name FROM pragma_table_info(?)")
        .bind(config.name)
        .all<{ name: string }>();
      expect(
        columns.results.map((c) => c.name),
        config.name,
      ).toEqual(expect.arrayContaining(config.columns.map((c) => c.name)));
      const foreignKeys = await db
        .prepare(
          "SELECT [table] AS target, [from] AS source, [to] AS destination, on_delete AS onDelete FROM pragma_foreign_key_list(?)",
        )
        .bind(config.name)
        .all<{ target: string; source: string; destination: string; onDelete: string }>();
      for (const key of config.foreignKeys) {
        const reference = key.reference();
        const target = getTableConfig(reference.foreignTable).name;
        for (const [i, column] of reference.columns.entries()) {
          expect(foreignKeys.results, config.name).toContainEqual({
            target,
            source: column.name,
            destination: reference.foreignColumns[i].name,
            onDelete: (key.onDelete ?? "no action").toUpperCase(),
          });
        }
      }
      const indexes = await db
        .prepare("SELECT name, [unique] AS isUnique, origin FROM pragma_index_list(?)")
        .bind(config.name)
        .all<{ name: string; isUnique: number; origin: string }>();
      for (const index of config.indexes) {
        if (indexes.results.some((i) => i.name === index.config.name)) continue;
        // Historical SQL 0051 represents this unique index as an inline UNIQUE
        // constraint. SQLite chooses its name; assert equivalent uniqueness.
        expect(index.config.unique, config.name).toBe(true);
        const expected = index.config.columns.map((column) =>
          "name" in column ? column.name : null,
        );
        const inline = [];
        for (const i of indexes.results.filter((i) => i.origin === "u" && i.isUnique === 1)) {
          const fields = await db
            .prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno")
            .bind(i.name)
            .all<{ name: string }>();
          inline.push(fields.results.map((field) => field.name));
        }
        expect(inline, config.name).toContainEqual(expected);
      }
    }
  });
  it("persists account profile field patches and denies invalid, duplicate or revoked writes", async () => {
    const e = { ...env, AUTH_ACCOUNT_PROFILE_PREVIEW_ENABLED: "true" } as Env;
    const call = (
      action: "read" | "update" | "preferences",
      body: unknown = {},
      proof = "",
      token = owner.token,
      opts: Parameters<typeof req>[3] = {},
      binding = e,
      mode: "test" | "production" = "test",
    ) => handleAccountProfilePreview(action, req(token, body, proof, opts), binding, mode);
    expect((await call("read", {}, "", owner.token, {}, e, "production")).status).toBe(404);
    for (const patch of [
      { AUTH_ACCOUNT_PROFILE_PREVIEW_ENABLED: "false" },
      { AUTH_OAUTH_PREVIEW_ORIGIN: "https://example.test" },
      { DB: undefined },
    ])
      expect((await call("read", {}, "", owner.token, {}, { ...e, ...patch } as Env)).status).toBe(
        404,
      );
    expect((await call("read", {}, "", owner.token, { method: "GET" })).status).toBe(405);
    expect((await call("read", {}, "", owner.token, { from: "https://else.test" })).status).toBe(
      403,
    );
    expect((await call("read", {}, "", owner.token, { url: origin + "/profile?x=1" })).status).toBe(
      400,
    );
    expect((await call("read", {}, "", owner.token, { mime: "text/plain" })).status).toBe(400);
    expect((await call("read", {}, "", "")).status).toBe(401);
    expect((await call("read", {}, "", "f".repeat(64))).status).toBe(401);
    const first = (await (await call("read")).json()) as { csrfToken: string };
    expect(first).toMatchObject({ username: null, publicProfile: false, profile: {} });
    expect((await call("update", { username: "newname" })).status).toBe(403);
    for (const patch of [
      {},
      { profile: {} },
      { preferences: {} },
      { username: "admin" },
      { unknown: true },
    ])
      expect((await call("update", patch, first.csrfToken)).status).toBe(400);
    const updated = await call(
      "update",
      {
        username: "CoverageOwner",
        publicProfile: true,
        profile: { displayName: "Owner", pronouns: "they" },
        visibility: { displayName: "public" },
        preferences: { highContrast: true },
      },
      first.csrfToken,
    );
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({
      username: "coverageowner",
      publicProfile: true,
      profile: { displayName: "Owner", pronouns: "they" },
      visibility: { displayName: "public", pronouns: "private" },
      preferences: { highContrast: true },
    });
    expect(
      await (
        await call(
          "update",
          { publicProfile: false, preferences: { preferCaptions: false } },
          first.csrfToken,
        )
      ).json(),
    ).toMatchObject({
      username: "coverageowner",
      publicProfile: false,
      profile: { displayName: "Owner" },
      preferences: { highContrast: true, preferCaptions: false },
    });
    expect(await (await call("preferences")).json()).toMatchObject({
      highContrast: true,
      preferCaptions: false,
    });
    expect((await call("update", { username: "coveragevisitor" }, first.csrfToken)).status).toBe(
      409,
    );
    await flag("authEmailPassword", 0);
    expect((await call("read")).status).toBe(401);
    await flag("authEmailPassword", 1);
    expect(
      (
        await call("read", {}, "", owner.token, {}, {
          ...e,
          DB: {
            withSession() {
              throw new Error("fixture failure");
            },
          },
        } as unknown as Env)
      ).status,
    ).toBe(503);
  });
  it("exchanges a browser-confirmed native PKCE grant once and restricts sync to the bound client", async () => {
    const e = {
      ...env,
      AUTH_NATIVE_SIGN_IN_PREVIEW_ENABLED: "true",
      AUTH_NATIVE_CAMPAIGN_SYNC_LOCAL_ENABLED: "true",
    } as Env;
    const clientId = "endless-codex-desktop";
    const redirectUri = "http://127.0.0.1:44555/auth/native/desktop/callback";
    const { verifier, challenge } = await createPkcePair();
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      state: "a".repeat(64),
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    const url = origin + "/api/v1/auth/native/authorize?" + query;
    const auth = (method: string, token = owner.token, form = "", binding = e) =>
      handleNativeAuthPreview(
        "authorize",
        new Request(url, {
          method,
          headers: {
            Origin: origin,
            Cookie: cookie(token),
            "Content-Type": "application/x-www-form-urlencoded",
          },
          ...(method === "POST" ? { body: form } : {}),
        }),
        binding,
        "test",
      );
    expect((await auth("GET", "")).status).toBe(401);
    const page = await auth("GET");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Connect the Endless Codex desktop app");
    expect((await auth("POST", owner.token, "csrf=bad")).status).toBe(403);
    const proof = await browserSessionCsrf(owner.token, "native-sign-in");
    const confirmation = await auth("POST", owner.token, "csrf=" + proof);
    expect(confirmation.status).toBe(303);
    const callback = new URL(confirmation.headers.get("Location")!);
    expect(callback.origin).toBe("http://127.0.0.1:44555");
    expect(callback.searchParams.get("state")).toBe("a".repeat(64));
    const grant = { clientId, redirectUri, code: callback.searchParams.get("code"), verifier };
    const exchange = (input: unknown, opts: Parameters<typeof req>[3] = {}) =>
      handleNativeAuthPreview("exchange", req("", input, "", opts), e, "test");
    expect((await exchange(grant, { method: "GET" })).status).toBe(405);
    expect((await exchange(grant, { from: "https://other.test" })).status).toBe(403);
    expect((await exchange(grant, { mime: "text/plain" })).status).toBe(400);
    expect((await exchange({ ...grant, clientId: "endless-codex-android" })).status).toBe(400);
    expect((await exchange({ ...grant, verifier: "z".repeat(43) })).status).toBe(401);
    const tokens = await exchange(grant);
    expect(tokens.status).toBe(200);
    const { accessToken } = (await tokens.json()) as { accessToken: string };
    expect((await exchange(grant)).status).toBe(401);
    const native = (
      action: "preferences" | "campaign-sync",
      body: unknown,
      opts: { auth?: string; cookie?: string; type?: string; query?: string; binding?: Env } = {},
    ) =>
      handleNativeAuthPreview(
        action,
        new Request(origin + "/native" + (opts.query ?? ""), {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": opts.type ?? "application/json",
            ...(opts.auth === undefined
              ? { Authorization: "Bearer " + accessToken }
              : opts.auth
                ? { Authorization: opts.auth }
                : {}),
            ...(opts.cookie ? { Cookie: opts.cookie } : {}),
          },
          body: JSON.stringify(body),
        }),
        opts.binding ?? e,
        "test",
      );
    expect((await native("preferences", { clientId }, { auth: "" })).status).toBe(401);
    expect((await native("preferences", { clientId }, { type: "text/plain" })).status).toBe(400);
    expect((await native("preferences", { clientId }, { query: "?x=1" })).status).toBe(400);
    expect((await native("preferences", { clientId, patch: {} })).status).toBe(400);
    expect((await native("preferences", { clientId: "endless-codex-android" })).status).toBe(404);
    expect(
      await (await native("preferences", { clientId, patch: { reducedMotion: true } })).json(),
    ).toMatchObject({ reducedMotion: true });
    expect(await (await native("preferences", { clientId })).json()).toMatchObject({
      reducedMotion: true,
    });
    const list = { clientId, request: { kind: "list-campaigns" } };
    expect(
      (
        await native("campaign-sync", list, {
          binding: { ...e, AUTH_NATIVE_CAMPAIGN_SYNC_LOCAL_ENABLED: "false" } as Env,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await native("campaign-sync", list, {
          binding: { ...e, AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "false" } as Env,
        })
      ).status,
    ).toBe(404);
    expect((await native("campaign-sync", list, { auth: "" })).status).toBe(401);
    expect((await native("campaign-sync", list, { cookie: cookie(owner.token) })).status).toBe(401);
    expect((await native("campaign-sync", list, { query: "?x=1" })).status).toBe(400);
    expect((await native("campaign-sync", { clientId, request: { kind: "invalid" } })).status).toBe(
      400,
    );
    expect(
      (await native("campaign-sync", { ...list, clientId: "endless-codex-android" })).status,
    ).toBe(404);
    expect(await (await native("campaign-sync", list)).json()).toMatchObject({
      items: expect.any(Array),
      hasMore: false,
    });
    expect(
      (
        await native("campaign-sync", {
          clientId,
          request: { kind: "campaign", campaignId: "nonexistent" },
        })
      ).status,
    ).toBe(404);
    const emulator = {
      ...e,
      AUTH_OAUTH_PREVIEW_ORIGIN: "http://localhost:4173",
      AUTH_ANDROID_EMULATOR_PREVIEW_ENABLED: "true",
    } as Env;
    expect(
      (
        await handleNativeAuthPreview(
          "capabilities",
          new Request("http://localhost:4173/native"),
          emulator,
          "test",
        )
      ).status,
    ).toBe(200);
    expect(
      (await handleNativeAuthPreview("capabilities", new Request(origin + "/native"), e, "test"))
        .status,
    ).toBe(404);
    expect(
      (await handleNativeAuthPreview("authorize", new Request(origin + "/native?bad=1"), e, "test"))
        .status,
    ).toBe(400);
    expect(
      (await handleNativeAuthPreview("authorize", new Request(url), e, "production")).status,
    ).toBe(404);
  }, 30000);
  it("enforces hosted development identity, signed Access assertion, PKCE and synthetic-only preferences", async () => {
    const host = nativeDevAndroidIssuer;
    const e = {
      ...env,
      APP_ENV: "development",
      AUTH_ANDROID_HOSTED_DEV_ENABLED: "true",
      AUTH_NATIVE_HOSTED_SYNC_ENABLED: "true",
      AUTH_NATIVE_HOSTED_CAMPAIGN_SYNC_ENABLED: "true",
    } as Env;
    const clientId = "endless-codex-android";
    const pair = await createPkcePair();
    const q = new URLSearchParams({
      client_id: clientId,
      redirect_uri: nativeDevAndroidReceiver,
      response_type: "code",
      state: "c".repeat(64),
      code_challenge: pair.challenge,
      code_challenge_method: "S256",
    });
    const url = host + "/native?" + q;
    const keys = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
    const encode = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
    const stamp = Math.floor(Date.now() / 1000);
    const claims = {
      iss: "https://sinless-industries.cloudflareaccess.com",
      aud: ["cec8fa166596dad25bbca90abaf317024ec5eeb29ee90563d7d99e88abf0def4"],
      sub: "coverage-synthetic-access",
      type: "app",
      email: "fixture@example.test",
      exp: stamp + 600,
      iat: stamp,
    };
    async function jwt(patch: Record<string, unknown> = {}) {
      const content =
        encode({ alg: "RS256", kid: "fixture" }) + "." + encode({ ...claims, ...patch });
      return (
        content +
        "." +
        Buffer.from(
          await crypto.subtle.sign(
            "RSASSA-PKCS1-v1_5",
            keys.privateKey,
            new TextEncoder().encode(content),
          ),
        ).toString("base64url")
      );
    }
    const token = await jwt();
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === claims.iss + "/cdn-cgi/access/certs"
        ? Promise.resolve(
            Response.json({ keys: [{ ...jwk, kid: "fixture", alg: "RS256", use: "sig" }] }),
          )
        : original(input, init),
    );
    try {
      const make = (
        url: string,
        method = "GET",
        body?: string,
        assertion = token,
        from = host,
        mime = "application/json",
      ) =>
        new Request(url, {
          method,
          headers: { Origin: from, "Content-Type": mime, "Cf-Access-Jwt-Assertion": assertion },
          ...(body === undefined ? {} : { body }),
        });
      const auth = (r: Request, binding = e, mode: "development" | "test" = "development") =>
        handleHostedDevAndroid("authorize", r, binding, mode);
      const authEnv = {
        ...e,
        AUTH_OAUTH_PREVIEW_ORIGIN: host,
        AUTH_HOSTED_DEV_PREVIEW_ENABLED: "true",
        AUTH_PRODUCT_ROUTES_ENABLED: "true",
        AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "false",
      } as Env;
      const authApp = createApp();
      const rpc = (
        procedure: string,
        assertion: string | null,
        session: string | null,
        binding = authEnv,
        from = host,
      ) =>
        authApp.request(
          host +
            "/api/v1/trpc/" +
            procedure +
            (procedure === "campaigns.list" ? "?input=%7B%7D" : ""),
          {
            headers: {
              Origin: from,
              "CF-Connecting-IP": "192.0.2.98",
              ...(assertion ? { "Cf-Access-Jwt-Assertion": assertion } : {}),
              ...(session ? { Cookie: "__Secure-" + cookie(session) } : {}),
            },
          },
          binding,
        );
      const player = await user("hosted-role-player");
      const profileEnv = {
        ...authEnv,
        AUTH_ACCOUNT_PROFILE_PREVIEW_ENABLED: "true",
        AUTH_PUBLIC_PROFILE_PREVIEW_ENABLED: "true",
        AUTH_PROFILE_COSMETIC_PREVIEW_ENABLED: "true",
        AUTH_PROFILE_COSMETIC_TEST_PURCHASES_ENABLED: "true",
      } as Env;
      const viewer = await user("hosted-profile-viewer");
      const profileReq = (
        path: string,
        who: string | null,
        assertion: string | null,
        body: unknown = {},
        csrf = "",
        method = "POST",
      ) =>
        new Request(host + path, {
          method,
          headers: {
            Origin: host,
            "Content-Type": "application/json",
            ...(who ? { Cookie: "__Secure-" + cookie(who) } : {}),
            ...(assertion ? { "Cf-Access-Jwt-Assertion": assertion } : {}),
            ...(csrf ? { "X-CSRF-Token": csrf } : {}),
          },
          ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
        });
      const edit = (
        action: "read" | "update" | "preferences",
        who: string | null,
        assertion: string | null,
        body: unknown = {},
        csrf = "",
      ) =>
        handleAccountProfilePreview(
          action,
          profileReq("/profile", who, assertion, body, csrf),
          profileEnv,
          "development",
        );
      expect((await edit("read", player.token, null)).status).toBe(404);
      expect((await edit("read", null, token)).status).toBe(401);
      const exportEnv = { ...profileEnv, AUTH_ACCOUNT_EXPORT_PREVIEW_ENABLED: "true" } as Env;
      const exportCall = (
        action: "csrf" | "status" | "request" | "download",
        who: string | null,
        assertion: string | null,
        csrf = "",
        binding = exportEnv,
        mode: "development" | "production" = "development",
      ) =>
        handleAccountExportPreview(
          action,
          profileReq("/api/v1/account/data-export/" + action, who, assertion, {}, csrf),
          binding,
          mode,
        );
      expect((await exportCall("csrf", player.token, null)).status).toBe(404);
      expect((await exportCall("csrf", player.token, "bad")).status).toBe(404);
      expect((await exportCall("csrf", null, token)).status).toBe(401);
      expect(
        (
          await exportCall("csrf", player.token, token, "", {
            ...exportEnv,
            AUTH_ACCOUNT_EXPORT_PREVIEW_ENABLED: "false",
          } as Env)
        ).status,
      ).toBe(404);
      expect(
        (await exportCall("csrf", player.token, token, "", exportEnv, "production")).status,
      ).toBe(404);
      const exportProof = (await (await exportCall("csrf", player.token, token)).json()) as {
        csrfToken: string;
      };
      expect(exportProof.csrfToken).toMatch(/^[0-9a-f]{64}$/);
      expect((await exportCall("status", viewer.token, token, exportProof.csrfToken)).status).toBe(
        403,
      );
      expect((await exportCall("status", player.token, token, exportProof.csrfToken)).status).toBe(
        200,
      );
      const own = await edit("read", player.token, token);
      expect(own.status).toBe(200);
      const profile = (await own.json()) as { csrfToken: string; publicProfile: boolean };
      expect(profile.publicProfile).toBe(false);
      expect(
        (await edit("update", player.token, token, { preferences: { highContrast: true } })).status,
      ).toBe(403);
      expect(
        (
          await edit(
            "update",
            player.token,
            token,
            {
              username: "hostedfixture",
              profile: { displayName: "Visible name", biography: "Private biography" },
              visibility: { displayName: "public", biography: "private" },
              preferences: { highContrast: true },
            },
            profile.csrfToken,
          )
        ).status,
      ).toBe(200);
      const view = () =>
        handlePublicProfile(
          profileReq("/players/hostedfixture", viewer.token, token, {}, "", "GET"),
          profileEnv,
          "development",
          "hostedfixture",
        );
      expect((await view()).status).toBe(404);
      expect(
        (await edit("update", player.token, token, { publicProfile: true }, profile.csrfToken))
          .status,
      ).toBe(200);
      const shared = await view();
      expect(shared.status).toBe(200);
      expect(await shared.json()).toMatchObject({ fields: { displayName: "Visible name" } });
      expect(await (await view()).text()).not.toContain("Private biography");
      expect(await (await edit("preferences", viewer.token, token)).json()).toMatchObject({
        highContrast: false,
      });
      expect(await (await edit("preferences", player.token, token)).json()).toMatchObject({
        highContrast: true,
      });
      const blockView = await handleProfileBlocking(
        "read",
        profileReq("/block", viewer.token, token),
        profileEnv,
        "development",
      );
      const blockProof = ((await blockView.json()) as { csrfToken: string }).csrfToken;
      expect(
        (
          await handleProfileBlocking(
            "block",
            profileReq("/block", viewer.token, token, { username: "hostedfixture" }, blockProof),
            profileEnv,
            "development",
          )
        ).status,
      ).toBe(200);
      expect((await view()).status).toBe(404);
      const cosmetic = await handleProfileCosmeticsPreview(
        "read",
        profileReq("/cosmetics", player.token, token),
        profileEnv,
        "development",
      );
      expect(cosmetic.status).toBe(200);
      expect(await cosmetic.json()).toMatchObject({ purchasesEnabled: false });

      expect((await rpc("campaigns.list", null, player.token)).status).toBe(404);
      expect((await rpc("campaigns.list", "bad", player.token)).status).toBe(404);
      expect((await rpc("campaigns.list", token, null)).status).toBe(401);
      expect(
        (
          await rpc("campaigns.list", token, player.token, {
            ...authEnv,
            AUTH_PRODUCT_ROUTES_ENABLED: "false",
          } as Env)
        ).status,
      ).toBe(404);
      expect(
        (
          await rpc("campaigns.list", token, player.token, {
            ...authEnv,
            APP_ENV: "production",
          } as Env)
        ).status,
      ).toBe(404);
      const visible = await rpc("campaigns.list", token, player.token);
      expect(visible.status).toBe(200);
      expect(await visible.json()).toMatchObject({ result: { data: { items: [] } } });
      const staff = await rpc("authorization.canManageStaff", token, player.token);
      expect(staff.status).toBe(200);
      expect(await staff.json()).toMatchObject({ result: { data: false } });
      expect((await rpc("campaigns.persistencePreview", token, player.token)).status).toBe(404);
      const persistenceEnv = {
        ...authEnv,
        AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "true",
      } as Env;
      expect(
        (await rpc("campaigns.persistencePreview", null, player.token, persistenceEnv)).status,
      ).toBe(404);
      expect(
        (await rpc("campaigns.persistencePreview", "bad", player.token, persistenceEnv)).status,
      ).toBe(404);
      expect((await rpc("campaigns.persistencePreview", token, null, persistenceEnv)).status).toBe(
        401,
      );
      expect(
        (
          await rpc("campaigns.persistencePreview", token, player.token, {
            ...persistenceEnv,
            APP_ENV: "production",
          } as Env)
        ).status,
      ).toBe(404);
      expect(
        await (
          await rpc("campaigns.persistencePreview", token, player.token, persistenceEnv)
        ).json(),
      ).toMatchObject({ result: { data: true } });

      await db
        .prepare("UPDATE auth_web_sessions SET revoked_at=? WHERE user_id=?")
        .bind(Date.now(), player.id)
        .run();
      expect((await rpc("campaigns.list", token, player.token)).status).toBe(404);
      expect((await rpc("authorization.canManageStaff", token, player.token)).status).toBe(401);

      expect((await auth(make(url), e, "test")).status).toBe(404);
      expect((await auth(make("https://else.test/native"))).status).toBe(404);
      expect(
        (await auth(make(url), { ...e, AUTH_ANDROID_HOSTED_DEV_ENABLED: "false" } as Env)).status,
      ).toBe(404);
      expect((await auth(make(url, "PUT"))).status).toBe(405);
      expect((await auth(make(host + "/native?bad=1"))).status).toBe(400);
      for (const patch of [
        { exp: stamp - 1 },
        { aud: ["wrong"] },
        { iss: "https://wrong.test" },
        { iat: stamp + 1000 },
        { nbf: stamp + 1000 },
      ])
        expect((await auth(make(url, "GET", undefined, await jwt(patch)))).status).toBe(401);
      expect((await auth(make(url, "GET", undefined, "bad"))).status).toBe(401);
      const page = await auth(make(url));
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain("Confirm Android developer sign-in");
      const proof = html.match(/name="csrf" value="([^"]+)"/)?.[1];
      expect(proof).toBeTruthy();
      expect(
        (
          await auth(
            make(
              url,
              "POST",
              "csrf=" + proof,
              token,
              "https://else.test",
              "application/x-www-form-urlencoded",
            ),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await auth(
            make(url, "POST", "csrf=bad", token, host, "application/x-www-form-urlencoded"),
          )
        ).status,
      ).toBe(403);
      const confirmed = await auth(
        make(url, "POST", "csrf=" + proof, token, host, "application/x-www-form-urlencoded"),
      );
      expect(confirmed.status).toBe(303);
      const code = new URL(confirmed.headers.get("Location")!).searchParams.get("code");
      const grant = {
        clientId,
        redirectUri: nativeDevAndroidReceiver,
        code,
        verifier: pair.verifier,
      };
      const exchange = (
        body: unknown,
        method = "POST",
        from = "http://tauri.localhost",
        mime = "application/json",
        suffix = "",
      ) =>
        handleHostedDevAndroid(
          "exchange",
          make(
            host + "/exchange" + suffix,
            method,
            method === "GET" ? undefined : JSON.stringify(body),
            token,
            from,
            mime,
          ),
          e,
          "development",
        );
      expect((await exchange(grant, "GET")).status).toBe(405);
      expect((await exchange(grant, "POST", "https://else.test")).status).toBe(403);
      expect((await exchange(grant, "POST", "http://tauri.localhost", "text/plain")).status).toBe(
        400,
      );
      expect((await exchange({ ...grant, redirectUri: nativeAndroidReceiver })).status).toBe(400);
      expect((await exchange({ ...grant, verifier: "z".repeat(43) })).status).toBe(401);
      const session = await exchange(grant);
      expect(session.status).toBe(200);
      const { accessToken } = (await session.json()) as { accessToken: string };
      const pref = (
        body: unknown,
        opts: {
          method?: string;
          from?: string;
          mime?: string;
          auth?: string;
          cookie?: string;
          binding?: Env;
        } = {},
      ) =>
        handleHostedDevAndroid(
          "preferences",
          new Request(host + "/preferences", {
            method: opts.method ?? "POST",
            headers: {
              Origin: opts.from ?? "http://tauri.localhost",
              "Content-Type": opts.mime ?? "application/json",
              Authorization: opts.auth ?? "Bearer " + accessToken,
              ...(opts.cookie ? { Cookie: opts.cookie } : {}),
            },
            ...(opts.method === "GET" ? {} : { body: JSON.stringify(body) }),
          }),
          opts.binding ?? e,
          "development",
        );
      expect(
        (
          await pref(
            { clientId },
            { binding: { ...e, AUTH_NATIVE_HOSTED_SYNC_ENABLED: "false" } as Env },
          )
        ).status,
      ).toBe(404);
      expect((await pref({ clientId }, { method: "GET" })).status).toBe(405);
      expect((await pref({ clientId }, { from: "https://else.test" })).status).toBe(403);
      expect((await pref({ clientId }, { mime: "text/plain" })).status).toBe(400);
      expect((await pref({ clientId }, { auth: "" })).status).toBe(401);
      expect((await pref({ clientId, patch: {} })).status).toBe(400);
      expect((await pref({ clientId }, { auth: "Bearer " + "f".repeat(64) })).status).toBe(401);
      expect(
        await (
          await pref({ clientId, patch: { highContrast: true, displayLanguage: "es" } })
        ).json(),
      ).toMatchObject({ highContrast: true });
      const legacy = await (await pref({ clientId })).json();
      expect(legacy).not.toHaveProperty("displayLanguage");
      const sync = { clientId, campaignSync: { kind: "list-campaigns" } };
      expect(
        (
          await pref(sync, {
            binding: { ...e, AUTH_NATIVE_HOSTED_CAMPAIGN_SYNC_ENABLED: "false" } as Env,
          })
        ).status,
      ).toBe(404);
      expect((await pref(sync, { cookie: "test=x" })).status).toBe(401);
      expect(await (await pref(sync)).json()).toEqual({ items: [], hasMore: false });
      const web = (method = "GET", body?: unknown, csrf = "", assertion = token, binding = e) =>
        hostedDevWebPreferences(
          new Request(host + "/prefs", {
            method,
            headers: {
              Origin: host,
              "Content-Type": "application/json",
              "Cf-Access-Jwt-Assertion": assertion,
              "X-CSRF-Token": csrf,
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
          binding,
          "development",
        );
      expect((await web("GET", undefined, "", "bad")).status).toBe(401);
      expect((await web("PUT", {})).status).toBe(405);
      expect(
        (
          await web("GET", undefined, "", token, {
            ...e,
            AUTH_NATIVE_HOSTED_SYNC_ENABLED: "false",
          } as Env)
        ).status,
      ).toBe(404);
      const settings = (await (await web()).json()) as { csrfToken: string; settings: unknown };
      expect(settings.settings).toMatchObject({ highContrast: true, displayLanguage: "es" });
      expect((await web("POST", { preferCaptions: false })).status).toBe(403);
      expect((await web("POST", {}, settings.csrfToken)).status).toBe(400);
      expect(
        await (await web("POST", { preferCaptions: false }, settings.csrfToken)).json(),
      ).toMatchObject({ settings: { preferCaptions: false, highContrast: true } });
      expect(
        await db
          .prepare("SELECT email FROM auth_identities WHERE user_id=?")
          .bind(await hostedDevAccountId(claims.sub))
          .first(),
      ).toMatchObject({ email: expect.stringMatching(/@example.test$/) });
      expect(
        (await handleHostedDevAndroid("capabilities", make(host + "/native"), e, "development"))
          .status,
      ).toBe(200);
      expect(
        (await handleHostedDevAndroid("capabilities", make(host + "/native?x=1"), e, "development"))
          .status,
      ).toBe(405);
      expect(
        hostedDevAndroidAssetLinks(make(host + "/.well-known/assetlinks.json"), e).status,
      ).toBe(200);
      expect(
        hostedDevAndroidAssetLinks(make(host + "/.well-known/assetlinks.json?x=1"), e).status,
      ).toBe(404);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 30000);
  it("keeps legacy campaign authorization gated and supports only authorized read and command shapes", async () => {
    const e = { ...env, AUTH_AUTHORIZATION_PREVIEW_ENABLED: "true" } as Env;
    const call = (
      action?: Parameters<typeof handleAuthorizationCampaignPreview>[4],
      body: unknown = {},
      proof = "",
      token = owner.token,
      opts: Parameters<typeof req>[3] = {},
      campaignId = "",
      binding = e,
      mode: "test" | "production" = "test",
    ) =>
      handleAuthorizationCampaignPreview(
        req(token, body, proof, opts),
        campaignId,
        binding,
        mode,
        action,
      );
    expect((await call("csrf", {}, "", owner.token, {}, "", e, "production")).status).toBe(404);
    expect(
      (
        await call("csrf", {}, "", owner.token, {}, "", {
          ...e,
          AUTH_AUTHORIZATION_PREVIEW_ENABLED: "false",
        } as Env)
      ).status,
    ).toBe(404);
    expect((await call("csrf", {}, "", owner.token, { url: origin + "/auth?x=1" })).status).toBe(
      404,
    );
    expect((await call("csrf", {}, "", owner.token, { method: "GET" })).status).toBe(405);
    expect((await call("csrf", {}, "", owner.token, { from: "https://other.test" })).status).toBe(
      403,
    );
    expect((await call("csrf", {}, "", "")).status).toBe(401);
    expect((await call("csrf", {}, "", owner.token, { mime: "text/plain" })).status).toBe(400);
    expect((await call("staff-csrf")).status).toBe(404);
    const { csrfToken } = (await (await call("csrf")).json()) as { csrfToken: string };
    expect((await call("inbox")).status).toBe(403);
    expect(await (await call("inbox", {}, csrfToken)).json()).toBeDefined();
    expect((await call("membership", {}, csrfToken)).status).toBe(400);
    expect((await call("command", {}, csrfToken)).status).toBe(400);
    expect((await call("offer", {}, csrfToken)).status).toBe(404);
    expect((await call("access", {}, csrfToken)).status).toBe(404);
    expect((await call("history", {}, csrfToken)).status).toBe(200);
    expect((await call("disputes", {}, csrfToken)).status).toBe(200);
    expect((await call(undefined)).status).toBe(404);
    await flag("authEmailPassword", 0);
    expect((await call("csrf")).status).toBe(404);
    await flag("authEmailPassword", 1);
  });
  it("enforces dedicated hashed registration and IP admission on hosted forms", async () => {
    const origin = "https://dev.endless-codex.com";
    const req = new Request(origin, { headers: { "CF-Connecting-IP": "192.0.2.99" } });
    const secret = { AUTH_ADMISSION_KEY: "A".repeat(43) };
    expect(await hostedAuthAdmission({}, "http://localhost:8787", req, db)).toBe(true);
    expect(await hostedAuthAdmission({}, origin, req, db)).toBe(false);
    expect(await hostedAuthAdmission(secret, origin, new Request(origin), db)).toBe(false);
    for (let i = 0; i < 3; i++)
      expect(await hostedAuthAdmission(secret, origin, req, db, "registration@example.test")).toBe(
        true,
      );
    expect(await hostedAuthAdmission(secret, origin, req, db, "registration@example.test")).toBe(
      false,
    );
    expect(await hostedAuthAdmission(secret, origin, req, db)).toBe(true);
    expect(await hostedAuthAdmission(secret, origin, req, db)).toBe(true);
    expect(await hostedAuthAdmission(secret, origin, req, db)).toBe(false);
    expect(await hostedAuthAdmission(secret, "https://untrusted.example.test", req, db)).toBe(
      false,
    );
    const otherIp = new Request(origin, { headers: { "CF-Connecting-IP": "192.0.2.100" } });
    for (let i = 0; i < 5; i++)
      expect(
        await hostedAuthAdmission(secret, origin, otherIp, db, `registration-${i}@example.test`),
      ).toBe(true);
    expect(
      await hostedAuthAdmission(secret, origin, otherIp, db, "registration-six@example.test"),
    ).toBe(false);
    const future = new Date(Date.now() + 1_800_001);
    const retained = "a".repeat(64);
    await db
      .prepare(
        "INSERT INTO auth_admission_buckets(scope_hash,window_started_at,expires_at,hits) VALUES(?,?,?,1)",
      )
      .bind(retained, future.getTime(), future.getTime() + 60000)
      .run();
    await createAuthSecurityHistory(db).cleanup(future);
    const expired = await db
      .prepare("SELECT count(*) AS n FROM auth_admission_buckets WHERE expires_at<=?")
      .bind(future.getTime())
      .first<number>("n");
    expect(expired).toBe(0);
    const active = await db
      .prepare("SELECT count(*) AS n FROM auth_admission_buckets WHERE scope_hash=?")
      .bind(retained)
      .first<number>("n");
    expect(active).toBe(1);
  });
  it("keeps durable security history private and retries notices with bounded retention", async () => {
    const disposable = await user("coverage-security-history");
    const now = new Date();
    const store = createAuthSecurityHistory(db);
    await store.reconcile(now);
    await store.reconcile(now);
    expect(
      (await store.list(disposable.id, now)).filter((e) => e.kind === "browser-signin"),
    ).toHaveLength(1);
    await store.record(disposable.id, "signin-failed", now);
    await store.record(disposable.id, "locked-out", now);
    await store.record(disposable.id, "recovery-codes-changed", now);
    const path = origin + "/api/v1/auth/security-history";
    expect((await securityHistory(new Request(path), env, "production")).status).toBe(404);
    expect((await securityHistory(new Request(path), env, "test")).status).toBe(401);
    const res = await securityHistory(
      new Request(path, { headers: { Cookie: cookie(disposable.token) } }),
      env,
      "test",
    );
    expect(res.status).toBe(200);
    const { events } = await res.json();
    expect(events.map((e: { kind: string }) => e.kind)).toContain("recovery-codes-changed");
    expect(events.every((e: object) => Object.keys(e).sort().join(",") === "created_at,kind")).toBe(
      true,
    );
    const unrelated = await user("coverage-security-history-unrelated");
    await store.record(unrelated.id, "locked-out", new Date(now.getTime() + 1));
    const own = await securityHistory(
      new Request(path, { headers: { Cookie: cookie(disposable.token) } }),
      env,
      "test",
    );
    const ownEvents = (await own.json()).events as { kind: string; created_at: number }[];
    expect(ownEvents.some((e) => e.created_at === now.getTime() + 1)).toBe(false);
    expect(own.headers.get("Cache-Control")).toBe("no-store");
    await db
      .prepare("UPDATE auth_security_events SET notice_state='sent' WHERE user_id<>?")
      .bind(disposable.id)
      .run();
    const send = vi.fn(async () => {
      throw Error("synthetic failed delivery");
    });
    expect(await store.process(send, now)).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    await store.process(async () => {}, new Date(now.getTime() + 600_000));
    await store.process(async () => {}, new Date(now.getTime() + 600_000));
    await db
      .prepare(
        "UPDATE auth_security_events SET created_at=?, legal_hold=1 WHERE user_id=? AND kind='locked-out'",
      )
      .bind(now.getTime() - securityRetentionMs - 1, disposable.id)
      .run();
    await db
      .prepare(
        "UPDATE auth_security_events SET created_at=? WHERE user_id=? AND kind='signin-failed'",
      )
      .bind(now.getTime() - securityRetentionMs - 1, disposable.id)
      .run();
    await store.cleanup(now);
    const persisted = await db
      .prepare(
        "SELECT kind FROM auth_security_events WHERE user_id=? AND kind IN ('locked-out','signin-failed') ORDER BY kind",
      )
      .bind(disposable.id)
      .all<{ kind: string }>();
    expect(persisted.results).toEqual([{ kind: "locked-out" }]);
    expect((await store.list(disposable.id, now)).map((e) => e.kind)).toContain("locked-out");
    expect((await store.list(disposable.id, now)).map((e) => e.kind)).not.toContain(
      "signin-failed",
    );
  });
  it("physically purges expired authorization history and resolved disputes, preserving holds and unresolved cases", async () => {
    const now = new Date();
    const old = now.getTime() - securityRetentionMs - 1;
    const recent = now.getTime() - 1000;
    const campaign = "authz-retention-fixture";
    await run(
      "INSERT INTO campaigns(id,owner_id,name) VALUES(?,?,?)",
      campaign,
      owner.id,
      "Retention fixture",
    );
    for (const [suffix, at, hold] of [
      ["old", old, 0],
      ["held", old, 1],
      ["recent", recent, 0],
    ] as const) {
      await run(
        "INSERT INTO campaign_authorization_audit(id,campaign_id,actor_id,kind,recorded_at,legal_hold) VALUES(?,?,?,'set-assistant',?,?)",
        "ret-a-" + suffix,
        campaign,
        owner.id,
        at,
        hold,
      );
      await run(
        "INSERT INTO campaign_membership_events(id,campaign_id,actor_id,subject_id,kind,recorded_at,legal_hold) VALUES(?,?,?,?,'remove-member',?,?)",
        "ret-m-" + suffix,
        campaign,
        owner.id,
        visitor.id,
        at,
        hold,
      );
      await run(
        "INSERT INTO staff_authorization_audit(id,actor_id,subject_id,next_role,recorded_at,legal_hold) VALUES(?,?,?,'support',?,?)",
        "ret-s-" + suffix,
        owner.id,
        visitor.id,
        at,
        hold,
      );
      await run(
        "INSERT INTO campaign_disputes(id,campaign_id,reporter_id,summary,opened_at,resolution,resolved_by,resolved_at,legal_hold) VALUES(?,?,?,'fixture',?,'resolved',?,?,?)",
        "ret-d-" + suffix,
        campaign,
        visitor.id,
        old - 1,
        owner.id,
        at,
        hold,
      );
    }
    await run(
      "INSERT INTO campaign_disputes(id,campaign_id,reporter_id,summary,opened_at) VALUES(?,?,?,'unresolved',?)",
      "ret-d-open",
      campaign,
      visitor.id,
      old,
    );
    await cleanupAuthorizationRetention(db, now);
    for (const [table, prefix, expected] of [
      ["campaign_authorization_audit", "ret-a-", 2],
      ["campaign_membership_events", "ret-m-", 2],
      ["staff_authorization_audit", "ret-s-", 2],
      ["campaign_disputes", "ret-d-", 3],
    ] as const) {
      const rows = await db
        .prepare("SELECT id FROM " + table + " WHERE id LIKE ?")
        .bind(prefix + "%")
        .all<{ id: string }>();
      expect(rows.results).toHaveLength(expected);
      expect(rows.results.some((r) => r.id === prefix + "old")).toBe(false);
      expect(rows.results.some((r) => r.id === prefix + "held")).toBe(true);
      expect(rows.results.some((r) => r.id === prefix + "recent")).toBe(true);
    }
    expect(
      await db.prepare("SELECT id FROM campaign_disputes WHERE id='ret-d-open'").first("id"),
    ).toBe("ret-d-open");
  });
  it("revokes only the current browser with same-origin session CSRF", async () => {
    const disposable = await user("coverage-account-signout");
    const path = origin + "/api/v1/auth/account-signout";
    const e = env;
    const call = (
      method: string,
      session?: string,
      csrf?: string,
      from = origin,
      mode: "test" | "production" = "test",
    ) =>
      accountSignOut(
        new Request(path, {
          method,
          headers: {
            Origin: from,
            ...(session ? { Cookie: cookie(session) } : {}),
            ...(csrf ? { "X-CSRF-Token": csrf } : {}),
          },
        }),
        e,
        mode,
      );
    expect((await call("GET", disposable.token, undefined, origin, "production")).status).toBe(404);
    expect((await call("PUT", disposable.token)).status).toBe(405);
    expect((await call("POST", disposable.token, undefined, "https://other.example")).status).toBe(
      403,
    );
    expect((await call("POST", disposable.token)).status).toBe(403);
    expect(await (await call("GET")).json()).toEqual({ csrfToken: null });
    const { csrfToken } = await (await call("GET", disposable.token)).json();
    const result = await call("POST", disposable.token, csrfToken);
    expect(result.status).toBe(204);
    expect(result.headers.get("Set-Cookie")).toContain("Max-Age=0");
    expect(await createAuthWebSessionStore(db).findActive(disposable.token, new Date())).toBeNull();
    expect(await createAuthWebSessionStore(db).findActive(owner.token, new Date())).not.toBeNull();
    expect((await call("POST")).status).toBe(204);
  });
  it("keeps OAuth provider discovery and adapter access limited to verified existing accounts", async () => {
    const e = {
      ...env,
      AUTH_OAUTH_PREVIEW_ENABLED: "true",
      AUTH_SECRET: "synthetic-secret-for-local-tests-only-1234567890",
      AUTH_DISCORD_ID: "fixture-id",
      AUTH_DISCORD_SECRET: "fixture-secret",
      AUTH_GITHUB_ID: "fixture-id",
      AUTH_GITHUB_SECRET: "fixture-secret",
      AUTH_GOOGLE_ID: "fixture-id",
      AUTH_GOOGLE_SECRET: "fixture-secret",
    } as Env;
    const request = (method = "GET", url = origin + "/api/v1/auth/providers") =>
      new Request(url, { method });
    expect((await handleAuthPreview(request(), e, "production")).status).toBe(404);
    expect(
      (await handleAuthPreview(request(), { ...e, AUTH_SECRET: "short" } as Env, "test")).status,
    ).toBe(404);
    expect((await handleAuthPreview(request("PUT"), e, "test")).status).toBe(405);
    for (const name of ["authDiscord", "authGitHub", "authGoogle"]) await flag(name, 0);
    expect((await handleAuthPreview(request(), e, "test")).status).toBe(404);
    for (const name of ["authDiscord", "authGitHub", "authGoogle"]) await flag(name, 1);
    const providers = await handleAuthPreview(request(), e, "test");
    expect(providers.status).toBe(200);
    expect(Object.keys(await providers.json()).sort()).toEqual(["discord", "github", "google"]);
    const adapter = createExistingAccountAdapter(db);
    expect(await adapter.getUser?.(owner.id)).toMatchObject({ id: owner.id });
    expect(await adapter.getUser?.("missing")).toBeNull();
    expect(await adapter.getUserByEmail?.("coverage-owner@example.test")).toMatchObject({
      id: owner.id,
    });
    expect(
      await adapter.getUserByAccount?.({ provider: "bad", providerAccountId: "x" }),
    ).toBeNull();
    expect(
      await adapter.getUserByAccount?.({ provider: "github", providerAccountId: "missing" }),
    ).toBeNull();
    expect(await adapter.getSessionAndUser?.(owner.token)).toMatchObject({
      user: { id: owner.id },
    });
    expect(await adapter.updateSession?.({ sessionToken: owner.token })).toMatchObject({
      userId: owner.id,
    });
    expect(await adapter.getSessionAndUser?.("f".repeat(64))).toBeNull();
    expect(await adapter.updateSession?.({ sessionToken: "f".repeat(64) })).toBeNull();
    await expect(
      adapter.createUser?.({ id: "new", email: "new@example.test", emailVerified: new Date() }),
    ).rejects.toThrow("not available");
    const disposable = await user("coverage-oauth-disposable");
    await adapter.deleteSession?.(disposable.token);
    expect(await adapter.getSessionAndUser?.(disposable.token)).toBeNull();
  });
});
