/* global document */
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const { build } = wranglerRequire("esbuild");
const root = new URL("../../", import.meta.url);
const config = JSON.parse(
  await readFile(new URL("dist/endless_codex/wrangler.json", root), "utf8"),
);
const { outputFiles } = await build({
  bundle: true,
  entryPoints: [fileURLToPath(new URL("./mfa-browser-fixture.ts", import.meta.url))],
  alias: { "@": fileURLToPath(new URL("src/", root)) },
  external: ["node:*"],
  format: "esm",
  target: "es2022",
  write: false,
});
const port = await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const address = probe.address();
    if (!address || typeof address === "string") return reject(new Error("No local test port"));
    probe.close((error) => (error ? reject(error) : resolve(address.port)));
  });
});
const origin = "http://localhost:" + port;
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port,
    cf: false,
    workers: [
      {
        name: "isolated-mfa-browser-test",
        script: outputFiles[0].text,
        modules: true,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        d1Databases: { DB: "mfa-browser-local-only" },
        bindings: {
          ORIGIN: origin,
          ENABLE_SYNTHETIC_FIXTURE: "true",
          SEED_KEY: randomBytes(32).toString("base64"),
        },
        outboundService() {
          throw new Error("External network disabled for the MFA fixture");
        },
      },
    ],
  }),
);

const code = (seed, now) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30_000)));
  const mac = createHmac("sha1", Buffer.from(seed)).update(counter).digest();
  return String((mac.readUInt32BE(mac.at(-1) & 15) & 0x7fff_ffff) % 1_000_000).padStart(6, "0");
};
const setup = (path, payload) =>
  fetch(origin + "/fixture/" + path, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
const browserPost = (page, path, payload = {}, bearer = "") =>
  page.evaluate(
    async ({ path, payload, bearer }) => {
      const response = await fetch("/fixture/" + path, {
        method: "POST",
        headers: bearer
          ? { "Content-Type": "application/json", Authorization: "Bearer " + bearer }
          : { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      return {
        status: response.status,
        json: response.headers.get("Content-Type")?.includes("application/json")
          ? await response.json()
          : null,
        detail: response.status >= 500 ? (await response.clone().text()).slice(0, 500) : undefined,
      };
    },
    { path, payload, bearer },
  );

let browser;
try {
  await mf.ready;
  const db = await mf.getD1Database("DB");
  const folder = new URL("migrations/", root);
  const migrations = (await readdir(folder)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort();
  for (const name of migrations) {
    const sql = (await readFile(new URL(name, folder), "utf8")).replace(/^--(?!>).*$/gm, "");
    for (const statement of (sql.includes("--> statement-breakpoint")
      ? sql.split("--> statement-breakpoint")
      : sql.split(";")
    )
      .map((part) => part.trim())
      .filter(Boolean)) {
      await db.prepare(statement).run();
    }
  }
  const enrolled = await setup("enroll", {});
  assert.equal(enrolled.status, 200);
  const { seed, userId, factorId, at } = await enrolled.json();
  assert.equal(
    (await setup("confirm", { userId, factorId, at, code: code(seed, at) })).status,
    204,
  );

  browser = await chromium.launch({ headless: true });
  const original = await browser.newContext();
  const other = await browser.newContext();
  const page = await original.newPage();
  const otherPage = await other.newPage();
  await Promise.all([page.goto(origin), otherPage.goto(origin)]);
  assert.equal((await browserPost(page, "session")).status, 401);
  assert.equal(
    (
      await browserPost(page, "start", {
        email: "mfa-browser@example.test",
        password: "synthetic incorrect browser password",
      })
    ).status,
    401,
  );
  const started = await browserPost(page, "start", {
    email: "mfa-browser@example.test",
    password: "synthetic only browser password",
  });
  assert.equal(started.status, 200);
  const challenge = started.json.challenge;
  assert.ok((await original.cookies()).find((cookie) => cookie.name === "fixture-mfa")?.httpOnly);
  assert.ok(!(await page.evaluate(() => document.cookie)).includes("fixture-mfa"));

  const payload = { challenge, code: code(seed, Date.now()) };
  assert.equal((await browserPost(otherPage, "complete", payload)).status, 401);
  const attempts = await Promise.all([
    browserPost(page, "complete", payload),
    browserPost(page, "complete", payload),
  ]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [204, 401]);
  assert.equal((await browserPost(page, "session")).status, 204);
  assert.equal((await browserPost(otherPage, "session")).status, 401);
  assert.equal((await browserPost(page, "complete", payload)).status, 401);
  assert.ok(
    (await original.cookies()).find((cookie) => cookie.name === "fixture-session")?.httpOnly,
  );
  const pkce = randomBytes(32).toString("base64url");
  const nativeChallenge = createHash("sha256").update(pkce).digest("base64url");
  const nativeGrant = await browserPost(page, "native/issue", { challenge: nativeChallenge });
  assert.equal(nativeGrant.status, 200);
  const nativeProof = { code: nativeGrant.json.code, verifier: pkce };
  assert.equal(
    (await browserPost(otherPage, "native/redeem", { ...nativeProof, verifier: nativeChallenge }))
      .status,
    401,
  );
  const nativeTokens = await browserPost(otherPage, "native/redeem", nativeProof);
  assert.equal(nativeTokens.status, 200);
  assert.equal((await browserPost(otherPage, "native/redeem", nativeProof)).status, 401);
  const firstNative = nativeTokens.json;
  assert.equal(
    (await browserPost(otherPage, "native/session", {}, firstNative.accessToken)).status,
    204,
  );
  const rotatedNative = await browserPost(otherPage, "native/refresh", {
    refreshToken: firstNative.refreshToken,
  });
  assert.equal(rotatedNative.status, 200);
  assert.equal(
    (await browserPost(otherPage, "native/session", {}, firstNative.accessToken)).status,
    401,
  );
  assert.equal(
    (await browserPost(otherPage, "native/session", {}, rotatedNative.json.accessToken)).status,
    204,
  );
  assert.equal(
    (await browserPost(otherPage, "native/refresh", { refreshToken: firstNative.refreshToken }))
      .status,
    401,
  );
  assert.equal(
    (await browserPost(otherPage, "native/session", {}, rotatedNative.json.accessToken)).status,
    401,
  );
  console.log(
    "PASS: isolated Worker exchanges S256 codes once, rotates native bearer tokens, and revokes on reuse",
  );

  const devtools = await original.newCDPSession(page);
  await devtools.send("WebAuthn.enable");
  const virtual = await devtools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const registration = await browserPost(page, "passkey/registration", {
    password: "synthetic only browser password",
  });
  assert.equal(registration.status, 200, registration.detail);
  const credential = await page.evaluate(async ({ challenge, userHandle, label }) => {
    const decode = (str) =>
      Uint8Array.from(atob(str.replace(/-/g, "+").replace(/_/g, "/")), (char) =>
        char.charCodeAt(0),
      );
    const passkey = await navigator.credentials.create({
      publicKey: {
        challenge: decode(challenge),
        rp: { name: "Endless Codex", id: "localhost" },
        user: { name: label, displayName: label, id: decode(userHandle) },
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        timeout: 30000,
        attestation: "none",
      },
    });
    return passkey.toJSON();
  }, registration.json);
  const staged = await browserPost(page, "passkey/stage", {
    challenge: registration.json.challenge,
    credential,
  });
  assert.equal(staged.status, 200);
  assert.equal(
    (
      await browserPost(page, "passkey/stage", {
        challenge: registration.json.challenge,
        credential,
      })
    ).status,
    401,
  );

  const getAssertion = (challenge) =>
    page.evaluate(async (challenge) => {
      const decode = (value) =>
        Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) =>
          char.charCodeAt(0),
        );
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: decode(challenge),
          rpId: "localhost",
          userVerification: "required",
          timeout: 30000,
        },
      });
      return assertion.toJSON();
    }, challenge);
  const proofOfPossession = await getAssertion(staged.json.challenge);
  const activation = { challenge: staged.json.challenge, credential: proofOfPossession };
  assert.equal((await browserPost(page, "passkey/activate", activation)).status, 204);
  assert.equal((await browserPost(page, "passkey/activate", activation)).status, 401);
  const assertionRequest = await browserPost(page, "passkey/request");
  assert.equal(assertionRequest.status, 200);
  const signed = await getAssertion(assertionRequest.json.challenge);
  const passkeyProof = { challenge: assertionRequest.json.challenge, credential: signed };
  assert.equal((await browserPost(otherPage, "passkey/verify", passkeyProof)).status, 401);
  const concurrentProof = await Promise.all([
    browserPost(page, "passkey/verify", passkeyProof),
    browserPost(page, "passkey/verify", passkeyProof),
  ]);
  assert.deepEqual(concurrentProof.map(({ status }) => status).sort(), [204, 401]);
  const replayRequest = await browserPost(page, "passkey/request");
  assert.equal(
    (
      await browserPost(page, "passkey/verify", {
        ...passkeyProof,
        challenge: replayRequest.json.challenge,
      })
    ).status,
    401,
  );
  await devtools.send("WebAuthn.removeVirtualAuthenticator", {
    authenticatorId: virtual.authenticatorId,
  });
  console.log(
    "PASS: virtual authenticator creates, activates and verifies a real passkey on the isolated Worker, without accepting replay",
  );

  const issued = await browserPost(page, "recovery-codes");
  assert.equal(issued.status, 200);
  assert.equal(issued.json.codes.length, 10);
  const recoveryPassword = {
    email: "mfa-browser@example.test",
    password: "synthetic only browser password",
  };
  const recoveryStart = await browserPost(otherPage, "start", recoveryPassword);
  assert.equal(recoveryStart.status, 200);
  const backup = { challenge: recoveryStart.json.challenge, code: issued.json.codes[0] };
  assert.equal((await browserPost(page, "complete-recovery", backup)).status, 401);
  const recoveryAttempts = await Promise.all([
    browserPost(otherPage, "complete-recovery", backup),
    browserPost(otherPage, "complete-recovery", backup),
  ]);
  assert.deepEqual(recoveryAttempts.map(({ status }) => status).sort(), [204, 401]);
  assert.equal((await browserPost(otherPage, "session")).status, 204);
  assert.equal((await browserPost(otherPage, "recovery-codes")).status, 401);
  const fresh = await browserPost(otherPage, "start", recoveryPassword);
  assert.equal(fresh.status, 200);
  assert.equal(
    (
      await browserPost(otherPage, "complete-recovery", {
        ...backup,
        challenge: fresh.json.challenge,
      })
    ).status,
    401,
  );
  console.log(
    "PASS: Chromium uses a recovery code once and cannot rotate codes without authenticator verification",
  );
  console.log(
    "PASS: isolated Worker, D1 and Chromium enforce browser-bound MFA and exactly one session",
  );
} finally {
  await browser?.close();
  await mf.dispose();
}
