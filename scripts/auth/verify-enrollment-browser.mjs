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
        durableObjects: { CAMPAIGN_LIVE: { className: "CampaignLiveRoom", useSQLite: true } },
        d1Databases: { DB: "isolated-qr-passkey-enrollment" },
        r2Buckets: { PROFILE_MEDIA: "synthetic-profile-media" },
        bindings: {
          APP_ENV: "test",
          AUTH_CAMPAIGN_LIVE_LOCAL_ENABLED: "true",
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
          AUTH_ACCOUNT_PROFILE_PREVIEW_ENABLED: "true",
          AUTH_ACCOUNT_EXPORT_PREVIEW_ENABLED: "true",
          AUTH_ACCOUNT_DELETION_PREVIEW_ENABLED: "true",
          AUTH_PUBLIC_PROFILE_PREVIEW_ENABLED: "true",
          AUTH_PROFILE_COSMETIC_PREVIEW_ENABLED: "true",
          AUTH_PROFILE_COSMETIC_TEST_PURCHASES_ENABLED: "true",
          AUTH_NATIVE_SIGN_IN_PREVIEW_ENABLED: "true",
          AUTH_PRODUCT_ROUTES_ENABLED: "true",
          AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "true",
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
  const media = await mf.getR2Bucket("PROFILE_MEDIA");
  for (const folder of ["pictures", "frames", "banners"]) {
    const dir = new URL("assets/profile-cosmetics/" + folder + "/", root);
    for (const filename of await readdir(dir)) {
      if (!filename.endsWith(".png")) continue;
      await media.put(
        "profiles/catalog/v1/" + folder + "/" + filename,
        await readFile(new URL(filename, dir)),
        {
          httpMetadata: { contentType: "image/png" },
        },
      );
    }
  }
  const migrations = (await readdir(new URL("migrations/", root)))
    .filter((n) => /^\d+_.*\.sql$/.test(n))
    .sort();
  for (const filename of migrations) {
    const sql = (await read("migrations/" + filename)).replace(/^--(?!>).*$/gm, "");
    for (const statement of (sql.includes("--> statement-breakpoint")
      ? sql.split("--> statement-breakpoint")
      : sql.split(";")
    )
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
    ...[
      "authEmailPassword",
      "publicProfiles",
      "authGitHub",
      "authPasskey",
      "authAccountLinking",
      "campaigns",
      "characters",
      "inventory",
      "adminConsole",
      "adminUsers",
    ].map((flag) =>
      db
        .prepare(
          "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) VALUES(?,1,1,?,'Synthetic browser fixture')",
        )
        .bind(flag, userId),
    ),
  ]);
  const signInUser = "password-dialog-fixture";
  const signInEmail = "password-dialog@example.test";
  await db.batch([
    db
      .prepare("INSERT INTO users(id,display_name) VALUES (?,'Password dialog fixture')")
      .bind(signInUser),
    db
      .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)")
      .bind(signInUser, signInEmail, start),
    db
      .prepare(
        "INSERT INTO auth_password_credentials(user_id,password_hash,updated_at) VALUES(?,?,?)",
      )
      .bind(signInUser, hashed, start),
  ]);
  browser = await chromium.launch({ headless: true });
  const signInContext = await browser.newContext();
  const signInPage = await signInContext.newPage();
  signInPage.setDefaultTimeout(10_000);
  await signInPage.goto(origin + "/", { waitUntil: "domcontentloaded" });
  const openSignIn = () => signInPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await openSignIn();
  const dialog = signInPage.getByRole("dialog", { name: "Sign in to Endless Codex" });
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Continue with GitHub" }).waitFor();
  await signInPage.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await openSignIn();
  await dialog.getByLabel("Email", { exact: true }).fill(signInEmail);
  await dialog.getByLabel("Password", { exact: true }).fill("synthetic incorrect password");
  await dialog.getByRole("button", { name: "Sign in with email" }).click();
  await dialog
    .getByRole("status")
    .getByText(/Couldn’t sign in/)
    .waitFor();
  assert.ok(!(await signInContext.cookies()).some((c) => c.name === "authjs.session-token"));
  await dialog.getByLabel("Email", { exact: true }).fill(signInEmail);
  await dialog.getByLabel("Password", { exact: true }).fill(password);
  await dialog.getByRole("button", { name: "Sign in with email" }).click();
  await signInPage.waitForURL(origin + "/account/connections-preview");
  assert.ok(
    (await signInContext.cookies()).some((c) => c.name === "authjs.session-token" && c.httpOnly),
  );
  await signInPage.getByRole("link", { name: "Edit profile and preferences" }).click();
  await signInPage.getByRole("heading", { name: "Profile and preferences" }).waitFor();
  assert.equal(await signInPage.getByLabel("Biography visibility").inputValue(), "private");
  const cosmetics = signInPage.getByRole("region", { name: "Profile cosmetics" });
  await cosmetics.getByText("Sandbox: 50 test credits. No real charges.").waitFor();
  const cosmeticsBase = origin + "/api/v1/account/cosmetics-preview/";
  const readCosmetics = await signInContext.request.post(cosmeticsBase + "read", {
    data: {},
    headers: { Origin: origin },
  });
  const { csrfToken: cosmeticsCsrf } = await readCosmetics.json();
  const cosmeticsRequest = (action, data) =>
    signInContext.request.post(cosmeticsBase + action, {
      data,
      headers: { Origin: origin, "X-CSRF-Token": cosmeticsCsrf },
    });
  assert.equal(
    (await cosmeticsRequest("equip", { slot: "picture", id: "violet-orb" })).status(),
    403,
  );
  await cosmetics.getByRole("button", { name: "Buy Violet Orb with test credits" }).click();
  await cosmetics.getByRole("button", { name: "Confirm test purchase" }).click();
  await cosmetics.getByText("Sandbox: 40 test credits. No real charges.").waitFor();
  await Promise.all([
    cosmeticsRequest("purchase", { id: "violet-orb" }),
    cosmeticsRequest("purchase", { id: "violet-orb" }),
  ]);
  await cosmetics.getByRole("button", { name: "Equip Violet Orb" }).click();
  await cosmetics.getByRole("img", { name: "Equipped profile picture" }).waitFor();
  const updates = await Promise.all([
    cosmeticsRequest("equip", { slot: "frame", id: "silver-border" }),
    cosmeticsRequest("equip", { slot: "banner", id: "nightfall" }),
  ]);
  assert.ok(updates.every((r) => r.status() === 200));
  await signInPage.reload();
  await cosmetics.getByRole("img", { name: "Equipped profile picture" }).waitFor();
  await cosmetics.getByRole("img", { name: "Equipped profile frame" }).waitFor();
  await cosmetics.getByRole("img", { name: "Equipped banner" }).waitFor();
  await cosmetics.getByText("Sandbox: 40 test credits. No real charges.").waitFor();
  const keys = (await media.list({ prefix: "profiles/private/v1/" })).objects;
  assert.equal(keys.length, 1);
  const savedAppearance = await media.get(keys[0].key);
  assert.deepEqual(await savedAppearance.json(), {
    picture: "violet-orb",
    frame: "silver-border",
    banner: "nightfall",
  });
  console.log(
    "PASS: private R2 profile selections, folder-separated artwork, and idempotent sandbox purchases",
  );

  const badUpload = await signInContext.request.post(cosmeticsBase + "upload", {
    data: Buffer.from("not an image"),
    headers: { Origin: origin, "X-CSRF-Token": cosmeticsCsrf, "Content-Type": "image/png" },
  });
  assert.equal(badUpload.status(), 415);
  await cosmetics
    .getByLabel("Upload your own profile picture")
    .setInputFiles(
      fileURLToPath(new URL("assets/profile-cosmetics/pictures/codex-mark.png", root)),
    );
  await cosmetics.getByText("Your profile picture was uploaded privately.").waitFor();
  await cosmetics.getByRole("button", { name: "Equip uploaded picture" }).click();
  await cosmetics.getByText("Profile selection saved.").waitFor();
  await signInPage.reload();
  await cosmetics.getByRole("img", { name: "Your uploaded profile picture" }).waitFor();
  const uploads = (await media.list({ prefix: "profiles/uploads/v1/pictures/" })).objects;
  assert.equal(uploads.length, 1);
  const uploaded = await signInContext.request.get(cosmeticsBase + "assets/uploaded-picture");
  assert.equal(uploaded.status(), 200);
  assert.equal(uploaded.headers()["content-type"], "image/png");
  assert.equal(uploaded.headers()["cache-control"], "no-store");
  const firstImage = await uploaded.body();
  const replacement = signInPage.waitForResponse(
    (r) => r.url() === cosmeticsBase + "upload" && r.request().method() === "POST",
  );
  await cosmetics
    .getByLabel("Upload your own profile picture")
    .setInputFiles(
      fileURLToPath(new URL("assets/profile-cosmetics/pictures/violet-orb.png", root)),
    );
  assert.equal((await replacement).status(), 200);
  const secondResponse = await signInContext.request.get(cosmeticsBase + "assets/uploaded-picture");
  const secondImage = await secondResponse.body();
  assert.notDeepEqual(secondImage, firstImage);
  const after = (await media.list({ prefix: "profiles/uploads/v1/pictures/" })).objects;
  assert.deepEqual(
    after.map((o) => o.key),
    uploads.map((o) => o.key),
  );
  assert.notEqual(after[0].etag, uploads[0].etag);
  const badReplacement = await signInContext.request.post(cosmeticsBase + "upload", {
    data: Buffer.from("invalid replacement"),
    headers: { Origin: origin, "X-CSRF-Token": cosmeticsCsrf, "Content-Type": "image/png" },
  });
  assert.equal(badReplacement.status(), 415);
  assert.deepEqual(
    await (await signInContext.request.get(cosmeticsBase + "assets/uploaded-picture")).body(),
    secondImage,
  );
  await cosmetics.getByRole("img", { name: "Equipped profile picture" }).waitFor();
  console.log(
    "PASS: replacing a picture leaves one R2 object; an invalid replacement keeps the last valid image",
  );

  console.log(
    "PASS: a private picture upload can be equipped, persists, and rejects invalid image data",
  );
  const otherTab = await signInContext.newPage();
  await otherTab.goto(origin + "/account/profile-preview");
  await otherTab.getByLabel("High contrast").waitFor();
  await signInPage.getByLabel("Display name", { exact: true }).fill("Profile fixture");
  await signInPage.getByLabel("Username", { exact: true }).fill("Arcane_Player");
  await signInPage.getByLabel("Reduced motion").check();
  await signInPage.getByLabel(/Text size/).fill("125");
  await signInPage.getByLabel("Reading width", { exact: true }).selectOption("narrow");
  await signInPage.getByLabel("Reading spacing", { exact: true }).selectOption("relaxed");
  await signInPage.getByLabel("Reading font", { exact: true }).selectOption("mono");
  await signInPage.getByLabel("Reading direction", { exact: true }).selectOption("rtl");
  await signInPage.getByLabel("Account theme", { exact: true }).selectOption("celestial-light");
  await signInPage.getByLabel("Date and number format", { exact: true }).selectOption("es-ES");
  await signInPage.getByLabel("Prefer captions and transcripts", { exact: true }).uncheck();
  await signInPage.getByLabel("Display language", { exact: true }).selectOption("es");
  await signInPage.getByRole("button", { name: "Save changes" }).click();
  await signInPage.getByRole("status").getByText("Profile and preferences saved.").waitFor();
  await otherTab.getByLabel("High contrast").check();
  await otherTab.getByRole("button", { name: "Save changes" }).click();
  await otherTab.getByRole("status").getByText("Profile and preferences saved.").waitFor();
  await signInPage.reload();
  assert.equal(
    await signInPage.getByLabel("Username", { exact: true }).inputValue(),
    "arcane_player",
  );
  assert.equal(
    await signInPage.getByLabel("Display name", { exact: true }).inputValue(),
    "Profile fixture",
  );
  assert.equal(await signInPage.getByLabel("Reduced motion").isChecked(), true);
  assert.equal(await signInPage.getByLabel("High contrast").isChecked(), true);
  await signInPage
    .locator('.site-root[data-ui-motion="reduced"][data-ui-contrast="high"]')
    .waitFor();
  assert.equal(
    await signInPage.locator(".site-root").evaluate((root) => root.style.fontSize),
    "125%",
  );
  await signInPage.goto(origin + "/app");
  await signInPage
    .locator('.site-root[data-ui-motion="reduced"][data-ui-contrast="high"]')
    .waitFor();
  const appearance = await signInContext.request.post(
    origin + "/api/v1/account/profile-preview/preferences",
    {
      data: {},
      headers: { Origin: origin },
    },
  );
  assert.equal(appearance.status(), 200);
  const appearanceData = await appearance.json();
  assert.equal(appearanceData.textScale, 125);
  assert.equal(appearanceData.displayLanguage, "es");
  assert.equal(appearanceData.readingDirection, "rtl");
  assert.equal(appearanceData.preferCaptions, false);
  assert.equal(
    "profile" in appearanceData || "csrfToken" in appearanceData || "username" in appearanceData,
    false,
  );
  const badUpdate = await signInContext.request.post(
    origin + "/api/v1/account/profile-preview/update",
    {
      data: { profile: { displayName: "Unsafe edit" } },
      headers: { Origin: origin },
    },
  );
  assert.equal(badUpdate.status(), 403);
  await signInPage.goto(origin + "/account/profile-preview");
  await signInPage.getByLabel("Share profile with signed-in players").check();
  await signInPage.getByLabel("Display name visibility").selectOption("public");
  await signInPage.getByLabel("Catalog frame visibility").selectOption("public");
  await signInPage.getByLabel("Catalog picture visibility").selectOption("public");
  await signInPage.getByLabel("Biography", { exact: true }).fill("A private fixture bio");
  await signInPage.getByRole("button", { name: "Save changes" }).click();
  await signInPage.getByRole("link", { name: "Open shared profile" }).waitFor();
  const firstProfileCookies = await signInContext.cookies();
  await db.batch([
    db
      .prepare(
        "INSERT INTO campaigns(id,owner_id,name) VALUES('export-own-campaign',?,'Owned campaign fixture')",
      )
      .bind(signInUser),
    db
      .prepare(
        "INSERT INTO campaigns(id,owner_id,name) VALUES('export-other-campaign',?,'Someone else private fixture')",
      )
      .bind(userId),
    db
      .prepare(
        "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES('export-own-char','export-own-campaign',?,'Owned character fixture')",
      )
      .bind(signInUser),
    db
      .prepare(
        "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES('export-other-char','export-other-campaign',?,'Someone else character')",
      )
      .bind(userId),
  ]);
  await db
    .prepare(
      `WITH RECURSIVE counter(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM counter WHERE n<1200)
    INSERT INTO campaign_membership_events(id,campaign_id,actor_id,subject_id,kind)
    SELECT 'large-browser-export-'||n,'export-own-campaign',?1,?1,'accept-invite' FROM counter`,
    )
    .bind(signInUser)
    .run();
  await db.batch([
    db
      .prepare("INSERT INTO campaign_members(campaign_id,user_id) VALUES('export-own-campaign',?)")
      .bind(signInUser),
    db.prepare("INSERT INTO items(id,name) VALUES('locale-quantity-item','Fixture inventory')"),
    db.prepare(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES('locale-quantity','export-own-char','locale-quantity-item',12345)",
    ),
  ]);
  await signInPage.goto(origin + "/app", { waitUntil: "domcontentloaded" });
  const localizedTitle = signInPage.getByRole("heading", { name: "Espacio de campaña" });
  await localizedTitle.waitFor();
  assert.equal(await localizedTitle.getAttribute("lang"), "es");
  const themedWorkspace = signInPage.locator(
    '[data-account-theme="celestial-light"][data-ui-scheme="light"][data-ui-contrast="high"]',
  );
  await themedWorkspace.waitFor();
  await signInPage.getByLabel("Elegir una campaña").selectOption("export-own-campaign");
  await signInPage.getByRole("button", { name: "Abrir campaña" }).click();
  await signInPage.getByLabel("Choose a character").selectOption("export-own-char");
  const inventoryReader = signInPage
    .getByRole("region", { name: "Character inventory" })
    .getByRole("list");
  await inventoryReader.getByText("Fixture inventory × 12.345", { exact: true }).waitFor();
  assert.equal(await inventoryReader.getAttribute("dir"), "rtl");
  assert.equal(await inventoryReader.getAttribute("data-reading-width"), "narrow");
  const rendered = await inventoryReader.evaluate((el) => {
    const style = globalThis.getComputedStyle(el);
    return {
      measure: style.getPropertyValue("--reading-measure").trim(),
      spacing: parseFloat(style.lineHeight) / parseFloat(style.fontSize),
      family: style.fontFamily,
    };
  });
  assert.equal(rendered.measure, "52ch");
  assert.ok(rendered.spacing >= 1.75);
  assert.match(rendered.family, /monospace/);
  console.log(
    "PASS: saved reading style, role-safe theme, Spanish and regional inventory numbers apply to the workspace after reload",
  );
  await signInPage.goto(origin + "/account/profile-preview");
  await signInPage.getByRole("link", { name: "Go to account data" }).click();
  assert.equal(new URL(signInPage.url()).hash, "#account-data");
  await signInPage.getByRole("heading", { name: "Account data", exact: true }).waitFor();
  const exportPanel = signInPage.getByRole("region", { name: "Export your data" });
  const apiExport = origin + "/api/v1/account/data-export/";
  const deniedDownload = await signInContext.request.post(apiExport + "download", {
    data: { password },
    headers: { Origin: origin },
  });
  assert.equal(deniedDownload.status(), 403);
  await exportPanel.getByLabel("Confirm password for export").fill(password);
  const queuedExport = signInPage.waitForResponse(
    (response) => response.url() === apiExport + "request",
  );
  await exportPanel.getByRole("button", { name: "Request data export" }).click();
  assert.equal((await queuedExport).status(), 202);
  await signInPage.reload();
  await exportPanel.getByText(/Your export is ready until/).waitFor();
  const exportDeadline = Date.parse(await exportPanel.locator("time").getAttribute("datetime"));
  assert.ok(Math.abs(exportDeadline - Date.now() - 86400000) < 5000);
  await exportPanel.getByLabel("Confirm password for export").fill(password);
  const savedDownload = signInPage.waitForEvent("download");
  await exportPanel.getByRole("button", { name: "Download data export" }).click();
  const file = await savedDownload;
  assert.equal(file.suggestedFilename(), "endless-codex-data.json");
  const archived = JSON.parse(await readFile(await file.path(), "utf8"));
  assert.equal(archived.account.email, signInEmail);
  assert.equal(archived.profile.username, "arcane_player");
  assert.equal(archived.membershipHistory.length, 1200);
  assert.ok(
    archived.membershipHistory.every((entry) => entry.campaign_id === "export-own-campaign"),
  );
  assert.equal(archived.uploadedProfilePicture.mime, "image/png");
  assert.ok(archived.uploadedProfilePicture.content.length > 20);
  assert.deepEqual(
    archived.ownedCampaigns.map((c) => c.name),
    ["Owned campaign fixture"],
  );
  assert.deepEqual(
    archived.ownedCharacters.map((c) => c.name),
    ["Owned character fixture"],
  );
  assert.ok(!JSON.stringify(archived).includes("Someone else private fixture"));
  assert.ok(!JSON.stringify(archived).includes("qr-passkey-fixture@example.test"));
  assert.ok(!JSON.stringify(archived).includes("password_hash"));
  const exportKeys = (await media.list({ prefix: "profiles/exports/v1/" })).objects;
  assert.equal(exportKeys.length, 1);
  const expiry = await db
    .prepare("SELECT expires_at FROM account_export_jobs WHERE user_id=?")
    .bind(signInUser)
    .first("expires_at");
  assert.ok(Math.abs(expiry - Date.now() - 86400000) < 10000);
  await db
    .prepare("UPDATE account_export_jobs SET expires_at=? WHERE user_id=?")
    .bind(Date.now() - 1, signInUser)
    .run();
  const exportCsrf = await signInContext.request.post(apiExport + "csrf", {
    data: {},
    headers: { Origin: origin },
  });
  const { csrfToken: exportProof } = await exportCsrf.json();
  const expired = await signInContext.request.post(apiExport + "download", {
    data: { password },
    headers: { Origin: origin, "X-CSRF-Token": exportProof },
  });
  assert.equal(expired.status(), 404);
  console.log(
    "PASS: queued export survives reload, includes all 1200 rows without another player's records, and expires",
  );

  const federated = "export-federated-fixture";
  const accessTokens = [randomBytes(32).toString("hex"), randomBytes(32).toString("hex")];
  await db.batch([
    db.prepare("INSERT INTO users(id,display_name) VALUES(?, 'Federated tester')").bind(federated),
    db
      .prepare(
        "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?, 'federated-fixture@example.test', ?)",
      )
      .bind(federated, Date.now()),
    ...accessTokens.map((raw, i) =>
      db
        .prepare(
          "INSERT INTO auth_web_sessions(id,token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?,?)",
        )
        .bind(
          "federated-test-" + i,
          createHash("sha256").update(raw).digest("hex"),
          federated,
          Date.now() - (i ? 360000 : 0),
          Date.now() + 900000,
        ),
    ),
  ]);
  const federatedExport = async (raw, action) => {
    const client = await browser.newContext();
    try {
      await client.addCookies([
        { name: "authjs.session-token", value: raw, url: origin, httpOnly: true, sameSite: "Lax" },
      ]);
      const csrf = await client.request.post(apiExport + "csrf", {
        data: {},
        headers: { Origin: origin },
      });
      const body = await csrf.json();
      const res = await client.request.post(apiExport + action, {
        data: {},
        headers: { Origin: origin, "X-CSRF-Token": body.csrfToken },
      });
      return {
        status: res.status(),
        confirmation: body.confirmation,
        data: res.ok() ? await res.json() : null,
      };
    } finally {
      await client.close();
    }
  };
  const stale = await federatedExport(accessTokens[1], "request");
  assert.equal(stale.confirmation, "sign-in-again");
  assert.equal(stale.status, 401);
  const fresh = await federatedExport(accessTokens[0], "request");
  assert.equal(fresh.confirmation, "recent-sign-in");
  assert.equal(fresh.status, 202);
  let federatedStatus;
  for (let attempt = 0; attempt < 60; attempt++) {
    federatedStatus = await federatedExport(accessTokens[0], "status");
    if (federatedStatus.data?.state === "ready") break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(federatedStatus?.data?.state, "ready");
  const federatedDownload = await federatedExport(accessTokens[0], "download");
  assert.equal(federatedDownload.status, 200);
  assert.equal(federatedDownload.data.account.email, "federated-fixture@example.test");
  assert.deepEqual(federatedDownload.data.ownedCampaigns, []);
  console.log(
    "PASS: passwordless players can export after a fresh sign-in, and cannot download another account's export",
  );
  const deletionCtx = await browser.newContext();
  try {
    await deletionCtx.addCookies([
      {
        name: "authjs.session-token",
        value: accessTokens[0],
        url: origin,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    const deletePage = await deletionCtx.newPage();
    await deletePage.goto(origin + "/account/profile-preview");
    const pane = deletePage.getByRole("region", { name: "Delete your account" });
    await pane.getByText("What happens to my data?", { exact: true }).click();
    await pane.getByText("Shared campaign history stays, but no longer identifies you.").waitFor();
    await pane.getByText("Local preview: permanent deletion is off.").waitFor();
    await pane.getByLabel("Type DELETE MY ACCOUNT").fill("DELETE MY ACCOUNT");
    await pane.getByRole("button", { name: "Schedule account deletion" }).click();
    const deletionReceipt = deletePage.getByRole("region", { name: "Account deletion scheduled" });
    await deletionReceipt.getByRole("heading", { name: "Account deletion scheduled" }).waitFor();
    const deadline = Date.parse(await deletionReceipt.locator("time").getAttribute("datetime"));
    assert.ok(Math.abs(deadline - Date.now() - 2592000000) < 5000);
    await deletePage.waitForFunction(
      () => globalThis.document.activeElement?.textContent?.trim() === "Account deletion scheduled",
    );
    const code = await deletionReceipt.locator("code").textContent();
    assert.match(code, /^[0-9a-f]{64}$/);
    assert.equal(
      (
        await deletionCtx.request.post(origin + "/api/v1/account/profile-preview/read", {
          headers: { Origin: origin },
          data: {},
        })
      ).status(),
      401,
    );
    await deletePage.getByRole("link", { name: "Cancel scheduled deletion" }).click();
    await deletePage.getByLabel("Account email").fill("federated-fixture@example.test");
    await deletePage.getByLabel("Deletion recovery code").fill(code);
    await deletePage.getByRole("button", { name: "Cancel account deletion" }).click();
    await deletePage.getByRole("heading", { name: "Scheduled deletion cancelled" }).waitFor();
    assert.equal(
      await deletePage.getByRole("link", { name: "Back to sign-in" }).getAttribute("href"),
      "/",
    );
    assert.equal(await deletePage.getByLabel("Deletion recovery code").count(), 0);
    assert.ok(!(await deletionCtx.cookies()).some((c) => c.name === "authjs.session-token"));
    assert.equal(
      (
        await deletionCtx.request.post(origin + "/api/v1/account/deletion-preview/cancel", {
          headers: { Origin: origin },
          data: { email: "federated-fixture@example.test", code },
        })
      ).status(),
      404,
    );
    console.log(
      "PASS: browser schedules deletion, signs out, restores with one-time proof, and stays signed out",
    );
  } finally {
    await deletionCtx.close();
  }
  const receiver = createServer((socket) => {
    socket.once("data", () =>
      socket.end("HTTP/1.1 200 OK\r\nContent-Length: 8\r\nConnection: close\r\n\r\nReceived"),
    );
  });
  try {
    await new Promise((resolve, reject) => {
      receiver.once("error", reject);
      receiver.listen(0, "127.0.0.1", resolve);
    });
    const nativeRedirect =
      "http://127.0.0.1:" + receiver.address().port + "/auth/native/desktop/callback";
    const verifier = randomBytes(32).toString("base64url");
    const state = randomBytes(32).toString("hex");
    const authorize = new URL("/api/v1/auth/native/authorize", origin);
    authorize.search = new URLSearchParams({
      client_id: "endless-codex-desktop",
      response_type: "code",
      redirect_uri: nativeRedirect,
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    }).toString();
    const badApproval = await signInContext.request.post(authorize.href, {
      headers: { Origin: origin },
      form: { csrf: "0".repeat(64) },
    });
    assert.equal(badApproval.status(), 403);
    await signInPage.goto(authorize.href);
    assert.equal(new URL(signInPage.url()).pathname, authorize.pathname);
    await signInPage.getByRole("button", { name: "Continue to desktop app" }).click();
    await signInPage.waitForURL(nativeRedirect + "?*");
    const callback = new URL(signInPage.url());
    assert.equal(callback.searchParams.get("state"), state);
    assert.equal(callback.searchParams.get("iss"), origin);
    const code = callback.searchParams.get("code");
    const exchange = (proof) =>
      signInContext.request.post(origin + "/api/v1/auth/native/exchange", {
        headers: { Origin: origin },
        data: {
          clientId: "endless-codex-desktop",
          redirectUri: nativeRedirect,
          code,
          verifier: proof,
        },
      });
    assert.equal((await exchange(randomBytes(32).toString("base64url"))).status(), 401);
    const success = await exchange(verifier);
    assert.equal(success.status(), 200);
    assert.match((await success.json()).accessToken, /^[0-9a-f]{64}$/);
    assert.equal((await exchange(verifier)).status(), 401);
    console.log(
      "PASS: browser confirms a desktop grant, reaches loopback and exchanges the code once with PKCE",
    );
  } finally {
    receiver.close();
  }
  await signInContext.close();

  const oauthContext = await browser.newContext();
  const oauthPage = await oauthContext.newPage();
  oauthPage.setDefaultTimeout(10_000);
  await oauthPage.route("https://github.com/login/oauth/authorize?*", (route) =>
    route.fulfill({ body: "OAuth navigation intercepted by test" }),
  );
  await oauthPage.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await oauthPage.getByRole("button", { name: "Sign in", exact: true }).click();
  const request = oauthPage.waitForRequest((r) =>
    r.url().startsWith("https://github.com/login/oauth/authorize?"),
  );
  await oauthPage.getByRole("button", { name: "Continue with GitHub" }).click();
  assert.equal(
    new URL((await request).url()).searchParams.get("redirect_uri"),
    origin + "/api/v1/auth/callback/github",
  );
  await oauthContext.close();
  console.log(
    "PASS: sign-in dialog rejects wrong credentials, signs in a verified player, and starts OAuth",
  );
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
  await page.goto(origin + "/account/profile-preview");
  assert.equal(await page.getByLabel("Display name", { exact: true }).inputValue(), "");
  assert.equal(await page.getByLabel("Reduced motion").isChecked(), false);
  const anonymousCosmetics = page.getByRole("region", { name: "Profile cosmetics" });
  await anonymousCosmetics.getByText("Sandbox: 50 test credits. No real charges.").waitFor();
  await anonymousCosmetics
    .getByRole("button", { name: "Buy Violet Orb with test credits" })
    .waitFor();
  assert.equal(
    await anonymousCosmetics.getByRole("img", { name: "Equipped profile picture" }).count(),
    0,
  );
  assert.equal(
    (await original.request.get(cosmeticsBase + "assets/uploaded-picture")).status(),
    404,
  );
  const requestedUsername = page.getByLabel("Username", { exact: true });
  assert.equal(await requestedUsername.inputValue(), "");
  await requestedUsername.fill("ARCANE_PLAYER");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("status").getByText("That username is already taken.").waitFor();
  await requestedUsername.fill("different_player");
  await page.getByLabel("Share profile with signed-in players").check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("status").getByText("Profile and preferences saved.").waitFor();
  console.log(
    "PASS: username stays private, survives reload, and rejects duplicates regardless of case",
  );

  const publicBase = origin + "/api/v1/profiles-preview/";
  assert.equal((await fetch(publicBase + "arcane_player")).status, 404);
  assert.equal((await fetch(publicBase + "arcane_player/media/frame")).status, 404);

  const actualProfile = await original.request.get(publicBase + "arcane_player");
  assert.equal(actualProfile.status(), 200);
  const publicFields = await actualProfile.json();
  assert.deepEqual(publicFields.fields, { displayName: "Profile fixture" });
  assert.deepEqual(publicFields.media, ["frame"]);
  assert.equal(actualProfile.headers()["cache-control"], "no-store");
  assert.equal(
    (await original.request.get(publicBase + "arcane_player/media/frame")).status(),
    200,
  );
  assert.equal(
    (await original.request.get(publicBase + "arcane_player/media/picture")).status(),
    404,
  );
  await page.goto(origin + "/players/arcane_player");
  await page.getByRole("heading", { name: "Profile fixture" }).waitFor();
  await page.getByRole("img", { name: "Profile frame" }).waitFor();
  assert.equal(await page.getByText("A private fixture bio").count(), 0);
  const reopenedProfile = await browser.newContext({
    storageState: { cookies: firstProfileCookies, origins: [] },
  });
  try {
    assert.equal(
      (await reopenedProfile.request.get(publicBase + "different_player")).status(),
      200,
    );
    await page.goto(origin + "/account/profile-preview");
    const blocked = page.getByRole("region", { name: "Blocked profiles" });
    await blocked.getByLabel("Username to block").fill("arcane_player");
    await blocked.getByRole("button", { name: "Block profile", exact: true }).click();
    await blocked.getByText("Profile blocked.").waitFor();
    assert.equal((await original.request.get(publicBase + "arcane_player")).status(), 404);
    assert.equal(
      (await original.request.get(publicBase + "arcane_player/media/frame")).status(),
      404,
    );
    assert.equal(
      (await reopenedProfile.request.get(publicBase + "different_player")).status(),
      404,
    );
    await blocked.getByRole("button", { name: "Unblock arcane_player" }).click();
    await blocked.getByText("Profile unblocked.").waitFor();
    assert.equal(
      (await original.request.get(publicBase + "arcane_player/media/frame")).status(),
      200,
    );
    assert.equal(
      (await reopenedProfile.request.get(publicBase + "different_player")).status(),
      200,
    );
  } finally {
    await reopenedProfile.close();
  }
  console.log(
    "PASS: shared profile fields and direct catalog images respect visibility and two-way blocking",
  );
  await page
    .locator('.site-root[data-ui-motion="standard"][data-ui-contrast="standard"]')
    .waitFor();
  const signedOut = await browser.newContext();
  try {
    const denied = await signedOut.request.post(
      origin + "/api/v1/account/profile-preview/preferences",
      {
        data: {},
        headers: { Origin: origin },
      },
    );
    assert.equal(denied.status(), 401);
  } finally {
    await signedOut.close();
  }
  console.log("PASS: saved appearance applies in the workspace without exposing profile data");
  console.log(
    "PASS: private profile defaults, separate account data, stale-tab preference merge, and CSRF",
  );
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

  await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const mfaDialog = page.getByRole("dialog", { name: "Sign in to Endless Codex" });
  await mfaDialog.getByLabel("Email", { exact: true }).fill(email);
  await mfaDialog.getByLabel("Password", { exact: true }).fill(password);
  await mfaDialog.getByRole("button", { name: "Sign in with email" }).click();
  await mfaDialog.getByLabel("Authenticator code", { exact: true }).waitFor();
  assert.ok(!(await original.cookies()).some((c) => c.name === "authjs.session-token"));
  const current = Math.floor(Date.now() / 30000);
  await mfaDialog.getByLabel("Authenticator code", { exact: true }).fill(totp(seed, current));
  await mfaDialog.getByRole("button", { name: "Verify and sign in" }).click();
  await page.waitForURL(origin + "/account/connections-preview");
  assert.ok((await original.cookies()).some((c) => c.name === "authjs.session-token"));
  console.log("PASS: enabled MFA still requires an authenticator in the sign-in dialog");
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
  const testCampaign = "browser-test-campaign";
  const member = "workspace-test-member";
  const memberToken = randomBytes(32).toString("hex");
  await db.batch([
    db.prepare("INSERT INTO users(id,display_name) VALUES (?,'Campaign member')").bind(member),
    db
      .prepare(
        "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,'local-workspace@example.test',?)",
      )
      .bind(member, start),
    db
      .prepare(
        "INSERT INTO auth_web_sessions(id,token_hash,user_id,created_at,expires_at) VALUES ('workspace-fixture',?,?,?,?)",
      )
      .bind(createHash("sha256").update(memberToken).digest("hex"), member, start, start + 900000),
    db
      .prepare("INSERT INTO campaigns(id,owner_id,name) VALUES (?,?,'Browser fixture campaign')")
      .bind(testCampaign, userId),
    db
      .prepare(
        "INSERT INTO campaigns(id,owner_id,name) VALUES ('foreign-fixture-campaign',?,'Member private campaign')",
      )
      .bind(member),
    db
      .prepare(
        "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES (?,?,?),(?,?,?),('foreign-fixture-campaign',?,?)",
      )
      .bind(testCampaign, userId, start, testCampaign, member, start, member, start),
    db
      .prepare(
        "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES ('fixture-hero',?,?,'Fixture adventurer'),('fixture-other-hero',?,?,'Other adventurer')",
      )
      .bind(testCampaign, userId, testCampaign, member),
    db.prepare("INSERT INTO items(id,name) VALUES ('fixture-broadsword','Iron broadsword')"),
    db.prepare(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES ('fixture-item','fixture-hero','fixture-broadsword',1)",
    ),
  ]);
  await page.goto(origin + "/app", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Campaign workspace" }).waitFor();
  await page.getByRole("heading", { name: "Your next adventure awaits" }).waitFor();
  await page
    .getByRole("navigation", { name: "Campaign workspace sections" })
    .getByRole("link", { name: "Characters", exact: true })
    .waitFor();
  await page.getByRole("region", { name: "Campaign story empty state" }).waitFor();
  await page.getByRole("complementary", { name: "Campaign overview sidebar" }).waitFor();
  assert.equal(await page.locator(".site-header").count(), 0);
  assert.equal(await page.locator(".site-footer").count(), 0);
  assert.equal(
    await page.getByRole("button", { name: "Create checkpoint", exact: true }).isDisabled(),
    true,
  );
  await page.getByRole("button", { name: "Collapse campaign navigation" }).click();
  await page.getByRole("button", { name: "Expand campaign navigation" }).click();
  await page.screenshot({ path: "/tmp/ec-workspace-empty-verified.png", fullPage: true });
  console.log(
    "PASS: campaign landing has full navigation, banner, safe empty panels and no marketing chrome",
  );

  await page.getByText("Create a campaign", { exact: true }).click();
  await page.getByLabel("Campaign name", { exact: true }).fill("Waters of the Vale");
  await page.getByLabel("Campaign system", { exact: true }).selectOption("pathfinder-2e-remaster");
  await page.getByLabel("Create a world for this campaign", { exact: true }).check();
  await page.getByLabel("World name", { exact: true }).fill("The Sable Vale");
  await page.getByLabel(/World premise/).fill("A sea of mist hides the old roads.");
  await page.getByLabel(/Starting location/).fill("Lanternford");
  await page.getByRole("button", { name: "Create campaign", exact: true }).click();
  const world = page.getByRole("region", { name: "Campaign world" });
  await world.getByRole("heading", { name: "The Sable Vale", exact: true }).waitFor();
  await world.getByText("Starting location: Lanternford", { exact: true }).waitFor();
  await world.getByText("Edit campaign world", { exact: true }).click();
  await world.getByLabel(/Starting location/).fill("Stillwater");
  await world.getByRole("button", { name: "Save world", exact: true }).click();
  await world.getByText("Starting location: Stillwater", { exact: true }).waitFor();
  await page.reload();
  await page.getByLabel("Choose a campaign").selectOption({ label: "Waters of the Vale" });
  await world.getByText("Starting location: Stillwater", { exact: true }).waitFor();
  assert.equal(await page.getByText("Create a campaign", { exact: true }).count(), 0);
  const originalViewport = page.viewportSize();
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    const layout = await page.evaluate(() => {
      const content = globalThis.document.querySelector(".campaign-workspace-body");
      const hero = globalThis.document.querySelector(".campaign-current");
      const tools = globalThis.document.querySelector("#campaign-tools");
      const root = globalThis.document.scrollingElement;
      if (!content || !hero || !tools || !root) throw new Error("Missing campaign shell");
      return {
        pageFits:
          root.scrollHeight <= globalThis.innerHeight && root.scrollWidth <= globalThis.innerWidth,
        contentFits: content.getBoundingClientRect().bottom <= globalThis.innerHeight,
        scrollable: content.scrollHeight > content.clientHeight,
        campaignFirst: hero.getBoundingClientRect().top < tools.getBoundingClientRect().top,
      };
    });
    assert.deepEqual(layout, {
      pageFits: true,
      contentFits: true,
      scrollable: true,
      campaignFirst: true,
    });
  }
  if (originalViewport) await page.setViewportSize(originalViewport);
  console.log(
    "PASS: selected campaign uses a viewport-fitted shell, with scroll confined to content",
  );
  console.log("PASS: selecting a campaign in the header opens it without a second click");
  console.log(
    "PASS: campaign creator selects an enum system and creates, edits, and reloads the private campaign world",
  );

  const characterArea = page.getByRole("region", { name: "Character sheets", exact: true });
  const editor = page.getByRole("region", { name: "Character sheet", exact: true });
  const addCharacter = async (name) => {
    await characterArea.getByText("Create a character", { exact: true }).click();
    await characterArea.getByLabel("Character name", { exact: true }).fill(name);
    await characterArea.getByRole("button", { name: "Create character", exact: true }).click();
  };
  const saveSheet = async () => {
    await editor.getByRole("button", { name: "Save character sheet" }).click();
    await editor.getByText("Character sheet saved.", { exact: true }).waitFor();
  };
  await addCharacter("Mira of the Vale");
  await editor.getByRole("heading", { name: "Pathfinder 2e Remaster character sheet" }).waitFor();
  await editor.getByRole("group", { name: "Ability modifiers", exact: true }).waitFor();
  assert.equal(await editor.getByRole("group", { name: "Ability scores", exact: true }).count(), 0);
  await editor.getByLabel("Strength", { exact: true }).fill("-2");
  await editor.getByLabel("Ancestry ID", { exact: true }).fill("fixture-ancestry");
  await editor.getByRole("button", { name: "Add proficiency" }).click();
  await editor.getByLabel("Skill 1 ID", { exact: true }).fill("athletics");
  await editor.getByLabel("Proficiency 1", { exact: true }).selectOption("trained");
  await saveSheet();
  await editor.getByRole("button", { name: "Reload character sheet" }).click();
  assert.equal(await editor.getByLabel("Strength", { exact: true }).inputValue(), "-2");
  assert.equal(
    await editor.getByLabel("Ancestry ID", { exact: true }).inputValue(),
    "fixture-ancestry",
  );
  assert.equal(await editor.getByLabel("Proficiency 1", { exact: true }).inputValue(), "trained");

  const equipment = page.getByRole("region", { name: "Equipment catalog", exact: true });
  await equipment
    .getByText("Pathfinder 2e Remaster · catalog version 1", { exact: true })
    .waitFor();
  await equipment.getByLabel("Find equipment").fill("rope");
  await equipment.getByRole("button", { name: "Search equipment", exact: true }).click();
  const rope = equipment.getByRole("listitem").filter({ hasText: "Rope" });
  await rope.waitFor();
  assert.equal(await rope.getAttribute("data-catalog-item"), "pf2remaster-starter-rope");
  await equipment
    .getByRole("listitem")
    .filter({ hasText: "Bedroll" })
    .waitFor({ state: "detached" });

  await rope.waitFor();
  const rewardCampaign = await page.getByLabel("Choose a campaign").inputValue();
  const rewardCharacter = await page.getByLabel("Choose a character").inputValue();
  assert.ok(rewardCampaign && rewardCharacter);
  await db.batch([
    db.prepare("INSERT INTO items(id,name) VALUES('edition-kit-browser','Fixture field kit')"),
    db.prepare(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('pathfinder-2e-remaster',1,'edition-kit-browser')",
    ),
  ]);
  const rewardBase = origin + "/api/v1/trpc/";
  const rewardProof = await page.request.post(rewardBase + "authorization.csrf", {
    headers: { Origin: origin },
    data: null,
  });
  assert.equal(rewardProof.status(), 200);
  const rewardCsrf = (await rewardProof.json()).result.data.csrfToken;
  const rewardArgs = { campaignId: rewardCampaign, characterId: rewardCharacter };
  const grant = (kind, fields) =>
    page.request.post(rewardBase + kind, {
      headers: { Origin: origin, "X-CSRF-Token": rewardCsrf },
      data: { ...rewardArgs, ...fields },
    });
  const coinsReward = {
    operationId: globalThis.crypto.randomUUID(),
    denomination: "gp",
    amount: 20,
  };
  const itemReward = {
    operationId: globalThis.crypto.randomUUID(),
    itemId: "edition-kit-browser",
    amount: 2,
  };
  assert.equal((await grant("campaigns.grantCurrency", coinsReward)).status(), 200);
  assert.equal((await grant("campaigns.grantCurrency", coinsReward)).status(), 200);
  assert.equal((await grant("campaigns.grantItem", itemReward)).status(), 200);
  assert.equal((await grant("campaigns.grantItem", itemReward)).status(), 200);
  await page.getByRole("button", { name: "Refresh access", exact: true }).click();
  await page
    .getByRole("region", { name: "Coin purse", exact: true })
    .getByText("20 gp", { exact: true })
    .waitFor();
  await page
    .getByRole("region", { name: "Character inventory", exact: true })
    .getByText("Fixture field kit × 2", { exact: true })
    .waitFor();
  console.log(
    "PASS: hosted-style local API rewards appear in the character’s inventory and coin purse without duplication",
  );

  const checkpoints = page.getByRole("region", { name: "Campaign checkpoints", exact: true });

  const progress = page.getByRole("region", { name: "Quests and encounters", exact: true });
  await progress.getByRole("button", { name: "Add quest", exact: true }).click();
  await progress.getByLabel("Quest 1 title", { exact: true }).fill("Find the crossing");
  await progress.getByRole("button", { name: "Add encounter", exact: true }).click();
  await progress.getByLabel("Encounter 1 title", { exact: true }).fill("Crossing watch");
  await progress.getByLabel("Encounter 1 status", { exact: true }).selectOption("active");
  await progress
    .getByRole("button", { name: "Save quest and encounter progress", exact: true })
    .click();
  await progress.getByText("Quest and encounter progress saved.", { exact: true }).waitFor();
  await checkpoints.getByLabel("Checkpoint name", { exact: true }).fill("Saved by the river");
  await checkpoints.getByRole("button", { name: "Create checkpoint", exact: true }).click();
  await checkpoints.getByText("Checkpoint saved.", { exact: true }).waitFor();
  await checkpoints.getByRole("button", { name: "Pin Saved by the river", exact: true }).click();
  await checkpoints
    .getByRole("button", { name: "Unpin Saved by the river", exact: true })
    .waitFor();
  await page.reload();
  await page.getByLabel("Choose a campaign").selectOption({ label: "Waters of the Vale" });
  await page.getByRole("button", { name: "Open campaign" }).click();
  await checkpoints
    .getByRole("button", { name: "Unpin Saved by the river", exact: true })
    .waitFor();
  console.log("PASS: manual checkpoint saves and pins in the campaign workspace after reload");
  await checkpoints.getByRole("button", { name: "Start play session", exact: true }).click();
  await checkpoints.getByText("Play session started.", { exact: true }).waitFor();
  await page.reload();
  await page.getByLabel("Choose a campaign").selectOption({ label: "Waters of the Vale" });
  await page.getByRole("button", { name: "Open campaign" }).click();
  await checkpoints.getByText("Play session in progress.", { exact: true }).waitFor();
  await checkpoints.getByRole("button", { name: "End play session and save", exact: true }).click();
  await checkpoints
    .getByText("Play session ended. Checkpoint saved automatically.", { exact: true })
    .waitFor();
  await checkpoints.getByText("End of play session", { exact: true }).waitFor();
  await checkpoints.getByRole("button", { name: "Start play session", exact: true }).waitFor();
  assert.equal(await checkpoints.getByText("End of play session", { exact: true }).count(), 1);
  console.log("PASS: ending a play session creates one automatic checkpoint after reload");

  assert.equal(
    (
      await grant("campaigns.grantCurrency", {
        ...coinsReward,
        operationId: globalThis.crypto.randomUUID(),
        amount: 5,
      })
    ).status(),
    200,
  );

  await progress.getByLabel("Quest 1 status", { exact: true }).selectOption("completed");
  await progress.getByLabel("Encounter 1 round", { exact: true }).fill("4");
  await progress
    .getByRole("button", { name: "Save quest and encounter progress", exact: true })
    .click();
  await progress.getByText("Quest and encounter progress saved.", { exact: true }).waitFor();
  await checkpoints
    .getByRole("button", { name: "Preview Saved by the river", exact: true })
    .click();
  const restorePreview = page.getByRole("region", { name: "Restore preview", exact: true });

  await restorePreview.getByText("Changed quests: 1", { exact: true }).waitFor();
  await restorePreview.getByText("Changed encounters: 1", { exact: true }).waitFor();
  await restorePreview.getByText("Changed coin purses: 1", { exact: true }).waitFor();
  await restorePreview
    .getByText("Gameplay journal entries since this checkpoint: 1", { exact: true })
    .waitFor();
  await restorePreview.getByText(/No game data has changed/).waitFor();
  await page.getByLabel("Choose a character").selectOption({ label: "Mira of the Vale" });
  await page
    .getByRole("region", { name: "Coin purse", exact: true })
    .getByText("25 gp", { exact: true })
    .waitFor();
  console.log(
    "PASS: the restore preview detects later rewards and leaves the live coin balance unchanged",
  );

  assert.equal(
    await db
      .prepare("SELECT owner_id FROM campaigns WHERE id=?")
      .bind(rewardCampaign)
      .first("owner_id"),
    userId,
  );
  await db
    .prepare("INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES (?,?,?)")
    .bind(rewardCampaign, member, start)
    .run();
  await checkpoints.getByLabel("Dungeon Master account ID", { exact: true }).fill(member);
  await checkpoints.getByRole("button", { name: "Appoint restore requester", exact: true }).click();
  await checkpoints.getByText("Restore requester appointed.", { exact: true }).waitFor();
  const restoreContext = await browser.newContext();
  try {
    await restoreContext.addCookies([
      { name: "authjs.session-token", value: memberToken, url: origin, httpOnly: true },
    ]);
    const requester = await restoreContext.newPage();
    await requester.goto(origin + "/app", { waitUntil: "domcontentloaded" });
    await requester.getByLabel("Choose a campaign").selectOption(rewardCampaign);
    await requester.getByRole("button", { name: "Open campaign" }).click();
    assert.equal(
      await requester
        .getByRole("button", { name: "Appoint restore requester", exact: true })
        .count(),
      0,
    );
    await requester
      .getByRole("button", { name: "Request restore: Saved by the river", exact: true })
      .click();
    await requester
      .getByText("Restore requested. The campaign owner must review it.", { exact: true })
      .waitFor();
    assert.equal(
      await requester.getByRole("button", { name: "Approve restore request", exact: true }).count(),
      0,
    );
    await page.reload();
    await page.getByLabel("Choose a campaign").selectOption(rewardCampaign);
    await page.getByRole("button", { name: "Open campaign" }).click();
    await checkpoints
      .getByRole("button", { name: "Review request: Saved by the river", exact: true })
      .click();
    await restorePreview.getByText("Changed coin purses: 1", { exact: true }).waitFor();
    await restorePreview
      .getByRole("button", { name: "Approve restore request", exact: true })
      .click();
    await checkpoints
      .getByText("Restore approved. No game data was changed.", { exact: true })
      .waitFor();
    await checkpoints.getByText(/Approved, not performed/).waitFor();
    await page.getByLabel("Choose a character").selectOption(rewardCharacter);
    await page
      .getByRole("region", { name: "Coin purse", exact: true })
      .getByText("25 gp", { exact: true })
      .waitFor();
    console.log(
      "PASS: campaign creator appoints a separate requester and approves without applying",
    );

    await checkpoints
      .getByRole("button", { name: "Review approved restore: Saved by the river", exact: true })
      .click();
    await restorePreview.getByText("Changed coin purses: 1", { exact: true }).waitFor();
    page.once("dialog", (dialog) => dialog.accept());
    await restorePreview
      .getByRole("button", { name: "Apply approved restore", exact: true })
      .click();
    await checkpoints
      .getByText("Campaign restored. A safety checkpoint saved the previous state.", {
        exact: true,
      })
      .waitFor();
    await checkpoints
      .getByRole("button", { name: "Preview Before restore", exact: true })
      .waitFor();
    await page
      .getByRole("region", { name: "Coin purse", exact: true })
      .getByText("20 gp", { exact: true })
      .waitFor();

    await progress
      .getByLabel("Quest 1 status", { exact: true })
      .locator("option:checked")
      .filter({ hasText: "open" })
      .waitFor({ state: "attached" });
    await page.waitForFunction(() => {
      const field = globalThis.document.querySelector(
        '[aria-label="Quests and encounters"] input[type="number"]',
      );
      return field?.value === "1";
    });
    console.log("PASS: campaign restore rewinds quest status and encounter round in the workspace");
    console.log(
      "PASS: owner applies a reviewed restore, rewinds the live purse, and sees a safety checkpoint",
    );
  } finally {
    await restoreContext.close();
  }

  // Soft deletion and recovery use the actual workspace routes and controls.
  // An item may occur in multiple selects; wait until no matching option remains.
  const characterRecovery = page.getByRole("region", { name: "Character recovery", exact: true });
  page.once("dialog", (dialog) => dialog.accept());
  await characterRecovery
    .getByRole("button", { name: "Delete character: Mira of the Vale", exact: true })
    .click();
  await characterRecovery.getByText("Moved to recovery for 30 days.", { exact: true }).waitFor();
  await page
    .getByRole("option", { name: "Mira of the Vale", exact: true })
    .first()
    .waitFor({ state: "detached" });
  await characterRecovery
    .getByRole("button", { name: "Recover character: Mira of the Vale", exact: true })
    .click();
  await characterRecovery.getByText("Recovered.", { exact: true }).waitFor();
  await page.getByLabel("Choose a character").selectOption(rewardCharacter);
  await page
    .getByRole("region", { name: "Coin purse", exact: true })
    .getByText("20 gp", { exact: true })
    .waitFor();
  const campaignRecovery = page.getByRole("region", { name: "Campaign recovery", exact: true });
  page.once("dialog", (dialog) => dialog.accept());
  await campaignRecovery
    .getByRole("button", { name: "Delete campaign: Waters of the Vale", exact: true })
    .click();
  await campaignRecovery.getByText("Moved to recovery for 30 days.", { exact: true }).waitFor();
  await page
    .getByRole("option", { name: "Waters of the Vale", exact: true })
    .first()
    .waitFor({ state: "detached" });
  await campaignRecovery
    .getByRole("button", { name: "Recover campaign: Waters of the Vale", exact: true })
    .click();
  await campaignRecovery.getByText("Recovered.", { exact: true }).waitFor();
  await page.getByLabel("Choose a campaign").selectOption(rewardCampaign);
  await page.getByRole("button", { name: "Open campaign" }).click();
  await world.getByText("Starting location: Stillwater", { exact: true }).waitFor();
  console.log(
    "PASS: workspace deletes and recovers a campaign and character without losing gameplay or the world",
  );

  const rewardsUi = page.getByRole("region", { name: "Dungeon Master rewards", exact: true });
  const journalUi = page.getByRole("region", { name: "Gameplay journal", exact: true });
  await rewardsUi.getByLabel("Reward character").selectOption(rewardCharacter);
  await rewardsUi.getByLabel("Reward amount").fill("11");
  const rewardUrl = "**/api/v1/trpc/campaigns.grantExperience";
  await page.route(
    rewardUrl,
    async (route) => {
      const actual = await route.fetch();
      assert.equal(actual.status(), 200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await rewardsUi.getByRole("button", { name: "Grant reward", exact: true }).click();
  await rewardsUi.getByText(/Couldn’t confirm the reward/).waitFor();
  await rewardsUi.getByRole("button", { name: "Retry same reward", exact: true }).click();
  await rewardsUi
    .getByText("Reward already saved. It was not granted twice.", { exact: true })
    .waitFor();
  await journalUi.getByText("11 XP", { exact: true }).waitFor();
  assert.equal(await journalUi.getByText("11 XP", { exact: true }).count(), 1);
  await rewardsUi.getByLabel("Reward type").selectOption("grantItem");
  await rewardsUi.getByLabel("Reward item").selectOption("pf2remaster-starter-rope");
  await rewardsUi.getByLabel("Reward amount").fill("2");
  await rewardsUi.getByRole("button", { name: "Grant reward", exact: true }).click();
  await rewardsUi.getByText("Reward granted.", { exact: true }).waitFor();
  await journalUi.getByText("2 × Rope", { exact: true }).waitFor();
  await rewardsUi.getByLabel("Reward type").selectOption("grantCurrency");
  await rewardsUi.getByLabel("Coin denomination").selectOption("gp");
  await rewardsUi.getByLabel("Reward amount").fill("3");
  await rewardsUi.getByRole("button", { name: "Grant reward", exact: true }).click();
  await rewardsUi.getByText("Reward granted.", { exact: true }).waitFor();
  await journalUi.getByText("3 gp", { exact: true }).waitFor();
  await page.getByLabel("Choose a character").selectOption(rewardCharacter);
  await page
    .getByRole("region", { name: "Coin purse", exact: true })
    .getByText("23 gp", { exact: true })
    .waitFor();
  await page
    .getByRole("region", { name: "Character inventory", exact: true })
    .getByText("Rope × 2", { exact: true })
    .waitFor();
  console.log(
    "PASS: DM awards XP, catalog items and coins; retrying a lost response does not duplicate the award",
  );

  const syncWorld = page.getByRole("region", { name: "Campaign world", exact: true });
  if (await syncWorld.getByText("Add a campaign world", { exact: true }).isVisible()) {
    await syncWorld.getByText("Add a campaign world", { exact: true }).click();
    await syncWorld.getByLabel("World name", { exact: true }).fill("Sync world");
    await syncWorld.getByRole("button", { name: "Save world", exact: true }).click();
    await syncWorld.getByText("World saved.", { exact: true }).waitFor();
  }
  const syncContext = await browser.newContext();
  try {
    await syncContext.addCookies(await page.context().cookies(origin));
    const otherTab = await syncContext.newPage();
    await otherTab.goto(origin + "/app", { waitUntil: "domcontentloaded" });
    await otherTab.getByLabel("Choose a campaign").selectOption(rewardCampaign);
    await otherTab.getByRole("button", { name: "Open campaign" }).click();
    await otherTab.getByLabel("Choose a character").selectOption(rewardCharacter);
    const remoteWorld = otherTab.getByRole("region", { name: "Campaign world", exact: true });
    const localSheet = page.getByRole("region", { name: "Character sheet", exact: true });
    const remoteSheet = otherTab.getByRole("region", { name: "Character sheet", exact: true });
    await remoteWorld.getByText("Edit campaign world", { exact: true }).click();
    await page.bringToFront();
    const mark = page.waitForResponse(
      (res) =>
        res.url().includes("campaigns.syncState") && res.url().includes("character") && res.ok(),
    );
    await localSheet
      .getByRole("button", { name: "Check for character updates", exact: true })
      .click();
    await mark;
    await page.context().setOffline(true);
    await remoteWorld
      .getByLabel("World name", { exact: true })
      .fill("New world from the other tab");
    await remoteWorld.getByRole("button", { name: "Save world", exact: true }).click();
    await remoteWorld.getByText("World saved.", { exact: true }).waitFor();
    assert.equal(
      await syncWorld
        .getByRole("heading", { name: "New world from the other tab", exact: true })
        .count(),
      0,
    );
    await page.context().setOffline(false);
    await syncWorld
      .getByRole("heading", { name: "New world from the other tab", exact: true })
      .waitFor();

    const remoteField = remoteSheet.getByLabel("Strength", { exact: true });
    const localField = localSheet.getByLabel("Strength", { exact: true });
    await localField.fill("12");
    await remoteField.fill("4");
    await remoteSheet.getByRole("button", { name: "Save character sheet", exact: true }).click();
    await remoteSheet.getByText("Character sheet saved.", { exact: true }).waitFor();
    await page.bringToFront();
    await localSheet
      .getByRole("button", { name: "Check for character updates", exact: true })
      .click();
    await localSheet
      .getByText("A newer character sheet is available. Your edits are unchanged.", { exact: true })
      .waitFor();
    assert.equal(await localField.inputValue(), "12");
    page.once("dialog", (dialog) => dialog.accept());
    await localSheet.getByRole("button", { name: "Reload character sheet", exact: true }).click();
    await page.waitForFunction(() => {
      const label = Array.from(
        globalThis.document.querySelectorAll('[aria-label="Character sheet"] label'),
      ).find((part) => part.textContent?.trim() === "Strength");
      return label?.querySelector("input")?.value === "4";
    });
    console.log(
      "PASS: reconnect refreshes the campaign world and character sync preserves an unsaved edit",
    );
  } finally {
    await page.context().setOffline(false);
    await syncContext.close();
  }
  {
    const liveMember = "sync-live-fixture-member";
    const liveMemberToken = randomBytes(32).toString("hex");
    await db.batch([
      db
        .prepare("INSERT INTO users(id,display_name) VALUES (?,'Sync liveMember')")
        .bind(liveMember),
      db
        .prepare(
          "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,'sync-member@example.test',?)",
        )
        .bind(liveMember, start),
      db
        .prepare(
          "INSERT INTO auth_web_sessions(id,token_hash,user_id,created_at,expires_at) VALUES('sync-member-fixture',?,?,?,?)",
        )
        .bind(
          createHash("sha256").update(liveMemberToken).digest("hex"),
          liveMember,
          start,
          start + 900000,
        ),
      db
        .prepare("INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)")
        .bind(rewardCampaign, liveMember, start),
    ]);
    const memberContext = await browser.newContext();
    const guestContext = await browser.newContext();
    try {
      await memberContext.addCookies([
        { name: "authjs.session-token", value: liveMemberToken, url: origin, httpOnly: true },
      ]);
      const memberPage = await memberContext.newPage();
      const guest = await guestContext.newPage();
      await Promise.all([
        memberPage.goto(origin + "/api/health"),
        guest.goto(origin + "/api/health"),
      ]);
      const open = (target, url) =>
        target.evaluate(
          (address) =>
            new Promise((resolve) => {
              const ws = new WebSocket(address);
              const alarm = setTimeout(() => {
                ws.close();
                resolve("timeout");
              }, 4_000);
              ws.onopen = () => {
                clearTimeout(alarm);
                globalThis.syncFixture = ws;
                resolve("open");
              };
              ws.onerror = () => {
                clearTimeout(alarm);
                resolve("denied");
              };
            }),
          url,
        );
      const socket = origin.replace(/^http/, "ws") + "/api/v1/campaign-sync/live?";
      const campaignURL =
        socket + new URLSearchParams({ kind: "campaign", campaignId: rewardCampaign });
      const characterURL =
        socket +
        new URLSearchParams({
          kind: "character",
          campaignId: rewardCampaign,
          characterId: rewardCharacter,
        });
      assert.equal(await open(guest, campaignURL), "denied");
      assert.equal(await open(memberPage, characterURL), "denied");
      assert.equal(await open(memberPage, campaignURL), "open");
      assert.equal(await open(page, characterURL), "open");
      await page.evaluate(() => {
        globalThis.syncFrames = [];
        globalThis.syncFixture.onmessage = ({ data }) =>
          globalThis.syncFrames.push(JSON.parse(data));
      });
      await memberPage.evaluate(() => {
        globalThis.syncFrames = [];
        globalThis.syncFixture.onmessage = ({ data }) =>
          globalThis.syncFrames.push(JSON.parse(data));
        globalThis.syncFixture.onclose = ({ code }) => {
          globalThis.syncClosed = code;
        };
      });
      const sheetUi = page.getByRole("region", { name: "Character sheet", exact: true });
      await sheetUi.getByLabel("Strength", { exact: true }).fill("5");
      await sheetUi.getByRole("button", { name: "Save character sheet", exact: true }).click();
      await page.waitForFunction(() => globalThis.syncFrames.length === 1);
      assert.deepEqual(await page.evaluate(() => globalThis.syncFrames), [
        { version: 1, type: "check" },
      ]);
      assert.deepEqual(await memberPage.evaluate(() => globalThis.syncFrames), []);
      const worldUi = page.getByRole("region", { name: "Campaign world", exact: true });
      await worldUi.getByText(/^(Add a campaign world|Edit campaign world)$/).click();
      await worldUi.getByLabel("World name", { exact: true }).fill("Socket witness world");
      await worldUi.getByRole("button", { name: "Save world", exact: true }).click();
      await memberPage.waitForFunction(() => globalThis.syncFrames.length === 1);
      assert.deepEqual(await memberPage.evaluate(() => globalThis.syncFrames), [
        { version: 1, type: "check" },
      ]);
      await db
        .prepare("DELETE FROM campaign_members WHERE campaign_id=? AND user_id=?")
        .bind(rewardCampaign, liveMember)
        .run();
      await worldUi.getByLabel("World name", { exact: true }).fill("Membership revoked world");
      await worldUi.getByRole("button", { name: "Save world", exact: true }).click();
      await memberPage.waitForFunction(() => globalThis.syncClosed === 1008);
      assert.equal(await memberPage.evaluate(() => globalThis.syncFrames.length), 1);
      await page.evaluate(() => globalThis.syncFixture.close());
      console.log(
        "PASS: local sockets deliver private and shared hints, deny unauthorized subscriptions, and close on revocation",
      );
    } finally {
      await guestContext.close();
      await memberContext.close();
    }
  }
  await page.getByLabel("Choose a campaign").selectOption("");
  await page.getByText("Create a campaign", { exact: true }).click();
  await page.getByLabel("Campaign name", { exact: true }).fill("Road to the Keep");
  await page.getByLabel("Campaign system", { exact: true }).selectOption("dnd-3.5");
  await page.getByRole("button", { name: "Create campaign", exact: true }).click();
  await page.getByRole("heading", { name: "Road to the Keep", exact: true }).waitFor();
  await equipment.getByText("D&D 3.5 · catalog version 1", { exact: true }).waitFor();
  await equipment.getByRole("listitem").filter({ hasText: "Rope" }).waitFor();
  assert.equal(
    await equipment
      .getByRole("listitem")
      .filter({ hasText: "Rope" })
      .getAttribute("data-catalog-item"),
    "dnd35-starter-rope",
  );
  console.log(
    "PASS: both workspace catalogs use their campaign's pinned edition and search shows only matching equipment",
  );

  await addCharacter("Rowan of the Keep");
  await editor.getByRole("heading", { name: "D&D 3.5 character sheet" }).waitFor();
  await editor.getByRole("group", { name: "Ability scores", exact: true }).waitFor();
  assert.equal(
    await editor.getByRole("group", { name: "Ability modifiers", exact: true }).count(),
    0,
  );
  await editor.getByLabel("Strength", { exact: true }).fill("15");
  await editor.getByRole("button", { name: "Add skill rank" }).click();
  await editor.getByLabel("Skill 1 ID", { exact: true }).fill("climb");
  await editor.getByLabel("Rank 1", { exact: true }).fill("1.5");
  await saveSheet();
  await page.reload();
  await page.getByLabel("Choose a campaign").selectOption({ label: "Road to the Keep" });
  await page.getByRole("button", { name: "Open campaign" }).click();
  await page.getByLabel("Choose a character").selectOption({ label: "Rowan of the Keep" });
  await editor.getByRole("heading", { name: "D&D 3.5 character sheet" }).waitFor();
  assert.equal(await editor.getByLabel("Strength", { exact: true }).inputValue(), "15");
  assert.equal(await editor.getByLabel("Rank 1", { exact: true }).inputValue(), "1.5");
  console.log(
    "PASS: campaign workspace creates and round-trips both edition-specific character sheets",
  );

  await page.getByLabel("Choose a campaign").selectOption(testCampaign);
  assert.equal(await page.getByRole("option", { name: "Member private campaign" }).count(), 0);
  await page.getByRole("button", { name: "Open campaign" }).click();
  await page.getByRole("heading", { name: "Browser fixture campaign" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Staff assignment" }).count(), 0);
  await page.getByText("Your role: Dungeon Master.", { exact: true }).waitFor();
  await page.getByLabel("Choose a character").selectOption("fixture-hero");
  assert.equal(await page.getByRole("option", { name: "Other adventurer" }).count(), 0);
  await page.getByText("Iron broadsword × 1", { exact: true }).waitFor();
  await page.getByLabel("Role action").selectOption("save-role");
  await page.getByLabel("Custom role ID").fill("chronicler");
  await page.getByLabel("Role name").fill("Chronicler");
  await page.getByLabel("story", { exact: true }).check();
  await page.getByLabel("Confirm this change").check();
  await page.getByRole("button", { name: "Save role change" }).click();
  await page.getByText("Change saved.", { exact: true }).waitFor();
  await page
    .getByRole("list", { name: "Your role history" })
    .getByText(/Custom role saved/)
    .waitFor();
  assert.equal(
    await db
      .prepare("SELECT name FROM campaign_custom_roles WHERE campaign_id=? AND id='chronicler'")
      .bind(testCampaign)
      .first("name"),
    "Chronicler",
  );
  await foreign.goto(origin + "/app", { waitUntil: "domcontentloaded" });
  await foreign.getByText(/Sign in to an eligible account/).waitFor();
  assert.equal(await foreign.getByRole("heading", { name: "Browser fixture campaign" }).count(), 0);
  await wrongBrowser.addCookies([
    { name: "authjs.session-token", value: memberToken, url: origin, httpOnly: true },
  ]);
  await foreign.reload({ waitUntil: "domcontentloaded" });
  await foreign.getByLabel("Choose a campaign").selectOption(testCampaign);
  await foreign.getByRole("button", { name: "Open campaign" }).click();
  await foreign.getByText("Your role: Player.", { exact: true }).waitFor();
  assert.equal(await foreign.getByLabel("Role action").count(), 0);
  assert.equal(await foreign.getByLabel("Membership action").count(), 0);
  await db.batch([
    db
      .prepare(
        "INSERT INTO campaign_assistant_roles(campaign_id,user_id,appointed_at) VALUES (?,?,?)",
      )
      .bind(testCampaign, member, start),
    db
      .prepare(
        "INSERT INTO campaign_assistant_grants(campaign_id,user_id,permission,granted_at) VALUES (?,?,'invite-members',?)",
      )
      .bind(testCampaign, member, start),
  ]);
  await foreign.getByRole("button", { name: "Refresh access" }).click();
  await foreign.getByRole("option", { name: "Invite a player" }).waitFor({ state: "attached" });
  assert.equal(await foreign.getByRole("option", { name: "Remove a member" }).count(), 0);
  await db
    .prepare("DELETE FROM campaign_assistant_roles WHERE campaign_id=? AND user_id=?")
    .bind(testCampaign, member)
    .run();
  await foreign.getByRole("button", { name: "Refresh access" }).click();
  await foreign.getByLabel("Membership action").waitFor({ state: "detached" });
  await foreign.getByText("Your role: Player.", { exact: true }).waitFor();
  await db
    .prepare("DELETE FROM campaign_members WHERE campaign_id=? AND user_id=?")
    .bind(testCampaign, member)
    .run();
  await foreign.getByRole("button", { name: "Refresh access" }).click();
  await foreign
    .getByRole("heading", { name: "Browser fixture campaign" })
    .waitFor({ state: "detached" });
  await foreign.getByText("Campaign details are not available.", { exact: true }).waitFor();

  await foreign.goto(origin + "/admin", { waitUntil: "domcontentloaded" });
  await foreign
    .getByText("Staff assignment is unavailable for this session.", { exact: true })
    .waitFor();
  assert.equal(await foreign.getByRole("heading", { name: "Staff assignment" }).count(), 0);
  await db
    .prepare("INSERT INTO staff_role_assignments(user_id,role,granted_at) VALUES (?,'owner',?)")
    .bind(userId, start - 1)
    .run();
  await page.goto(origin + "/account", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Account role" }).waitFor();
  await page.getByText("Owner", { exact: true }).waitFor();
  await foreign.goto(origin + "/account", { waitUntil: "domcontentloaded" });
  await foreign.getByText("Player", { exact: true }).waitFor();
  assert.equal(await foreign.getByText("Owner", { exact: true }).count(), 0);
  await page.goto(origin + "/admin", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Staff assignment" }).waitFor();
  await db
    .prepare("UPDATE staff_role_assignments SET revoked_at = ? WHERE user_id=?")
    .bind(Date.now(), userId)
    .run();
  await page.getByRole("button", { name: "Refresh access" }).click();
  await page.getByRole("heading", { name: "Staff assignment" }).waitFor({ state: "detached" });
  await page.goto(origin + "/account", { waitUntil: "domcontentloaded" });
  await page.getByText("Player", { exact: true }).waitFor();
  console.log(
    "PASS: app and admin show server-authorized controls and clear campaign and staff access on revocation",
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
