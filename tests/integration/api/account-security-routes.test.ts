import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
    const app = createApp(undefined, () => undefined);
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
    const sheet = newBuiltInSheet(CampaignSystem.Dnd35);
    expect(await rpc("characters.sheet", h)).toMatchObject({ sheet, revision: 1 });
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
});
