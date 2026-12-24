/** Local rehearsal only. No Cloudflare/API or actual transfer entrypoint. */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys=ON");
for (const file of readdirSync("migrations")
  .filter((x) => x.endsWith(".sql"))
  .sort())
  db.exec(readFileSync("migrations/" + file, "utf8").replaceAll("--> statement-breakpoint", ""));
const at = Date.now(),
  a = "operator-test-original",
  b = "operator-test-target",
  foreign = "operator-test-ineligible";
for (const id of [a, b, foreign]) {
  db.prepare("INSERT INTO users(id,display_name) VALUES(?,?)").run(id, id);
  db.prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)").run(
    id,
    id + "@example.test",
    at - 60000,
  );
  if (id !== foreign)
    db.prepare(
      "INSERT INTO auth_totp_factors(user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES(?,?,?,1,?,?,?,0)",
    ).run(id, id + "-factor", "b".repeat(96), at - 60000, at + 60000, at - 30000);
  db.prepare(
    "INSERT INTO auth_web_sessions(id,user_id,token_hash,created_at,expires_at,mfa_verified_factor_id) VALUES(?,?,?,?,?,?)",
  ).run(
    id + "-session",
    id,
    (id === a ? "a" : id === b ? "b" : "c").repeat(64),
    at - 1000,
    at + 600000,
    id === foreign ? null : id + "-factor",
  );
}
db.prepare("INSERT INTO staff_role_assignments(user_id,role,granted_at) VALUES(?,'owner',?)").run(
  a,
  at - 5000,
);
const active = () =>
  db
    .prepare("SELECT user_id FROM staff_role_assignments WHERE role='owner' AND revoked_at IS NULL")
    .all()
    .map((r) => r.user_id);
assert.throws(() =>
  db
    .prepare("INSERT INTO staff_role_assignments(user_id,role,granted_at) VALUES(?,'owner',?)")
    .run(b, at),
);
assert.throws(() =>
  db
    .prepare(
      "INSERT INTO staff_authorization_audit(id,actor_id,subject_id,next_role) VALUES('invalid',?,?, 'owner')",
    )
    .run(a, b),
);
assert.deepEqual(active(), [a]);
db.exec(
  "CREATE TABLE rehearsal_operator_audit(id TEXT PRIMARY KEY,previous_owner TEXT NOT NULL,next_owner TEXT NOT NULL,reason TEXT NOT NULL,recorded_at INTEGER NOT NULL)",
);
function rehearse(from, to, approval, forceFailure = false) {
  assert.equal(approval, true, "separate approval required");
  db.exec("BEGIN IMMEDIATE");
  try {
    assert.deepEqual(active(), [from]);
    assert.notEqual(from, to);
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM auth_identities i JOIN auth_totp_factors f ON f.user_id=i.user_id WHERE i.user_id=? AND i.email_verified_at IS NOT NULL AND f.confirmed_at IS NOT NULL",
        )
        .get(to).n,
      1,
    );
    db.prepare(
      "UPDATE staff_role_assignments SET revoked_at=? WHERE user_id=? AND role='owner' AND revoked_at IS NULL",
    ).run(at, from);
    if (forceFailure) throw Error("simulated interruption");
    db.prepare(
      "INSERT INTO staff_role_assignments(user_id,role,granted_at) VALUES(?,'owner',?) ON CONFLICT(user_id) DO UPDATE SET role='owner',granted_at=excluded.granted_at,revoked_at=NULL",
    ).run(to, at);
    db.prepare(
      "UPDATE auth_web_sessions SET revoked_at=? WHERE user_id IN (?,?) AND revoked_at IS NULL",
    ).run(at, from, to);
    db.prepare(
      "UPDATE auth_native_session_families SET revoked_at=? WHERE user_id IN (?,?) AND revoked_at IS NULL",
    ).run(at, from, to);
    db.prepare("INSERT INTO rehearsal_operator_audit VALUES(?,?,?,?,?)").run(
      "synthetic-approved",
      from,
      to,
      "Synthetic verified approval rehearsal",
      at,
    );
    assert.deepEqual(active(), [to]);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
assert.throws(() => rehearse(a, b, false));
assert.throws(() => rehearse(a, foreign, true));
assert.throws(() => rehearse(a, b, true, true));
assert.deepEqual(active(), [a]);
assert.equal(db.prepare("SELECT count(*) AS n FROM rehearsal_operator_audit").get().n, 0);
rehearse(a, b, true);
assert.deepEqual(active(), [b]);
assert.equal(
  db
    .prepare(
      "SELECT count(*) AS n FROM auth_web_sessions WHERE user_id IN (?,?) AND revoked_at IS NOT NULL",
    )
    .get(a, b).n,
  2,
);
assert.equal(db.prepare("SELECT count(*) AS n FROM rehearsal_operator_audit").get().n, 1);
assert.throws(() => rehearse(a, b, true));
assert.deepEqual(active(), [b]);
assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
console.log(
  "PASS: synthetic-only single Owner, in-app audit refusal, missing approval, missing MFA, rollback, atomic transition, revocation and audit; no real data touched.",
);
db.close();
