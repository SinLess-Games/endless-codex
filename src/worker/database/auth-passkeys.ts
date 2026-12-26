import { authTokenPattern, hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import {
  inspectPasskeyRegistration,
  newPasskeyChallenge,
  validatePasskeyTarget,
  verifyPasskeyAssertion,
  type PasskeyTarget,
} from "@/worker/lib/auth/passkeys";
import { s256PkceChallengePattern } from "@/worker/lib/auth/pkce";

const lifetime = 120_000;
const eligibility =
  "EXISTS (SELECT 1 FROM auth_web_sessions s JOIN auth_password_credentials p ON p.user_id=s.user_id " +
  "JOIN auth_identities i ON i.user_id=s.user_id WHERE s.id=auth_passkey_challenges.session_id " +
  "AND s.user_id=auth_passkey_challenges.user_id AND p.revision=auth_passkey_challenges.password_revision " +
  "AND i.email_verified_at IS NOT NULL AND s.revoked_at IS NULL AND s.created_at<=? AND s.expires_at>?)";
const challengePredicate =
  "hash=? AND browser_hash=? AND purpose=? AND origin=? AND rp_id=? AND " +
  "claim_id IS NULL AND created_at<=? AND expires_at>?";
type Purpose = "register" | "activate" | "authenticate";
type ChallengeRow = {
  user_id: string | null;
  session_id: string | null;
  password_revision: number | null;
  credential_id: string | null;
};
type Scope = { userId: string; sessionId: string; passwordRevision: number };
type Credential = {
  id: string;
  user_id: string;
  public_key: string;
  counter: number;
  handle: string;
};

function validRequest(browser: string, target: PasskeyTarget, at: number) {
  return (
    authTokenPattern.test(browser) &&
    validatePasskeyTarget(target) &&
    Number.isSafeInteger(at) &&
    at > 0
  );
}

/** Private WebAuthn persistence. Enrollment orchestration must require recent
 * reauthentication and CSRF; assertion results do not mint a session or meet
 * mandatory staff MFA in the absence of server-side role enforcement. */
export function createAuthPasskeyStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");

  async function createChallenge(
    purpose: Purpose,
    browser: string,
    target: PasskeyTarget,
    at: number,
    scope?: Scope,
    credentialId?: string,
  ) {
    const challenge = newPasskeyChallenge();
    const [hash, browserHash] = await Promise.all([challenge, browser].map(hashOpaqueAuthToken));
    await primary()
      .prepare(
        "INSERT INTO auth_passkey_challenges (hash,browser_hash,purpose,origin,rp_id,user_id,session_id,password_revision,credential_id,created_at,expires_at) " +
          "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        hash,
        browserHash,
        purpose,
        target.origin,
        target.rpId,
        scope?.userId ?? null,
        scope?.sessionId ?? null,
        scope?.passwordRevision ?? null,
        credentialId ?? null,
        at,
        at + lifetime,
      )
      .run();
    return challenge;
  }

  async function lookup(
    purpose: Purpose,
    challenge: string,
    browser: string,
    target: PasskeyTarget,
    at: number,
  ) {
    if (!validRequest(browser, target, at) || !s256PkceChallengePattern.test(challenge))
      return null;
    const [hash, browserHash] = await Promise.all([challenge, browser].map(hashOpaqueAuthToken));
    const conditions = [hash, browserHash, purpose, target.origin, target.rpId, at, at];
    const bindingGuard = purpose === "authenticate" ? "" : " AND " + eligibility;
    const args = purpose === "authenticate" ? conditions : [...conditions, at, at];
    const scope = await primary()
      .prepare(
        "SELECT user_id,session_id,password_revision,credential_id " +
          "FROM auth_passkey_challenges WHERE " +
          challengePredicate +
          bindingGuard,
      )
      .bind(...args)
      .first<ChallengeRow>();
    return scope ? { scope, args, hash, bindingGuard } : null;
  }

  async function beginRegistration(
    scope: Scope,
    browser: string,
    target: PasskeyTarget,
    now: Date,
  ) {
    const at = now.getTime();
    if (
      !validRequest(browser, target, at) ||
      !scope.userId ||
      !scope.sessionId ||
      !Number.isSafeInteger(scope.passwordRevision) ||
      scope.passwordRevision < 1
    )
      return null;
    const db = primary();
    const account = await db
      .prepare(
        "SELECT i.email FROM auth_web_sessions s JOIN auth_password_credentials p ON p.user_id=s.user_id " +
          "JOIN auth_identities i ON i.user_id=s.user_id WHERE s.user_id=? AND s.id=? AND p.revision=? " +
          "AND s.revoked_at IS NULL AND s.created_at<=? AND s.expires_at>? AND i.email_verified_at IS NOT NULL",
      )
      .bind(scope.userId, scope.sessionId, scope.passwordRevision, at, at)
      .first<string>("email");
    if (!account) return null;
    await db
      .prepare(
        "INSERT INTO auth_passkey_handles (user_id,handle) VALUES (?,?) ON CONFLICT(user_id) DO NOTHING",
      )
      .bind(scope.userId, newPasskeyChallenge())
      .run();
    const handle = await db
      .prepare("SELECT handle FROM auth_passkey_handles WHERE user_id=?")
      .bind(scope.userId)
      .first<string>("handle");
    if (!handle) return null;
    const challenge = await createChallenge("register", browser, target, at, scope);
    return { challenge, userHandle: handle, label: account };
  }

  async function stageRegistration(
    challenge: string,
    browser: string,
    target: PasskeyTarget,
    raw: unknown,
    now: Date,
    expectedSessionId?: string,
  ) {
    const at = now.getTime();
    const request = await lookup("register", challenge, browser, target, at);
    if (
      !request ||
      (expectedSessionId !== undefined && request.scope.session_id !== expectedSessionId) ||
      !request.scope.user_id ||
      !request.scope.session_id ||
      !request.scope.password_revision
    )
      return null;
    const db = primary();
    const account = await db
      .prepare(
        "SELECT h.handle,i.email AS label FROM auth_passkey_handles h " +
          "JOIN auth_identities i ON i.user_id=h.user_id WHERE h.user_id=? AND i.email_verified_at IS NOT NULL",
      )
      .bind(request.scope.user_id)
      .first<{ handle: string; label: string }>();
    if (!account) return null;
    const checked = await inspectPasskeyRegistration(raw, { ...target, challenge }, account);
    if (!checked || checked.credential.algorithm !== "ES256") return null;
    const claim = crypto.randomUUID();
    const [used, inserted] = await db.batch([
      db
        .prepare(
          "UPDATE auth_passkey_challenges SET claim_id=? WHERE " +
            challengePredicate +
            request.bindingGuard,
        )
        .bind(claim, ...request.args),
      db
        .prepare(
          "INSERT INTO auth_passkeys (id,user_id,public_key,rp_id,counter,created_at,enrollment_session_id,enrollment_password_revision) " +
            "SELECT ?, user_id, ?, rp_id, ?, ?, session_id, password_revision FROM auth_passkey_challenges WHERE hash=? AND claim_id=?",
        )
        .bind(
          checked.credential.id,
          checked.credential.publicKey,
          checked.counter,
          at,
          request.hash,
          claim,
        ),
    ]);
    if (used.meta.changes !== 1 || inserted.meta.changes !== 1) return null;
    const credentialId = checked.credential.id;
    const activation = await createChallenge(
      "activate",
      browser,
      target,
      at,
      {
        userId: request.scope.user_id,
        sessionId: request.scope.session_id,
        passwordRevision: request.scope.password_revision,
      },
      credentialId,
    );
    return { challenge: activation, credentialId };
  }

  async function resolveAssertion(
    purpose: "activate" | "authenticate",
    challenge: string,
    browser: string,
    target: PasskeyTarget,
    raw: unknown,
    now: Date,
    expectedSessionId?: string,
  ) {
    const at = now.getTime();
    const request = await lookup(purpose, challenge, browser, target, at);
    if (
      !request ||
      (expectedSessionId !== undefined && request.scope.session_id !== expectedSessionId) ||
      !raw ||
      typeof raw !== "object" ||
      !("id" in raw) ||
      typeof raw.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,1400}$/.test(raw.id)
    )
      return null;
    const condition =
      purpose === "activate"
        ? "p.confirmed_at IS NULL AND p.user_id=? AND p.enrollment_session_id=? AND p.enrollment_password_revision=? AND p.id=?"
        : "p.confirmed_at IS NOT NULL";
    const extra =
      purpose === "activate"
        ? [
            request.scope.user_id,
            request.scope.session_id,
            request.scope.password_revision,
            request.scope.credential_id,
          ]
        : [];
    const db = primary();
    const found = await db
      .prepare(
        "SELECT p.id,p.user_id,p.public_key,p.counter,h.handle FROM auth_passkeys p " +
          "JOIN auth_passkey_handles h ON h.user_id=p.user_id JOIN auth_identities i ON i.user_id=p.user_id " +
          "WHERE p.id=? AND p.rp_id=? AND p.revoked_at IS NULL AND i.email_verified_at IS NOT NULL AND " +
          condition,
      )
      .bind(raw.id, target.rpId, ...extra)
      .first<Credential>();
    if (!found) return null;
    const verified = await verifyPasskeyAssertion(
      raw,
      { ...target, challenge },
      {
        handle: found.handle,
        counter: found.counter,
        credential: {
          id: found.id,
          publicKey: found.public_key,
          algorithm: "ES256",
          transports: [],
        },
      },
    );
    if (!verified) return null;
    const claim = crypto.randomUUID();
    const credentialState =
      purpose === "activate"
        ? "p.confirmed_at IS NULL AND p.enrollment_session_id=auth_passkey_challenges.session_id AND p.enrollment_password_revision=auth_passkey_challenges.password_revision"
        : "p.confirmed_at IS NOT NULL";
    const activation =
      purpose === "activate"
        ? ", confirmed_at=?, enrollment_session_id=NULL, enrollment_password_revision=NULL"
        : "";
    const values = purpose === "activate" ? [verified.counter, at] : [verified.counter];
    const [used, updated] = await db.batch([
      db
        .prepare(
          "UPDATE auth_passkey_challenges SET claim_id=? WHERE " +
            challengePredicate +
            request.bindingGuard +
            " AND EXISTS (SELECT 1 FROM auth_passkeys p JOIN auth_identities i ON i.user_id=p.user_id WHERE " +
            "p.id=? AND p.user_id=? AND p.rp_id=? AND p.public_key=? AND p.counter=? AND p.revoked_at IS NULL AND i.email_verified_at IS NOT NULL AND " +
            credentialState +
            ")",
        )
        .bind(
          claim,
          ...request.args,
          found.id,
          found.user_id,
          target.rpId,
          found.public_key,
          found.counter,
        ),
      db
        .prepare(
          "UPDATE auth_passkeys SET counter=?" +
            activation +
            " WHERE id=? AND EXISTS (SELECT 1 FROM auth_passkey_challenges WHERE hash=? AND claim_id=?)",
        )
        .bind(...values, found.id, request.hash, claim),
    ]);
    return used.meta.changes === 1 && updated.meta.changes === 1 ? { userId: found.user_id } : null;
  }

  return {
    beginRegistration,
    stageRegistration,
    activate(
      challenge: string,
      browser: string,
      target: PasskeyTarget,
      raw: unknown,
      now: Date,
      expectedSessionId?: string,
    ) {
      return resolveAssertion("activate", challenge, browser, target, raw, now, expectedSessionId);
    },
    async beginAuthentication(browser: string, target: PasskeyTarget, now: Date) {
      const at = now.getTime();
      return validRequest(browser, target, at)
        ? createChallenge("authenticate", browser, target, at)
        : null;
    },
    authenticate(
      challenge: string,
      browser: string,
      target: PasskeyTarget,
      raw: unknown,
      now: Date,
    ) {
      return resolveAssertion("authenticate", challenge, browser, target, raw, now);
    },
  };
}
