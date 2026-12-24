import assert from "node:assert/strict";
import { test } from "node:test";
import { Buffer } from "node:buffer";
import { createHash, createHmac } from "node:crypto";
import { mintStateSession } from "./r2-state-session.mjs";

const parent = { accessKeyId: "a".repeat(32), secretAccessKey: "b".repeat(64) };
const now = 1800000000;

test("mints fixed one-hour state-only sessions with separate exact prefixes", () => {
  for (const target of ["dev", "prod"]) {
    const creds = mintStateSession(target, parent, now);
    const session = Buffer.from(creds.AWS_SESSION_TOKEN, "base64").toString();
    assert.ok(session.startsWith("jwt/"));
    const jwt = session.slice(4);
    const [header, payload, sig] = jwt.split(".");
    const claim = JSON.parse(Buffer.from(payload, "base64url").toString());
    assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), {
      alg: "HS256",
      typ: "JWT",
    });
    assert.deepEqual(claim.paths, {
      prefixPaths: [`endless-codex/terraform/${target}/`],
      objectPaths: [],
    });
    assert.equal(claim.bucket, "sinless-industries");
    assert.equal(claim.scope, "object-read-write");
    assert.equal(claim.exp - claim.iat, 3600);
    assert.equal(claim.iss, parent.accessKeyId);
    assert.equal(
      sig,
      createHmac("sha256", parent.secretAccessKey)
        .update(`${header}.${payload}`)
        .digest("base64url"),
    );
    assert.equal(creds.AWS_SECRET_ACCESS_KEY, createHash("sha256").update(jwt).digest("hex"));
    assert.notEqual(creds.AWS_SECRET_ACCESS_KEY, parent.secretAccessKey);
  }
  assert.notEqual(
    mintStateSession("dev", parent, now).AWS_SESSION_TOKEN,
    mintStateSession("prod", parent, now).AWS_SESSION_TOKEN,
  );
});

test("fails closed on invalid target, parent and clock", () => {
  assert.throws(() => mintStateSession("staging", parent, now));
  assert.throws(() => mintStateSession("dev", { ...parent, secretAccessKey: "invalid" }, now));
  assert.throws(() => mintStateSession("dev", parent, -1));
});
