import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, scryptSync } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import jsQR from "jsqr";

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const root = new URL("../../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const config = JSON.parse(await read("dist/endless_codex/wrangler.json"));
const script = await read("dist/endless_codex/index.js");
const port = await new Promise((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (!address || typeof address === "string")
      return reject(new Error("No local browser test port"));
    server.close((error) => (error ? reject(error) : resolve(address.port)));
  });
});
const origin = "http://localhost:" + port;
const prefix = "/api/v1/auth";
const userId = "qr-passkey-fixture-account";
const email = "qr-passkey-fixture@example.test";
const password = "synthetic-only qr preview password";
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port,
    cf: false,
    workers: [
      {
        name: "local-qr-passkey-app-browser-test",
        modules: true,
        script,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        d1Databases: { DB: "isolated-qr-passkey-enrollment" },
        bindings: {
          APP_ENV: "test",
          LOG_LEVEL: "error",
          AUTH_OAUTH_PREVIEW_ENABLED: "true",
          AUTH_OAUTH_PREVIEW_ORIGIN: origin,
          AUTH_SECRET: "synthetic-only-app-qr-passkeys-fixture-key",
          AUTH_GITHUB_ID: "synthetic-qr-github-id",
          AUTH_GITHUB_SECRET: "synthetic-qr-github-secret",
          AUTH_MFA_PREVIEW_ENABLED: "true",
          AUTH_MFA_ENROLLMENT_PREVIEW_ENABLED: "true",
          AUTH_PASSKEY_PREVIEW_ENABLED: "true",
          AUTH_SESSION_MANAGEMENT_PREVIEW_ENABLED: "true",
          AUTH_ACCOUNT_LINKING_PREVIEW_ENABLED: "true",
          AUTH_ADMISSION_KEY: randomBytes(32).toString("base64url"),
          AUTH_TOTP_PREVIEW_KEY: randomBytes(32).toString("base64url"),
        },
        assets: {
          directory: fileURLToPath(new URL("dist/client/", root)),
          run_worker_first: config.assets.run_worker_first,
          routerConfig: {
            has_user_worker: true,
            static_routing: { user_worker: config.assets.run_worker_first },
          },
          assetConfig: { not_found_handling: config.assets.not_found_handling },
        },
        outboundService() {
          throw new Error("No external traffic in the QR/passkey test");
        },
      },
    ],
  }),
);

const post = (page, path, payload = {}, csrf = "") =>
  page.evaluate(
    async ({ path, payload, csrf }) => {
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
        body: JSON.stringify(payload),
      });
      return {
        status: response.status,
        data: response.headers.get("Content-Type")?.includes("application/json")
          ? await response.json()
          : null,
      };
    },
    { path: prefix + path, payload, csrf },
  );

function scanRenderedSvg(path, modules) {
  const side = (modules + 8) * 6;
  const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const match of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    const x = Number(match[1]) * 6,
      y = Number(match[2]) * 6;
    for (let dy = 0; dy < 6; dy++)
      for (let dx = 0; dx < 6; dx++) {
        const offset = ((y + dy) * side + x + dx) * 4;
        rgba[offset] = rgba[offset + 1] = rgba[offset + 2] = 0;
      }
  }
  return jsQR(rgba, side, side, { inversionAttempts: "dontInvert" })?.data;
}
function base32Decode(value) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let buffer = 0,
    bits = 0;
  const decoded = [];
  for (const char of value) {
    buffer = (buffer << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      decoded.push((buffer >> bits) & 255);
    }
    buffer &= (1 << bits) - 1;
  }
  return Buffer.from(decoded);
}
function totp(seed, period) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(period));
  const digest = createHmac("sha1", seed).update(counter).digest();
  return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fff_ffff) % 1_000_000).padStart(
    6,
    "0",
  );
}
async function credential(page, mode, options) {
  return page.evaluate(
    async ({ mode, options }) => {
      const decode = (input) =>
        Uint8Array.from(atob(input.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      const publicKey = {
        challenge: decode(options.challenge),
        timeout: 30000,
        ...(mode === "create"
          ? {
              rp: { id: "localhost", name: "Endless Codex" },
              user: {
                id: decode(options.userHandle),
                name: options.label,
                displayName: options.label,
              },
              authenticatorSelection: { residentKey: "required", userVerification: "required" },
              pubKeyCredParams: [{ type: "public-key", alg: -7 }],
              attestation: "none",
            }
          : { rpId: "localhost", userVerification: "required" }),
      };
      const result = await navigator.credentials[mode]({ publicKey });
      return result.toJSON();
    },
    { mode, options },
  );
}

let browser;
try {
  await mf.ready;
  const db = await mf.getD1Database("DB");
  const migrations = (await readdir(new URL("migrations/", root)))
    .filter((n) => /^\d+_.*\.sql$/.test(n))
    .sort();
  for (const filename of migrations) {
    const sql = (await read("migrations/" + filename)).replace(/^--.*$/gm, "");
    for (const statement of sql
      .split(";")
      .map((p) => p.trim())
      .filter(Boolean))
      await db.prepare(statement).run();
  }
  const salt = randomBytes(16);
  const hashed =
    "scrypt-v1$" +
    salt.toString("hex") +
    "$" +
    scryptSync(password, salt, 32, {
      N: 32768,
      r: 8,
      p: 3,
      maxmem: 48 * 1024 * 1024,
    }).toString("hex");
  const browserToken = randomBytes(32).toString("hex");
  const start = Date.now();
  await db.batch([
    db
      .prepare("INSERT INTO users(id,display_name) VALUES (?,'Local enrollment fixture')")
      .bind(userId),
    db
      .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)")
      .bind(userId, email, start),
    db
      .prepare(
        "INSERT INTO auth_password_credentials(user_id,password_hash,updated_at) VALUES(?,?,?)",
      )
      .bind(userId, hashed, start),
    db
      .prepare(
        "INSERT INTO auth_web_sessions(id,token_hash,user_id,created_at,expires_at) VALUES('fixture-before-enrollment',?,?,?,?)",
      )
      .bind(createHash("sha256").update(browserToken).digest("hex"), userId, start, start + 900000),
    ...["authEmailPassword", "authGitHub", "authPasskey", "authAccountLinking"].map((flag) =>
      db
        .prepare(
          "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) VALUES(?,1,1,?,'Synthetic browser fixture')",
        )
        .bind(flag, userId),
    ),
  ]);
  browser = await chromium.launch({ headless: true });
  const original = await browser.newContext();
  const page = await original.newPage();
  await original.addCookies([
    {
      name: "authjs.session-token",
      value: browserToken,
      url: origin,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await page.goto(origin + "/account/authenticator-preview", { waitUntil: "domcontentloaded" });
  const wrongCsrf = await post(page, "/mfa/enroll/start", { password });
  assert.equal(wrongCsrf.status, 403);
  await page.getByLabel("Confirm your password").fill(password);
  await page.getByRole("button", { name: "Set up authenticator" }).click();
  const svg = page.getByRole("img", { name: "Authenticator setup QR code" });
  await svg.waitFor();
  const encoded = scanRenderedSvg(
    await svg.locator("path").getAttribute("d"),
    Number(await svg.getAttribute("data-qr-size")),
  );
  assert.ok(encoded, "The independently scanned QR must be readable");
  const parsed = new URL(encoded);
  await page.getByText("Enter a setup key instead").click();
  const manual = await page.getByTestId("authenticator-manual-key").innerText();
  assert.equal(parsed.protocol, "otpauth:");
  assert.equal(parsed.host, "totp");
  assert.equal(parsed.searchParams.get("secret"), manual);
  assert.equal(parsed.searchParams.get("issuer"), "Endless Codex");
  assert.equal(parsed.searchParams.get("digits"), "6");
  assert.equal(parsed.searchParams.get("period"), "30");
  const seed = base32Decode(manual);
  const boundary = Date.now() % 30000;
  if (boundary > 28500) await new Promise((resolve) => setTimeout(resolve, 30100 - boundary));
  const prev = Math.floor(Date.now() / 30000) - 1;
  await page.getByLabel("Authenticator code").fill(totp(seed, prev));
  await page.getByRole("button", { name: "Confirm authenticator" }).click();
  await page.getByText(/Authenticator enabled/).waitFor();
  assert.equal(await svg.count(), 0);
  assert.ok(
    await db
      .prepare("SELECT revoked_at FROM auth_web_sessions WHERE id='fixture-before-enrollment'")
      .first("revoked_at"),
  );
  assert.ok(!(await original.cookies()).some((item) => item.name === "authjs.session-token"));
  console.log(
    "PASS: rendered QR scans independently, matches the manual key, and activates MFA only after an authenticator code",
  );

  const mfa = await post(page, "/mfa/password", { email, password });
  assert.equal(mfa.status, 202);
  const current = Math.floor(Date.now() / 30000);
  assert.equal(
    (
      await post(page, "/mfa/verify", {
        method: "authenticator",
        challenge: mfa.data.challenge,
        code: totp(seed, current),
      })
    ).status,
    204,
  );
  const cdp = await original.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  assert.equal((await post(page, "/passkey/register", { password })).status, 403);
  await page.goto(origin + "/account/passkey-preview", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Confirm your password to add a passkey").fill(password);
  await page.getByRole("button", { name: "Add passkey", exact: true }).click();
  await page.getByRole("button", { name: "Confirm new passkey" }).click();
  await page.getByText("Passkey added.", { exact: true }).waitFor();
  assert.ok(
    await db
      .prepare("SELECT confirmed_at FROM auth_passkeys WHERE user_id=?")
      .bind(userId)
      .first("confirmed_at"),
  );
  await original.clearCookies();
  const pk = await post(page, "/passkey/request");
  assert.equal(pk.status, 200);
  const wrongBrowser = await browser.newContext();
  const foreign = await wrongBrowser.newPage();
  await foreign.goto(origin + "/account/authenticator-preview", { waitUntil: "domcontentloaded" });
  const authored = {
    challenge: pk.data.challenge,
    credential: await credential(page, "get", pk.data),
  };
  assert.equal((await post(foreign, "/passkey/verify", authored)).status, 401);
  const first = await post(page, "/passkey/verify", authored);
  assert.equal(first.status, 202);
  assert.ok(!(await original.cookies()).some((item) => item.name === "authjs.session-token"));
  assert.equal((await post(page, "/passkey/verify", authored)).status, 401);
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await page.getByText(/Passkey accepted/).waitFor();
  assert.ok(!(await original.cookies()).some((item) => item.name === "authjs.session-token"));
  // A genuine adjacent step avoids waiting 30 seconds in this fixture.
  await page.getByLabel("Code", { exact: true }).fill(totp(seed, current + 1));
  await page.getByRole("button", { name: "Finish sign-in" }).click();
  await page.getByText("Signed in with your passkey and second factor.", { exact: true }).waitFor();
  assert.ok(
    (await original.cookies()).find((item) => item.name === "authjs.session-token")?.httpOnly,
  );
  const session = await page.evaluate(
    async (path) => (await fetch(path)).json(),
    prefix + "/session",
  );
  assert.equal(session.user.id, userId);
  await db
    .prepare(
      "INSERT INTO auth_provider_accounts(provider,provider_account_id,user_id,linked_at) VALUES('github','synthetic-qr-linked',?,?)",
    )
    .bind(userId, start)
    .run();
  await page.goto(origin + "/account/connections-preview", { waitUntil: "domcontentloaded" });
  await page.getByText("GitHub: Connected", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Disconnect GitHub", exact: true }).click();
  await page.getByLabel("Confirm your password").fill(password);
  await page.getByRole("button", { name: "Confirm disconnect" }).click();
  await page.getByText("GitHub disconnected.", { exact: true }).waitFor();
  await page.getByText("GitHub: Not connected", { exact: true }).waitFor();
  assert.equal(
    await db
      .prepare("SELECT action FROM auth_connection_events WHERE user_id=? AND provider='github'")
      .bind(userId)
      .first("action"),
    "unlinked",
  );
  console.log(
    "PASS: account screen lists only linked providers and disconnects after a fresh password and viable MFA fallback",
  );
  await page.goto(origin + "/account/sessions-preview", { waitUntil: "domcontentloaded" });
  await page.getByText("Current browser", { exact: true }).waitFor();
  assert.equal((await post(page, "/sessions/revoke-all", { password })).status, 403);
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await page.getByLabel("Confirm your password").fill(password);
  await page.getByLabel("Sign out all browsers and devices on my account").check();
  await page.getByRole("button", { name: "Confirm sign-out" }).click();
  await page.getByText("Signed out. Sign in again to manage sessions.", { exact: true }).waitFor();
  assert.ok(!(await original.cookies()).some((item) => item.name === "authjs.session-token"));
  assert.equal(
    await db
      .prepare(
        "SELECT count(*) AS active FROM auth_web_sessions WHERE user_id=? AND revoked_at IS NULL",
      )
      .bind(userId)
      .first("active"),
    0,
  );
  console.log(
    "PASS: authenticated session dashboard lists the current browser; confirmed logout-all revokes sessions and clears the cookie",
  );
  console.log(
    "PASS: app passkey enrollment, signed activation and replay protection work; passkey sign-in still requires MFA",
  );
} finally {
  await browser?.close();
  await mf.dispose();
}
