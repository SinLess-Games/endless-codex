import {
  accountPreferencePatchSchema,
  decodeStoredAccountPreferences,
} from "@/shared/schemas/account-profile";
import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";

/** Call only after verifying the development Access issuer and application audience. */
export async function hostedDevAccountId(accessSubject: string) {
  return "android-dev-" + (await hashOpaqueAuthToken("hosted-dev:" + accessSubject));
}

export function createHostedDevAccountStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  return {
    async prepare(accessSubject: string, now: Date) {
      const id = await hostedDevAccountId(accessSubject);
      const db = primary();
      await db.batch([
        db
          .prepare("INSERT OR IGNORE INTO users(id, display_name) VALUES(?, 'Development tester')")
          .bind(id),
        db
          .prepare(
            "INSERT OR IGNORE INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)",
          )
          .bind(id, id + "@example.test", now.getTime()),
      ]);
      return id;
    },
    async read(accessSubject: string) {
      const id = await hostedDevAccountId(accessSubject);
      const current = await primary()
        .prepare("SELECT preferences FROM account_profile_settings WHERE user_id = ?")
        .bind(id)
        .first<string>("preferences");
      return decodeStoredAccountPreferences(current);
    },
    async update(accessSubject: string, raw: unknown) {
      const patch = accountPreferencePatchSchema.parse(raw);
      const id = await hostedDevAccountId(accessSubject);
      const current = await primary()
        .prepare(
          `INSERT INTO account_profile_settings(user_id, preferences)
        SELECT user_id, ? FROM auth_identities WHERE user_id=? AND email_verified_at IS NOT NULL
        ON CONFLICT(user_id) DO UPDATE SET preferences=json_patch(account_profile_settings.preferences,excluded.preferences)
        RETURNING preferences`,
        )
        .bind(JSON.stringify(patch), id)
        .first<string>("preferences");
      if (!current) return null;
      return decodeStoredAccountPreferences(current);
    },
  };
}
