/* global location */
import assert from "node:assert/strict";
import {
  createCipheriv,
  createHash,
  createHmac,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const root = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const config = JSON.parse(await read("dist/endless_codex/wrangler.json"));
const script = await read("dist/endless_codex/index.js");

// Use real browser cookies/Origin headers over loopback. A disposable port is
// needed in advance because the Worker verifies the OAuth request origin.
const port = await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const address = probe.address();
    if (!address || typeof address === "string") return reject(new Error("No local test port"));
    probe.close((error) => (error ? reject(error) : resolve(address.port)));
  });
});
const origin = "http://127.0.0.1:" + port;
const auth = "/api/v1/auth";
const verify = auth + "/verify-email";
const providerCalls = [];
const issuer = "https://accounts.google.com";
const googleClientId = "synthetic-google-client";
const googleProvider = {
  issuer,
  authorization_endpoint: issuer + "/o/oauth2/v2/auth",
  token_endpoint: "https://oauth2.googleapis.com/token",
  userinfo_endpoint: "https://openidconnect.googleapis.com/v1/userinfo",
  jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
  response_types_supported: ["code"],
  subject_types_supported: ["public"],
  id_token_signing_alg_values_supported: ["RS256"],
  code_challenge_methods_supported: ["S256"],
};
const googleKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
const googleCodeNonces = new Map();
const googleKid = "synthetic-local-oidc-signing-key";
const googleIdToken = (nonce) => {
  assert.ok(nonce);
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "RS256", kid: googleKid, typ: "JWT" });
  const claims = encode({
    iss: issuer,
    aud: googleClientId,
    sub: "synthetic-google-subject",
    nonce,
    iat: now,
    exp: now + 300,
    name: "Synthetic Google Account",
    email: "linked@example.test",
    email_verified: true,
  });
  const token = header + "." + claims;
  return (
    token + "." + sign("RSA-SHA256", Buffer.from(token), googleKey.privateKey).toString("base64url")
  );
};
const totpPreviewKey = randomBytes(32);
const admissionPreviewKey = randomBytes(32);
const syntheticMail = [];
const syntheticRecoveryMail = [];
const syntheticEmailCodes = [];
let attemptedMail = 0;
const unexpected = [];
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port,
    cf: false,
    workers: [
      {
        name: "auth-browser-fixture",
        modules: true,
        script,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        bindings: {
          APP_ENV: "test",
          AUTH_OAUTH_PREVIEW_ENABLED: "true",
          AUTH_ACCOUNT_LINKING_PREVIEW_ENABLED: "true",
          AUTH_EMAIL_VERIFICATION_PREVIEW_ENABLED: "true",
          AUTH_CREDENTIALS_PREVIEW_ENABLED: "true",
          AUTH_RECOVERY_PREVIEW_ENABLED: "true",
          AUTH_EMAIL_CODE_PREVIEW_ENABLED: "true",
          AUTH_EMAIL_CODE_KEY: randomBytes(32).toString("base64url"),
          AUTH_MFA_PREVIEW_ENABLED: "true",
          AUTH_TOTP_PREVIEW_KEY: totpPreviewKey.toString("base64url"),
          AUTH_ADMISSION_KEY: admissionPreviewKey.toString("base64url"),
          AUTH_PREVIEW_TERMS_VERSION: "terms-browser-test",
          AUTH_PREVIEW_PRIVACY_VERSION: "privacy-browser-test",
          AUTH_RESEND_API_KEY: "synthetic-only-resend-key",
          AUTH_EMAIL_SENDER: "accounts@endless-codex.com",
          AUTH_EMAIL_PUBLIC_ORIGIN: "https://endless-codex.com",
          AUTH_OAUTH_PREVIEW_ORIGIN: origin,
          AUTH_SECRET: "synthetic-only-browser-verification-key-at-least-32-bytes",
          AUTH_GITHUB_ID: "browser-test-client",
          AUTH_GITHUB_SECRET: "browser-test-secret",
          AUTH_DISCORD_ID: "synthetic-discord-client",
          AUTH_DISCORD_SECRET: "synthetic-discord-secret",
          AUTH_GOOGLE_ID: googleClientId,
          AUTH_GOOGLE_SECRET: "synthetic-google-secret",
        },
        d1Databases: { DB: "auth-browser-local" },
        assets: {
          directory: fileURLToPath(new URL("dist/client/", root)),
          run_worker_first: config.assets.run_worker_first,
          routerConfig: {
            has_user_worker: true,
            static_routing: { user_worker: config.assets.run_worker_first },
          },
          assetConfig: { not_found_handling: config.assets.not_found_handling },
        },
        outboundService: async (request) => {
          const { origin, pathname } = new URL(request.url);
          if (
            origin === "https://api.resend.com" &&
            pathname === "/emails" &&
            request.method === "POST"
          ) {
            attemptedMail++;
            const body = await request.json();
            assert.deepEqual(body.to, ["signup-browser@example.test"]);
            assert.ok(request.headers.get("idempotency-key"));
            if (body.subject === "Your Endless Codex sign-in code") {
              const entered = body.text.match(/\n([0-9]{6})\n/);
              assert.ok(entered, "sign-in code missing from synthetic email");
              assert.ok(!body.subject.includes(entered[1]));
              assert.ok(!body.html.includes("href="));
              syntheticEmailCodes.push(entered[1]);
              return Response.json({ id: "synthetic-otp-mail-fixture" });
            }
            const marker = body.text.match(/#token=([0-9a-f]{64})/);
            assert.ok(marker, "verification token not present in the synthetic email");
            if (body.text.includes("/account/reset-password#token=")) {
              syntheticRecoveryMail.push(marker[1]);
            } else {
              assert.ok(body.text.includes("/account/verify-email#token="));
              syntheticMail.push(marker[1]);
            }
            return Response.json({ id: "synthetic-mail-fixture" });
          }
          providerCalls.push(origin + pathname);
          if (origin === "https://github.com" && pathname === "/login/oauth/access_token") {
            const params = new URLSearchParams(await request.text());
            return Response.json({
              access_token:
                params.get("code") === "synthetic-link-code"
                  ? "synthetic-link-access-token"
                  : "synthetic-access-token",
              token_type: "Bearer",
            });
          }
          if (origin === "https://api.github.com" && pathname === "/user") {
            return Response.json({
              id:
                request.headers.get("Authorization") === "Bearer synthetic-link-access-token"
                  ? 742
                  : 741,
              login: "fixture",
              name: "Fixture",
              email: "linked@example.test",
            });
          }
          if (origin === "https://discord.com" && pathname === "/api/oauth2/token") {
            const params = new URLSearchParams(await request.text());
            assert.equal(params.get("code"), "synthetic-discord-code");
            assert.ok(params.get("code_verifier"));
            assert.ok(params.get("client_id"));
            assert.ok(params.get("client_secret"));
            assert.equal(request.headers.get("Authorization"), null);
            return Response.json({
              access_token: "synthetic-discord-access",
              token_type: "Bearer",
            });
          }
          if (origin === "https://discord.com" && pathname === "/api/users/@me") {
            assert.equal(request.headers.get("Authorization"), "Bearer synthetic-discord-access");
            return Response.json({
              id: "425000000000000042",
              username: "synthetic",
              global_name: "Synthetic Discord",
              discriminator: "0",
              avatar: null,
              email: "linked@example.test",
              verified: true,
            });
          }
          if (origin === issuer && pathname === "/.well-known/openid-configuration")
            return Response.json(googleProvider);
          if (origin === "https://www.googleapis.com" && pathname === "/oauth2/v3/certs") {
            return Response.json({
              keys: [
                {
                  ...googleKey.publicKey.export({ format: "jwk" }),
                  kid: googleKid,
                  use: "sig",
                  alg: "RS256",
                },
              ],
            });
          }
          if (origin === "https://oauth2.googleapis.com" && pathname === "/token") {
            const params = new URLSearchParams(await request.text());
            assert.ok(params.get("code_verifier"));
            const nonce = googleCodeNonces.get(params.get("code"));
            return Response.json({
              access_token: "synthetic-google-access",
              token_type: "Bearer",
              id_token: googleIdToken(nonce),
            });
          }
          throw new Error("Outbound network blocked in auth browser test");
        },
      },
    ],
  }),
);
let browser;
try {
  await mf.ready;
  const db = await mf.getD1Database("DB");
  const migrations = (await readdir(new URL("migrations/", root)))
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort();
  for (const migration of migrations) {
    const sql = (await read("migrations/" + migration)).replace(/^--(?!>).*$/gm, "");
    for (const part of (sql.includes("--> statement-breakpoint")
      ? sql.split("--> statement-breakpoint")
      : sql.split(";")
    )
      .map((statement) => statement.trim())
      .filter(Boolean)) {
      await db.prepare(part).run();
    }
  }
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  const now = Date.now();
  await db.batch([
    db.prepare(
      "INSERT INTO users (id, display_name) VALUES ('browser-linked','Browser Player'), ('browser-verify','Browser Verify')",
    ),
    db.prepare(
      "INSERT INTO auth_identities (user_id, email, email_verified_at) VALUES ('browser-linked','linked@example.test',1),('browser-verify','verify@example.test',NULL)",
    ),
    db.prepare(
      "INSERT INTO auth_provider_accounts (provider, provider_account_id, user_id) VALUES ('github','741','browser-linked')",
    ),
    db
      .prepare(
        "INSERT INTO auth_action_tokens (token_hash,user_id,purpose,issued_to,created_at,expires_at) VALUES (?,'browser-verify','verify_email','verify@example.test',?,?)",
      )
      .bind(hash, now, now + 900000),
  ]);
  assert.equal((await fetch(origin + auth + "/providers")).status, 404);
  await db
    .prepare(
      "INSERT INTO feature_flag_changes (key,revision,enabled,actor_id,reason) VALUES ('authGitHub',1,1,'browser-linked','Synthetic browser fixture')",
    )
    .run();

  browser = await chromium.launch({
    headless: true,
    ...(process.env.AUTH_TEST_CHROMIUM ? { executablePath: process.env.AUTH_TEST_CHROMIUM } : {}),
  });
  const context = await browser.newContext({ serviceWorkers: "block" });
  let mockProviderLogin = 0;
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) {
      assert.ok(!request.url().includes(token), "verification token leaked into a URL");
      if (url.pathname === auth + "/signin/github" && request.method() === "POST") {
        // Playwright route handlers do not cover later redirect hops reliably.
        // Stop the real HTTP redirect to GitHub, keep Auth.js cookies in the
        // shared browser context, and simulate the provider's return locally.
        const response = await route.fetch({ maxRedirects: 0 });
        const target = response.headers().location;
        if (target) {
          const authorize = new URL(target, origin);
          if (
            authorize.origin === "https://github.com" &&
            authorize.pathname === "/login/oauth/authorize"
          ) {
            mockProviderLogin++;
            const callback = new URL(auth + "/callback/github", origin);
            callback.searchParams.set("code", "synthetic-authorization-code");
            const state = authorize.searchParams.get("state");
            if (state) callback.searchParams.set("state", state);
            return route.fulfill({
              response,
              headers: { ...response.headers(), location: callback.href },
            });
          }
        }
        return route.fulfill({ response });
      }
      return route.continue();
    }
    if (url.origin === "https://authjs.dev" && url.pathname === "/img/providers/github.svg") {
      return route.fulfill({ status: 204 });
    }
    unexpected.push(url.origin);
    return route.abort();
  });
  const page = await context.newPage();
  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  const verification = await page.evaluate(
    async ({ path, token }) => {
      const scanner = await fetch(path);
      const body = JSON.stringify({ token });
      const first = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      const retry = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      return {
        scanner: scanner.status,
        first: first.status,
        retry: retry.status,
        cache: first.headers.get("cache-control"),
      };
    },
    { path: verify, token },
  );
  assert.deepEqual(verification, { scanner: 405, first: 204, retry: 400, cache: "no-store" });
  assert.ok(
    await db
      .prepare("SELECT email_verified_at FROM auth_identities WHERE user_id = 'browser-verify'")
      .first("email_verified_at"),
  );

  const registration = {
    email: "signup-browser@example.test",
    displayName: "Browser Registration",
    password: "synthetic browser signup password",
    termsVersion: "terms-browser-test",
    privacyVersion: "privacy-browser-test",
    acceptsTerms: true,
    acceptsPrivacy: true,
    ageAttested: true,
  };
  const postJson = (path, body, destination = page, extra = {}) =>
    destination.evaluate(
      async ({ path, body, extra }) => {
        const res = await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json", ...extra },
          body: JSON.stringify(body),
        });
        return { status: res.status, body: await res.text() };
      },
      { path, body, extra },
    );
  assert.equal((await postJson(auth + "/register", registration)).status, 404);
  const requestRecovery = auth + "/request-password-reset";
  assert.equal((await postJson(requestRecovery, { email: registration.email })).status, 404);
  await db
    .prepare(
      "INSERT INTO feature_flag_changes (key,revision,enabled,actor_id,reason) VALUES ('registration',1,1,'browser-linked','Synthetic registration fixture'),('authEmailPassword',1,1,'browser-linked','Synthetic reset fixture')",
    )
    .run();
  const wrongTerms = await postJson(auth + "/register", {
    ...registration,
    termsVersion: "obsolete",
  });
  assert.equal(wrongTerms.status, 400);
  const firstRegistration = await postJson(auth + "/register", registration);
  if (firstRegistration.status !== 202) {
    const created = await db
      .prepare(
        "SELECT 1 AS present FROM auth_identities WHERE email = 'signup-browser@example.test'",
      )
      .first("present");
    console.error(
      "Synthetic registration diagnosis",
      JSON.stringify({ created: !!created, attemptedMail, acceptedMail: syntheticMail.length }),
    );
  }
  assert.equal(firstRegistration.status, 202, firstRegistration.body);
  assert.deepEqual(await postJson(auth + "/register", registration), firstRegistration);
  assert.equal(syntheticMail.length, 1);
  const verifyPage = await context.newPage();
  try {
    await verifyPage.setViewportSize({ width: 390, height: 844 });
    await verifyPage.goto(origin + "/account/verify-email#token=" + syntheticMail[0], {
      waitUntil: "domcontentloaded",
    });
    await verifyPage.getByRole("heading", { name: "Verify your email", exact: true }).waitFor();
    assert.equal(await verifyPage.getByRole("link", { name: "Endless Codex home" }).count(), 1);
    assert.equal(await verifyPage.evaluate(() => location.hash), "");
    assert.equal(
      await verifyPage.evaluate(
        () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
      ),
      true,
    );
    await verifyPage.getByRole("button", { name: "Verify your email", exact: true }).click();
    await verifyPage
      .getByRole("heading", { name: "Your email is verified", exact: true })
      .waitFor();
    assert.equal(
      await verifyPage.getByRole("link", { name: "Continue to Endless Codex" }).count(),
      1,
    );
    assert.equal((await postJson(verify, { token: syntheticMail[0] })).status, 400);
    await verifyPage.goto(origin + "/account/verify-email", { waitUntil: "domcontentloaded" });
    await verifyPage
      .getByText("Open the complete verification link from your email, or request a new one.")
      .waitFor();
    assert.equal(
      await verifyPage.getByRole("button", { name: "Verify your email", exact: true }).count(),
      0,
    );
    console.info(
      "PASS: branded verification page, mobile reflow, explicit one-time redemption, and missing-link recovery",
    );
  } finally {
    await verifyPage.close();
  }
  const signup = await db
    .prepare(
      "SELECT user_id FROM auth_identities WHERE email = 'signup-browser@example.test' AND email_verified_at IS NOT NULL",
    )
    .first("user_id");
  assert.ok(signup);
  const unknown = await postJson(requestRecovery, { email: "not-an-account@example.test" });
  assert.equal(unknown.status, 202);
  assert.deepEqual(
    await postJson(requestRecovery, { email: "wrong@", recipient: registration.email }),
    unknown,
  );
  assert.deepEqual(
    await postJson(requestRecovery, { email: " SIGNUP-BROWSER@example.test " }),
    unknown,
  );
  const until = Date.now() + 8000;
  while (syntheticRecoveryMail.length === 0 && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    syntheticRecoveryMail.length,
    1,
    "only the verified account should receive a reset email",
  );
  const resetToken = syntheticRecoveryMail[0];
  const resetBody = { token: resetToken, password: "synthetic browser replacement password" };
  const resetPage = await context.newPage();
  try {
    await resetPage.setViewportSize({ width: 390, height: 844 });
    await resetPage.goto(origin + "/account/reset-password#token=" + resetToken, {
      waitUntil: "domcontentloaded",
    });
    await resetPage.getByRole("heading", { name: "Reset your password", exact: true }).waitFor();
    assert.equal(await resetPage.getByRole("link", { name: "Endless Codex home" }).count(), 1);
    assert.equal(await resetPage.evaluate(() => location.hash), "");
    assert.equal(
      await resetPage.evaluate(
        () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
      ),
      true,
    );
    await resetPage.getByLabel("New password", { exact: true }).fill(resetBody.password);
    await resetPage
      .getByLabel("Confirm new password", { exact: true })
      .fill("synthetic mismatched password");
    await resetPage.getByRole("button", { name: "Reset your password", exact: true }).click();
    await resetPage.getByText("The passwords do not match. Please enter them again.").waitFor();
    await resetPage.getByLabel("Confirm new password", { exact: true }).fill(resetBody.password);
    await resetPage.getByRole("button", { name: "Reset your password", exact: true }).click();
    await resetPage.getByRole("heading", { name: "Your password is reset", exact: true }).waitFor();
    await resetPage.getByRole("link", { name: "Return to sign in" }).waitFor();
    await resetPage.goto(origin + "/account/reset-password", { waitUntil: "domcontentloaded" });
    await resetPage
      .getByText("Open the complete password reset link from your email, or request a new one.")
      .waitFor();
    await resetPage.getByRole("link", { name: "Request a new reset link" }).click();
    await resetPage
      .getByRole("heading", { name: "Request a password reset", exact: true })
      .waitFor();
  } finally {
    await resetPage.close();
  }
  console.info(
    "PASS: branded responsive password reset, confirmation, missing-link recovery and one-time redemption",
  );
  assert.equal((await postJson(auth + "/reset-password", resetBody)).status, 400);
  assert.equal(
    await db
      .prepare("SELECT revision FROM auth_password_credentials WHERE user_id = ?")
      .bind(signup)
      .first("revision"),
    2,
  );
  console.log(
    "PASS: Chromium registration flags, legal gates, synthetic Resend verification, indistinguishable recovery requests, and password-reset replay blocking",
  );

  const codeRequest = auth + "/email-code/request";
  const codeVerify = auth + "/email-code/verify";
  assert.equal((await postJson(codeRequest, { email: registration.email })).status, 404);
  await db
    .prepare(
      "INSERT INTO feature_flag_changes (key,revision,enabled,actor_id,reason) VALUES ('authEmailCode',1,1,'browser-linked','Synthetic code fixture')",
    )
    .run();
  const nonexistent = await postJson(codeRequest, { email: "missing-code-fixture@example.test" });
  assert.equal(nonexistent.status, 202);
  assert.deepEqual(await postJson(codeRequest, { email: registration.email }), nonexistent);
  const codeUntil = Date.now() + 8000;
  while (syntheticEmailCodes.length === 0 && Date.now() < codeUntil)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(
    syntheticEmailCodes.length,
    1,
    "only the verified account receives an email passcode",
  );
  const otpCookie = (await page.context().cookies()).find(
    (cookie) => cookie.name === "ec-email-code",
  );
  assert.ok(otpCookie?.httpOnly);
  assert.equal(otpCookie.sameSite, "Strict");
  const passcode = { code: syntheticEmailCodes[0] };
  const unrelated = await browser.newContext();
  const otherPage = await unrelated.newPage();
  await otherPage.goto(origin + "/", { waitUntil: "domcontentloaded" });
  const wrongBrowser = await otherPage.evaluate(
    async ({ path, passcode }) =>
      (
        await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(passcode),
        })
      ).status,
    { path: codeVerify, passcode },
  );
  assert.equal(wrongBrowser, 400);
  await unrelated.close();
  const codeRace = await Promise.all([
    postJson(codeVerify, passcode),
    postJson(codeVerify, passcode),
  ]);
  assert.deepEqual(codeRace.map((result) => result.status).sort(), [204, 400]);
  assert.equal((await postJson(codeVerify, passcode)).status, 400);
  assert.equal(
    await db.prepare("SELECT id FROM auth_web_sessions WHERE user_id = ?").bind(signup).first(),
    null,
  );
  console.log(
    "PASS: chromium email passcode delivers only to verified accounts and rejects wrong-browser and repeated use without minting a session",
  );

  const mfaPassword = auth + "/mfa/password";
  const mfaVerify = auth + "/mfa/verify";
  const passwordProof = { email: registration.email, password: resetBody.password };
  // ADR-003 makes MFA optional for verified players until they enroll.
  const passwordOnly = await browser.newContext();
  const passwordPage = await passwordOnly.newPage();
  await passwordPage.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await passwordPage.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  await passwordPage.getByRole("link", { name: "Sign up", exact: true }).waitFor();
  assert.equal((await postJson(mfaPassword, passwordProof, passwordPage)).status, 204);
  await passwordPage.reload({ waitUntil: "domcontentloaded" });
  const accountLink = passwordPage.getByRole("link", { name: "My account", exact: true });
  await accountLink.waitFor();
  assert.equal(await passwordPage.getByRole("button", { name: "Sign in", exact: true }).count(), 0);
  assert.equal(await passwordPage.getByRole("link", { name: "Sign up", exact: true }).count(), 0);
  await accountLink.click();
  await passwordPage.getByRole("heading", { name: "My account", exact: true }).waitFor();
  await passwordPage.getByRole("link", { name: "Open Sessions and sign-out" }).waitFor();
  console.info("PASS: authenticated account navigation replaces sign-in and sign-up");

  assert.equal(
    (
      await passwordPage.evaluate(
        async (endpoint) => (await fetch(endpoint)).json(),
        auth + "/session",
      )
    ).user.id,
    signup,
  );
  const enrolled = await browser.newContext();
  const mfaPage = await enrolled.newPage();
  await mfaPage.goto(origin + "/", { waitUntil: "domcontentloaded" });
  assert.equal(
    (
      await postJson(
        mfaPassword,
        { ...passwordProof, password: "wrong synthetic password" },
        mfaPage,
      )
    ).status,
    401,
  );
  const factorId = "mfa-browser-fixture";
  const factorSeed = randomBytes(20);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", totpPreviewKey, iv);
  cipher.setAAD(Buffer.from(JSON.stringify(["endless-codex/totp/v1", signup, factorId, 1])));
  const sealed = Buffer.concat([
    iv,
    cipher.update(factorSeed),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("hex");
  const planted = Date.now() - 75_000;
  await db
    .prepare(
      "INSERT INTO auth_totp_factors (user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES (?,?,?,1,?,?,?,?)",
    )
    .bind(
      signup,
      factorId,
      sealed,
      planted,
      planted + 600_000,
      planted,
      Math.floor(planted / 30_000),
    )
    .run();

  // The old password-only session must not remain usable once MFA is enrolled.
  assert.equal(
    await passwordPage.evaluate(
      async (endpoint) => (await fetch(endpoint)).json(),
      auth + "/session",
    ),
    null,
  );
  await passwordOnly.close();
  const beginMfa = await postJson(mfaPassword, passwordProof, mfaPage);
  assert.equal(beginMfa.status, 202, beginMfa.body);
  const { challenge: mfaChallenge } = JSON.parse(beginMfa.body);
  const cookie = (await enrolled.cookies()).find((item) => item.name === "ec-mfa-browser");
  assert.ok(cookie?.httpOnly);
  assert.equal(cookie.sameSite, "Strict");
  assert.ok(!(await enrolled.cookies()).some((item) => item.name.includes("session-token")));

  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", factorSeed).update(counter).digest();
  const pass = String(
    (digest.readUInt32BE(digest.at(-1) & 0xf) & 0x7fff_ffff) % 1_000_000,
  ).padStart(6, "0");
  const factorBody = { challenge: mfaChallenge, method: "authenticator", code: pass };
  assert.equal((await postJson(mfaVerify, factorBody)).status, 401, "wrong browser must fail");
  const incorrect = pass === "000000" ? "000001" : "000000";
  assert.equal(
    (await postJson(mfaVerify, { ...factorBody, code: incorrect }, mfaPage)).status,
    401,
  );
  const acceptedMfa = await Promise.all([
    postJson(mfaVerify, factorBody, mfaPage),
    postJson(mfaVerify, factorBody, mfaPage),
  ]);
  assert.deepEqual(acceptedMfa.map(({ status }) => status).sort(), [204, 401]);
  assert.equal((await postJson(mfaVerify, factorBody, mfaPage)).status, 401);
  assert.ok(
    (await enrolled.cookies()).find((item) => item.name === "authjs.session-token")?.httpOnly,
  );
  const signedInMfa = await mfaPage.evaluate(
    async (endpoint) => (await fetch(endpoint)).json(),
    auth + "/session",
  );
  assert.deepEqual(signedInMfa.user, { id: signup, name: "Browser Registration" });
  const connectionPath = auth + "/connections";
  assert.equal((await postJson(connectionPath + "/csrf", {}, mfaPage)).status, 404);
  await db
    .prepare(
      "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) VALUES('authAccountLinking',1,1,'browser-linked','Synthetic link fixture')",
    )
    .run();
  assert.equal((await postJson(connectionPath + "/csrf", {})).status, 401);
  const connectionCsrf = await postJson(connectionPath + "/csrf", {}, mfaPage);
  assert.equal(connectionCsrf.status, 200);
  const linkingForm = { provider: "github", password: passwordProof.password };
  assert.equal((await postJson(connectionPath + "/begin", linkingForm, mfaPage)).status, 403);
  const linking = await postJson(connectionPath + "/begin", linkingForm, mfaPage, {
    "X-CSRF-Token": JSON.parse(connectionCsrf.body).csrfToken,
  });
  assert.equal(linking.status, 202, linking.body);
  assert.ok((await enrolled.cookies()).find((item) => item.name === "ec-link-intent")?.httpOnly);

  await mfaPage.route("**/api/v1/auth/signin/github", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch({ maxRedirects: 0 });
    const location = response.headers().location;
    if (!location) return route.fulfill({ response });
    const authz = new URL(location);
    assert.equal(authz.origin, "https://github.com");
    const state = authz.searchParams.get("state");
    assert.ok(state, "link state was not sent to OAuth provider");
    const callback = new URL(auth + "/callback/github", origin);
    callback.searchParams.set("state", state);
    callback.searchParams.set("code", "synthetic-link-code");
    return route.fulfill({ response, headers: { ...response.headers(), location: callback.href } });
  });
  const linkRedirect = await mfaPage.evaluate(async (path) => {
    const csrfResponse = await fetch(path + "/csrf");
    const { csrfToken } = await csrfResponse.json();
    const result = await fetch(path + "/signin/github", {
      method: "POST",
      body: new URLSearchParams({ csrfToken }),
    });
    return result.url;
  }, auth);
  assert.equal(new URL(linkRedirect).searchParams.get("connection"), "linked");
  assert.equal(
    await db
      .prepare(
        "SELECT user_id FROM auth_provider_accounts WHERE provider='github' AND provider_account_id='742'",
      )
      .first("user_id"),
    signup,
  );
  assert.equal(
    await db
      .prepare(
        "SELECT user_id FROM auth_provider_accounts WHERE provider='github' AND provider_account_id='741'",
      )
      .first("user_id"),
    "browser-linked",
  );
  assert.equal(
    await db
      .prepare("SELECT action FROM auth_connection_events WHERE user_id=? AND provider='github'")
      .bind(signup)
      .first("action"),
    "linked",
  );
  assert.equal(
    await db
      .prepare("SELECT count(*) AS count FROM auth_web_sessions WHERE user_id=?")
      .bind(signup)
      .first("count"),
    2,
  );
  assert.ok(!(await enrolled.cookies()).some((item) => item.name === "ec-link-intent"));
  const additionalProviders = [
    {
      id: "discord",
      flag: "authDiscord",
      authOrigin: "https://discord.com",
      subject: "425000000000000042",
    },
    { id: "google", flag: "authGoogle", authOrigin: issuer, subject: "synthetic-google-subject" },
  ];
  for (const provider of additionalProviders) {
    await db
      .prepare(
        "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) VALUES(?,1,1,'browser-linked','Synthetic provider-link test')",
      )
      .bind(provider.flag)
      .run();
    await mfaPage.route("**/api/v1/auth/signin/" + provider.id, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const response = await route.fetch({ maxRedirects: 0 });
      const location = response.headers().location;
      if (!location) return route.fulfill({ response });
      const authz = new URL(location);
      if (authz.origin === origin) return route.fulfill({ response });
      assert.equal(authz.origin, provider.authOrigin);
      const state = authz.searchParams.get("state");
      assert.ok(state, provider.id + " must use OAuth state");
      assert.equal(authz.searchParams.get("code_challenge_method"), "S256");
      const syntheticCode = "synthetic-" + provider.id + "-code";
      if (provider.id === "google") {
        const nonce = authz.searchParams.get("nonce");
        assert.ok(nonce, "Google must use an OpenID Connect nonce");
        googleCodeNonces.set(syntheticCode, nonce);
      }
      const callback = new URL(auth + "/callback/" + provider.id, origin);
      callback.searchParams.set("state", state);
      callback.searchParams.set("code", syntheticCode);
      if (provider.id === "discord") callback.searchParams.set("iss", "https://discord.com");
      return route.fulfill({
        response,
        headers: { ...response.headers(), location: callback.href },
      });
    });
    const approved = await postJson(
      connectionPath + "/begin",
      { ...linkingForm, provider: provider.id },
      mfaPage,
      { "X-CSRF-Token": JSON.parse(connectionCsrf.body).csrfToken },
    );
    assert.equal(approved.status, 202, provider.id + " linking initiation");
    const redirected = await mfaPage.evaluate(
      async ({ path, id }) => {
        const { csrfToken } = await (await fetch(path + "/csrf")).json();
        return (
          await fetch(path + "/signin/" + id, {
            method: "POST",
            body: new URLSearchParams({ csrfToken }),
          })
        ).url;
      },
      { path: auth, id: provider.id },
    );
    assert.equal(
      new URL(redirected).searchParams.get("connection"),
      "linked",
      provider.id + " link result: " + new URL(redirected).pathname + new URL(redirected).search,
    );
    const connected = await db
      .prepare(
        "SELECT user_id FROM auth_provider_accounts WHERE provider=? AND provider_account_id=?",
      )
      .bind(provider.id, provider.subject)
      .first("user_id");
    assert.equal(connected, signup);
    assert.equal(
      await db
        .prepare("SELECT action FROM auth_connection_events WHERE user_id=? AND provider=?")
        .bind(signup, provider.id)
        .first("action"),
      "linked",
    );
    await db
      .prepare(
        "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) VALUES(?,2,0,'browser-linked','End synthetic provider-link test')",
      )
      .bind(provider.flag)
      .run();
    console.log(
      "PASS: " + provider.id + " browser OAuth linked only to the initiating MFA account",
    );
  }
  assert.equal(
    await db
      .prepare("SELECT count(*) AS count FROM auth_web_sessions WHERE user_id=?")
      .bind(signup)
      .first("count"),
    2,
  );
  providerCalls.length = 0;
  console.log(
    "PASS: GitHub linked to the initiating MFA session, not to the account with the same email, and did not mint another session",
  );
  await enrolled.close();

  const recoveryCode = randomBytes(16).toString("hex").match(/.{8}/g).join("-").toUpperCase();
  const recoveryCodeHash = createHash("sha256")
    .update("endless-codex/recovery/v1/" + recoveryCode.toLowerCase())
    .digest("hex");
  await db
    .prepare(
      "INSERT INTO auth_recovery_codes (code_hash,user_id,factor_id,created_at) VALUES (?,?,?,?)",
    )
    .bind(recoveryCodeHash, signup, factorId, planted)
    .run();
  const recoveryContext = await browser.newContext();
  const recoveryPage = await recoveryContext.newPage();
  await recoveryPage.goto(origin + "/", { waitUntil: "domcontentloaded" });
  // All three provider links required fresh passwords. Along with the earlier
  // sign-in cases that exhausts this synthetic account's shared budget.
  assert.equal((await postJson(mfaPassword, passwordProof, recoveryPage)).status, 401);
  const passwordBucket = createHmac("sha256", admissionPreviewKey)
    .update(JSON.stringify(["endless-codex/auth/admission/v1", "password", registration.email]))
    .digest("hex");
  assert.equal(
    (
      await db
        .prepare("DELETE FROM auth_admission_buckets WHERE scope_hash=? AND hits=6")
        .bind(passwordBucket)
        .run()
    ).meta.changes,
    1,
  );
  const recoverBegin = await postJson(mfaPassword, passwordProof, recoveryPage);
  assert.equal(recoverBegin.status, 202);
  const backupMfa = {
    challenge: JSON.parse(recoverBegin.body).challenge,
    method: "recoveryCode",
    code: recoveryCode,
  };
  assert.equal((await postJson(mfaVerify, backupMfa, recoveryPage)).status, 204);
  assert.equal((await postJson(mfaVerify, backupMfa, recoveryPage)).status, 401);
  const recoveredMfa = await recoveryPage.evaluate(
    async (endpoint) => (await fetch(endpoint)).json(),
    auth + "/session",
  );
  assert.equal(recoveredMfa.user.id, signup);
  await recoveryContext.close();
  console.log(
    "PASS: verified player password sign-in, enrollment invalidation, and browser-bound MFA with authenticator or recovery code",
  );

  const csrf = await page.evaluate(
    async (path) => (await (await fetch(path + "/csrf")).json()).csrfToken,
    auth,
  );
  assert.equal(typeof csrf, "string");
  const denied = await page.evaluate(async (path) => {
    const res = await fetch(path + "/signin/github", {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({ csrfToken: "invalid" }),
    });
    return res.type;
  }, auth);
  assert.ok(["basic", "opaqueredirect"].includes(denied));
  assert.equal(mockProviderLogin, 0);
  // Exercise Auth.js' actual browser form, including its generated CSRF field.
  await page.goto(origin + auth + "/signin", { waitUntil: "domcontentloaded" });
  const signIn = page.getByRole("button", { name: "Sign in with GitHub" });
  await signIn.waitFor({ timeout: 6000 });
  const authResponses = [];
  page.on("response", (res) => {
    const url = new URL(res.url());
    if (!url.pathname.startsWith(auth)) return;
    const target = res.headers().location;
    const dest = target ? new URL(target, origin) : null;
    authResponses.push([
      url.pathname,
      res.status(),
      dest?.origin,
      dest?.pathname,
      dest?.searchParams.get("error"),
    ]);
  });
  try {
    const [callback] = await Promise.all([
      page.waitForResponse((res) => res.url().startsWith(origin + auth + "/callback/github?"), {
        timeout: 8000,
      }),
      signIn.click(),
    ]);
    assert.equal(callback.status(), 302);
  } catch (error) {
    throw new Error(
      "OAuth browser flow did not reach the simulated callback: " + JSON.stringify(authResponses),
      { cause: error },
    );
  }
  await page.waitForURL(origin + "/", { waitUntil: "domcontentloaded" });
  const all = await context.cookies(origin);
  assert.ok(
    all.some(
      (cookie) =>
        cookie.name === "authjs.session-token" && cookie.httpOnly && cookie.sameSite === "Lax",
    ),
  );
  const active = await page.evaluate(
    async (path) => await (await fetch(path + "/session")).json(),
    auth,
  );
  assert.deepEqual(active.user, { id: "browser-linked", name: "Browser Player" });
  assert.ok(!("sessionToken" in active));
  assert.ok(Date.parse(active.expires) - Date.now() > 86_300_000);
  const signoutPath = auth + "/account-signout";
  assert.equal(
    await page.evaluate(
      async (path) => (await fetch(path, { method: "POST" })).status,
      signoutPath,
    ),
    403,
  );
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  assert.ok(
    !(await context.cookies(origin)).some((cookie) => cookie.name === "authjs.session-token"),
  );
  await page.evaluate(
    async ({ path, csrf }) => {
      await fetch(path + "/signout", {
        method: "POST",
        body: new URLSearchParams({ csrfToken: csrf, callbackUrl: location.origin + "/" }),
      });
    },
    { path: auth, csrf },
  );
  assert.equal(
    await page.evaluate(async (path) => await (await fetch(path + "/session")).json(), auth),
    null,
  );
  assert.equal(mockProviderLogin, 1);
  assert.deepEqual(providerCalls, [
    "https://github.com/login/oauth/access_token",
    "https://api.github.com/user",
  ]);
  assert.deepEqual(unexpected, []);
  console.log(
    "PASS: bundled Worker + Chromium email verification, single-use replay rejection, OAuth session, HttpOnly cookie, and sign-out; no external traffic",
  );
} finally {
  await browser?.close();
  await mf.dispose();
}
