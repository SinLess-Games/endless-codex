import { authTokenPattern, hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";

export type ManagedSessionKind = "web" | "native";
type SessionRow = {
  id: string;
  kind: ManagedSessionKind;
  createdAt: number;
  expiresAt: number;
  isCurrent: number;
};

const active = (alias: string) =>
  `${alias}.revoked_at IS NULL AND ${alias}.created_at <= ? AND ${alias}.expires_at > ?`;
const currentFactor = (alias: string) =>
  `NOT EXISTS (SELECT 1 FROM auth_totp_factors f WHERE f.user_id = ${alias}.user_id
    AND f.confirmed_at IS NOT NULL AND f.factor_id <> coalesce(${alias}.mfa_verified_factor_id, ''))`;
const callerScope = `
  FROM auth_web_sessions s JOIN auth_identities i ON i.user_id = s.user_id
  WHERE s.token_hash = ? AND ${active("s")} AND ${currentFactor("s")} AND i.email_verified_at IS NOT NULL
`;
const mutationCaller =
  "SELECT s.user_id " +
  callerScope +
  `
  AND EXISTS (SELECT 1 FROM auth_password_credentials p WHERE p.user_id = s.user_id AND p.revision = ?)
`;

export function createAuthSessionManagementStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  return {
    async list(token: string, now: Date) {
      const at = now.getTime();
      if (!authTokenPattern.test(token) || !Number.isSafeInteger(at)) return null;
      const digest = await hashOpaqueAuthToken(token);
      const list = await primary()
        .prepare(
          `
        WITH caller AS (SELECT s.id, s.user_id ${callerScope})
        SELECT id, kind, createdAt, expiresAt, isCurrent FROM (
          SELECT w.id, 'web' AS kind, w.created_at AS createdAt,
            w.expires_at AS expiresAt, w.id = c.id AS isCurrent
          FROM caller c JOIN auth_web_sessions w ON c.user_id = w.user_id
          WHERE ${active("w")} AND ${currentFactor("w")}
          UNION ALL
          SELECT n.id, 'native', n.created_at, n.expires_at, 0
          FROM caller c JOIN auth_native_session_families n ON c.user_id = n.user_id
          WHERE ${active("n")}
        ) ORDER BY isCurrent DESC, createdAt DESC, kind, id LIMIT 101
      `,
        )
        .bind(digest, at, at, at, at, at, at)
        .all<SessionRow>();
      if (!list.results.length) return null;
      return {
        sessions: list.results.slice(0, 100).map((row) => ({
          id: row.id,
          kind: row.kind,
          createdAt: row.createdAt,
          expiresAt: row.expiresAt,
          current: row.isCurrent === 1,
        })),
        hasMore: list.results.length > 100,
      };
    },

    async revoke(
      token: string,
      revision: number,
      now: Date,
      target: { kind: ManagedSessionKind; id: string } | "all",
    ) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(token) ||
        !Number.isSafeInteger(at) ||
        !Number.isSafeInteger(revision)
      )
        return false;
      const digest = await hashOpaqueAuthToken(token);
      const db = primary();
      const update = (kind: ManagedSessionKind) => {
        const table = kind === "web" ? "auth_web_sessions" : "auth_native_session_families";
        const sql = `UPDATE ${table} SET revoked_at = max(?, created_at)
          WHERE revoked_at IS NULL AND user_id = (${mutationCaller})`;
        if (target === "all") return db.prepare(sql).bind(at, digest, at, at, revision);
        return db.prepare(sql + " AND id = ?").bind(at, digest, at, at, revision, target.id);
      };
      if (target !== "all") return (await update(target.kind).run()).meta.changes === 1;
      // D1 batch is atomic. Revoke native families first, before revoking the
      // browser session used to authorize the whole transaction.
      const [, web] = await db.batch([update("native"), update("web")]);
      return (web?.meta.changes ?? 0) > 0;
    },
  };
}
