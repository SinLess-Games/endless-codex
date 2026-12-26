import { createCampaignSpellStore } from "@/worker/database/campaign-spells";
import { createD20CatalogStore } from "@/worker/database/d20-catalog";
import { createCampaignEncounterStore } from "@/worker/database/campaign-encounters";
import { createCampaignCombatStore } from "@/worker/database/campaign-combat";
import { createCampaignActionChecks } from "@/worker/database/campaign-action-checks";
import { createCampaignMemoryStore } from "@/worker/database/campaign-memory";
import {
  createCampaignMemorySearch,
  memoryNamespace,
  campaignMemorySearchFromEnv,
} from "@/worker/lib/rules/campaign-memory-search";
import { createCampaignEquipmentCatalog } from "@/worker/database/campaign-equipment-catalog";
import { starterEquipment } from "@/worker/database/seeds/campaign-starter-equipment";
import {
  purgeRecordedGameplayDeletion,
  reconcileGameplayBackup,
} from "@/worker/database/gameplay-backup-reconciliation";
import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import {
  createCampaignLifecycleStore,
  gameplayRecoveryWindowMs,
} from "@/worker/database/campaign-lifecycle";
import { createCampaignCheckpointStore } from "@/worker/database/campaign-checkpoints";
import { createCampaignGameplayStore } from "@/worker/database/campaign-gameplay";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import { createCampaignPersistenceStore } from "@/worker/database/campaign-persistence";
import { createAccountExportStore } from "@/worker/database/account-export";
import { createAccountDeletionCleanup } from "@/worker/database/account-deletion-cleanup";
import {
  privateExportDigest,
  privateExportKey,
  privateExportJobKey,
  privateLoadoutKey,
  privatePictureKey,
  privateProfileDigest,
} from "@/worker/database/account-private-media";
import { createAccountDeletionStore, deletionRecoveryMs } from "@/worker/database/account-deletion";
import { createHostedDevAccountStore } from "@/worker/database/hosted-dev-account";
import { handleNativeAuthPreview } from "@/worker/routes/auth-native-preview";
import { handleCredentialPreview } from "@/worker/routes/auth-credentials-preview";
import { createCampaignMembershipActions } from "@/worker/database/campaign-membership-actions";
import { createStaffAuthorizationActions } from "@/worker/database/staff-authorization-actions";
import { createCampaignAuthorizationActions } from "@/worker/database/campaign-authorization-actions";
import { createAuthorizationStore } from "@/worker/database/authorization";
import { createAuthConnectionStore } from "@/worker/database/auth-connections";
import { createAuthEmailCodeStore } from "@/worker/database/auth-email-codes";
import { createAuthNativeSessionStore } from "@/worker/database/auth-native-sessions";
import { createAuthNativeGrantStore } from "@/worker/database/auth-native-grants";
import { createPkcePair } from "@/worker/lib/auth/pkce";
import { createPasswordRecoveryProcessor } from "@/worker/lib/auth/password-recovery";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createAccountEmailService } from "@/worker/lib/auth/account-email-service";
import { createAuthRecoveryCodeStore } from "@/worker/database/auth-recovery-codes";
import { createAuthTotpChallengeStore } from "@/worker/database/auth-totp-challenges";
import { createAuthTotpFactorStore } from "@/worker/database/auth-totp-factors";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { verifyPassword } from "@/worker/lib/auth/password";
import { createAuthActionTokenStore } from "@/worker/database/auth-action-tokens";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { createDatabase } from "@/worker/database/connection";
import { createFeatureFlagRepository } from "@/worker/database/feature-flags";
import { createRepositories } from "@/worker/database/repositories";
import { createApp } from "@/worker/app";

// The pinned Wrangler dependency supplies the local workerd/D1 emulator.
// No production ID, credentials, persistent database, or outbound calls.
const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const migration = readFileSync(
  new URL("../../../migrations/0001_foundation.sql", import.meta.url),
  "utf8",
);
const statements = migration
  .replace(/^--.*$/gm, "")
  .split(";")
  .map((sql) => sql.trim())
  .filter(Boolean);

const syntheticTotp = (seed: Uint8Array, when: Date) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(when.getTime() / 30_000)));
  const mac = createHmac("sha1", seed).update(counter).digest();
  const offset = mac.at(-1)! & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
};

async function createAuthorizationUser(binding: D1Database, id: string, verifiedAt: number) {
  await binding.batch([
    binding.prepare("INSERT INTO users (id,display_name) VALUES (?,?)").bind(id, id),
    binding
      .prepare("INSERT INTO auth_identities (user_id,email,email_verified_at) VALUES (?,?,?)")
      .bind(id, id + "@example.test", verifiedAt),
  ]);
}

describe("Phase 2.7 real local D1 repository integration", () => {
  let mf: InstanceType<typeof Miniflare>;
  let binding: D1Database;
  let isolated: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        port: 0,
        cf: false,
        workers: [
          {
            name: "d1-foundation-test",
            modules: true,
            script: "export default { fetch() { return new Response('local test'); } }",
            compatibilityDate: "2025-10-08",
            compatibilityFlags: ["nodejs_compat", "enable_request_signal"],
            r2Buckets: { MEDIA: "foundation-cleanup-media" },
            d1Databases: { DB: "foundation-test", ISOLATED: "foundation-isolated" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    binding = await mf.getD1Database("DB");
    isolated = await mf.getD1Database("ISOLATED");
    await binding.batch(statements.map((sql) => binding.prepare(sql)));
    await binding.exec(
      readFileSync(
        new URL("../../../migrations/0002_feature_flags.sql", import.meta.url),
        "utf8",
      ).replace(/\s+/g, " "),
    );
    for (const name of [
      "0003_auth_foundation.sql",
      "0004_auth_action_tokens.sql",
      "0005_auth_credentials.sql",
      "0006_auth_totp.sql",
      "0007_auth_totp_challenges.sql",
      "0008_auth_recovery_codes.sql",
      "0009_auth_admission.sql",
      "0010_auth_native_grants.sql",
      "0011_auth_native_sessions.sql",
      "0012_auth_email_codes.sql",
      "0013_auth_mfa_enrollment.sql",
      "0014_auth_passkeys.sql",
      "0015_auth_account_connections.sql",
      "0016_authorization_roles.sql",
      "0017_campaign_authorization_actions.sql",
      "0018_staff_authorization_actions.sql",
      "0019_campaign_membership_actions.sql",
      "0020_account_profile_settings.sql",
      "0021_account_profile_username.sql",
      "0022_profile_cosmetic_preview.sql",
      "0023_profile_blocking_visibility.sql",
      "0024_account_deletion_recovery.sql",
      "0025_account_deletion_cleanup.sql",
      "0026_account_export_jobs.sql",
      "0027_pinned_campaign_sheets.sql",
      "0028_campaign_worlds.sql",
      "0029_campaign_gameplay_events.sql",
      "0030_campaign_material_rewards.sql",
      "0031_campaign_checkpoints.sql",
      "0032_campaign_restore_approvals.sql",
      "0033_campaign_atomic_restore.sql",
      "0034_campaign_recovery_window.sql",
      "0035_gameplay_deletion_tombstones.sql",
      "0036_starter_equipment_catalog.sql",
      "0037_campaign_play_sessions.sql",
      "0038_campaign_progress.sql",
      "0055_auth_security_history.sql",
      "0056_authorization_retention.sql",
      "0057_d20_catalog_entities.sql",
      "0058_campaign_memory.sql",
      "0059_ai_development_runs.sql",
      "0060_campaign_action_checks.sql",
      "0061_campaign_combat_receipts.sql",
      "0062_campaign_combat_encounters.sql",
      "0063_campaign_spell_receipts.sql",
    ]) {
      if (name === "0030_campaign_material_rewards.sql") {
        // Simulate an existing local campaign that already earned XP before the
        // journal migration. Copying its fact must not fire the grant again.
        await binding.batch([
          binding.prepare(
            "INSERT INTO users(id,display_name) VALUES('upgrade-xp-owner','Upgrade fixture')",
          ),
          binding.prepare(
            "INSERT INTO campaigns(id,owner_id,name) VALUES('upgrade-xp-campaign','upgrade-xp-owner','Upgrade fixture')",
          ),
          binding.prepare(
            "INSERT INTO campaign_rulesets(campaign_id,system,ruleset_version,sheet_version) VALUES('upgrade-xp-campaign','dnd-3.5',1,1)",
          ),
          binding.prepare(
            "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES('upgrade-xp-char','upgrade-xp-campaign','upgrade-xp-owner','Upgrade fixture')",
          ),
          binding
            .prepare(
              "INSERT INTO character_sheets(character_id,sheet,saved_at) VALUES('upgrade-xp-char',?,1)",
            )
            .bind(JSON.stringify(newBuiltInSheet(CampaignSystem.Dnd35))),
          binding.prepare(`INSERT INTO campaign_gameplay_events(campaign_id,operation_id,sequence,kind,actor_id,character_id,amount,resulting_experience,resulting_sheet_revision,recorded_at)
            VALUES('upgrade-xp-campaign','upgrade-event',1,'grant-experience','upgrade-xp-owner','upgrade-xp-char',27,27,2,2)`),
        ]);
      }
      const authMigration = readFileSync(
        new URL("../../../migrations/" + name, import.meta.url),
        "utf8",
      );
      await binding.batch(
        authMigration
          .split("--> statement-breakpoint")
          .map((statement) => binding.prepare(statement.trim())),
      );
      if (name === "0030_campaign_material_rewards.sql") {
        expect(
          await binding
            .prepare(
              "SELECT sequence,resulting_experience,item_id,denomination FROM campaign_gameplay_events WHERE operation_id='upgrade-event'",
            )
            .first(),
        ).toEqual({ sequence: 1, resulting_experience: 27, item_id: null, denomination: null });
        expect(
          await binding
            .prepare(
              "SELECT revision,json_extract(sheet,'$.experience') AS xp FROM character_sheets WHERE character_id='upgrade-xp-char'",
            )
            .first(),
        ).toEqual({ revision: 2, xp: 27 });
        await binding.batch([
          binding.prepare("DELETE FROM characters WHERE id='upgrade-xp-char'"),
          binding.prepare("DELETE FROM campaigns WHERE id='upgrade-xp-campaign'"),
          binding.prepare("DELETE FROM users WHERE id='upgrade-xp-owner'"),
        ]);
      }
    }
  }, 30_000);

  afterAll(async () => {
    await mf?.dispose();
  });

  it("ties identities and OAuth accounts to canonical users without merging duplicate email", async () => {
    const createUser = (id: string) =>
      binding.prepare("INSERT INTO users (id, display_name) VALUES (?, ?)").bind(id, id).run();
    const addIdentity = (id: string, email: string) =>
      binding
        .prepare("INSERT INTO auth_identities (user_id, email) VALUES (?, ?)")
        .bind(id, email)
        .run();
    const link = (id: string, provider: string, externalId: string) =>
      binding
        .prepare(
          "INSERT INTO auth_provider_accounts (user_id, provider, provider_account_id) VALUES (?, ?, ?)",
        )
        .bind(id, provider, externalId)
        .run();

    await expect(addIdentity("auth-missing", "missing@example.test")).rejects.toThrow();
    await createUser("auth-a");
    await createUser("auth-b");
    await expect(addIdentity("auth-a", "Mixed@example.test")).rejects.toThrow();
    await addIdentity("auth-a", "first@example.test");
    await expect(addIdentity("auth-b", "first@example.test")).rejects.toThrow();
    await addIdentity("auth-b", "second@example.test");
    await link("auth-a", "github", "external");
    await expect(link("auth-b", "github", "external")).rejects.toThrow();
    await link("auth-b", "google", "external");
    await expect(link("auth-b", "unapproved", "external-two")).rejects.toThrow();
  });

  it("stores browser session digests and enforces expiry and per-account revocation", async () => {
    for (const id of ["session-a", "session-b"]) {
      await binding
        .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
        .bind(id, id)
        .run();
      await binding
        .prepare("INSERT INTO auth_identities (user_id, email) VALUES (?, ?)")
        .bind(id, id + "@example.test")
        .run();
    }

    const store = createAuthWebSessionStore(binding);
    const start = new Date("2026-01-01T00:00:00Z");
    const end = new Date("2026-01-01T01:00:00Z");
    const first = await store.create("session-a", start, end);
    const second = await store.create("session-a", start, end);
    const other = await store.create("session-b", start, end);
    const saved = await binding
      .prepare("SELECT token_hash FROM auth_web_sessions WHERE id = ?")
      .bind(first.id)
      .first<string>("token_hash");
    expect(saved).toMatch(/^[0-9a-f]{64}$/);
    expect(saved).not.toBe(first.token);
    await expect(store.create("session-a", end, start)).rejects.toThrow(RangeError);
    await expect(store.create("missing-identity", start, end)).rejects.toThrow();
    expect(await store.findActive(first.token, new Date(start.getTime() - 1))).toBeNull();
    expect(await store.findActive(first.token, end)).toBeNull();
    expect(await store.findActive("invalid", start)).toBeNull();
    expect(await store.findActive(first.token, start)).toEqual({
      id: first.id,
      userId: "session-a",
      createdAt: start,
      expiresAt: end,
    });
    expect(await store.revoke(first.token, start)).toBe(true);
    expect(await store.revoke(first.token, start)).toBe(false);
    expect(await store.revoke("invalid", start)).toBe(false);
    expect(await store.findActive(first.token, start)).toBeNull();
    expect(await store.revokeAllForUser("session-a", start)).toBe(1);
    expect(await store.findActive(second.token, start)).toBeNull();
    expect(await store.findActive(other.token, start)).toMatchObject({ userId: "session-b" });
    await expect(store.revokeAllForUser("session-a", new Date(NaN))).rejects.toThrow(RangeError);
  });

  it("makes recovery and verification tokens single-use, time-limited and account-bound", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const tokenStore = createAuthActionTokenStore(binding);
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES ('actions-user', 'Actions')")
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_identities (user_id, email) VALUES ('actions-user', 'actions@example.test')",
      )
      .run();

    expect(await tokenStore.issue("unknown-user", "verify_email", now)).toBeNull();
    expect(await tokenStore.issue("actions-user", "reset_password", now)).toBeNull();
    await expect(tokenStore.issue("actions-user", "verify_email", new Date(NaN))).rejects.toThrow(
      RangeError,
    );
    const verify = await tokenStore.issue("actions-user", "verify_email", now);
    expect(verify).toMatch(/^[0-9a-f]{64}$/);
    if (!verify) throw new Error("Expected verification token");
    expect(await tokenStore.consume(verify, "magic_sign_in", now)).toBeNull();
    expect(await tokenStore.consume("invalid", "verify_email", now)).toBeNull();
    expect(
      await tokenStore.consume(verify, "verify_email", new Date(now.getTime() - 1)),
    ).toBeNull();
    const competing = await Promise.all([
      tokenStore.consume(verify, "verify_email", now),
      tokenStore.consume(verify, "verify_email", now),
    ]);
    expect(competing.filter(Boolean)).toEqual(["actions-user"]);
    expect(await tokenStore.consume(verify, "verify_email", now)).toBeNull();

    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = 1 WHERE user_id = 'actions-user'")
      .run();
    expect(await tokenStore.issue("actions-user", "verify_email", now)).toBeNull();
    const reset = await tokenStore.issue("actions-user", "reset_password", now);
    const magic = await tokenStore.issue("actions-user", "magic_sign_in", now);
    if (!reset || !magic) throw new Error("Expected reset and magic tokens");
    expect(
      await tokenStore.consume(reset, "reset_password", new Date(now.getTime() + 900000)),
    ).toBeNull();
    await binding
      .prepare(
        "UPDATE auth_identities SET email = 'new@example.test' WHERE user_id = 'actions-user'",
      )
      .run();
    expect(await tokenStore.consume(magic, "magic_sign_in", now)).toBeNull();
  });

  it("takes the account email from D1 and keeps issued credentials out of its receipt", async () => {
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES ('mail-service', 'Mail')")
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_identities (user_id, email) VALUES ('mail-service', 'account@example.test')",
      )
      .run();
    const deliver = vi.fn(async () => ({ providerId: "synthetic-receipt" }));
    const service = createAccountEmailService(binding, deliver);
    const now = new Date("2026-01-01T00:00:00Z");
    expect(await service.issueForAuthorizedAccount("mail-service", "reset_password", now)).toEqual({
      status: "not_eligible",
    });
    expect(deliver).not.toHaveBeenCalled();
    expect(await service.issueForAuthorizedAccount("mail-service", "verify_email", now)).toEqual({
      status: "accepted",
      providerId: "synthetic-receipt",
    });
    expect(deliver).toHaveBeenCalledExactlyOnceWith(
      "verify_email",
      "account@example.test",
      expect.stringMatching(/^[0-9a-f]{64}$/),
    );
  });

  it("verifies the address and consumes its token in one D1 batch", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const store = createAuthActionTokenStore(binding);
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES ('verify-user', 'Verify')")
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_identities (user_id, email) VALUES ('verify-user', 'verify@example.test')",
      )
      .run();
    const token = await store.issue("verify-user", "verify_email", now);
    if (!token) throw new Error("Expected verification token");
    expect(await store.verifyEmail("malformed", now)).toBe(false);
    const results = await Promise.all([
      store.verifyEmail(token, now),
      store.verifyEmail(token, now),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await store.verifyEmail(token, now)).toBe(false);
    const row = await binding
      .prepare("SELECT email_verified_at FROM auth_identities WHERE user_id = 'verify-user'")
      .first<number>("email_verified_at");
    expect(row).toBe(now.getTime());
    const tokens = await binding
      .prepare("SELECT consumed_at FROM auth_action_tokens WHERE user_id = 'verify-user'")
      .first<number>("consumed_at");
    expect(tokens).toBe(now.getTime());
  });

  it("only redeems email verification through a local, same-origin JSON POST", async () => {
    const origin = "http://localhost:8787";
    const url = origin + "/api/v1/auth/verify-email";
    const env = {
      DB: binding,
      APP_ENV: "test",
      AUTH_EMAIL_VERIFICATION_PREVIEW_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
    } as unknown as Env;
    const app = createApp();
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES ('verify-route', 'Verify')")
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_identities (user_id, email) VALUES ('verify-route', 'verify-route@example.test')",
      )
      .run();
    const token = await createAuthActionTokenStore(binding).issue(
      "verify-route",
      "verify_email",
      new Date(),
    );
    if (!token) throw new Error("Expected verification token");
    const request = (
      where: string,
      token: string,
      headers = { origin, "content-type": "application/json" },
      target = env,
    ) => app.request(where, { method: "POST", headers, body: JSON.stringify({ token }) }, target);

    const off = { ...env, AUTH_EMAIL_VERIFICATION_PREVIEW_ENABLED: "false" } as unknown as Env;
    expect((await request(url, token, undefined, off)).status).toBe(404);
    expect((await app.request(url, {}, env)).status).toBe(405);
    expect(
      (
        await request(url, token, {
          origin: "https://outside.example.test",
          "content-type": "application/json",
        })
      ).status,
    ).toBe(403);
    expect((await request(url + "?tracking=1", token)).status).toBe(400);
    expect((await request(url, "invalid")).status).toBe(400);
    const success = await request(url, token);
    expect(success.status).toBe(204);
    expect(success.headers.get("cache-control")).toBe("no-store");
    expect(success.headers.get("referrer-policy")).toBe("no-referrer");
    expect((await request(url, token)).status).toBe(400);
  });

  it("creates registration records atomically and only accepts current legal versions", async () => {
    const store = createAuthCredentialStore(binding);
    const now = new Date("2026-01-01T00:00:00Z");
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const input = {
      ...policy,
      displayName: " New Player ",
      email: " REGISTRATION-FIXTURE@example.test ",
      password: "synthetic registration password",
      ageAttested: true,
      acceptsTerms: true,
      acceptsPrivacy: true,
    };
    await expect(store.register({ ...input, termsVersion: "old" }, policy, now)).rejects.toThrow(
      "Registration policy",
    );
    await expect(store.register({ ...input, ageAttested: false }, policy, now)).rejects.toThrow();
    const { userId } = await store.register(input, policy, now);
    await expect(
      store.register({ ...input, displayName: "Duplicate Player" }, policy, now),
    ).rejects.toThrow();
    expect(
      await binding.prepare("SELECT id FROM users WHERE display_name = 'Duplicate Player'").first(),
    ).toBeNull();
    expect(
      await binding
        .prepare("SELECT email,email_verified_at FROM auth_identities WHERE user_id = ?")
        .bind(userId)
        .first(),
    ).toEqual({ email: "registration-fixture@example.test", email_verified_at: null });
    expect(
      await binding
        .prepare(
          "SELECT terms_version,privacy_version,age_attested FROM auth_registration_acceptances WHERE user_id = ?",
        )
        .bind(userId)
        .first(),
    ).toEqual({
      terms_version: policy.termsVersion,
      privacy_version: policy.privacyVersion,
      age_attested: 1,
    });
    expect(
      await binding
        .prepare("SELECT id FROM auth_web_sessions WHERE user_id = ?")
        .bind(userId)
        .first(),
    ).toBeNull();
  });

  it("resends verification only to the original unverified account with the right password", async () => {
    const origin = "http://localhost:5173";
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const credentials = createAuthCredentialStore(binding);
    const email = "verify-resend-fixture@example.test";
    const password = "synthetic original password";
    const { userId } = await credentials.register(
      {
        ...policy,
        email,
        password,
        displayName: "Resend Fixture",
        acceptsTerms: true,
        acceptsPrivacy: true,
        ageAttested: true,
      },
      policy,
      new Date(),
    );
    await binding
      .prepare(
        "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) " +
          "SELECT 'registration', coalesce(max(revision),0)+1,1,?,'resend test' " +
          "FROM feature_flag_changes WHERE key='registration'",
      )
      .bind(userId)
      .run();
    const liveFetch = globalThis.fetch;
    const outbound = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ id: "synthetic-mail" }));
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input, init) =>
        input === "https://api.resend.com/emails" ? outbound(input, init) : liveFetch(input, init),
      );
    const env = {
      DB: binding,
      AUTH_CREDENTIALS_PREVIEW_ENABLED: "true",
      AUTH_EMAIL_VERIFICATION_PREVIEW_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
      AUTH_EMAIL_PUBLIC_ORIGIN: origin,
      AUTH_EMAIL_SENDER: "accounts@endless-codex.com",
      AUTH_RESEND_API_KEY: "synthetic-only",
      AUTH_ADMISSION_KEY: Buffer.alloc(32, 42).toString("base64url"),
      AUTH_PREVIEW_TERMS_VERSION: policy.termsVersion,
      AUTH_PREVIEW_PRIVACY_VERSION: policy.privacyVersion,
    } as unknown as Env;
    async function request(pass: string, requestOrigin = origin) {
      let work: Promise<unknown> | undefined;
      const response = await handleCredentialPreview(
        "resend",
        new Request(origin + "/api/v1/auth/resend-verification", {
          method: "POST",
          headers: { Origin: requestOrigin, "Content-Type": "application/json" },
          body: JSON.stringify({ email, password: pass }),
        }),
        env,
        "development",
        {
          waitUntil: (task) => {
            work = task;
          },
        },
      );
      await work;
      return response.status;
    }
    try {
      expect(await request(password, "http://localhost:8787")).toBe(403);
      expect(await request("wrong password for this account")).toBe(202);
      expect(outbound).not.toHaveBeenCalled();
      expect(await request(password)).toBe(202);
      expect(outbound).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(outbound.mock.calls[0]?.[1]?.body)).to).toEqual([email]);
      await binding
        .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
        .bind(Date.now(), userId)
        .run();
      expect(await request(password)).toBe(202);
      expect(outbound).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
      const scope = createHmac("sha256", Buffer.alloc(32, 42))
        .update(JSON.stringify(["endless-codex/auth/admission/v1", "verificationEmail", email]))
        .digest("hex");
      await binding
        .prepare("DELETE FROM auth_admission_buckets WHERE scope_hash = ?")
        .bind(scope)
        .run();
    }
  });

  it("allows a password-only session for verified players, never for staff or stale passwords", async () => {
    const now = new Date();
    const credentials = createAuthCredentialStore(binding);
    const sessions = createAuthWebSessionStore(binding);
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const { userId } = await credentials.register(
      {
        ...policy,
        email: "local-password-preview-fixture@example.test",
        displayName: "Password test",
        password: "synthetic long password fixture",
        acceptsTerms: true,
        acceptsPrivacy: true,
        ageAttested: true,
      },
      policy,
      now,
    );
    const proof = { userId, credentialRevision: 1 };
    expect(await sessions.createVerifiedPlayerPasswordSession(proof, now)).toBeNull();
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at=? WHERE user_id=?")
      .bind(now.getTime(), userId)
      .run();
    expect(
      await sessions.createVerifiedPlayerPasswordSession({ ...proof, credentialRevision: 2 }, now),
    ).toBeNull();
    const first = await sessions.createVerifiedPlayerPasswordSession(proof, now);
    expect(first).not.toBeNull();
    expect((await sessions.findActive(first!.token, now))?.userId).toBe(userId);
    expect(first!.expiresAt.getTime() - now.getTime()).toBe(86_400_000);
    expect(
      await sessions.findActive(first!.token, new Date(now.getTime() + 86_399_999)),
    ).not.toBeNull();
    expect(await sessions.findActive(first!.token, first!.expiresAt)).toBeNull();
    await binding
      .prepare(
        "INSERT INTO staff_role_assignments (user_id,role,granted_at) VALUES (?,'moderator',?)",
      )
      .bind(userId, now.getTime())
      .run();
    expect(await sessions.createVerifiedPlayerPasswordSession(proof, now)).toBeNull();
    expect(await sessions.findActive(first!.token, now)).toBeNull();
    await binding
      .prepare("DELETE FROM staff_role_assignments WHERE user_id = ?")
      .bind(userId)
      .run();
  });

  it("uses a reset token only once and revokes the affected account's existing browser sessions", async () => {
    const store = createAuthCredentialStore(binding);
    const actions = createAuthActionTokenStore(binding);
    const sessions = createAuthWebSessionStore(binding);
    const now = new Date("2026-01-01T00:00:00Z");
    const end = new Date(now.getTime() + 3600000);
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const input = {
      ...policy,
      displayName: "Reset Fixture",
      email: "reset-fixture@example.test",
      password: "synthetic original password",
      ageAttested: true,
      acceptsTerms: true,
      acceptsPrivacy: true,
    };
    const { userId } = await store.register(input, policy, now);
    expect(await store.verifyFirstFactor(input.email, input.password)).toBeNull();
    expect(await store.verifyFirstFactor("unknown@example.test", input.password)).toBeNull();
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
      .bind(now.getTime(), userId)
      .run();
    expect(await store.verifyFirstFactor(input.email, "incorrect fixture password")).toBeNull();
    expect(await store.verifyFirstFactor(" RESET-FIXTURE@example.test ", input.password)).toEqual({
      userId,
      credentialRevision: 1,
    });
    const issued = await actions.issue(userId, "reset_password", now);
    const backup = await actions.issue(userId, "reset_password", now);
    const magic = await actions.issue(userId, "magic_sign_in", now);
    if (!issued || !backup || !magic) throw new Error("Expected reset and magic tokens");
    const s = await sessions.create(userId, now, end);
    const nativeClient = {
      clientId: "reset-desktop",
      redirectUri: "http://127.0.0.1:51732/callback",
    };
    const nativeSessions = createAuthNativeSessionStore(binding);
    const grants = createAuthNativeGrantStore(binding);
    const pkce = await createPkcePair();
    const deviceGrant = await grants.issue(s.token, nativeClient, pkce.challenge, now);
    if (!deviceGrant) throw new Error("Expected native reset fixture grant");
    const native = await grants.redeem(deviceGrant.code, nativeClient, pkce.verifier, now);
    if (!native) throw new Error("Expected native token family before reset");
    expect(
      await nativeSessions.findActive(native.accessToken, nativeClient.clientId, now),
    ).toMatchObject({ userId });
    const replacement = "synthetic replacement password";
    expect(await store.resetPassword(magic, replacement, now)).toBe(false);
    expect(await store.resetPassword(issued, replacement, new Date(now.getTime() + 900000))).toBe(
      false,
    );
    const updates = await Promise.all([
      store.resetPassword(issued, replacement, now),
      store.resetPassword(issued, replacement, now),
    ]);
    expect(updates.filter(Boolean)).toHaveLength(1);
    expect(await store.resetPassword(backup, replacement, now)).toBe(false);
    expect(await actions.consume(magic, "magic_sign_in", now)).toBeNull();
    expect(await sessions.findActive(s.token, now)).toBeNull();
    expect(
      await nativeSessions.findActive(native.accessToken, nativeClient.clientId, now),
    ).toBeNull();
    expect(
      await nativeSessions.refresh(native.refreshToken, nativeClient.clientId, now),
    ).toBeNull();
    const credential = await binding
      .prepare("SELECT password_hash,revision FROM auth_password_credentials WHERE user_id = ?")
      .bind(userId)
      .first<{ password_hash: string; revision: number }>();
    expect(credential?.revision).toBe(2);
    expect(await store.verifyFirstFactor(input.email, input.password)).toBeNull();
    expect(await store.verifyFirstFactor(input.email, replacement)).toEqual({
      userId,
      credentialRevision: 2,
    });
    expect(await verifyPassword(replacement, credential?.password_hash ?? "")).toBe(true);
    expect(await verifyPassword(input.password, credential?.password_hash ?? "")).toBe(false);
    expect(
      await sessions.findActive((await sessions.create(userId, now, end)).token, now),
    ).toMatchObject({ userId });
  });

  it("encrypts authenticator enrollment, rejects account mismatch, and atomically blocks replay", async () => {
    const user = "totp-d1-fixture";
    const other = "totp-other-fixture";
    const now = new Date("2026-01-01T00:00:00Z");
    const following = new Date(now.getTime() + 60_000);
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    const store = createAuthTotpFactorStore(binding, async (version) =>
      version === 1 ? key : null,
    );

    await binding.batch([
      binding
        .prepare("INSERT INTO users (id,display_name) VALUES (?, 'Authenticator'), (?, 'Other')")
        .bind(user, other),
      binding
        .prepare(
          "INSERT INTO auth_identities (user_id,email,email_verified_at) VALUES (?, 'totp-fixture@example.test', 1), (?, 'totp-other@example.test', NULL)",
        )
        .bind(user, other),
    ]);
    expect(await store.beginEnrollment(other, 1, now)).toBeNull();
    expect(await store.beginEnrollment(user, 2, now)).toBeNull();
    const enrollment = await store.beginEnrollment(user, 1, now);
    if (!enrollment) throw new Error("Expected a pending enrollment");
    const { factorId, seed, expiresAt } = enrollment;
    expect(await store.beginEnrollment(user, 1, now)).toBeNull();
    expect(await store.consumeCode(user, factorId, syntheticTotp(seed, now), now)).toBe(false);
    const stored = await binding
      .prepare("SELECT sealed_seed FROM auth_totp_factors WHERE user_id = ?")
      .bind(user)
      .first<string>("sealed_seed");
    expect(stored).toMatch(/^[a-f0-9]{96}$/);
    expect(stored).not.toContain(Buffer.from(seed).toString("hex"));
    expect(await store.confirmEnrollment(other, factorId, syntheticTotp(seed, now), now)).toBe(
      false,
    );
    expect(
      await store.confirmEnrollment(user, factorId, syntheticTotp(seed, expiresAt), expiresAt),
    ).toBe(false);

    const onTimeCode = syntheticTotp(seed, now);
    const confirmed = await Promise.all([
      store.confirmEnrollment(user, factorId, onTimeCode, now),
      store.confirmEnrollment(user, factorId, onTimeCode, now),
    ]);
    expect(confirmed.filter(Boolean)).toHaveLength(1);
    const web = createAuthWebSessionStore(binding);
    expect(await web.requiresMfa(user)).toBe(true);
    const oauthToken = "8".repeat(64);
    expect(await web.saveVerifiedOAuth(oauthToken, user, now, following)).toBe(false);
    expect(await web.findActive(oauthToken, now)).toBeNull();
    expect(await store.consumeCode(user, factorId, onTimeCode, now)).toBe(false);
    const nextCode = syntheticTotp(seed, following);
    const consumed = await Promise.all([
      store.consumeCode(user, factorId, nextCode, following),
      store.consumeCode(user, factorId, nextCode, following),
    ]);
    expect(consumed.filter(Boolean)).toHaveLength(1);
    expect(await store.beginEnrollment(user, 1, expiresAt)).toBeNull();
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = NULL WHERE user_id = ?")
      .bind(user)
      .run();
    expect(await store.consumeCode(user, factorId, syntheticTotp(seed, expiresAt), expiresAt)).toBe(
      false,
    );
  });

  it("binds MFA to the initiating browser and password revision and issues only one session", async () => {
    const credentials = createAuthCredentialStore(binding);
    const sessions = createAuthWebSessionStore(binding);
    const now = new Date("2026-01-01T00:00:00Z");
    const following = new Date(now.getTime() + 60_000);
    const later = new Date(following.getTime() + 60_000);
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const email = "totp-challenge@example.test";
    const password = "synthetic two factor password";
    const { userId } = await credentials.register(
      {
        ...policy,
        displayName: "MFA test",
        email,
        password,
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
      .bind(now.getTime(), userId)
      .run();
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    const keyReader = async (version: number) => (version === 1 ? key : null);
    const factors = createAuthTotpFactorStore(binding, keyReader);
    const challenges = createAuthTotpChallengeStore(binding, keyReader);
    const proof = await credentials.verifyFirstFactor(email, password);
    if (!proof) throw new Error("Expected verified password proof");
    const browser = "a".repeat(64);
    expect(await challenges.begin(proof, browser, now)).toBeNull();
    const pending = await factors.beginEnrollment(userId, 1, now);
    if (!pending) throw new Error("Expected a pending authenticator");
    const { factorId, seed } = pending;
    expect(await factors.confirmEnrollment(userId, factorId, syntheticTotp(seed, now), now)).toBe(
      true,
    );
    const a = await challenges.begin(proof, browser, now);
    const b = await challenges.begin(proof, browser, now);
    if (!a || !b) throw new Error("Expected active MFA challenges");
    const code = syntheticTotp(seed, following);
    expect(await challenges.complete(a.token, "b".repeat(64), code, following)).toBeNull();
    expect(await challenges.complete(a.token, browser, code, a.expiresAt)).toBeNull();
    const result = await Promise.all([
      challenges.complete(a.token, browser, code, following),
      challenges.complete(a.token, browser, code, following),
      challenges.complete(b.token, browser, code, following),
    ]);
    const successful = result.filter((value) => value !== null);
    expect(successful).toHaveLength(1);
    const authenticated = successful[0];
    if (!authenticated) throw new Error("Expected one authenticated session");
    expect(await sessions.findActive(authenticated.token, following)).toMatchObject({ userId });
    expect(authenticated.expiresAt.getTime() - following.getTime()).toBe(86_400_000);
    expect(await challenges.complete(a.token, browser, code, following)).toBeNull();
    expect(await challenges.complete(b.token, browser, code, following)).toBeNull();

    const recovery = createAuthRecoveryCodeStore(binding);
    const ordinary = await sessions.create(
      userId,
      following,
      new Date(following.getTime() + 900_000),
    );
    expect(await recovery.rotate(ordinary.token, following)).toBeNull();
    const older = await recovery.rotate(authenticated.token, following);
    const replacement = await recovery.rotate(authenticated.token, following);
    if (!older || !replacement) throw new Error("Expected recovery codes after authenticator MFA");
    expect(new Set(replacement).size).toBe(10);
    const r1 = await challenges.begin(proof, browser, following);
    const r2 = await challenges.begin(proof, browser, following);
    if (!r1 || !r2) throw new Error("Expected recovery challenges");
    expect(
      await challenges.completeWithRecovery(r1.token, browser, older[0], following),
    ).toBeNull();
    expect(
      await challenges.completeWithRecovery(r1.token, "c".repeat(64), replacement[0], following),
    ).toBeNull();
    const results = await Promise.all([
      challenges.completeWithRecovery(r1.token, browser, replacement[0].toLowerCase(), following),
      challenges.completeWithRecovery(r2.token, browser, replacement[0], following),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const recovered = results.find(Boolean);
    if (!recovered) throw new Error("Expected one recovery session");
    expect(await sessions.findActive(recovered.token, following)).toMatchObject({ userId });
    expect(recovered.expiresAt.getTime() - following.getTime()).toBe(86_400_000);
    expect(await recovery.rotate(recovered.token, following)).toBeNull();
    await binding
      .prepare("INSERT INTO staff_role_assignments(user_id,role,granted_at) VALUES(?,'owner',?)")
      .bind(userId, following.getTime() + 1)
      .run();
    const ownerAt = new Date(following.getTime() + 60_000);
    const ownerChallenge = await challenges.begin(proof, browser, ownerAt);
    expect(ownerChallenge).not.toBeNull();
    const ownerSession = await challenges.complete(
      ownerChallenge!.token,
      browser,
      syntheticTotp(seed, ownerAt),
      ownerAt,
    );
    expect(ownerSession!.expiresAt.getTime() - ownerAt.getTime()).toBe(86_400_000);
    expect(
      await sessions.findActive(ownerSession!.token, new Date(ownerAt.getTime() + 900_001)),
    ).not.toBeNull();
    expect(
      await createStaffAuthorizationActions(binding).execute(
        ownerSession!.token,
        { kind: "assign", target: "absent", role: "support", confirm: true },
        new Date(ownerAt.getTime() + 300_001),
      ),
    ).toBeNull();
    await binding.prepare("DELETE FROM staff_role_assignments WHERE user_id=?").bind(userId).run();

    expect(
      await recovery.rotate(authenticated.token, new Date(following.getTime() + 300_000)),
    ).toBeNull();
    const persistedCodes = await binding
      .prepare("SELECT code_hash, consumed_at FROM auth_recovery_codes WHERE user_id = ?")
      .bind(userId)
      .all<{ code_hash: string; consumed_at: number | null }>();
    expect(persistedCodes.results).toHaveLength(10);
    expect(persistedCodes.results.filter((row) => row.consumed_at !== null)).toHaveLength(1);
    expect(persistedCodes.results.every((row) => /^[0-9a-f]{64}$/.test(row.code_hash))).toBe(true);

    const stale = await challenges.begin(proof, browser, following);
    const reset = await createAuthActionTokenStore(binding).issue(
      userId,
      "reset_password",
      following,
    );
    if (!stale || !reset) throw new Error("Expected a challenge and password reset");
    expect(
      await credentials.resetPassword(reset, "another synthetic two factor password", later),
    ).toBe(true);
    expect(await challenges.begin(proof, browser, later)).toBeNull();
    expect(
      await challenges.complete(stale.token, browser, syntheticTotp(seed, later), later),
    ).toBeNull();
    expect(await sessions.findActive(authenticated.token, later)).toBeNull();
  });

  it("enforces account admission limits atomically without storing the identifier", async () => {
    const key = await crypto.subtle.generateKey(
      { name: "HMAC", hash: "SHA-256", length: 256 },
      false,
      ["sign"],
    );
    const admission = createAuthAdmissionStore(binding, key);
    const address = "admission-synthetic@example.test";
    const now = new Date("2026-01-01T00:00:00Z");
    expect(await admission.consume("password", "", now)).toBe(false);
    const simultaneous = await Promise.all(
      Array.from({ length: 12 }, () => admission.consume("password", address, now)),
    );
    expect(simultaneous.filter(Boolean)).toHaveLength(6);
    expect(await admission.consume("password", address, new Date(now.getTime() + 599_999))).toBe(
      false,
    );
    expect(await admission.consume("password", address, new Date(now.getTime() + 600_000))).toBe(
      true,
    );
    expect(await admission.consume("password", address, now)).toBe(false);
    expect(await admission.consume("password", "another-address@example.test", now)).toBe(true);
    const mail = await Promise.all(
      Array.from({ length: 7 }, () => admission.consume("recoveryEmail", address, now)),
    );
    expect(mail.filter(Boolean)).toHaveLength(3);
    const stored = await binding
      .prepare("SELECT scope_hash FROM auth_admission_buckets")
      .all<{ scope_hash: string }>();
    expect(stored.results).toHaveLength(3);
    expect(stored.results.every((entry) => /^[0-9a-f]{64}$/.test(entry.scope_hash))).toBe(true);
    expect(await admission.purgeExpired(new Date(now.getTime() + 600_000))).toBe(1);
    expect(await admission.purgeExpired(new Date(now.getTime() + 1_800_000))).toBe(2);
  });

  it("sends password recovery only for admitted verified accounts with a stored password", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const email = "worker-password-recovery@example.test";
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const credentials = createAuthCredentialStore(binding);
    const { userId } = await credentials.register(
      {
        ...policy,
        email,
        displayName: "Recovery request fixture",
        password: "synthetic password request fixture",
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    const admission = { consume: vi.fn(async () => true) };
    const deliver = vi.fn(async () => ({ providerId: "synthetic-recovery-mail" }));
    const process = createPasswordRecoveryProcessor(binding, admission, deliver);
    await process({ email, recipient: "not-the-account@example.test" }, now);
    expect(admission.consume).not.toHaveBeenCalled();
    await process({ email: "missing-user@example.test" }, now);
    await process({ email }, now);
    expect(deliver).not.toHaveBeenCalled();
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
      .bind(now.getTime(), userId)
      .run();
    admission.consume.mockResolvedValueOnce(false);
    await process({ email }, now);
    expect(deliver).not.toHaveBeenCalled();
    await expect(
      process({ email: " WORKER-PASSWORD-RECOVERY@example.test " }, now),
    ).resolves.toBeUndefined();
    expect(admission.consume).toHaveBeenLastCalledWith("recoveryEmail", email, now);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledWith(
      "reset_password",
      email,
      expect.stringMatching(/^[0-9a-f]{64}$/),
    );
  });

  it("locks scheduled accounts, preserves shared ownership, and cancels within the recovery window", async () => {
    const id = "account-deletion-fixture",
      peer = "account-deletion-peer",
      email = "deletion@example.test";
    const now = new Date(),
      expires = new Date(now.getTime() + 900_000);
    await binding.batch([
      binding
        .prepare(
          "INSERT INTO users(id,display_name) VALUES(?,'Deletion fixture'),(?,'Peer fixture')",
        )
        .bind(id, peer),
      binding
        .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)")
        .bind(id, email, now.getTime()),
      binding
        .prepare(
          "INSERT INTO campaigns(id,owner_id,name) VALUES('shared-delete-fixture',?,'Shared campaign')",
        )
        .bind(id),
      binding
        .prepare(
          "INSERT INTO campaign_members(campaign_id,user_id) VALUES('shared-delete-fixture',?),('shared-delete-fixture',?)",
        )
        .bind(id, peer),
    ]);
    const deletion = createAccountDeletionStore(binding);
    const browser = createAuthWebSessionStore(binding);
    const grants = createAuthNativeGrantStore(binding);
    const device = createAuthNativeSessionStore(binding);
    const active = await browser.create(id, now, expires);
    const second = await browser.create(id, now, expires);
    const pkce = await createPkcePair();
    const client = {
      clientId: "endless-codex-desktop",
      redirectUri: "http://127.0.0.1:49180/auth/native/desktop/callback",
    };
    const grant = await grants.issue(active.token, client, pkce.challenge, now);
    if (!grant) throw new Error("Expected grant");
    const native = await grants.redeem(grant.code, client, pkce.verifier, now);
    if (!native) throw new Error("Expected native session");
    const request = { sessionToken: active.token, userId: id, revision: null, now };
    expect(await deletion.blockers(id)).toEqual({ sharedCampaigns: 1, staff: false });
    expect(await deletion.schedule(request)).toBeNull();
    await binding
      .prepare("UPDATE campaigns SET owner_id=? WHERE id='shared-delete-fixture'")
      .bind(peer)
      .run();
    const pending = await deletion.schedule(request);
    if (!pending) throw new Error("Expected deletion request");
    expect(pending.recoverUntil.getTime() - now.getTime()).toBe(deletionRecoveryMs);
    expect(await deletion.schedule(request)).toBeNull();
    expect(await browser.findActive(active.token, now)).toBeNull();
    expect(await browser.findActive(second.token, now)).toBeNull();
    expect(await device.findActive(native.accessToken, client.clientId, now)).toBeNull();
    await expect(browser.create(id, now, expires)).rejects.toThrow(
      "account temporarily unavailable",
    );
    expect(await deletion.cancel("other@example.test", pending.recoveryCode, now)).toBe(false);
    expect(await deletion.cancel(email, pending.recoveryCode, pending.recoverUntil)).toBe(false);
    expect(await deletion.cancel(email, pending.recoveryCode, now)).toBe(true);
    expect(await deletion.cancel(email, pending.recoveryCode, now)).toBe(false);
    expect(await browser.findActive(active.token, now)).toBeNull();
    expect(
      await browser.findActive((await browser.create(id, now, expires)).token, now),
    ).not.toBeNull();
    expect(
      await binding
        .prepare("SELECT owner_id FROM campaigns WHERE id='shared-delete-fixture'")
        .first("owner_id"),
    ).toBe(peer);
    const digest = await binding
      .prepare("SELECT recovery_hash FROM account_deletion_requests WHERE user_id=?")
      .bind(id)
      .first("recovery_hash");
    expect(digest).not.toBe(pending.recoveryCode);
  });

  it("purges one expired account, retains anonymous shared history, and retries R2 cleanup", async () => {
    const user = "cleanup-expired";
    const peer = "cleanup-peer";
    const cancelled = "cleanup-cancelled";
    const request = "cleanup-request";
    const at = Date.now();
    const until = at + deletionRecoveryMs;
    await Promise.all(
      [user, peer, cancelled].map((id) => createAuthorizationUser(binding, id, at)),
    );
    const run = (sql: string, ...args: (string | number)[]) =>
      binding
        .prepare(sql)
        .bind(...args)
        .run();
    const count = (sql: string) => binding.prepare(sql).first<number>("total");
    const media: R2Bucket = await mf.getR2Bucket("MEDIA");
    const profileDigest = await privateProfileDigest(user);
    const keys = [
      privateLoadoutKey(profileDigest),
      privatePictureKey(profileDigest),
      privateExportKey(await privateExportDigest(user)),
      privateExportJobKey(await privateExportDigest(user), "test-job"),
    ];
    const peerKey = privatePictureKey(await privateProfileDigest(peer));
    const catalogKey = "profiles/catalog/v1/pictures/keep.png";
    await Promise.all(
      [...keys, peerKey, catalogKey].map((key) => media.put(key, "synthetic data")),
    );
    const lostConnection = vi.fn(async () => {
      throw new Error("Simulated temporary R2 error");
    });
    const failedMedia = {
      list: () => Promise.resolve({ objects: keys[3] ? [{ key: keys[3] }] : [], truncated: false }),
      delete: lostConnection,
    } as unknown as R2Bucket;
    const cleanup = createAccountDeletionCleanup(binding, media);
    const pendingCleanup = createAccountDeletionCleanup(binding, failedMedia);

    await run(
      "INSERT INTO campaigns(id,owner_id,name) VALUES('cleanup-solo',?,'Solo'),('cleanup-shared',?,'Shared')",
      user,
      peer,
    );
    await run(
      "INSERT INTO campaign_members(campaign_id,user_id) VALUES('cleanup-solo',?),('cleanup-shared',?),('cleanup-shared',?)",
      user,
      user,
      peer,
    );
    await run(
      "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES('cleanup-char-solo','cleanup-solo',?,'Private'),('cleanup-char-shared','cleanup-shared',?,'Personal name')",
      user,
      user,
    );
    await run("INSERT INTO items(id,name) VALUES('cleanup-item','Test item')");
    await run(
      "INSERT INTO character_inventory(id,character_id,item_id) VALUES('cleanup-inv-solo','cleanup-char-solo','cleanup-item'),('cleanup-inv-shared','cleanup-char-shared','cleanup-item')",
    );
    await run(
      "INSERT INTO campaign_authorization_audit(id,campaign_id,actor_id,subject_id,kind,detail) VALUES('cleanup-event','cleanup-shared',?,?,'set-assistant','private fixture')",
      user,
      peer,
    );
    await run(
      "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) VALUES('cleanup-flag',1,1,?,'private reason')",
      user,
    );
    await run(
      "INSERT INTO account_deletion_requests(id,user_id,recovery_hash,requested_at,recover_until) VALUES(?,?,?,?,?)",
      request,
      user,
      "a".repeat(64),
      at,
      until,
    );
    await run(
      "INSERT INTO account_deletion_requests(id,user_id,recovery_hash,requested_at,recover_until,cancelled_at) VALUES(?,?,?,?,?,?)",
      "cleanup-cancel-request",
      cancelled,
      "b".repeat(64),
      at,
      until,
      at,
    );

    expect(await cleanup.purgeExpiredRequest(request, new Date(until - 1))).toBe(false);
    expect(await cleanup.purgeExpiredRequest("cleanup-cancel-request", new Date(until))).toBe(
      false,
    );
    await run("INSERT INTO campaign_members(campaign_id,user_id) VALUES('cleanup-solo',?)", peer);
    expect(await cleanup.purgeExpiredRequest(request, new Date(until))).toBe(false);
    await run("DELETE FROM campaign_members WHERE campaign_id='cleanup-solo' AND user_id=?", peer);
    await run("INSERT INTO staff_role_assignments(user_id,role) VALUES(?,'support')", user);
    expect(await cleanup.purgeExpiredRequest(request, new Date(until))).toBe(false);
    await run("UPDATE staff_role_assignments SET revoked_at=granted_at WHERE user_id=?", user);
    expect(await count("SELECT count(*) total FROM account_deletion_media_jobs")).toBe(0);

    const attempts = await Promise.all([
      cleanup.purgeExpiredRequest(request, new Date(until)),
      cleanup.purgeExpiredRequest(request, new Date(until)),
    ]);
    expect(attempts.filter(Boolean)).toHaveLength(1);
    expect(await count("SELECT count(*) total FROM users WHERE id='cleanup-expired'")).toBe(0);
    expect(
      await count("SELECT count(*) total FROM auth_identities WHERE user_id='cleanup-expired'"),
    ).toBe(0);
    expect(
      await count(
        "SELECT count(*) total FROM account_deletion_requests WHERE id='cleanup-request'",
      ),
    ).toBe(0);
    expect(
      await count(
        "SELECT count(*) total FROM users WHERE id IN ('cleanup-peer','cleanup-cancelled')",
      ),
    ).toBe(2);
    expect(await count("SELECT count(*) total FROM campaigns WHERE id='cleanup-solo'")).toBe(0);
    expect(
      await count("SELECT count(*) total FROM character_inventory WHERE id='cleanup-inv-solo'"),
    ).toBe(0);
    expect(
      await count("SELECT count(*) total FROM character_inventory WHERE id='cleanup-inv-shared'"),
    ).toBe(1);
    expect(
      await count(
        "SELECT count(*) total FROM campaigns WHERE id='cleanup-shared' AND owner_id='cleanup-peer'",
      ),
    ).toBe(1);
    expect(
      await count("SELECT count(*) total FROM campaign_members WHERE campaign_id='cleanup-shared'"),
    ).toBe(1);
    expect(
      await count(
        "SELECT count(*) total FROM campaign_authorization_audit WHERE id='cleanup-event' AND actor_id='deleted-actor' AND subject_id='cleanup-peer' AND detail IS NULL",
      ),
    ).toBe(1);
    expect(
      await count(
        "SELECT count(*) total FROM characters c JOIN users u ON u.id=c.owner_id LEFT JOIN auth_identities i ON u.id=i.user_id WHERE c.id='cleanup-char-shared' AND i.user_id IS NULL AND c.name='Deleted player character' AND u.display_name='Deleted player'",
      ),
    ).toBe(1);
    expect(
      await count(
        "SELECT count(*) total FROM feature_flag_changes WHERE key='cleanup-flag' AND reason='Removed with deleted account'",
      ),
    ).toBe(1);
    expect(await pendingCleanup.drainMediaJobs()).toEqual({ completed: 0, pending: 1 });
    expect(lostConnection).toHaveBeenCalledWith(keys);
    expect(await count("SELECT count(*) total FROM account_deletion_media_jobs")).toBe(1);
    expect(await cleanup.drainMediaJobs()).toEqual({ completed: 1, pending: 0 });
    expect(await Promise.all(keys.map((key) => media.head(key)))).toEqual(keys.map(() => null));
    expect(await media.head(peerKey)).not.toBeNull();
    expect(await media.head(catalogKey)).not.toBeNull();
    expect(await cleanup.drainMediaJobs()).toEqual({ completed: 0, pending: 0 });
  });

  it("builds a large export in the background, discards failed attempts, and protects other accounts", async () => {
    const user = "large-export-account";
    const other = "large-export-other";
    const now = Date.now();
    const media: R2Bucket = await mf.getR2Bucket("MEDIA");
    await Promise.all([user, other].map((id) => createAuthorizationUser(binding, id, now)));
    const run = (sql: string, ...values: (string | number)[]) =>
      binding
        .prepare(sql)
        .bind(...values)
        .run();
    await run(
      "INSERT INTO campaigns(id,owner_id,name) VALUES('large-export-campaign',?,'Own'),('large-export-other-campaign',?,'Other private campaign')",
      user,
      other,
    );
    await run(
      `WITH RECURSIVE counter(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM counter WHERE n<1800)
      INSERT INTO characters(id,campaign_id,owner_id,name)
      SELECT 'large-fixture-'||n,'large-export-campaign',?,printf('%04200d',n) FROM counter`,
      user,
    );
    await run(
      "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES('other-export-char','large-export-other-campaign',?,'Other private character')",
      other,
    );
    const exporter = createAccountExportStore(binding, media);
    expect(await exporter.enqueue(user, now)).toBe(true);
    expect(await exporter.enqueue(user, now)).toBe(false);
    expect((await exporter.status(user, now)).state).toBe("pending");
    expect(await exporter.download(user, new Date(now))).toBeNull();
    expect((await exporter.status(other, now)).state).toBe("idle");
    const retry = createAccountExportStore(binding, {
      ...media,
      get: (key: string) => media.get(key),
      delete: (key: string) => media.delete(key),
      createMultipartUpload: async () => {
        throw new Error("simulated interruption");
      },
    } as R2Bucket);
    expect(await retry.process(user)).toBe(true);
    expect((await exporter.status(user, Date.now())).state).toBe("pending");
    expect(await exporter.download(user, new Date())).toBeNull();
    await run("UPDATE account_export_jobs SET available_at=? WHERE user_id=?", Date.now(), user);

    const results = await Promise.all([exporter.process(user), exporter.process(user)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const status = await exporter.status(user, Date.now());
    expect(status.state).toBe("ready");
    if (status.state !== "ready") throw new Error("Expected complete export");
    const expiry = Date.parse(status.expiresAt);
    const file = await exporter.download(user, new Date());
    if (!file) throw new Error("Expected private file");
    expect(file.size).toBeGreaterThan(5 * 1024 * 1024);
    expect(expiry - file.uploaded.getTime()).toBe(86_400_000);
    const value = await file.json<{
      account: { email: string };
      ownedCharacters: { id: string }[];
    }>();
    expect(value.account.email).toBe(user + "@example.test");
    expect(value.ownedCharacters).toHaveLength(1800);
    expect(new Set(value.ownedCharacters.map(({ id }) => id)).size).toBe(1800);
    expect(value.ownedCharacters.at(-1)?.id).toBe("large-fixture-1800");
    expect(JSON.stringify(value)).not.toMatch(/Other private|_export_cursor|password_hash/);
    expect(await exporter.download(other, new Date())).toBeNull();
    expect(await exporter.download(user, new Date(expiry))).toBeNull();
  }, 30_000);

  it("pins both campaign systems and saves only the matching owner sheet at the right revision", async () => {
    const ownerId = "persist-fixture-owner";
    const visitorId = "persist-fixture-visitor";
    const now = new Date(Date.now() - 100);
    const at = now.getTime();
    await Promise.all([ownerId, visitorId].map((id) => createAuthorizationUser(binding, id, at)));
    const auth = createAuthWebSessionStore(binding);
    const [owner, visitor] = await Promise.all(
      [ownerId, visitorId].map((id) => auth.create(id, now, new Date(at + 600_000))),
    );
    const run = (sql: string, ...params: (string | number)[]) =>
      binding
        .prepare(sql)
        .bind(...params)
        .run();
    for (const key of ["campaigns", "characters"]) {
      await run(
        `INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason)
        SELECT ?1,coalesce(max(revision),0)+1,1,?2,'Isolated 4.6 test' FROM feature_flag_changes WHERE key=?1`,
        key,
        ownerId,
      );
    }
    try {
      const store = createCampaignPersistenceStore(binding);
      expect(
        await store.createCampaign(owner.token, { name: "Not a system", system: "d20" }, now),
      ).toBeNull();
      await run(
        "INSERT INTO campaigns(id,owner_id,name) VALUES('legacy-no-pin',?,'Legacy fixture')",
        ownerId,
      );
      await expect(
        run("INSERT INTO campaign_rulesets VALUES('legacy-no-pin','d20',1,1)"),
      ).rejects.toThrow(/campaign_system_known/);
      expect(await store.ruleset(owner.token, "legacy-no-pin", now)).toBeNull();
      const classic = await store.createCampaign(
        owner.token,
        { name: "Classic", system: CampaignSystem.Dnd35 },
        now,
      );
      const remaster = await store.createCampaign(
        owner.token,
        { name: "Remaster", system: CampaignSystem.Pathfinder2eRemaster },
        now,
      );
      if (!classic || !remaster) throw new Error("Campaign insertion failed.");
      expect(await store.ruleset(owner.token, classic.id, now)).toEqual({
        system: CampaignSystem.Dnd35,
        rulesetVersion: 1,
        sheetVersion: 1,
      });
      expect(await store.ruleset(visitor.token, classic.id, now)).toBeNull();
      expect(
        await store.createCharacter(
          visitor.token,
          classic.id,
          { name: "Outside the campaign" },
          now,
        ),
      ).toBeNull();
      const first = await store.createCharacter(
        owner.token,
        classic.id,
        { name: "Classic hero" },
        now,
      );
      const second = await store.createCharacter(
        owner.token,
        remaster.id,
        { name: "Remaster hero" },
        now,
      );
      if (!first || !second) throw new Error("Character insertion failed.");
      expect(first.sheet).toHaveProperty("abilityScores.str", 10);
      expect(second.sheet).toHaveProperty("abilityModifiers.str", 0);
      expect(first.sheet).not.toHaveProperty("abilityModifiers");
      await expect(
        run("UPDATE campaign_rulesets SET ruleset_version=2 WHERE campaign_id=?", classic.id),
      ).rejects.toThrow(/immutable/);
      await expect(
        run("DELETE FROM campaign_rulesets WHERE campaign_id=?", classic.id),
      ).rejects.toThrow(/immutable/);
      await expect(
        run(
          "INSERT OR REPLACE INTO campaign_rulesets VALUES(?,?,2,1)",
          classic.id,
          CampaignSystem.Pathfinder2eRemaster,
        ),
      ).rejects.toThrow(/immutable/);
      await expect(
        run("UPDATE characters SET campaign_id=? WHERE id=?", remaster.id, first.id),
      ).rejects.toThrow(/cannot move/);
      await expect(
        run(
          "UPDATE character_sheets SET sheet=? WHERE character_id=?",
          JSON.stringify(second.sheet),
          first.id,
        ),
      ).rejects.toThrow(/does not match/);
      expect(await store.readSheet(owner.token, remaster.id, first.id, now)).toBeNull();
      expect(await store.readSheet(visitor.token, classic.id, first.id, now)).toBeNull();
      expect(
        await store.saveSheet(owner.token, classic.id, first.id, 1, second.sheet, now),
      ).toEqual({ state: "invalid" });

      const races = await Promise.all(
        [10, 20].map((experience) =>
          store.saveSheet(
            owner.token,
            classic.id,
            first.id,
            1,
            { ...first.sheet, experience },
            now,
          ),
        ),
      );
      expect(races.map((row) => row.state).sort()).toEqual(["conflict", "saved"]);
      expect(await store.readSheet(owner.token, classic.id, first.id, now)).toMatchObject({
        revision: 2,
      });
      expect(
        await store.saveSheet(visitor.token, classic.id, first.id, 2, first.sheet, now),
      ).toEqual({ state: "missing" });
      const extended = {
        ...first.sheet,
        details: {
          identity: { raceId: "human", alignment: "ng" },
          advancement: { classLevels: [{ classId: "fighter", level: 3 }] },
          combat: { hitPoints: { maximum: 25, current: 17, nonlethal: 2 } },
          spellcasting: [
            {
              sourceId: "wizard",
              tradition: "arcane",
              spells: [{ spellId: "fixture-spell", level: 1 }],
            },
          ],
          feats: [{ featId: "fixture-feat" }],
        },
      };
      expect(
        await store.saveSheet(owner.token, classic.id, first.id, 2, extended, now),
      ).toMatchObject({ state: "saved", revision: 3 });
      expect(await store.readSheet(owner.token, classic.id, first.id, now)).toMatchObject({
        sheet: extended,
        revision: 3,
      });
      expect(
        await store.saveSheet(
          owner.token,
          classic.id,
          first.id,
          3,
          { ...first.sheet, experience: 123 },
          now,
        ),
      ).toMatchObject({
        state: "saved",
        revision: 4,
        sheet: { details: extended.details, experience: 123 },
      });
      expect(await store.saveSheet(owner.token, classic.id, first.id, 3, first.sheet, now)).toEqual(
        { state: "conflict" },
      );
      expect(await store.saveSheet(visitor.token, classic.id, first.id, 4, extended, now)).toEqual({
        state: "missing",
      });

      const origin = "http://localhost:5173";
      const app = createApp();
      const env = {
        DB: binding,
        APP_ENV: "test",
        AUTH_OAUTH_PREVIEW_ORIGIN: origin,
        AUTH_PRODUCT_ROUTES_ENABLED: "true",
        AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "true",
        ANONYMOUS_RATE_LIMITER: { limit: async () => ({ success: true }) },
      } as unknown as Env;
      const post = (procedure: string, input: unknown, csrf?: string, target = env) =>
        app.request(
          origin + "/api/v1/trpc/" + procedure,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: origin,
              Cookie: "authjs.session-token=" + owner.token,
              "CF-Connecting-IP": "192.0.2.6",
              ...(csrf ? { "X-CSRF-Token": csrf } : {}),
            },
            body: JSON.stringify(input),
          },
          target,
        );
      const start = await post("authorization.csrf", null);
      expect(start.status).toBe(200);
      const csrf = (await start.json<{ result: { data: { csrfToken: string } } }>()).result.data
        .csrfToken;
      expect(
        (await post("campaigns.create", { name: "CSRF rejection", system: CampaignSystem.Dnd35 }))
          .status,
      ).toBe(403);
      expect(
        (
          await post(
            "campaigns.create",
            { name: "Closed gate", system: CampaignSystem.Dnd35 },
            csrf,
            { ...env, AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "false" } as unknown as Env,
          )
        ).status,
      ).toBe(404);
      expect(
        (await post("campaigns.create", { name: "Bad edition", system: "pathfinder-1e" }, csrf))
          .status,
      ).toBe(400);
      const created = await post(
        "campaigns.create",
        { name: "API campaign", system: CampaignSystem.Pathfinder2eRemaster },
        csrf,
      );
      expect(created.status).toBe(200);
      const id = (await created.json<{ result: { data: { id: string } } }>()).result.data.id;
      expect(await store.readWorld(owner.token, id, new Date())).toEqual({
        canEdit: true,
        world: null,
      });
      const world = {
        name: "Frost Basin",
        premise: "River ports join distant holds.",
        startingLocation: "North Gate",
      };
      const saveTime = new Date();
      expect(await store.readWorld(visitor.token, id, saveTime)).toBeNull();
      expect(await store.saveWorld(owner.token, id, 0, world, saveTime)).toEqual({
        ...world,
        revision: 1,
      });
      expect(await store.saveWorld(owner.token, id, 0, world, saveTime)).toBeNull();
      await run(
        "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)",
        id,
        visitorId,
        at,
      );
      expect(await store.readWorld(visitor.token, id, saveTime)).toEqual({
        canEdit: false,
        world: { ...world, revision: 1 },
      });
      expect(
        await store.saveWorld(
          visitor.token,
          id,
          1,
          { ...world, name: "Overwritten by visitor" },
          saveTime,
        ),
      ).toBeNull();
      const worlds = await store.createCampaign(
        owner.token,
        { name: "Made together", system: CampaignSystem.Dnd35, world },
        now,
      );
      if (!worlds) throw new Error("Expected atomic campaign and world creation.");
      expect(await store.readWorld(owner.token, worlds.id, now)).toEqual({
        canEdit: true,
        world: { ...world, revision: 1 },
      });
      const apiCharacter = await post(
        "characters.create",
        { campaignId: id, name: "API hero" },
        csrf,
      );
      expect(apiCharacter.status).toBe(200);
      expect(await apiCharacter.json()).toMatchObject({
        result: { data: { system: CampaignSystem.Pathfinder2eRemaster, revision: 1 } },
      });
      expect(newBuiltInSheet(CampaignSystem.Dnd35).system).toBe(CampaignSystem.Dnd35);
      await run("UPDATE campaigns SET deleted_at=? WHERE id=?", at, classic.id);
      expect(await store.readSheet(owner.token, classic.id, first.id, now)).toBeNull();
      await run("DELETE FROM campaign_members WHERE campaign_id=?", id);
      await run("DELETE FROM characters WHERE campaign_id=?", id);
      await run("DELETE FROM campaigns WHERE id=?", id);
      expect(
        await binding
          .prepare("SELECT campaign_id FROM campaign_worlds WHERE campaign_id=?")
          .bind(id)
          .first(),
      ).toBeNull();
      expect(
        await binding
          .prepare("SELECT campaign_id FROM campaign_rulesets WHERE campaign_id=?")
          .bind(id)
          .first(),
      ).toBeNull();
    } finally {
      await run("DELETE FROM feature_flag_changes WHERE actor_id=?", ownerId);
    }
  }, 30_000);

  it("links sandbox Checkout through the mounted API and withholds links after session revocation", async () => {
    const now = new Date(Date.now() - 1000);
    const who = "checkout-route-owner";
    const web = createAuthWebSessionStore(binding);
    await binding.batch([
      binding.prepare("INSERT INTO users(id,display_name) VALUES(?,'Checkout fixture')").bind(who),
      binding
        .prepare(
          "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,'checkout-fixture@example.test',?)",
        )
        .bind(who, now.getTime()),
    ]);
    const session = await web.create(who, now, new Date(Date.now() + 90_000));
    const origin = "http://localhost:8787";
    const app = createApp();
    const env = {
      APP_ENV: "test",
      DB: binding,
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
      STRIPE_SANDBOX_CHECKOUT_PREVIEW_ENABLED: "true",
      STRIPE_SANDBOX_SECRET_KEY: "sk_test_fixture_only",
      ANONYMOUS_RATE_LIMITER: { limit: async () => ({ success: true }) },
    } as unknown as Env;
    const send = (body: object, headers: Record<string, string> = {}) =>
      app.request(
        origin + "/api/v1/billing/stripe/checkout-preview",
        {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "CF-Connecting-IP": "192.0.2.45",
            Cookie: "authjs.session-token=" + session.token,
            ...headers,
          },
          body: JSON.stringify(body),
        },
        env,
      );
    const sku = { kind: "monthly", usdCents: 999 };
    try {
      const stripe = vi.spyOn(globalThis, "fetch");
      stripe.mockImplementation(async (url, init) => {
        expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
        const payload = init?.body as URLSearchParams;
        expect(payload.get("client_reference_id")).toBe(who);
        expect(payload.get("success_url")).toBe(
          origin + "/account/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}",
        );
        return Response.json({
          id: "cs_test_fixture_first",
          url: "https://checkout.stripe.com/c/test-fixture",
        });
      });
      const admission = await send({}, { "X-Checkout-Action": "csrf" });
      expect(admission.status).toBe(200);
      const { csrfToken } = await admission.json<{ csrfToken: string }>();
      const proof = { "X-CSRF-Token": csrfToken };
      expect((await send(sku)).status).toBe(403);
      expect((await send({ ...sku, userId: "other" }, proof)).status).toBe(400);
      expect((await send(sku, proof)).status).toBe(503);
      expect(stripe).not.toHaveBeenCalled();
      const migration = readFileSync(
        new URL("../../../migrations/0048_stripe_sandbox_checkout_intents.sql", import.meta.url),
        "utf8",
      );
      await binding.batch(
        migration
          .split("--> statement-breakpoint")
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => binding.prepare(p)),
      );
      const success = await send(sku, proof);
      expect(success.status).toBe(200);
      expect(success.headers.get("cache-control")).toBe("no-store");
      expect(await success.json()).toEqual({ url: "https://checkout.stripe.com/c/test-fixture" });
      const saved = await binding
        .prepare(
          "SELECT user_id,kind,usd_cents FROM stripe_sandbox_checkout_intents WHERE session_id=?",
        )
        .bind("cs_test_fixture_first")
        .first();
      expect(saved).toEqual({ user_id: who, kind: "monthly", usd_cents: 999 });
      stripe.mockImplementationOnce(async () => {
        await binding
          .prepare("UPDATE auth_web_sessions SET revoked_at=? WHERE user_id=?")
          .bind(Date.now(), who)
          .run();
        return Response.json({
          id: "cs_test_fixture_revoked",
          url: "https://checkout.stripe.com/c/test-revoked",
        });
      });
      const rejected = await send(sku, proof);
      expect(rejected.status).toBe(503);
      expect(await rejected.text()).toBe("");
      expect(
        await binding
          .prepare("SELECT session_id FROM stripe_sandbox_checkout_intents WHERE session_id=?")
          .bind("cs_test_fixture_revoked")
          .first(),
      ).toBeNull();
      expect((await send(sku, proof)).status).toBe(401);
      expect(stripe).toHaveBeenCalledTimes(2);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("purges expired gameplay only with complete external receipts and rolls back dependent cleanup", async () => {
    const sql = (query: string, ...values: (string | number)[]) =>
      binding.prepare(query).bind(...values);
    const owner = "purge-synthetic-" + crypto.randomUUID();
    const campaign = "purge-campaign-" + crypto.randomUUID();
    const character = "purge-character-" + crypto.randomUUID();
    const later = "purge-other-" + crypto.randomUUID();
    const item = "purge-item-" + crypto.randomUUID();
    const inventory = "purge-inventory-" + crypto.randomUUID();
    const at = Date.now();
    const deletedAt = at - gameplayRecoveryWindowMs;
    const installation = "synthetic-purge-test";
    const ticket = {
      kind: "campaign",
      entityId: campaign,
      campaignId: campaign,
      deletedAt,
    } as const;
    const records = [
      { kind: "campaign", entityId: campaign, campaignId: campaign, recordedAt: at },
      { kind: "character", entityId: character, campaignId: campaign, recordedAt: at },
    ];
    const attempt = async (
      rows: typeof records,
      t: Parameters<typeof purgeRecordedGameplayDeletion>[4] = ticket,
      when = at,
      digest?: string,
    ) => {
      const raw = JSON.stringify({
        version: 1,
        installationId: installation,
        generation: 1,
        tombstones: rows,
      });
      return purgeRecordedGameplayDeletion(
        binding,
        installation,
        raw,
        {
          installationId: installation,
          generation: 1,
          manifestSha256: digest ?? (await hashOpaqueAuthToken(raw)),
        },
        t,
        new Date(when),
      );
    };
    await binding.batch([
      sql("INSERT INTO users(id,display_name) VALUES(?,'Synthetic purge')", owner),
      sql(
        "INSERT INTO campaigns(id,owner_id,name,deleted_at) VALUES(?,?,'Purge fixture',?),(?,?,'Keep fixture',?)",
        campaign,
        owner,
        deletedAt,
        later,
        owner,
        deletedAt + 1,
      ),
      sql(
        "INSERT INTO campaign_members(campaign_id,user_id) VALUES(?,?),(?,?)",
        campaign,
        owner,
        later,
        owner,
      ),
      sql(
        "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES(?,?,?,'Synthetic character')",
        character,
        campaign,
        owner,
      ),
      sql("INSERT INTO items(id,name) VALUES(?,'Synthetic item')", item),
      sql(
        "INSERT INTO character_inventory(id,character_id,item_id) VALUES(?,?,?)",
        inventory,
        character,
        item,
      ),
      sql(
        "INSERT INTO campaign_rulesets(campaign_id,system,ruleset_version,sheet_version) VALUES(?,'dnd-3.5',1,1)",
        campaign,
      ),
    ]);
    try {
      expect(await attempt(records, ticket, at, "0".repeat(64))).toMatchObject({
        state: "rejected",
      });
      expect(await attempt(records, ticket, at - 1)).toMatchObject({ state: "rejected" });
      expect(await attempt(records.slice(0, 1))).toEqual({ state: "not-eligible" });
      expect(await attempt(records, { ...ticket, deletedAt: deletedAt - 1 })).toEqual({
        state: "not-eligible",
      });
      await sql(`CREATE TRIGGER test_purge_failure BEFORE DELETE ON campaigns WHEN OLD.id LIKE 'purge-campaign-%'
        BEGIN SELECT RAISE(ABORT,'synthetic purge failure'); END`).run();
      try {
        await expect(attempt(records)).rejects.toThrow(/synthetic purge failure/);
      } finally {
        await sql("DROP TRIGGER test_purge_failure").run();
      }
      expect(
        await sql("SELECT id FROM character_inventory WHERE id=?", inventory).first("id"),
      ).toBe(inventory);
      expect(
        await sql("SELECT id FROM characters WHERE id=? AND deleted_at IS NULL", character).first(
          "id",
        ),
      ).toBe(character);
      expect(
        await sql(
          "SELECT count(*) AS n FROM gameplay_deletion_tombstones WHERE campaign_id=?",
          campaign,
        ).first("n"),
      ).toBe(0);
      expect(await attempt(records)).toEqual({ state: "purged" });
      expect(await attempt(records)).toEqual({ state: "not-eligible" });
      expect(await sql("SELECT id FROM campaigns WHERE id=?", campaign).first("id")).toBeNull();
      expect(await sql("SELECT id FROM characters WHERE id=?", character).first("id")).toBeNull();
      expect(
        await sql("SELECT id FROM character_inventory WHERE id=?", inventory).first("id"),
      ).toBeNull();
      expect(await sql("SELECT id FROM campaigns WHERE id=?", later).first("id")).toBe(later);
      expect(
        await sql(
          "SELECT count(*) AS n FROM gameplay_deletion_tombstones WHERE campaign_id=?",
          campaign,
        ).first("n"),
      ).toBe(2);

      const solo = "purge-solo-" + crypto.randomUUID();
      await sql(
        "INSERT INTO characters(id,campaign_id,owner_id,name,deleted_at) VALUES(?,?,?,'Expired character',?)",
        solo,
        later,
        owner,
        deletedAt,
      ).run();
      const characterTicket = {
        kind: "character",
        entityId: solo,
        campaignId: later,
        deletedAt,
      } as const;
      expect(
        await attempt(
          [{ kind: "character", entityId: solo, campaignId: later, recordedAt: at }],
          characterTicket,
        ),
      ).toEqual({ state: "purged" });
      expect(await sql("SELECT id FROM campaigns WHERE id=?", later).first("id")).toBe(later);
    } finally {
      await binding.batch([
        sql("DELETE FROM character_inventory WHERE id=?", inventory),
        sql("DELETE FROM characters WHERE campaign_id IN (?,?)", campaign, later),
        sql("DELETE FROM campaign_members WHERE campaign_id IN (?,?)", campaign, later),
        sql("DELETE FROM campaigns WHERE id IN (?,?)", campaign, later),
        sql("DELETE FROM items WHERE id=?", item),
        sql("DELETE FROM users WHERE id=?", owner),
      ]);
    }
  });

  it("applies a DM-authorized fictional combat hit once with atomic HP and memory, rejects stale revisions", async () => {
    const now = new Date(),
      at = now.getTime(),
      ids = ["combat-owner", "combat-player", "combat-outsider"];
    await Promise.all(ids.map((id) => createAuthorizationUser(binding, id, at)));
    const auth = createAuthWebSessionStore(binding);
    const [owner, player, outsider] = await Promise.all(
      ids.map((id) => auth.create(id, now, new Date(at + 600000))),
    );
    const sql = (s: string, ...a: (string | number)[]) => binding.prepare(s).bind(...a);
    for (const key of ["campaigns", "characters"])
      await sql(
        "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT ?,coalesce(max(revision),0)+1,1,?,'Synthetic combat test' FROM feature_flag_changes WHERE key=?",
        key,
        ids[0],
        key,
      ).run();
    const store = createCampaignPersistenceStore(binding),
      campaign = await store.createCampaign(
        owner.token,
        { name: "Combat fixture", system: CampaignSystem.Dnd35 },
        now,
      );
    if (!campaign) throw new Error("Missing campaign");
    await sql(
      "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)",
      campaign.id,
      ids[1],
      at,
    ).run();
    const a = await store.createCharacter(player.token, campaign.id, { name: "Attacker" }, now);
    const t = await store.createCharacter(owner.token, campaign.id, { name: "Target" }, now);
    if (!a || !t) throw new Error("Missing combatants");
    const base = newBuiltInSheet(CampaignSystem.Dnd35);
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        a.id,
        1,
        {
          ...base,
          details: {
            combat: {
              hitPoints: { current: 10, maximum: 10 },
              attacks: [
                {
                  id: "strike",
                  label: "Training strike",
                  mode: "melee",
                  damage: "1d6+2",
                  damageType: ["bludgeoning"],
                  attackBonuses: [5],
                },
              ],
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        t.id,
        1,
        {
          ...base,
          details: {
            combat: {
              armorClass: { armor: 4 },
              hitPoints: { current: 20, maximum: 20, temporary: 3 },
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const rolls = vi.fn((sides: number) => (sides === 20 ? 10 : 4)),
      combat = createCampaignCombatStore(binding, rolls);
    const attack = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: a.id,
      targetId: t.id,
      attackerRevision: 2,
      targetRevision: 2,
      attackId: "strike",
      attackIndex: 0,
    };
    expect(await combat.attack(player.token, campaign.id, attack, now)).toBeNull();
    expect(await combat.attack(outsider.token, campaign.id, attack, now)).toBeNull();
    expect(
      await combat.attack(owner.token, campaign.id, { ...attack, targetId: a.id }, now),
    ).toBeNull();
    expect(
      await combat.attack(owner.token, campaign.id, { ...attack, expectedBranch: 1 }, now),
    ).toBeNull();
    const [hit, retry] = await Promise.all([
      combat.attack(owner.token, campaign.id, attack, now),
      combat.attack(owner.token, campaign.id, attack, now),
    ]);
    expect(hit).toMatchObject({
      hit: true,
      damage: 6,
      remainingHp: 17,
      temporaryAbsorbed: 3,
      targetRevision: 3,
    });
    expect(retry).toEqual(hit);
    expect(await store.readSheet(owner.token, campaign.id, t.id, now)).toMatchObject({
      revision: 3,
      sheet: { details: { combat: { hitPoints: { current: 17, temporary: 0 } } } },
    });
    expect(
      await sql(
        "SELECT count(*) n FROM campaign_memories WHERE campaign_id=? AND operation_id=?",
        campaign.id,
        attack.operationId,
      ).first("n"),
    ).toBe(1);
    const count = rolls.mock.calls.length;
    expect(await combat.attack(owner.token, campaign.id, attack, now)).toEqual(hit);
    expect(rolls.mock.calls.length).toBe(count);
    expect(
      await combat.attack(owner.token, campaign.id, { ...attack, attackId: "different" }, now),
    ).toBeNull();
    expect(
      await combat.attack(
        owner.token,
        campaign.id,
        { ...attack, operationId: crypto.randomUUID() },
        now,
      ),
    ).toBeNull();
    const miss = createCampaignCombatStore(binding, () => 1);
    expect(
      await miss.attack(
        owner.token,
        campaign.id,
        { ...attack, operationId: crypto.randomUUID(), targetRevision: 3 },
        now,
      ),
    ).toMatchObject({ hit: false, targetRevision: 3 });
    const initiative = createCampaignEncounterStore(
      binding,
      vi.fn().mockReturnValueOnce(14).mockReturnValueOnce(8).mockReturnValue(7),
    );
    const start = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedVersion: 0,
      participants: [
        { characterId: a.id, sheetRevision: 2 },
        { characterId: t.id, sheetRevision: 3 },
      ],
    };
    expect(await initiative.current(owner.token, campaign.id, now)).toEqual({
      branch: 0,
      version: 0,
      encounter: null,
    });
    expect(await initiative.current(outsider.token, campaign.id, now)).toBeNull();
    expect(await initiative.start(player.token, campaign.id, start, now)).toBeNull();
    expect(
      await initiative.start(
        owner.token,
        campaign.id,
        { ...start, participants: [start.participants[0], start.participants[0]] },
        now,
      ),
    ).toBeNull();
    expect(
      await initiative.start(
        owner.token,
        campaign.id,
        {
          ...start,
          participants: [start.participants[0], { ...start.participants[1], sheetRevision: 2 }],
        },
        now,
      ),
    ).toBeNull();
    const encounter = await initiative.start(owner.token, campaign.id, start, now);
    if (!encounter) throw new Error("Missing encounter");
    expect(encounter).toMatchObject({ version: 1, round: 1, turn: 0, status: "active" });
    expect(await initiative.current(player.token, campaign.id, now)).toMatchObject({ encounter });
    expect(await initiative.start(owner.token, campaign.id, start, now)).toEqual(encounter);
    expect(
      await initiative.start(
        owner.token,
        campaign.id,
        { ...start, operationId: crypto.randomUUID(), expectedVersion: 1 },
        now,
      ),
    ).toBeNull();
    const active = encounter.order[0].characterId;
    const advance = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedVersion: 1,
      action: "advance",
    };
    expect(await initiative.transition(player.token, campaign.id, advance, now)).toBeNull();
    const before = { ...attack, operationId: crypto.randomUUID(), targetRevision: 3 };
    expect(await combat.attack(owner.token, campaign.id, before, now)).toBeNull();
    // Move to the attacker's turn if initiative put the target first.
    let version = 1;
    if (active !== a.id) {
      expect(await initiative.transition(owner.token, campaign.id, advance, now)).toMatchObject({
        turn: 1,
        version: 2,
      });
      version = 2;
    }
    const turnAttack = { ...before, encounterId: encounter.encounterId, encounterVersion: version };
    expect(
      await combat.attack(
        owner.token,
        campaign.id,
        { ...turnAttack, encounterVersion: version + 1 },
        now,
      ),
    ).toBeNull();
    expect(await miss.attack(owner.token, campaign.id, turnAttack, now)).toMatchObject({
      hit: false,
    });
    expect(
      await miss.attack(
        owner.token,
        campaign.id,
        { ...turnAttack, operationId: crypto.randomUUID() },
        now,
      ),
    ).toBeNull();
    const step = { ...advance, operationId: crypto.randomUUID(), expectedVersion: version };
    const [one, two] = await Promise.all([
      initiative.transition(owner.token, campaign.id, step, now),
      initiative.transition(
        owner.token,
        campaign.id,
        { ...step, operationId: crypto.randomUUID() },
        now,
      ),
    ]);
    expect([one, two].filter(Boolean)).toHaveLength(1);
    const winner = one ?? two;
    expect(winner?.version).toBe(version + 1);
    expect(await initiative.transition(owner.token, campaign.id, step, now)).toEqual(one);
    expect(
      await miss.attack(
        owner.token,
        campaign.id,
        { ...turnAttack, operationId: crypto.randomUUID() },
        now,
      ),
    ).toBeNull();
    const end = {
      ...step,
      operationId: crypto.randomUUID(),
      expectedVersion: version + 1,
      action: "end",
    };
    expect(await initiative.transition(owner.token, campaign.id, end, now)).toMatchObject({
      status: "ended",
    });
    expect(
      await initiative.transition(
        owner.token,
        campaign.id,
        { ...end, operationId: crypto.randomUUID(), expectedVersion: version + 2 },
        now,
      ),
    ).toBeNull();
    // Independent daily preparation fixture uses real D1 and the existing DM gate.
    const prepChar = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Preparation fixture" },
      now,
    );
    if (!prepChar) throw Error("Missing preparation fixture");
    const prepDef = {
      schemaVersion: 1,
      kind: "spell",
      id: "synthetic-preparation",
      revision: 1,
      ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
      name: "Preparation fixture",
      metadata: {
        visibility: "catalog",
        tags: [],
        source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
      },
      data: {
        level: 1,
        traditions: ["divine"],
        components: ["divine-focus", "material"],
        casting: {
          action: "standard",
          costs: [
            {
              resource: "material-synthetic",
              amount: 1,
              consumed: true,
              item: {
                kind: "equipment",
                id: "synthetic-material",
                revision: 1,
                ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
              },
            },
          ],
        },
        componentRequirements: [
          {
            kind: "divine-focus",
            item: {
              kind: "equipment",
              id: "synthetic-focus",
              revision: 1,
              ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
            },
          },
        ],
        targeting: { mode: "creature" },
        persistence: { mode: "instantaneous" },
        resolution: { effects: [{ kind: "healing", amount: { kind: "fixed", value: 1 } }] },
        spellLists: [
          {
            source: {
              kind: "class",
              id: "cleric",
              revision: 1,
              ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
            },
            level: 1,
          },
        ],
      },
    };
    await createD20CatalogStore(binding).publish(prepDef);
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        prepChar.id,
        1,
        {
          ...base,
          abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: { hitPoints: { maximum: 10, current: 5 } },
            spellRulesMode: "core-class",
            advancement: { classLevels: [{ classId: "cleric", level: 3 }] },
            spellcasting: [
              {
                sourceId: "cleric",
                tradition: "divine",
                castingMode: "prepared",
                ability: "wis",
                casterLevel: 3,
                slots: [],
                spells: [],
              },
            ],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const prep = {
      characterId: prepChar.id,
      expectedRevision: 2,
      sourceId: "cleric",
      day: 1,
      restOrPrayerConfirmed: true,
      preparations: [{ spellId: prepDef.id, level: 1, slotLevel: 1, count: 2 }],
    };
    const prepareStore = createCampaignSpellStore(binding);
    expect(await prepareStore.prepare(player.token, campaign.id, prep, now)).toBeNull();
    const approval = { ...prep, authorizeOnly: true, preparations: [] };
    expect(await prepareStore.prepare(player.token, campaign.id, approval, now)).toBeNull();
    expect(await prepareStore.prepare(owner.token, campaign.id, approval, now)).toEqual({
      revision: 3,
      day: 1,
      authorized: true,
    });
    const playerPrep = { ...prep, expectedRevision: 3 };
    expect(await prepareStore.prepare(outsider.token, campaign.id, playerPrep, now)).toBeNull();
    const prepared = await Promise.all([
      prepareStore.prepare(player.token, campaign.id, playerPrep, now),
      prepareStore.prepare(player.token, campaign.id, playerPrep, now),
    ]);
    expect(prepared.filter(Boolean)).toEqual([{ revision: 4, day: 1 }]);
    expect(
      await prepareStore.prepare(
        player.token,
        campaign.id,
        { ...playerPrep, expectedRevision: 4 },
        now,
      ),
    ).toBeNull();
    expect(
      await prepareStore.prepare(
        player.token,
        campaign.id,
        { ...playerPrep, day: 2, expectedRevision: 4 },
        now,
      ),
    ).toBeNull();
    const savedPrepared = await store.readSheet(player.token, campaign.id, prepChar.id, now);
    expect(savedPrepared).toMatchObject({
      revision: 4,
      sheet: {
        details: {
          spellcasting: [
            {
              lastPreparationDay: 1,
              preparationAuthorizedDay: 1,
              spells: [{ prepared: 2, expended: 0 }],
            },
          ],
        },
      },
    });
    if (!savedPrepared || savedPrepared.sheet.system !== CampaignSystem.Dnd35)
      throw Error("Missing prepared");
    const forged = {
      ...savedPrepared.sheet,
      details: {
        ...savedPrepared.sheet.details,
        spellcasting: savedPrepared.sheet.details?.spellcasting?.map((s) => ({
          ...s,
          preparationAuthorizedDay: 2,
        })),
      },
    };
    expect(
      await store.saveSheet(player.token, campaign.id, prepChar.id, 4, forged, now),
    ).toMatchObject({ state: "invalid" });
    const focusCast = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: prepChar.id,
      targetId: prepChar.id,
      casterRevision: 4,
      targetRevision: 4,
      sourceId: "cleric",
      spellId: prepDef.id,
      spellRevision: 1,
      level: 1,
    };
    expect(await prepareStore.cast(owner.token, campaign.id, focusCast, now)).toBeNull();
    await sql("INSERT INTO items(id,name) VALUES(?,?)", "synthetic-focus", "Synthetic focus").run();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      "synthetic-focus-owned",
      prepChar.id,
      "synthetic-focus",
    ).run();
    // Focus alone is insufficient: consumable ingredient must also be owned.
    expect(await prepareStore.cast(owner.token, campaign.id, focusCast, now)).toBeNull();
    await sql(
      "INSERT INTO items(id,name) VALUES(?,?)",
      "synthetic-material",
      "Synthetic component",
    ).run();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      "synthetic-material-owned",
      prepChar.id,
      "synthetic-material",
    ).run();
    expect(await prepareStore.cast(owner.token, campaign.id, focusCast, now)).toMatchObject({
      healing: 1,
      slotsUsed: 1,
      casterRevision: 5,
    });
    expect(await prepareStore.cast(owner.token, campaign.id, focusCast, now)).toMatchObject({
      healing: 1,
      slotsUsed: 1,
      casterRevision: 5,
    });
    expect(
      await sql(
        "SELECT quantity FROM character_inventory WHERE id=?",
        "synthetic-focus-owned",
      ).first("quantity"),
    ).toBe(1);
    await sql("DELETE FROM character_inventory WHERE id=?", "synthetic-focus-owned").run();
    await sql("DELETE FROM items WHERE id=?", "synthetic-focus").run();
    expect(
      await sql(
        "SELECT count(*) n FROM character_inventory WHERE id=?",
        "synthetic-material-owned",
      ).first("n"),
    ).toBe(0);
    await sql("DELETE FROM items WHERE id=?", "synthetic-material").run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", prepDef.id).run();
    const casterSheet = await store.readSheet(player.token, campaign.id, a.id, now);
    const targetSheet = await store.readSheet(owner.token, campaign.id, t.id, now);
    if (!casterSheet || !targetSheet) throw new Error("Missing saved sheets");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        a.id,
        casterSheet.revision,
        {
          ...base,
          abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: { hitPoints: { maximum: 10, current: 8 } },
            spellcasting: [
              {
                sourceId: "cleric",
                tradition: "divine",
                castingMode: "prepared",
                ability: "wis",
                casterLevel: 3,
                slots: [{ level: 1, base: 2, used: 0 }],
                spells: [{ spellId: "synthetic-healing", level: 1, prepared: 2, expended: 0 }],
              },
            ],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        t.id,
        targetSheet.revision,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: { hitPoints: { maximum: 20, current: 10 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const definition = {
      schemaVersion: 1,
      kind: "spell",
      id: "synthetic-healing",
      revision: 1,
      ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
      name: "Original healing fixture",
      metadata: {
        visibility: "catalog",
        tags: [],
        source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
      },
      data: {
        level: 1,
        traditions: ["divine"],
        castingTime: "standard",
        range: "touch",
        duration: "instantaneous",
        savingThrow: "none",
      },
      extension: {
        dnd35Cast: { kind: "heal-living", count: 1, sides: 8, modifier: 0, casterLevelCap: 5 },
      },
    };
    await createD20CatalogStore(binding).publish(definition);
    const casts = createCampaignSpellStore(binding, () => 4);
    const cast = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: a.id,
      targetId: t.id,
      casterRevision: casterSheet.revision + 1,
      targetRevision: targetSheet.revision + 1,
      sourceId: "cleric",
      spellId: definition.id,
      spellRevision: 1,
      level: 1,
    };
    expect(await casts.cast(player.token, campaign.id, cast, now)).toBeNull();
    expect(await casts.cast(outsider.token, campaign.id, cast, now)).toBeNull();
    expect(
      await casts.cast(owner.token, campaign.id, { ...cast, spellRevision: 2 }, now),
    ).toBeNull();
    const spellInitiative = createCampaignEncounterStore(
      binding,
      vi.fn().mockReturnValueOnce(19).mockReturnValueOnce(1).mockReturnValue(7),
    );
    const closed = await spellInitiative.current(owner.token, campaign.id, now);
    if (!closed) throw Error("Missing encounter clock");
    const spellEncounter = await spellInitiative.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: closed.version,
        participants: [
          { characterId: a.id, sheetRevision: cast.casterRevision },
          { characterId: t.id, sheetRevision: cast.targetRevision },
        ],
      },
      now,
    );
    if (!spellEncounter) throw Error("Missing spell encounter");
    let activeVersion = spellEncounter.version;
    if (spellEncounter.order[0].characterId !== a.id) {
      expect(
        await spellInitiative.transition(
          owner.token,
          campaign.id,
          {
            operationId: crypto.randomUUID(),
            expectedBranch: 0,
            expectedVersion: activeVersion,
            action: "advance",
          },
          now,
        ),
      ).not.toBeNull();
      activeVersion++;
    }
    expect(await casts.cast(owner.token, campaign.id, cast, now)).toBeNull();
    const encounterCast = {
      ...cast,
      encounterId: spellEncounter.encounterId,
      encounterVersion: activeVersion,
    };
    const [casting, duplicate] = await Promise.all([
      casts.cast(owner.token, campaign.id, encounterCast, now),
      casts.cast(owner.token, campaign.id, encounterCast, now),
    ]);
    expect(casting).toMatchObject({ slotsUsed: 1, healing: 7, remainingHp: 17 });
    expect(duplicate).toEqual(casting);
    expect(
      await casts.cast(
        owner.token,
        campaign.id,
        {
          ...encounterCast,
          operationId: crypto.randomUUID(),
          casterRevision: cast.casterRevision + 1,
          targetRevision: cast.targetRevision + 1,
        },
        now,
      ),
    ).toBeNull();
    expect(
      await spellInitiative.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: activeVersion,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });

    expect(
      await casts.cast(
        owner.token,
        campaign.id,
        { ...cast, operationId: crypto.randomUUID() },
        now,
      ),
    ).toBeNull();
    expect(await store.readSheet(player.token, campaign.id, a.id, now)).toMatchObject({
      sheet: { details: { spellcasting: [{ slots: [{ used: 1 }], spells: [{ expended: 1 }] }] } },
    });
    const self = {
      ...cast,
      operationId: crypto.randomUUID(),
      targetId: a.id,
      casterRevision: cast.casterRevision + 1,
      targetRevision: cast.casterRevision + 1,
    };
    expect(await casts.cast(owner.token, campaign.id, self, now)).toMatchObject({
      slotsUsed: 2,
      healing: 2,
      remainingHp: 10,
      casterRevision: self.casterRevision + 1,
      targetRevision: self.targetRevision + 1,
    });
    expect(
      await casts.cast(
        owner.token,
        campaign.id,
        {
          ...self,
          operationId: crypto.randomUUID(),
          casterRevision: self.casterRevision + 1,
          targetRevision: self.targetRevision + 1,
        },
        now,
      ),
    ).toBeNull();
    const curseCaster = await store.readSheet(player.token, campaign.id, a.id, now);
    const curseTarget = await store.readSheet(owner.token, campaign.id, t.id, now);
    if (
      !curseCaster ||
      curseCaster.sheet.system !== CampaignSystem.Dnd35 ||
      !curseTarget ||
      curseTarget.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("curse fixture");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...curseCaster.sheet,
        details: {
          ...curseCaster.sheet.details,
          spellcasting: [
            {
              sourceId: "cleric",
              tradition: "divine",
              castingMode: "prepared",
              ability: "wis",
              casterLevel: 3,
              slots: [{ level: 1, base: 2, used: 0 }],
              spells: [{ spellId: definition.id, level: 1, prepared: 1, expended: 0 }],
            },
          ],
        },
      }),
      a.id,
    ).run();
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...curseTarget.sheet,
        details: {
          ...curseTarget.sheet.details,
          combat: {
            ...curseTarget.sheet.details?.combat,
            hitPoints: { maximum: 20, current: 10, cursedWound: 10 },
          },
        },
      }),
      t.id,
    ).run();
    const curseRequest = {
      ...cast,
      operationId: crypto.randomUUID(),
      casterRevision: curseCaster.revision,
      targetRevision: curseTarget.revision,
    };
    const cursePair = await Promise.all([
      casts.cast(owner.token, campaign.id, curseRequest, now),
      casts.cast(owner.token, campaign.id, curseRequest, now),
    ]);
    expect(cursePair[0]).toMatchObject({ slotsUsed: 1, healing: 0, remainingHp: 10 });
    expect(cursePair[1]).toEqual(cursePair[0]);
    expect(await store.readSheet(owner.token, campaign.id, t.id, now)).toMatchObject({
      sheet: { details: { combat: { hitPoints: { cursedWound: 10, current: 10 } } } },
    });
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify(curseCaster.sheet),
      a.id,
    ).run();
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify(curseTarget.sheet),
      t.id,
    ).run();
    const beforeTimed = await store.readSheet(player.token, campaign.id, a.id, now);
    const beforeTarget = await store.readSheet(owner.token, campaign.id, t.id, now);
    if (!beforeTimed || !beforeTarget) throw Error("Missing timed-casting sheets");
    const effectId = "synthetic-timed-hp";
    const timedDefinition = {
      ...definition,
      id: effectId,
      data: {
        level: 1,
        traditions: ["divine"],
        targeting: { mode: "creature" },
        persistence: { mode: "timed" },
        resolution: {
          effects: [
            {
              kind: "temporary-hit-points",
              amount: { kind: "fixed", value: 5 },
              duration: { value: 1, unit: "round" },
            },
          ],
        },
      },
      extension: undefined,
    };
    await createD20CatalogStore(binding).publish(timedDefinition);
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        a.id,
        beforeTimed.revision,
        {
          ...base,
          abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: { hitPoints: { current: 10, maximum: 10 } },
            spellcasting: [
              {
                sourceId: "cleric",
                tradition: "divine",
                castingMode: "spontaneous",
                ability: "wis",
                casterLevel: 3,
                slots: [{ level: 1, base: 2, used: 0 }],
                spells: [{ spellId: effectId, level: 1, known: true }],
              },
            ],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const past = await spellInitiative.current(owner.token, campaign.id, now);
    if (!past) throw Error("Missing current turn clock");
    const timedStore = createCampaignEncounterStore(
      binding,
      vi.fn().mockReturnValueOnce(19).mockReturnValueOnce(1).mockReturnValue(7),
    );
    const combatRound = await timedStore.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: past.version,
        participants: [
          { characterId: a.id, sheetRevision: beforeTimed.revision + 1 },
          { characterId: t.id, sheetRevision: beforeTarget.revision },
        ],
      },
      now,
    );
    if (!combatRound) throw Error("Missing timed encounter");
    let timedVersion = combatRound.version;
    if (combatRound.order[0].characterId !== a.id) {
      expect(
        await timedStore.transition(
          owner.token,
          campaign.id,
          {
            operationId: crypto.randomUUID(),
            expectedBranch: 0,
            expectedVersion: timedVersion,
            action: "advance",
          },
          now,
        ),
      ).not.toBeNull();
      timedVersion++;
    }
    const timedCast = {
      ...cast,
      operationId: crypto.randomUUID(),
      casterRevision: beforeTimed.revision + 1,
      targetRevision: beforeTarget.revision,
      spellId: effectId,
      encounterId: combatRound.encounterId,
      encounterVersion: timedVersion,
    };
    expect(await casts.cast(owner.token, campaign.id, timedCast, now)).toMatchObject({
      temporaryGranted: 5,
      targetRevision: beforeTarget.revision + 1,
    });
    expect(await store.readSheet(owner.token, campaign.id, t.id, now)).toMatchObject({
      sheet: {
        details: { combat: { hitPoints: { temporary: 5 }, temporarySpellHp: { expiresRound: 2 } } },
      },
    });
    let clock = await timedStore.current(owner.token, campaign.id, now);
    if (!clock?.encounter) throw Error("Missing turn");
    while (clock.encounter.round === 1) {
      const step = {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: clock.version,
        action: "advance",
      };
      const [left, right] = await Promise.all([
        timedStore.transition(owner.token, campaign.id, step, now),
        timedStore.transition(owner.token, campaign.id, step, now),
      ]);
      expect(left).toEqual(right);
      clock = await timedStore.current(owner.token, campaign.id, now);
      if (!clock?.encounter) throw Error("Missing new turn");
    }
    expect(await store.readSheet(owner.token, campaign.id, t.id, now)).toMatchObject({
      revision: beforeTarget.revision + 2,
      sheet: { details: { combat: { hitPoints: { temporary: 0 } } } },
    });
    const areaId = "fireball";
    await createD20CatalogStore(binding).publish({
      ...definition,
      id: areaId,
      data: {
        level: 1,
        traditions: ["divine"],
        targeting: {
          mode: "area",
          maximumTargets: 3,
          area: { shape: "burst", size: { value: 20, unit: "feet" } },
        },
        persistence: { mode: "instantaneous" },
        resolution: {
          save: {
            statistic: "save.reflex",
            outcomes: [
              { degree: "success", result: "half" },
              { degree: "failure", result: "full" },
            ],
          },
          effects: [
            {
              kind: "damage",
              damageType: "fire",
              amount: { kind: "dice", dice: { count: 2, sides: 6 } },
            },
          ],
        },
      },
      extension: undefined,
    });
    const areaCaster = await store.readSheet(player.token, campaign.id, a.id, now);
    const areaTarget = await store.readSheet(owner.token, campaign.id, t.id, now);
    if (!areaCaster || !areaTarget) throw Error("Missing area sheets");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        a.id,
        areaCaster.revision,
        {
          ...base,
          abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: {
              hitPoints: { current: 20, maximum: 20 },
              savingThrows: { reflex: { base: 0 } },
            },
            spellcasting: [
              {
                sourceId: "cleric",
                tradition: "divine",
                castingMode: "spontaneous",
                ability: "wis",
                casterLevel: 3,
                slots: [{ level: 1, base: 2 }],
                spells: [{ spellId: areaId, level: 1, known: true }],
              },
            ],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        t.id,
        areaTarget.revision,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: {
              hitPoints: { current: 20, maximum: 20 },
              savingThrows: { reflex: { base: 0 } },
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    // Setting the campaign's opt-in variant is a DM-only action. Fixture the
    // trusted state directly rather than letting ordinary sheet edits grant it.
    for (const id of [a.id, t.id]) {
      await sql(
        "UPDATE character_sheets SET sheet=json_set(sheet,'$.details.featContext',json(?)) WHERE character_id=?",
        JSON.stringify({ spelltouchedEnabled: true }),
        id,
      ).run();
    }
    clock = await timedStore.current(owner.token, campaign.id, now);
    if (!clock?.encounter) throw Error("Missing area turn");
    if (clock.encounter.order[clock.encounter.turn].characterId !== a.id) {
      await timedStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: clock.version,
          action: "advance",
        },
        now,
      );
      clock = await timedStore.current(owner.token, campaign.id, now);
      if (!clock?.encounter) throw Error("Missing area turn");
    }
    const areaDraft = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: a.id,
      casterRevision: areaCaster.revision + 1,
      sourceId: "cleric",
      spellId: areaId,
      spellRevision: 1,
      level: 1,
      encounterId: clock.encounter.encounterId,
      encounterVersion: clock.version,
      targets: [
        { targetId: a.id, targetRevision: areaCaster.revision + 1 },
        { targetId: t.id, targetRevision: areaTarget.revision + 1 },
      ],
    };
    const areaStore = createCampaignSpellStore(binding, (sides) => (sides === 20 ? 1 : 4));
    expect(await areaStore.castArea(player.token, campaign.id, areaDraft, now)).toBeNull();
    expect(
      await areaStore.castArea(
        owner.token,
        campaign.id,
        { ...areaDraft, targets: [areaDraft.targets[0], areaDraft.targets[0]] },
        now,
      ),
    ).toBeNull();
    expect(
      await areaStore.castArea(
        owner.token,
        campaign.id,
        {
          ...areaDraft,
          targets: [areaDraft.targets[0], { ...areaDraft.targets[1], targetRevision: 1 }],
        },
        now,
      ),
    ).toBeNull();
    const [areaResult, areaRetry] = await Promise.all([
      areaStore.castArea(owner.token, campaign.id, areaDraft, now),
      areaStore.castArea(owner.token, campaign.id, areaDraft, now),
    ]);
    expect(areaResult).toMatchObject({
      slotsUsed: 1,
      targets: [
        { damage: 8, remainingHp: 12 },
        { damage: 8, remainingHp: 12 },
      ],
    });
    expect(areaRetry).toEqual(areaResult);
    expect(await store.readSheet(player.token, campaign.id, a.id, now)).toMatchObject({
      revision: areaCaster.revision + 2,
      sheet: {
        details: {
          combat: { hitPoints: { current: 12 } },
          featContext: { spellExposure: ["fireball"] },
          spellcasting: [{ slots: [{ used: 1 }] }],
        },
      },
    });
    expect(await store.readSheet(owner.token, campaign.id, t.id, now)).toMatchObject({
      revision: areaTarget.revision + 2,
      sheet: {
        details: {
          combat: { hitPoints: { current: 12 } },
          featContext: { spellExposure: ["fireball"] },
        },
      },
    });
    // Restore fixture-only variant state for the independent later scenarios.
    for (const id of [a.id, t.id]) {
      await sql(
        "UPDATE character_sheets SET sheet=json_remove(sheet,'$.details.featContext') WHERE character_id=?",
        id,
      ).run();
    }
    const concId = "synthetic-concentration";
    await createD20CatalogStore(binding).publish({
      ...definition,
      id: concId,
      data: {
        level: 1,
        traditions: ["divine"],
        targeting: { mode: "self" },
        casting: { action: "standard", concentration: true },
        persistence: { mode: "concentration", duration: { value: 5, unit: "round" } },
        resolution: {
          effects: [{ kind: "temporary-hit-points", amount: { kind: "fixed", value: 5 } }],
        },
      },
      extension: undefined,
    });
    const concBefore = await store.readSheet(player.token, campaign.id, a.id, now);
    if (!concBefore) throw Error("Missing concentration caster");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        a.id,
        concBefore.revision,
        {
          ...base,
          abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: { hitPoints: { current: 12, maximum: 20 } },
            spellcasting: [
              {
                sourceId: "cleric",
                tradition: "divine",
                castingMode: "spontaneous",
                ability: "wis",
                casterLevel: 3,
                concentrationModifier: 4,
                slots: [{ level: 1, base: 2 }],
                spells: [{ spellId: concId, level: 1, known: true }],
              },
            ],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const nextCasterTurn = async () => {
      for (let j = 0; j < 3; j++) {
        const current = await timedStore.current(owner.token, campaign.id, now);
        if (!current?.encounter) throw Error("Missing turn");
        const advanced = await timedStore.transition(
          owner.token,
          campaign.id,
          {
            operationId: crypto.randomUUID(),
            expectedBranch: 0,
            expectedVersion: current.version,
            action: "advance",
          },
          now,
        );
        if (advanced?.order[advanced.turn].characterId === a.id) return advanced;
      }
      throw Error("Missing next caster turn");
    };
    const concClock = await nextCasterTurn();
    const concCast = {
      ...cast,
      operationId: crypto.randomUUID(),
      casterId: a.id,
      targetId: a.id,
      casterRevision: concBefore.revision + 1,
      targetRevision: concBefore.revision + 1,
      spellId: concId,
      encounterId: concClock.encounterId,
      encounterVersion: concClock.version,
    };
    expect(await casts.cast(owner.token, campaign.id, concCast, now)).toMatchObject({
      temporaryGranted: 5,
    });
    const maintainClock = await nextCasterTurn();
    const concCommand = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: a.id,
      expectedRevision: concBefore.revision + 2,
      encounterId: maintainClock.encounterId,
      encounterVersion: maintainClock.version,
      action: "maintain",
    };
    expect(await casts.concentration(player.token, campaign.id, concCommand, now)).toBeNull();
    const maintained = await casts.concentration(owner.token, campaign.id, concCommand, now);
    expect(maintained).toMatchObject({ maintained: true });
    expect(await casts.concentration(owner.token, campaign.id, concCommand, now)).toEqual(
      maintained,
    );
    const endClock = await nextCasterTurn();
    const endCommand = {
      ...concCommand,
      operationId: crypto.randomUUID(),
      expectedRevision: concBefore.revision + 3,
      encounterVersion: endClock.version,
      action: "end",
    };
    expect(await casts.concentration(owner.token, campaign.id, endCommand, now)).toMatchObject({
      maintained: false,
    });
    expect(await store.readSheet(player.token, campaign.id, a.id, now)).toMatchObject({
      sheet: { details: { combat: { hitPoints: { temporary: 0 } } } },
    });
    // Counterspell fixture uses three independent combatants and exact encounter versions.
    const ended = await initiative.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: endClock.version,
        action: "end",
      },
      now,
    );
    if (!ended) throw Error("cannot end existing fixture");
    const counterChar = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Counter fixture" },
      now,
    );
    if (!counterChar) throw Error("counter fixture");
    const incomingId = "synthetic-counter-incoming";
    const exactDef = {
      schemaVersion: 1,
      kind: "spell",
      id: incomingId,
      revision: 1,
      ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
      name: "Counter fixture spell",
      metadata: {
        visibility: "catalog",
        tags: [],
        source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
      },
      data: {
        level: 1,
        traditions: ["arcane"],
        components: ["verbal", "somatic"],
        spellLists: [
          {
            source: {
              kind: "class",
              id: "wizard",
              revision: 1,
              ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
            },
            level: 1,
          },
        ],
        targeting: { mode: "creature" },
        persistence: { mode: "instantaneous" },
        resolution: { effects: [{ kind: "healing", amount: { kind: "fixed", value: 2 } }] },
      },
    };
    await createD20CatalogStore(binding).publish(exactDef);
    const currentA = await store.readSheet(player.token, campaign.id, a.id, now),
      currentT = await store.readSheet(owner.token, campaign.id, t.id, now);
    if (!currentA || !currentT) throw Error("missing fixture sheets");
    const spellFixture = {
      ...base,
      abilityScores: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
      skillRankHalves: [{ skillId: "spellcraft", halves: 8 }],
      details: {
        identity: { creatureTypeId: "humanoid" },
        combat: { hitPoints: { current: 10, maximum: 10 } },
        skills: { modifiers: [{ skillId: "spellcraft", ability: "int" }] },
        spellcasting: [
          {
            sourceId: "wizard",
            tradition: "arcane",
            ability: "int",
            castingMode: "prepared",
            casterLevel: 3,
            slots: [{ level: 1, base: 2 }],
            spells: [{ spellId: incomingId, level: 1, prepared: 1 }],
          },
        ],
      },
    };
    expect(
      await store.saveSheet(player.token, campaign.id, a.id, currentA.revision, spellFixture, now),
    ).toMatchObject({ state: "saved" });
    expect(
      await store.saveSheet(owner.token, campaign.id, counterChar.id, 1, spellFixture, now),
    ).toMatchObject({ state: "saved" });
    const currentOrder = createCampaignEncounterStore(
      binding,
      vi.fn().mockReturnValueOnce(10).mockReturnValueOnce(12).mockReturnValueOnce(14),
    );
    let cc = await currentOrder.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: ended.version,
        participants: [
          { characterId: a.id, sheetRevision: currentA.revision + 1 },
          { characterId: t.id, sheetRevision: currentT.revision },
          { characterId: counterChar.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!cc) throw Error("missing counter encounter");
    async function advanceTo(id: string) {
      for (let i = 0; i < 3; i++) {
        if (cc?.order[cc.turn].characterId === id) return;
        if (!cc) throw Error("encounter");
        cc = await currentOrder.transition(
          owner.token,
          campaign.id,
          {
            operationId: crypto.randomUUID(),
            expectedBranch: 0,
            expectedVersion: cc.version,
            action: "advance",
          },
          now,
        );
      }
      throw Error("missing turn");
    }
    await advanceTo(counterChar.id);
    if (!cc) throw Error("encounter");
    const readied = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: counterChar.id,
      expectedRevision: 2,
      encounterId: cc.encounterId,
      encounterVersion: cc.version,
      action: "ready-counterspell",
      counterTargetId: a.id,
    };
    expect(await casts.concentration(owner.token, campaign.id, readied, now)).toMatchObject({
      counterspellReadied: true,
      revision: 3,
    });
    await advanceTo(a.id);
    if (!cc) throw Error("encounter");
    const counterCast = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: a.id,
      targetId: t.id,
      casterRevision: currentA.revision + 1,
      targetRevision: currentT.revision,
      sourceId: "wizard",
      spellId: incomingId,
      spellRevision: 1,
      level: 1,
      encounterId: cc.encounterId,
      encounterVersion: cc.version,
      counterspell: {
        characterId: counterChar.id,
        revision: 3,
        sourceId: "wizard",
        spellId: incomingId,
        spellRevision: 1,
        level: 1,
      },
    };
    const counterStore = createCampaignSpellStore(binding, () => 20);
    const counterResult = await counterStore.cast(owner.token, campaign.id, counterCast, now);
    expect(counterResult).toMatchObject({
      healing: 0,
      counterspell: { success: true, spent: true, revision: 4 },
    });
    expect(await counterStore.cast(owner.token, campaign.id, counterCast, now)).toEqual(
      counterResult,
    );
    expect(await store.readSheet(owner.token, campaign.id, counterChar.id, now)).toMatchObject({
      revision: 4,
      sheet: { details: { spellcasting: [{ slots: [{ used: 1 }], spells: [{ expended: 1 }] }] } },
    });
    // Separate encounter for summon readiness, autonomous basic action and expiration.
    const endedCounter = await currentOrder.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: cc.version,
        action: "end",
      },
      now,
    );
    if (!endedCounter) throw Error("counter encounter not ended");
    // A threatened caster loses the prepared spell after a failed
    // concentration check without granting the effect or rerolling damage.
    const threatenedCaster = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Threatened caster fixture" },
      now,
    );
    const threatEnemy = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Threatening creature fixture" },
      now,
    );
    if (!threatenedCaster || !threatEnemy) throw Error("spell provocation fixtures");
    const writeSpellFixture = (id: string, sheet: unknown) =>
      sql(
        "UPDATE character_sheets SET sheet=? WHERE character_id=?",
        JSON.stringify(sheet),
        id,
      ).run();
    const casterTemplate = {
      ...spellFixture,
      details: {
        ...spellFixture.details,
        combat: { armorClass: {}, hitPoints: { current: 100, maximum: 100 } },
      },
    };
    const enemyTemplate = {
      ...base,
      details: {
        identity: { creatureTypeId: "humanoid" },
        feats: [{ featId: "combat-reflexes" }],
        combat: {
          armorClass: {},
          hitPoints: { current: 100, maximum: 100 },
          attacks: [
            {
              id: "claw",
              label: "Claw",
              mode: "natural",
              attackBonuses: [30],
              damage: "1d6+15",
              damageType: ["slashing"],
            },
          ],
        },
      },
    };
    await writeSpellFixture(threatenedCaster.id, casterTemplate);
    await writeSpellFixture(threatEnemy.id, enemyTemplate);
    let castingClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => [20, 1][n++ % 2];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: endedCounter.version,
        participants: [
          { characterId: threatenedCaster.id, sheetRevision: 1 },
          { characterId: threatEnemy.id, sheetRevision: 1 },
        ],
      },
      now,
    );
    if (!castingClock) throw Error("spell provocation clock");
    for (
      let i = 0;
      i < 2 && castingClock.order[castingClock.turn].characterId !== threatenedCaster.id;
      i++
    ) {
      castingClock = await currentOrder.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedVersion: castingClock.version,
          expectedBranch: 0,
          action: "advance",
        },
        now,
      );
      if (!castingClock) throw Error("spell provocation turn");
    }
    const castEnc = castingClock.encounterId;
    await writeSpellFixture(threatenedCaster.id, {
      ...casterTemplate,
      details: {
        ...casterTemplate.details,
        featContext: { tacticalPosition: { encounterId: castEnc, side: "party", x: 0, y: 0 } },
      },
    });
    await writeSpellFixture(threatEnemy.id, {
      ...enemyTemplate,
      details: {
        ...enemyTemplate.details,
        featContext: { tacticalPosition: { encounterId: castEnc, side: "enemy", x: 1, y: 0 } },
      },
    });
    const doomedCast = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: threatenedCaster.id,
      targetId: threatenedCaster.id,
      casterRevision: 1,
      targetRevision: 1,
      sourceId: "wizard",
      spellId: incomingId,
      spellRevision: 1,
      level: 1,
      encounterId: castEnc,
      encounterVersion: castingClock.version,
    };
    const provokedSpellStore = createCampaignSpellStore(binding, (n) => n);
    const spellPair = await Promise.all([
      provokedSpellStore.cast(owner.token, campaign.id, doomedCast, now),
      provokedSpellStore.cast(owner.token, campaign.id, doomedCast, now),
    ]);
    expect(spellPair[0]).toMatchObject({
      interrupted: true,
      healing: 0,
      slotsUsed: 1,
      provoked: [{ characterId: threatEnemy.id, damage: 42 }],
      castingConcentration: [{ dc: 53, success: false }],
    });
    expect(spellPair[1]).toEqual(spellPair[0]);
    expect(
      await store.readSheet(player.token, campaign.id, threatenedCaster.id, now),
    ).toMatchObject({
      revision: 2,
      sheet: {
        details: {
          combat: { hitPoints: { current: 58 } },
          spellcasting: [{ slots: [{ used: 1 }], spells: [{ expended: 1 }] }],
        },
      },
    });
    const endedProvoked = await currentOrder.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedVersion: castingClock.version,
        expectedBranch: 0,
        action: "end",
      },
      now,
    );
    if (!endedProvoked) throw Error("spell provocation end");
    const areaProvCaster = await store.readSheet(
      player.token,
      campaign.id,
      threatenedCaster.id,
      now,
    );
    const areaProvEnemy = await store.readSheet(player.token, campaign.id, threatEnemy.id, now);
    if (!areaProvCaster || !areaProvEnemy) throw Error("area provocation fixture");
    const areaCasterTemplate = {
      ...casterTemplate,
      abilityScores: { ...casterTemplate.abilityScores, wis: 18 },
      details: {
        ...casterTemplate.details,
        spellcasting: [
          {
            sourceId: "cleric",
            tradition: "divine",
            ability: "wis",
            castingMode: "spontaneous",
            casterLevel: 3,
            slots: [{ level: 1, base: 2 }],
            spells: [{ spellId: areaId, level: 1, known: true }],
          },
        ],
      },
    };
    await writeSpellFixture(threatenedCaster.id, areaCasterTemplate);
    await writeSpellFixture(threatEnemy.id, enemyTemplate);
    let areaProvClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => [20, 1][n++ % 2];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: endedProvoked.version,
        participants: [
          { characterId: threatenedCaster.id, sheetRevision: areaProvCaster.revision },
          { characterId: threatEnemy.id, sheetRevision: areaProvEnemy.revision },
        ],
      },
      now,
    );
    if (!areaProvClock) throw Error("area provocation clock");
    for (
      let i = 0;
      i < 2 && areaProvClock.order[areaProvClock.turn].characterId !== threatenedCaster.id;
      i++
    ) {
      areaProvClock = await currentOrder.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedVersion: areaProvClock.version,
          expectedBranch: 0,
          action: "advance",
        },
        now,
      );
      if (!areaProvClock) throw Error("area provocation turn");
    }
    const areaProvId = areaProvClock.encounterId;
    await writeSpellFixture(threatenedCaster.id, {
      ...areaCasterTemplate,
      details: {
        ...areaCasterTemplate.details,
        featContext: { tacticalPosition: { encounterId: areaProvId, side: "party", x: 0, y: 0 } },
      },
    });
    await writeSpellFixture(threatEnemy.id, {
      ...enemyTemplate,
      details: {
        ...enemyTemplate.details,
        combat: { ...enemyTemplate.details.combat, savingThrows: { reflex: { base: 0 } } },
        featContext: { tacticalPosition: { encounterId: areaProvId, side: "enemy", x: 1, y: 0 } },
      },
    });
    const areaProvCast = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: threatenedCaster.id,
      casterRevision: areaProvCaster.revision,
      sourceId: "cleric",
      spellId: areaId,
      spellRevision: 1,
      level: 1,
      encounterId: areaProvId,
      encounterVersion: areaProvClock.version,
      targets: [{ targetId: threatEnemy.id, targetRevision: areaProvEnemy.revision }],
    };
    const areaProvPair = await Promise.all([
      provokedSpellStore.castArea(owner.token, campaign.id, areaProvCast, now),
      provokedSpellStore.castArea(owner.token, campaign.id, areaProvCast, now),
    ]);
    expect(areaProvPair[0]).toMatchObject({
      interrupted: true,
      slotsUsed: 1,
      provoked: [{ characterId: threatEnemy.id, damage: 42 }],
      targets: [{ damage: 0, remainingHp: 100, targetRevision: areaProvEnemy.revision + 1 }],
    });
    expect(areaProvPair[1]).toEqual(areaProvPair[0]);
    expect(
      await store.readSheet(player.token, campaign.id, threatenedCaster.id, now),
    ).toMatchObject({
      revision: areaProvCaster.revision + 1,
      sheet: {
        details: {
          combat: { hitPoints: { current: 58 } },
          spellcasting: [{ slots: [{ used: 1 }] }],
        },
      },
    });
    const endedAreaProv = await currentOrder.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedVersion: areaProvClock.version,
        expectedBranch: 0,
        action: "end",
      },
      now,
    );
    if (!endedAreaProv) throw Error("area provocation end");
    const defensiveCaster = await store.readSheet(
      player.token,
      campaign.id,
      threatenedCaster.id,
      now,
    );
    const defensiveEnemy = await store.readSheet(player.token, campaign.id, threatEnemy.id, now);
    if (!defensiveCaster || !defensiveEnemy) throw Error("defensive casting fixtures");
    await writeSpellFixture(threatenedCaster.id, {
      ...casterTemplate,
      details: { ...casterTemplate.details, feats: [{ featId: "combat-casting" }] },
    });
    await writeSpellFixture(threatEnemy.id, enemyTemplate);
    let defensiveClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => [20, 1][n++ % 2];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: endedAreaProv.version,
        participants: [
          { characterId: threatenedCaster.id, sheetRevision: defensiveCaster.revision },
          { characterId: threatEnemy.id, sheetRevision: defensiveEnemy.revision },
        ],
      },
      now,
    );
    if (!defensiveClock) throw Error("defensive casting clock");
    for (
      let i = 0;
      i < 2 && defensiveClock.order[defensiveClock.turn].characterId !== threatenedCaster.id;
      i++
    ) {
      defensiveClock = await currentOrder.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedVersion: defensiveClock.version,
          expectedBranch: 0,
          action: "advance",
        },
        now,
      );
      if (!defensiveClock) throw Error("defensive casting turn");
    }
    const defenseId = defensiveClock.encounterId;
    await writeSpellFixture(threatenedCaster.id, {
      ...casterTemplate,
      details: {
        ...casterTemplate.details,
        feats: [{ featId: "combat-casting" }],
        featContext: { tacticalPosition: { encounterId: defenseId, side: "party", x: 0, y: 0 } },
      },
    });
    await writeSpellFixture(threatEnemy.id, {
      ...enemyTemplate,
      details: {
        ...enemyTemplate.details,
        featContext: { tacticalPosition: { encounterId: defenseId, side: "enemy", x: 1, y: 0 } },
      },
    });
    const defenseStore = createCampaignSpellStore(binding, () => 12);
    const defended = {
      ...doomedCast,
      operationId: crypto.randomUUID(),
      casterRevision: defensiveCaster.revision,
      targetRevision: defensiveCaster.revision,
      encounterId: defenseId,
      encounterVersion: defensiveClock.version,
      defensively: true,
    };
    const defensePair = await Promise.all([
      defenseStore.cast(owner.token, campaign.id, defended, now),
      defenseStore.cast(owner.token, campaign.id, defended, now),
    ]);
    expect(defensePair[0]).toMatchObject({
      interrupted: false,
      slotsUsed: 1,
      provoked: [],
      castingConcentration: [{ roll: 12, dc: 16, modifier: 4, success: true }],
    });
    expect(defensePair[1]).toEqual(defensePair[0]);
    const grappleSpell = {
      ...exactDef,
      id: "fixture-grapple-spell",
      data: { ...exactDef.data, components: ["verbal"] },
    };
    await createD20CatalogStore(binding).publish(grappleSpell);
    for (let n = 0; n < 2; n++) {
      defensiveClock = await currentOrder.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: defensiveClock.version,
          action: "advance",
        },
        now,
      );
      if (!defensiveClock) throw Error("grapple casting turn");
    }
    const grappleSpellCaster = await store.readSheet(
      player.token,
      campaign.id,
      threatenedCaster.id,
      now,
    );
    if (!grappleSpellCaster || grappleSpellCaster.sheet.system !== CampaignSystem.Dnd35)
      throw Error("grapple caster");
    await writeSpellFixture(threatenedCaster.id, {
      ...casterTemplate,
      details: {
        ...casterTemplate.details,
        conditions: [{ conditionId: "grappling" }],
        feats: [{ featId: "combat-casting" }],
        spellcasting: [
          {
            ...spellFixture.details.spellcasting[0],
            spells: [{ spellId: grappleSpell.id, level: 1, prepared: 1 }],
          },
        ],
      },
    });
    const grappleStore = createCampaignSpellStore(binding, () => 17);
    const grappleCast = {
      ...defended,
      operationId: crypto.randomUUID(),
      casterRevision: grappleSpellCaster.revision,
      targetRevision: grappleSpellCaster.revision,
      encounterVersion: defensiveClock.version,
      defensively: undefined,
      spellId: grappleSpell.id,
    };
    const grappleSpellPair = await Promise.all([
      grappleStore.cast(owner.token, campaign.id, grappleCast, now),
      grappleStore.cast(owner.token, campaign.id, grappleCast, now),
    ]);
    expect(grappleSpellPair[0]).toMatchObject({
      interrupted: false,
      slotsUsed: 1,
      castingConcentration: [{ roll: 17, dc: 21, modifier: 4, success: true }],
    });
    expect(grappleSpellPair[1]).toEqual(grappleSpellPair[0]);
    const endedDefensive = await currentOrder.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedVersion: defensiveClock.version,
        expectedBranch: 0,
        action: "end",
      },
      now,
    );
    if (!endedDefensive) throw Error("defensive casting end");
    const summonCreature = {
      schemaVersion: 1,
      kind: "creature",
      id: "synthetic-summon-wolf",
      revision: 1,
      ruleset: exactDef.ruleset,
      name: "Fixture wolf",
      metadata: exactDef.metadata,
      data: { type: "animal", level: 2, hitPoints: 13, armorClass: 14 },
      extension: { srd35Source: { attack: { label: "Bite", bonus: 3, damage: "1d6+1" } } },
    };
    const summonDef = {
      ...exactDef,
      id: "synthetic-summon",
      data: {
        ...exactDef.data,
        targeting: { mode: "self" },
        casting: { action: "full-round" },
        persistence: { mode: "timed", duration: { value: 100, unit: "round" } },
        resolution: {
          effects: [
            {
              kind: "summon",
              creature: {
                kind: "creature",
                id: summonCreature.id,
                revision: 1,
                ruleset: exactDef.ruleset,
              },
              quantity: 1,
            },
          ],
        },
      },
    };
    await createD20CatalogStore(binding).publish(summonCreature);
    await createD20CatalogStore(binding).publish(summonDef);
    const sr = await store.readSheet(player.token, campaign.id, a.id, now),
      tr = await store.readSheet(owner.token, campaign.id, t.id, now);
    if (!sr || !tr) throw Error("missing summon sheets");
    const preparedSummon = {
      ...spellFixture,
      details: {
        ...spellFixture.details,
        spellcasting: [
          {
            ...spellFixture.details.spellcasting[0],
            spells: [{ spellId: summonDef.id, level: 1, prepared: 1 }],
          },
        ],
      },
    };
    expect(
      await store.saveSheet(player.token, campaign.id, a.id, sr.revision, preparedSummon, now),
    ).toMatchObject({ state: "saved" });
    // Restore target's calculable AC without changing other participants.
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        t.id,
        tr.revision,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: { hitPoints: { current: 20, maximum: 20 }, armorClass: { armor: 2 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const simOrder = createCampaignEncounterStore(
      binding,
      vi.fn().mockReturnValueOnce(10).mockReturnValueOnce(12),
    );
    let sc = await simOrder.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: endedDefensive.version,
        participants: [
          { characterId: a.id, sheetRevision: sr.revision + 1 },
          { characterId: t.id, sheetRevision: tr.revision + 1 },
        ],
      },
      now,
    );
    if (!sc) throw Error("summon encounter");
    async function nextSummoner() {
      for (let k = 0; k < 3; k++) {
        if (sc?.order[sc.turn].characterId === a.id) return;
        if (!sc) throw Error("summon encounter");
        sc = await simOrder.transition(
          owner.token,
          campaign.id,
          {
            operationId: crypto.randomUUID(),
            expectedBranch: 0,
            expectedVersion: sc.version,
            action: "advance",
          },
          now,
        );
      }
      throw Error("summon turn");
    }
    await nextSummoner();
    if (!sc) throw Error("summon turn");
    const summonCast = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: a.id,
      targetId: a.id,
      casterRevision: sr.revision + 1,
      targetRevision: sr.revision + 1,
      sourceId: "wizard",
      spellId: summonDef.id,
      spellRevision: 1,
      level: 1,
      encounterId: sc.encounterId,
      encounterVersion: sc.version,
    };
    const summoned = await casts.cast(owner.token, campaign.id, summonCast, now);
    expect(summoned).toMatchObject({
      summoned: { creatureId: summonCreature.id, readyVersion: sc.version + 2 },
    });
    const summonAction = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: a.id,
      targetId: t.id,
      casterRevision: sr.revision + 2,
      targetRevision: tr.revision + 1,
      summonId: summonCast.operationId,
      encounterId: sc.encounterId,
      encounterVersion: sc.version,
    };
    expect(await casts.summonAttack(owner.token, campaign.id, summonAction, now)).toBeNull();
    sc = await simOrder.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: sc.version,
        action: "advance",
      },
      now,
    );
    await nextSummoner();
    if (!sc) throw Error("summon turn");
    const activeSummon = await store.readSheet(player.token, campaign.id, a.id, now);
    if (!activeSummon) throw Error("missing active summon");
    const action = {
      ...summonAction,
      encounterVersion: sc.version,
      casterRevision: activeSummon.revision,
    };
    const attackStore = createCampaignSpellStore(binding, (sides) => (sides === 20 ? 15 : 4));
    const summonHit = await attackStore.summonAttack(owner.token, campaign.id, action, now);
    expect(summonHit).toMatchObject({ hit: true, damage: 5, remainingHp: 15 });
    expect(await attackStore.summonAttack(owner.token, campaign.id, action, now)).toEqual(
      summonHit,
    );
    await simOrder.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: sc.version,
        action: "end",
      },
      now,
    );
    expect(await store.readSheet(player.token, campaign.id, a.id, now)).toMatchObject({
      sheet: { details: { summonedCreatures: [] } },
    });
    // Planar ally contract is a paid calling, not a timed summon.
    const planarCharacter = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Planar fixture" },
      now,
    );
    if (!planarCharacter) throw Error("missing planar fixture");
    const allyDef = {
      ...exactDef,
      id: "planar-ally-lesser",
      revision: 2,
      data: { level: 4, subschool: "calling", traditions: ["divine"] },
    };
    const outsiderDef = {
      ...summonCreature,
      id: "synthetic-planar-outsider",
      data: { type: "outsider", level: 4, hitPoints: 20, armorClass: 14 },
    };
    await createD20CatalogStore(binding).publish(allyDef);
    await createD20CatalogStore(binding).publish(outsiderDef);
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        planarCharacter.id,
        1,
        {
          ...base,
          experience: 1000,
          abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 18, cha: 10 },
          details: {
            spellcasting: [
              {
                sourceId: "cleric",
                tradition: "divine",
                ability: "wis",
                castingMode: "prepared",
                casterLevel: 8,
                slots: [{ level: 4, base: 1 }],
                spells: [{ spellId: allyDef.id, level: 4, prepared: 1 }],
              },
            ],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const focus = "srd35-equipment-holy-symbol-wooden";
    await sql(
      "INSERT INTO items(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
      focus,
      "Fixture holy symbol",
    ).run();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      "planar-focus-owned",
      planarCharacter.id,
      focus,
    ).run();
    await sql(
      "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) VALUES(?,'gp',2000,?)",
      planarCharacter.id,
      at,
    ).run();
    const negotiation = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: planarCharacter.id,
      casterRevision: 2,
      spellId: allyDef.id,
      spellRevision: 2,
      creatureId: outsiderDef.id,
      creatureRevision: 1,
      quantity: 1,
      task: "Guard a gate",
      term: "hours",
      hazard: "safe",
      focusId: focus,
      bargainConfirmed: true,
      castingTimeConfirmed: true,
    };
    expect(await casts.planarAlly(player.token, campaign.id, negotiation, now)).toBeNull();
    const contract = await casts.planarAlly(owner.token, campaign.id, negotiation, now);
    expect(contract).toMatchObject({
      goldRemaining: 1000,
      revision: 3,
      contract: { paymentGp: 1000, experienceCost: 100, status: "agreed" },
    });
    expect(await casts.planarAlly(owner.token, campaign.id, negotiation, now)).toEqual(contract);
    expect(
      await sql(
        "SELECT balance FROM character_coin_balances WHERE character_id=? AND denomination='gp'",
        planarCharacter.id,
      ).first("balance"),
    ).toBe(1000);
    expect(await store.readSheet(owner.token, campaign.id, planarCharacter.id, now)).toMatchObject({
      sheet: { experience: 900, details: { planarAllies: [{ status: "agreed" }] } },
    });
    // Skill allocation is DM-granted once, then player-owned, revision guarded.
    const skillChar = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Skill fixture" },
      now,
    );
    if (!skillChar) throw Error("missing skill fixture");
    const skillSheet = {
      ...base,
      abilityScores: { str: 14, dex: 12, con: 10, int: 14, wis: 10, cha: 10 },
      details: {
        identity: { raceId: "human" },
        advancement: { classLevels: [{ classId: "rogue", level: 1 }] },
        skills: { armorCheckPenalty: -2 },
      },
    };
    expect(
      await store.saveSheet(player.token, campaign.id, skillChar.id, 1, skillSheet, now),
    ).toMatchObject({ state: "saved" });
    const grantSkills = {
      characterId: skillChar.id,
      expectedRevision: 2,
      expectedBranch: 0,
      command: { action: "grant", classId: "rogue" },
    };
    expect(await casts.skillAllocation(player.token, campaign.id, grantSkills, now)).toBeNull();
    expect(await casts.skillAllocation(outsider.token, campaign.id, grantSkills, now)).toBeNull();
    expect(await casts.skillAllocation(owner.token, campaign.id, grantSkills, now)).toMatchObject({
      revision: 3,
      unspentSkillPoints: 44,
    });
    const purchase = {
      ...grantSkills,
      expectedRevision: 3,
      command: {
        action: "allocate",
        classId: "rogue",
        purchases: [
          { skillId: "climb", points: 4 },
          { skillId: "spellcraft", points: 3 },
        ],
      },
    };
    expect(await casts.skillAllocation(outsider.token, campaign.id, purchase, now)).toBeNull();
    const bought = await Promise.all([
      casts.skillAllocation(player.token, campaign.id, purchase, now),
      casts.skillAllocation(player.token, campaign.id, purchase, now),
    ]);
    expect(bought.filter(Boolean)).toEqual([{ revision: 4, unspentSkillPoints: 37 }]);
    const ranked = await store.readSheet(player.token, campaign.id, skillChar.id, now);
    if (!ranked || ranked.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing ranked sheet");
    expect(ranked.sheet.skillRankHalves).toEqual([
      { skillId: "climb", halves: 8 },
      { skillId: "spellcraft", halves: 3 },
    ]);
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        skillChar.id,
        ranked.revision,
        { ...ranked.sheet, skillRankHalves: [{ skillId: "climb", halves: 20 }] },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    expect(
      await casts.skillAllocation(
        owner.token,
        campaign.id,
        { ...grantSkills, expectedRevision: 4 },
        now,
      ),
    ).toBeNull();
    const skillChecks = createCampaignActionChecks(binding, () => 10);
    const skillDraft = {
      operationId: crypto.randomUUID(),
      characterId: skillChar.id,
      expectedBranch: 0,
      expectedRevision: 4,
      statistic: "skill.climb",
      action: "Climb fictional practice wall",
    };
    expect(
      await skillChecks.submit(
        player.token,
        campaign.id,
        { ...skillDraft, statistic: "skill.disable-device" },
        now,
      ),
    ).toBeNull();
    expect(await skillChecks.submit(player.token, campaign.id, skillDraft, now)).not.toBeNull();
    expect(
      await skillChecks.approve(
        owner.token,
        campaign.id,
        { operationId: skillDraft.operationId, difficulty: 14 },
        now,
      ),
    ).not.toBeNull();
    expect(
      await skillChecks.resolve(
        player.token,
        campaign.id,
        { operationId: skillDraft.operationId },
        now,
      ),
    ).toMatchObject({ roll: 10, modifier: 4, total: 14, outcome: "success" });
    const specialized = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: skillChar.id,
      expectedRevision: 4,
      skillId: "climb",
      task: "adequate-holds",
      mode: "take-10",
      safe: true,
    };
    expect(await casts.skillAction(player.token, campaign.id, specialized, now)).toBeNull();
    expect(await casts.skillAction(outsider.token, campaign.id, specialized, now)).toBeNull();
    expect(
      await casts.skillAction(
        owner.token,
        campaign.id,
        { ...specialized, expectedRevision: 3 },
        now,
      ),
    ).toBeNull();
    const attempts = await Promise.all([
      casts.skillAction(owner.token, campaign.id, specialized, now),
      casts.skillAction(owner.token, campaign.id, specialized, now),
    ]);
    expect(attempts[0]).toMatchObject({
      roll: 10,
      modifier: 4,
      difficulty: 15,
      total: 14,
      success: false,
    });
    expect(attempts[1]).toEqual(attempts[0]);
    expect(
      await sql(
        "SELECT count(*) AS n FROM campaign_memories WHERE campaign_id=? AND operation_id=?",
        campaign.id,
        specialized.operationId,
      ).first("n"),
    ).toBe(1);
    expect(
      await casts.skillAction(
        owner.token,
        campaign.id,
        { ...specialized, task: "rough-wall" },
        now,
      ),
    ).toBeNull();
    const psi = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Psionic skill fixture" },
      now,
    );
    if (!psi) throw Error("missing psionic fixture");
    const psiSheet = {
      ...skillSheet,
      details: {
        ...skillSheet.details,
        advancement: { classLevels: [{ classId: "psion", level: 1 }] },
        psionics: { currentPowerPoints: 2, maximumPowerPoints: 2, disciplines: ["psychokinesis"] },
      },
    };
    expect(await store.saveSheet(owner.token, campaign.id, psi.id, 1, psiSheet, now)).toMatchObject(
      { state: "saved" },
    );
    expect(
      await casts.skillAllocation(
        owner.token,
        campaign.id,
        { ...grantSkills, characterId: psi.id, command: { action: "grant", classId: "psion" } },
        now,
      ),
    ).toMatchObject({ revision: 3 });
    expect(
      await casts.skillAllocation(
        owner.token,
        campaign.id,
        {
          ...purchase,
          characterId: psi.id,
          command: {
            action: "allocate",
            classId: "psion",
            purchases: [
              { skillId: "concentration", points: 4 },
              { skillId: "autohypnosis", points: 4 },
            ],
          },
        },
        now,
      ),
    ).toMatchObject({ revision: 4 });
    const psiStore = createCampaignSpellStore(binding, () => 20);
    const psiFocus = {
      ...specialized,
      operationId: crypto.randomUUID(),
      characterId: psi.id,
      skillId: "concentration",
      task: "gain-psionic-focus",
      mode: "roll",
    };
    expect(await psiStore.skillAction(outsider.token, campaign.id, psiFocus, now)).toBeNull();
    const focusPair = await Promise.all([
      psiStore.skillAction(owner.token, campaign.id, psiFocus, now),
      psiStore.skillAction(owner.token, campaign.id, psiFocus, now),
    ]);
    expect(focusPair[0]).toMatchObject({ psionicFocus: true, characterRevision: 5, success: true });
    expect(focusPair[1]).toEqual(focusPair[0]);
    const focused = await store.readSheet(owner.token, campaign.id, psi.id, now);
    if (!focused || focused.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing focused sheet");
    expect(focused.sheet.details?.psionics?.psionicFocus).toBe(true);
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        psi.id,
        5,
        {
          ...focused.sheet,
          details: {
            ...focused.sheet.details,
            psionics: { ...focused.sheet.details?.psionics, psionicFocus: false },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    const spend = {
      ...psiFocus,
      operationId: crypto.randomUUID(),
      expectedRevision: 5,
      task: "manifest-defensively",
      context: { powerLevel: 1 },
      usePsionicFocus: true,
    };
    const spent = await Promise.all([
      psiStore.skillAction(owner.token, campaign.id, spend, now),
      psiStore.skillAction(owner.token, campaign.id, spend, now),
    ]);
    expect(spent[0]).toMatchObject({
      psionicFocus: false,
      characterRevision: 6,
      roll: 15,
      success: true,
    });
    expect(spent[1]).toEqual(spent[0]);
    expect(
      await psiStore.skillAction(
        owner.token,
        campaign.id,
        { ...spend, operationId: crypto.randomUUID(), expectedRevision: 6 },
        now,
      ),
    ).toBeNull();
    const opposing = {
      ...specialized,
      operationId: crypto.randomUUID(),
      skillId: "bluff",
      task: "deceive",
      mode: "roll",
      opponent: { characterId: skillChar.id, revision: 4 },
    };
    expect(await casts.skillAction(owner.token, campaign.id, opposing, now)).toBeNull();
    const opponent = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Opposed skill fixture" },
      now,
    );
    if (!opponent) throw Error("missing opponent");
    const opposedSheet = {
      ...skillSheet,
      details: {
        ...skillSheet.details,
        advancement: { classLevels: [{ classId: "rogue", level: 1 }] },
      },
    };
    expect(
      await store.saveSheet(owner.token, campaign.id, opponent.id, 1, opposedSheet, now),
    ).toMatchObject({ state: "saved" });
    expect(
      await casts.skillAllocation(
        owner.token,
        campaign.id,
        { ...grantSkills, characterId: opponent.id },
        now,
      ),
    ).toMatchObject({ revision: 3 });
    const opposedCommand = { ...opposing, opponent: { characterId: opponent.id, revision: 3 } };
    const dice = [15, 10];
    const opposedStore = createCampaignSpellStore(binding, () => dice.shift() ?? 1);
    expect(
      await opposedStore.skillAction(owner.token, campaign.id, opposedCommand, now),
    ).toMatchObject({ success: true, opposed: { roll: 10, skillId: "sense-motive" } });
    expect(
      await opposedStore.skillAction(
        owner.token,
        campaign.id,
        {
          ...opposedCommand,
          operationId: crypto.randomUUID(),
          opponent: { characterId: opponent.id, revision: 2 },
        },
        now,
      ),
    ).toBeNull();
    const lang = {
      ...grantSkills,
      expectedRevision: 4,
      command: { action: "language", classId: "rogue", languages: ["elven"] },
    };
    expect(await casts.skillAllocation(player.token, campaign.id, lang, now)).toMatchObject({
      revision: 5,
      unspentSkillPoints: 35,
    });
    const learned = await store.readSheet(player.token, campaign.id, skillChar.id, now);
    if (!learned || learned.sheet.system !== CampaignSystem.Dnd35) throw Error("missing language");
    expect(learned.sheet.details?.identity?.languages).toEqual(["elven"]);
    expect(
      await casts.skillAllocation(player.token, campaign.id, { ...lang, expectedRevision: 5 }, now),
    ).toBeNull();
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        skillChar.id,
        5,
        {
          ...learned.sheet,
          details: {
            ...learned.sheet.details,
            identity: { ...learned.sheet.details?.identity, languages: ["elven", "draconic"] },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    const patientActor = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "First aid fixture" },
      now,
    );
    if (!patientActor) throw Error("missing patient");
    const patientSheet = {
      ...base,
      details: {
        advancement: { classLevels: [{ classId: "fighter", level: 2 }] },
        combat: { hitPoints: { current: -3, maximum: 20 } },
      },
    };
    expect(
      await store.saveSheet(owner.token, campaign.id, patientActor.id, 1, patientSheet, now),
    ).toMatchObject({ state: "saved" });
    const effectStore = createCampaignSpellStore(binding, () => 20);
    const healAction = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: skillChar.id,
      expectedRevision: 5,
      skillId: "heal",
      task: "first-aid",
      effectTarget: { kind: "patient", characterId: patientActor.id, revision: 2 },
    };
    expect(await effectStore.skillAction(player.token, campaign.id, healAction, now)).toBeNull();
    const firstAid = await Promise.all([
      effectStore.skillAction(owner.token, campaign.id, healAction, now),
      effectStore.skillAction(owner.token, campaign.id, healAction, now),
    ]);
    expect(firstAid[0]).toMatchObject({
      effect: { kind: "first-aid", stable: true, hitPoints: -3 },
      patientRevision: 3,
    });
    expect(firstAid[1]).toEqual(firstAid[0]);
    expect(await store.readSheet(owner.token, campaign.id, patientActor.id, now)).toMatchObject({
      revision: 3,
      sheet: { details: { combat: { hitPoints: { current: -3, stable: true } } } },
    });
    const care = {
      ...healAction,
      operationId: crypto.randomUUID(),
      task: "long-term-care",
      effectTarget: {
        ...healAction.effectTarget,
        revision: 3,
        rest: "full-day",
        restDay: 1,
        suppliesConfirmed: true,
      },
    };
    expect(await effectStore.skillAction(owner.token, campaign.id, care, now)).toMatchObject({
      effect: { kind: "long-term-care", healed: 8 },
      patientRevision: 4,
    });
    expect(
      await effectStore.skillAction(
        owner.token,
        campaign.id,
        {
          ...care,
          operationId: crypto.randomUUID(),
          effectTarget: { ...care.effectTarget, revision: 4 },
        },
        now,
      ),
    ).toBeNull();
    const npcId = crypto.randomUUID(),
      trapId = crypto.randomUUID(),
      journeyId = crypto.randomUUID();
    const skillProgress = createCampaignCheckpointStore(binding);
    const oldProgress = await skillProgress.readProgress(owner.token, campaign.id, now);
    if (!oldProgress) throw Error("missing progress");
    const declared = await skillProgress.saveProgress(
      owner.token,
      campaign.id,
      {
        revision: oldProgress.revision,
        document: {
          ...oldProgress.document,
          skillWorld: [
            { kind: "npc", id: npcId, title: "Fixture NPC", attitude: "hostile" },
            {
              kind: "obstacle",
              id: trapId,
              title: "Fictional trap",
              obstacle: "trap",
              difficulty: 15,
              state: "hidden",
            },
            {
              kind: "journey",
              id: journeyId,
              title: "Fixture path",
              characterId: skillChar.id,
              distanceFeet: 20,
              status: "active",
            },
          ],
        },
      },
      now,
    );
    if (!declared) throw Error("missing declared progress");
    const diplomacy = {
      ...healAction,
      operationId: crypto.randomUUID(),
      skillId: "diplomacy",
      task: "influence-attitude",
      effectTarget: { kind: "world", recordId: npcId, progressRevision: declared.revision },
    };
    const social = await effectStore.skillAction(owner.token, campaign.id, diplomacy, now);
    expect(social).toMatchObject({
      effect: { kind: "npc-attitude", previous: "hostile", attitude: "unfriendly" },
      progressRevision: declared.revision + 1,
    });
    expect(await effectStore.skillAction(owner.token, campaign.id, diplomacy, now)).toEqual(social);
    const search = {
      ...diplomacy,
      operationId: crypto.randomUUID(),
      skillId: "search",
      task: "find-trap",
      effectTarget: { kind: "world", recordId: trapId, progressRevision: declared.revision + 1 },
      context: { difficulty: 0 },
    };
    expect(await effectStore.skillAction(owner.token, campaign.id, search, now)).toMatchObject({
      difficulty: 15,
      effect: { state: "found" },
      progressRevision: declared.revision + 2,
    });
    const walking = {
      ...diplomacy,
      operationId: crypto.randomUUID(),
      skillId: "climb",
      task: "adequate-holds",
      effectTarget: { kind: "world", recordId: journeyId, progressRevision: declared.revision + 2 },
    };
    expect(await effectStore.skillAction(owner.token, campaign.id, walking, now)).toMatchObject({
      effect: { kind: "journey", distanceFeet: 20, status: "completed" },
      progressRevision: declared.revision + 3,
    });
    const worldAfter = await skillProgress.readProgress(owner.token, campaign.id, now);
    expect(worldAfter?.document.skillWorld).toMatchObject([
      { attitude: "unfriendly" },
      { state: "found" },
      { status: "completed" },
    ]);
    expect(
      await skillProgress.saveProgress(
        owner.token,
        campaign.id,
        { revision: worldAfter?.revision, document: { quests: [], encounters: [] } },
        now,
      ),
    ).toMatchObject({
      document: {
        skillWorld: [{ attitude: "unfriendly" }, { state: "found" }, { status: "completed" }],
      },
    });
    await sql(
      "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT 'inventory',coalesce(max(revision),0)+1,1,?,'Synthetic skill craft test' FROM feature_flag_changes WHERE key='inventory'",
      ids[0],
    ).run();
    const mundane = {
      schemaVersion: 1,
      kind: "equipment",
      id: "fixture-crafted-gear",
      revision: 1,
      ruleset: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
      name: "Fictional craft item",
      metadata: {
        visibility: "catalog",
        tags: [],
        source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
      },
      data: { price: { amount: 1, denomination: "gp" } },
    };
    await createD20CatalogStore(binding).publish(mundane);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", mundane.id, mundane.name).run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?)",
      mundane.id,
    ).run();
    const invest = {
      ...grantSkills,
      expectedRevision: 5,
      command: {
        action: "allocate",
        classId: "rogue",
        purchases: [{ skillId: "craft-woodworking", points: 4 }],
      },
    };
    expect(await casts.skillAllocation(player.token, campaign.id, invest, now)).toMatchObject({
      revision: 6,
    });
    const beforeCraft = await skillProgress.readProgress(owner.token, campaign.id, now);
    if (!beforeCraft) throw Error("missing progress");
    const projectId = crypto.randomUUID();
    const craftProgress = await skillProgress.saveProgress(
      owner.token,
      campaign.id,
      {
        revision: beforeCraft.revision,
        document: {
          ...beforeCraft.document,
          skillWorld: [
            ...(beforeCraft.document.skillWorld ?? []),
            {
              kind: "craft",
              id: projectId,
              title: "Fixture craft",
              characterId: skillChar.id,
              skillId: "craft-woodworking",
              itemId: mundane.id,
              itemRevision: 1,
              priceCopper: 100,
              difficulty: 10,
              progressCopper: 0,
              materialsPaid: true,
              status: "active",
            },
          ],
        },
      },
      now,
    );
    if (!craftProgress) throw Error("missing project");
    const work = {
      ...healAction,
      operationId: crypto.randomUUID(),
      expectedRevision: 6,
      skillId: "craft-woodworking",
      task: "produce-item",
      effectTarget: {
        kind: "world",
        recordId: projectId,
        progressRevision: craftProgress.revision,
        workPeriod: "day",
        elapsedThroughDay: 1,
      },
    };
    const doneCraft = await Promise.all([
      effectStore.skillAction(owner.token, campaign.id, work, now),
      effectStore.skillAction(owner.token, campaign.id, work, now),
    ]);
    expect(doneCraft[0]).toMatchObject({
      effect: {
        kind: "craft-progress",
        progressCopper: 100,
        status: "completed",
        itemId: mundane.id,
      },
    });
    expect(doneCraft[1]).toEqual(doneCraft[0]);
    expect(
      await sql(
        "SELECT sum(quantity) AS n FROM character_inventory WHERE character_id=? AND item_id=?",
        skillChar.id,
        mundane.id,
      ).first("n"),
    ).toBe(1);
    expect(
      await effectStore.skillAction(
        owner.token,
        campaign.id,
        {
          ...work,
          operationId: crypto.randomUUID(),
          effectTarget: {
            ...work.effectTarget,
            progressRevision: craftProgress.revision + 1,
            elapsedThroughDay: 2,
          },
        },
        now,
      ),
    ).toBeNull();
    await sql(
      "DELETE FROM character_inventory WHERE character_id=? AND item_id=?",
      skillChar.id,
      mundane.id,
    ).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", mundane.id).run();
    const statusChar = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Condition fixture" },
      now,
    );
    if (!statusChar) throw Error("missing condition character");
    expect(
      await store.saveSheet(player.token, campaign.id, statusChar.id, 1, skillSheet, now),
    ).toMatchObject({ state: "saved" });
    const status = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: statusChar.id,
      expectedRevision: 2,
      conditionId: "fatigued",
      action: "apply",
      sourceId: "fixture",
    };
    expect(await casts.condition(player.token, campaign.id, status, now)).toBeNull();
    const statusResult = await Promise.all([
      casts.condition(owner.token, campaign.id, status, now),
      casts.condition(owner.token, campaign.id, status, now),
    ]);
    expect(statusResult[0]).toMatchObject({
      revision: 3,
      conditions: [{ conditionId: "fatigued" }],
    });
    expect(statusResult[1]).toEqual(statusResult[0]);
    const tired = await store.readSheet(player.token, campaign.id, statusChar.id, now);
    if (!tired || tired.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing fatigued sheet");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        statusChar.id,
        3,
        { ...tired.sheet, details: { ...tired.sheet.details, conditions: [] } },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    expect(
      await casts.condition(
        owner.token,
        campaign.id,
        { ...status, operationId: crypto.randomUUID(), expectedRevision: 3 },
        now,
      ),
    ).toMatchObject({ revision: 4, conditions: [{ conditionId: "exhausted" }] });
    expect(
      await casts.condition(
        owner.token,
        campaign.id,
        {
          ...status,
          operationId: crypto.randomUUID(),
          expectedRevision: 4,
          action: "rest-recover",
          conditionId: "exhausted",
          restHours: 1,
        },
        now,
      ),
    ).toMatchObject({ revision: 5, conditions: [{ conditionId: "fatigued" }] });
    expect(
      await casts.condition(
        owner.token,
        campaign.id,
        {
          ...status,
          operationId: crypto.randomUUID(),
          expectedRevision: 5,
          action: "rest-recover",
          restHours: 8,
        },
        now,
      ),
    ).toMatchObject({ revision: 6, conditions: [] });
    const dyingActor = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Round dying fixture" },
      now,
    );
    if (!dyingActor) throw Error("missing dying fixture");
    const living = { ...base, details: { combat: { hitPoints: { current: 10, maximum: 10 } } } };
    expect(
      await store.saveSheet(owner.token, campaign.id, dyingActor.id, 1, living, now),
    ).toMatchObject({ state: "saved" });
    expect(
      await store.saveSheet(player.token, campaign.id, statusChar.id, 6, living, now),
    ).toMatchObject({ state: "saved" });
    let initDie = 10;
    const roundStore = createCampaignEncounterStore(binding, (sides) =>
      sides === 100 ? 99 : initDie++,
    );
    const previousRound = await roundStore.current(owner.token, campaign.id, now);
    if (!previousRound) throw Error("missing encounter clock");
    const round = await roundStore.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: previousRound.version,
        participants: [
          { characterId: statusChar.id, sheetRevision: 7 },
          { characterId: dyingActor.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!round) throw Error("missing status encounter");
    const dbDying = { ...living, details: { combat: { hitPoints: { current: -2, maximum: 10 } } } };
    expect(
      await store.saveSheet(owner.token, campaign.id, dyingActor.id, 2, dbDying, now),
    ).toMatchObject({ state: "saved" });
    const timedCondition = {
      ...status,
      operationId: crypto.randomUUID(),
      expectedRevision: 7,
      conditionId: "dazed",
      rounds: 1,
      encounterId: round.encounterId,
      encounterVersion: round.version,
    };
    expect(await casts.condition(owner.token, campaign.id, timedCondition, now)).toMatchObject({
      revision: 8,
      conditions: [{ conditionId: "dazed", roundsRemaining: 1 }],
    });
    const step1 = await roundStore.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: round.version,
        action: "advance",
      },
      now,
    );
    if (!step1) throw Error("missing first turn");
    const step2 = await roundStore.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: step1.version,
        action: "advance",
      },
      now,
    );
    if (!step2) throw Error("missing second turn");
    expect(step2.round).toBe(2);
    expect(await store.readSheet(owner.token, campaign.id, dyingActor.id, now)).toMatchObject({
      revision: 4,
      sheet: { details: { combat: { hitPoints: { current: -3, stable: false } } } },
    });
    expect(await store.readSheet(player.token, campaign.id, statusChar.id, now)).toMatchObject({
      revision: 9,
      sheet: { details: { conditions: [] } },
    });
    await roundStore.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: step2.version,
        action: "end",
      },
      now,
    );
    const afflicted = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Affliction fixture" },
      now,
    );
    if (!afflicted) throw Error("missing affliction fixture");
    const affSheet = {
      ...living,
      details: { combat: { ...living.details.combat, savingThrows: { fortitude: { base: 2 } } } },
    };
    expect(
      await store.saveSheet(player.token, campaign.id, afflicted.id, 1, affSheet, now),
    ).toMatchObject({ state: "saved" });
    const affStore = createCampaignSpellStore(binding, (sides) => (sides === 20 ? 1 : 2));
    const affId = crypto.randomUUID();
    const infection = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: afflicted.id,
      expectedRevision: 2,
      afflictionId: affId,
      action: "expose",
      gameDay: 1,
      profile: {
        kind: "disease",
        dc: 15,
        incubationDays: 1,
        damage: { ability: "str", dice: 1, sides: 4 },
      },
    };
    expect(await affStore.affliction(player.token, campaign.id, infection, now)).toBeNull();
    const infectionResults = await Promise.all([
      affStore.affliction(owner.token, campaign.id, infection, now),
      affStore.affliction(owner.token, campaign.id, infection, now),
    ]);
    expect(infectionResults[0]).toMatchObject({
      revision: 3,
      outcome: "tracked",
      afflictions: [{ id: affId, nextTick: 2 }],
    });
    expect(infectionResults[1]).toEqual(infectionResults[0]);
    const progression = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: afflicted.id,
      expectedRevision: 3,
      afflictionId: affId,
      action: "advance",
      gameDay: 2,
    };
    expect(
      await affStore.affliction(owner.token, campaign.id, { ...progression, gameDay: 3 }, now),
    ).toBeNull();
    expect(await affStore.affliction(owner.token, campaign.id, progression, now)).toMatchObject({
      revision: 4,
      outcome: "ongoing",
      save: { success: false },
    });
    const damaged = await store.readSheet(player.token, campaign.id, afflicted.id, now);
    expect(damaged).toMatchObject({
      sheet: {
        details: { abilities: { damage: { str: 2 } }, combat: { afflictions: [{ nextTick: 3 }] } },
      },
    });
    if (!damaged || damaged.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing afflicted sheet");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        afflicted.id,
        4,
        {
          ...damaged.sheet,
          details: {
            ...damaged.sheet.details,
            combat: { ...damaged.sheet.details?.combat, afflictions: [] },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    const cure = {
      ...progression,
      operationId: crypto.randomUUID(),
      expectedRevision: 4,
      action: "cure",
      gameDay: undefined,
    };
    expect(await affStore.affliction(owner.token, campaign.id, cure, now)).toMatchObject({
      revision: 5,
      outcome: "cured",
      afflictions: [],
    });
    const fighter = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Advanced combat fixture" },
      now,
    );
    const defender = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Advanced defender" },
      now,
    );
    if (!fighter || !defender) throw Error("missing advanced combatants");
    const fighterSheet = {
      ...base,
      abilityScores: { ...base.abilityScores, str: 16, int: 14 },
      details: {
        feats: [
          { featId: "power-attack" },
          { featId: "combat-expertise" },
          { featId: "improved-trip" },
        ],
        combat: {
          hitPoints: { current: 40, maximum: 40 },
          baseAttackBonus: 6,
          initiative: {},
          armorClass: {},
          attacks: [
            {
              id: "training",
              label: "Training attack",
              mode: "melee",
              wielding: "two-handed",
              damage: "1d6+2",
              damageType: ["bludgeoning"],
              attackBonuses: [8, 3],
            },
          ],
        },
      },
    };
    const defenderSheet = {
      ...base,
      details: {
        combat: {
          hitPoints: { current: 40, maximum: 40 },
          armorClass: { armor: 2 },
          initiative: {},
        },
      },
    };
    expect(
      await store.saveSheet(owner.token, campaign.id, fighter.id, 1, fighterSheet, now),
    ).toMatchObject({ state: "saved" });
    expect(
      await store.saveSheet(player.token, campaign.id, defender.id, 1, defenderSheet, now),
    ).toMatchObject({ state: "saved" });
    let advDie = 9;
    const advClock = createCampaignEncounterStore(binding, () => ++advDie);
    const advPrevious = await advClock.current(owner.token, campaign.id, now);
    if (!advPrevious) throw Error("missing advanced clock");
    const advStart = await advClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: advPrevious.version,
        participants: [
          { characterId: fighter.id, sheetRevision: 2 },
          { characterId: defender.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!advStart) throw Error("missing advanced encounter");
    let advNow = advStart;
    const advanceAdv = async () => {
      const r = await advClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: advNow.version,
          action: "advance",
        },
        now,
      );
      if (!r) throw Error("missing advanced turn");
      advNow = r;
    };
    if (advNow.order[advNow.turn].characterId !== fighter.id) await advanceAdv();
    const full = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: fighter.id,
      targetId: defender.id,
      attackerRevision: 2,
      targetRevision: 2,
      attackId: "training",
      attackIndex: 0,
      encounterId: advNow.encounterId,
      encounterVersion: advNow.version,
      fullAttack: true,
      powerAttack: 1,
    };
    const fullStore = createCampaignCombatStore(binding, (sides) => (sides === 20 ? 15 : 4));
    const fullResults = await Promise.all([
      fullStore.attack(owner.token, campaign.id, full, now),
      fullStore.attack(owner.token, campaign.id, full, now),
    ]);
    expect(fullResults[0]).toMatchObject({
      hit: true,
      damage: 16,
      remainingHp: 24,
      targetRevision: 3,
      fullAttack: [{ damage: 8 }, { damage: 8 }],
    });
    expect(fullResults[1]).toEqual(fullResults[0]);
    const trip = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: fighter.id,
      expectedRevision: 2,
      targetId: defender.id,
      targetRevision: 3,
      encounterId: advNow.encounterId,
      encounterVersion: advNow.version,
      maneuver: "improved-trip",
    };
    let tripDie = 0;
    const tripStore = createCampaignSpellStore(binding, () => [15, 18, 3][tripDie++ % 3]);
    expect(await tripStore.maneuver(owner.token, campaign.id, trip, now)).toBeNull();
    await advanceAdv();
    await advanceAdv();
    const nextTrip = {
      ...trip,
      operationId: crypto.randomUUID(),
      encounterVersion: advNow.version,
    };
    expect(await tripStore.maneuver(player.token, campaign.id, nextTrip, now)).toBeNull();
    expect(await tripStore.maneuver(owner.token, campaign.id, nextTrip, now)).toMatchObject({
      success: true,
      targetRevision: 4,
    });
    expect(await store.readSheet(player.token, campaign.id, defender.id, now)).toMatchObject({
      sheet: { details: { conditions: [{ conditionId: "prone" }] } },
    });
    expect(
      await fullStore.attack(
        owner.token,
        campaign.id,
        {
          ...full,
          operationId: crypto.randomUUID(),
          targetRevision: 4,
          encounterVersion: advNow.version,
        },
        now,
      ),
    ).toBeNull();
    await advanceAdv();
    await advanceAdv();
    expect(
      await tripStore.condition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          characterId: defender.id,
          expectedRevision: 4,
          conditionId: "helpless",
          action: "apply",
          sourceId: "fixture",
          encounterId: advNow.encounterId,
          encounterVersion: advNow.version,
        },
        now,
      ),
    ).toMatchObject({ revision: 5 });
    const currentDefender = await store.readSheet(player.token, campaign.id, defender.id, now);
    if (!currentDefender || currentDefender.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing helpless fixture");
    // Recorded Fortitude fixture, then automatic fictional critical and save.
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        defender.id,
        5,
        {
          ...currentDefender.sheet,
          details: {
            ...currentDefender.sheet.details,
            combat: {
              ...currentDefender.sheet.details?.combat,
              savingThrows: { fortitude: { base: 2 } },
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const coupStore = createCampaignCombatStore(binding, (sides) => (sides === 20 ? 1 : 4));
    const coup = {
      ...full,
      operationId: crypto.randomUUID(),
      targetRevision: 6,
      encounterVersion: advNow.version,
      fullAttack: undefined,
      powerAttack: undefined,
      coupDeGrace: true,
    };
    const coupResults = await Promise.all([
      coupStore.attack(owner.token, campaign.id, coup, now),
      coupStore.attack(owner.token, campaign.id, coup, now),
    ]);
    expect(coupResults[0]).toMatchObject({
      critical: true,
      remainingHp: -10,
      coupDeGraceSave: { success: false },
      targetRevision: 7,
    });
    expect(coupResults[1]).toEqual(coupResults[0]);
    await advClock.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: advNow.version,
        action: "end",
      },
      now,
    );
    // Reviewed potion and wand activation: independent inventory and charge receipts.
    await sql(
      "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT 'inventory',coalesce(max(revision),0)+1,1,?,'Synthetic activation test' FROM feature_flag_changes WHERE key='inventory'",
      ids[0],
    ).run();
    const itemActor = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Item fixture" },
      now,
    );
    if (!itemActor) throw Error("missing item fixture");
    const itemSheet = {
      ...base,
      details: {
        identity: { creatureTypeId: "humanoid" },
        combat: { hitPoints: { current: 8, maximum: 30 } },
        spellcasting: [{ sourceId: "cleric", tradition: "divine" }],
      },
    };
    expect(
      await store.saveSheet(owner.token, campaign.id, itemActor.id, 1, itemSheet, now),
    ).toMatchObject({ state: "saved" });
    const itemDef = {
      ...definition,
      kind: "consumable",
      id: "fixture-potion",
      data: { category: "potion", activation: "drink" },
      extension: {
        dnd35Activation: {
          kind: "heal-living",
          diceCount: 1,
          casterLevel: 1,
          spellId: "cure-light-wounds",
        },
      },
    };
    const wandDef = {
      ...itemDef,
      kind: "magic-item",
      id: "fixture-wand",
      data: { category: "wand", activation: "spell-trigger", maximumCharges: 50 },
    };
    for (const item of [itemDef, wandDef]) {
      await createD20CatalogStore(binding).publish(item);
      await sql(
        "INSERT INTO items(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
        item.id,
        item.id,
      ).run();
      await sql(
        "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
        item.id + "-owned",
        itemActor.id,
        item.id,
      ).run();
    }
    const itemCommand = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: itemActor.id,
      expectedRevision: 2,
      inventoryEntryId: itemDef.id + "-owned",
      itemId: itemDef.id,
      itemRevision: 1,
    };
    expect(await casts.activateItem(player.token, campaign.id, itemCommand, now)).toBeNull();
    expect(
      await casts.activateItem(owner.token, campaign.id, { ...itemCommand, itemRevision: 2 }, now),
    ).toBeNull();
    const itemResults = await Promise.all([
      casts.activateItem(owner.token, campaign.id, itemCommand, now),
      casts.activateItem(owner.token, campaign.id, itemCommand, now),
    ]);
    expect(itemResults[0]).toMatchObject({
      consumed: true,
      healed: 5,
      remainingHp: 13,
      revision: 3,
    });
    expect(itemResults[1]).toEqual(itemResults[0]);
    expect(
      await sql(
        "SELECT count(*) AS n FROM character_inventory WHERE id=?",
        itemDef.id + "-owned",
      ).first("n"),
    ).toBe(0);
    const wandCommand = {
      ...itemCommand,
      operationId: crypto.randomUUID(),
      expectedRevision: 3,
      inventoryEntryId: wandDef.id + "-owned",
      itemId: wandDef.id,
    };
    const wandResult = await casts.activateItem(owner.token, campaign.id, wandCommand, now);
    expect(wandResult).toMatchObject({
      consumed: false,
      chargesRemaining: 49,
      healed: 5,
      revision: 4,
    });
    expect(await casts.activateItem(owner.token, campaign.id, wandCommand, now)).toEqual(
      wandResult,
    );
    expect(
      await casts.activateItem(
        owner.token,
        campaign.id,
        { ...wandCommand, operationId: crypto.randomUUID() },
        now,
      ),
    ).toBeNull();
    const charged = await store.readSheet(owner.token, campaign.id, itemActor.id, now);
    if (!charged || charged.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing charged sheet");
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        itemActor.id,
        charged.revision,
        {
          ...charged.sheet,
          details: {
            ...charged.sheet.details,
            equipment: { ...charged.sheet.details?.equipment, itemUses: [] },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    const craftActor = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Craft fixture" },
      now,
    );
    if (!craftActor) throw Error("missing craft fixture");
    const craftDef = {
      ...itemDef,
      id: "fixture-crafted-potion",
      data: { ...itemDef.data, price: { amount: 50, denomination: "gp" } },
    };
    await createD20CatalogStore(binding).publish(craftDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", craftDef.id, "Craft fixture potion").run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?)",
      craftDef.id,
    ).run();
    await sql(
      "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) VALUES(?,'gp',100,?)",
      craftActor.id,
      at,
    ).run();
    const craftSheet = {
      ...base,
      experience: 100,
      details: {
        feats: [{ featId: "brew-potion" }],
        spellcasting: [
          {
            sourceId: "cleric",
            tradition: "divine",
            castingMode: "prepared",
            casterLevel: 3,
            slots: [{ level: 1, base: 2 }],
            spells: [{ spellId: "cure-light-wounds", level: 1, prepared: 1 }],
          },
        ],
      },
    };
    expect(
      await store.saveSheet(owner.token, campaign.id, craftActor.id, 1, craftSheet, now),
    ).toMatchObject({ state: "saved" });
    const craft = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: craftActor.id,
      expectedRevision: 2,
      itemId: craftDef.id,
      itemRevision: 1,
      sourceId: "cleric",
      confirmedCraftingDays: 1,
      workshopConfirmed: true,
      priorDailyPrerequisitesConfirmed: true,
    };
    expect(await casts.craftItem(player.token, campaign.id, craft, now)).toBeNull();
    expect(
      await casts.craftItem(owner.token, campaign.id, { ...craft, workshopConfirmed: false }, now),
    ).toBeNull();
    expect(
      await casts.craftItem(owner.token, campaign.id, { ...craft, itemRevision: 2 }, now),
    ).toBeNull();
    const crafted = await Promise.all([
      casts.craftItem(owner.token, campaign.id, craft, now),
      casts.craftItem(owner.token, campaign.id, craft, now),
    ]);
    expect(crafted[0]).toMatchObject({
      goldSpent: 25,
      goldRemaining: 75,
      experienceSpent: 2,
      quantity: 1,
      revision: 3,
    });
    expect(crafted[1]).toEqual(crafted[0]);
    expect(
      await sql(
        "SELECT sum(quantity) AS n FROM character_inventory WHERE character_id=? AND item_id=?",
        craftActor.id,
        craftDef.id,
      ).first("n"),
    ).toBe(1);
    expect(
      await sql(
        "SELECT balance FROM character_coin_balances WHERE character_id=? AND denomination='gp'",
        craftActor.id,
      ).first("balance"),
    ).toBe(75);
    expect(await store.readSheet(owner.token, campaign.id, craftActor.id, now)).toMatchObject({
      sheet: {
        experience: 98,
        details: { spellcasting: [{ slots: [{ used: 1 }], spells: [{ expended: 1 }] }] },
      },
    });
    const psiCrafter = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Psionic crafting fixture" },
      now,
    );
    if (!psiCrafter) throw Error("psionic crafting fixture");
    const universalCrafter = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Universal crafting fixture" },
      now,
    );
    if (!universalCrafter) throw Error("universal crafting fixture");
    const universalDef = {
      ...craftDef,
      kind: "magic-item",
      id: "fixture-universal-creation",
      name: "Universal fixture",
      data: { category: "universal", price: { amount: 1000, denomination: "gp" } },
      extension: {
        dnd35PsionicCraftRecipe: {
          category: "universal",
          marketCopper: 100000,
          minimumManifester: 3,
          powers: [],
          skillPrerequisites: [{ skillId: "search", ranks: 10 }],
        },
      },
    };
    await createD20CatalogStore(binding).publish(universalDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", universalDef.id, universalDef.name).run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?)",
      universalDef.id,
    ).run();
    await sql(
      "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) VALUES(?,'gp',1000,?)",
      universalCrafter.id,
      at,
    ).run();
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...base,
        experience: 100,
        skillRankHalves: [{ skillId: "search", halves: 20 }],
        details: {
          feats: [{ featId: "craft-universal-item" }],
          psionics: { manifesterLevel: 3, currentPowerPoints: 5, maximumPowerPoints: 5 },
        },
      }),
      universalCrafter.id,
    ).run();
    const universalCraft = {
      ...craft,
      characterId: universalCrafter.id,
      expectedRevision: 1,
      operationId: crypto.randomUUID(),
      itemId: universalDef.id,
      sourceId: "psionic",
      stage: "start",
      workDay: 1,
    };
    const universalPair = await Promise.all([
      casts.craftItem(owner.token, campaign.id, universalCraft, now),
      casts.craftItem(owner.token, campaign.id, universalCraft, now),
    ]);
    expect(universalPair[0]).toMatchObject({
      quantity: 1,
      experienceSpent: 40,
      copperSpent: 50000,
      psionicItem: { category: "universal" },
    });
    expect(universalPair[1]).toEqual(universalPair[0]);
    expect(
      await sql(
        "SELECT count(*) AS n FROM character_inventory WHERE character_id=? AND item_id=?",
        universalCrafter.id,
        universalDef.id,
      ).first(),
    ).toMatchObject({ n: 1 });
    const crystalDef = {
      ...craftDef,
      kind: "magic-item",
      id: "fixture-cognizance-crystal",
      name: "Fixture cognizance crystal",
      data: { category: "cognizance-crystal", price: { amount: 1000, denomination: "gp" } },
      extension: {
        dnd35PsionicCraftRecipe: {
          category: "cognizance-crystal",
          marketCopper: 100000,
          minimumManifester: 1,
          capacity: 1,
          powers: [],
        },
      },
    };
    await createD20CatalogStore(binding).publish(crystalDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", crystalDef.id, crystalDef.name).run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?)",
      crystalDef.id,
    ).run();
    await sql(
      "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) VALUES(?,'gp',1000,?)",
      psiCrafter.id,
      at,
    ).run();
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        psiCrafter.id,
        1,
        {
          ...base,
          experience: 100,
          details: {
            feats: [{ featId: "craft-cognizance-crystal" }],
            psionics: { manifesterLevel: 3, currentPowerPoints: 5, maximumPowerPoints: 5 },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const psiCraft = {
      ...craft,
      characterId: psiCrafter.id,
      expectedRevision: 2,
      operationId: crypto.randomUUID(),
      itemId: crystalDef.id,
      sourceId: "psionic",
      stage: "start",
      workDay: 1,
    };
    const psiCraftPair = await Promise.all([
      casts.craftItem(owner.token, campaign.id, psiCraft, now),
      casts.craftItem(owner.token, campaign.id, psiCraft, now),
    ]);
    expect(psiCraftPair[0]).toMatchObject({
      quantity: 1,
      revision: 3,
      experienceSpent: 40,
      copperSpent: 50000,
      psionicItem: { capacity: 1, remaining: 0 },
    });
    expect(psiCraftPair[1]).toEqual(psiCraftPair[0]);
    expect(await store.readSheet(owner.token, campaign.id, psiCrafter.id, now)).toMatchObject({
      revision: 3,
      sheet: {
        experience: 60,
        details: { psionicItems: [{ itemId: crystalDef.id, capacity: 1, remaining: 0 }] },
      },
    });
    expect(
      await sql(
        "SELECT count(*) AS n FROM character_inventory WHERE character_id=? AND item_id=?",
        psiCrafter.id,
        crystalDef.id,
      ).first(),
    ).toMatchObject({ n: 1 });
    const crystalInventory = await sql(
      "SELECT id FROM character_inventory WHERE character_id=? AND item_id=?",
      psiCrafter.id,
      crystalDef.id,
    ).first<{ id: string }>();
    if (!crystalInventory) throw Error("crystal not created");
    const attune = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: psiCrafter.id,
      expectedRevision: 3,
      inventoryEntryId: crystalInventory.id,
      itemId: crystalDef.id,
      itemRevision: 1,
      attuneMinute: 10,
    };
    expect(await casts.activateItem(owner.token, campaign.id, attune, now)).toMatchObject({
      revision: 4,
      remaining: 0,
      attunedMinute: 20,
    });
    const recharge = {
      ...attune,
      operationId: crypto.randomUUID(),
      expectedRevision: 4,
      attuneMinute: undefined,
      rechargePoints: 1,
      gameMinute: 19,
    };
    expect(await casts.activateItem(owner.token, campaign.id, recharge, now)).toBeNull();
    const rechargeNow = { ...recharge, gameMinute: 20 };
    const chargedPair = await Promise.all([
      casts.activateItem(owner.token, campaign.id, rechargeNow, now),
      casts.activateItem(owner.token, campaign.id, rechargeNow, now),
    ]);
    expect(chargedPair[0]).toMatchObject({ revision: 5, remaining: 1 });
    expect(chargedPair[1]).toEqual(chargedPair[0]);
    expect(await store.readSheet(owner.token, campaign.id, psiCrafter.id, now)).toMatchObject({
      revision: 5,
      sheet: { details: { psionics: { currentPowerPoints: 4 }, psionicItems: [{ remaining: 1 }] } },
    });
    // Complete and repair a permanent construct, atomically pairing both
    // the paid project and the inventory entry with its stored hit points.
    const builder = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Permanent construct maker" },
      now,
    );
    if (!builder) throw Error("construct maker fixture");
    const constructDef = {
      ...craftDef,
      kind: "magic-item",
      id: "srd35-crafted-clay-golem",
      name: "Permanent construct fixture",
      data: { category: "construct", price: { amount: 1000, denomination: "gp" } },
      extension: {
        dnd35CraftRecipe: {
          family: "construct",
          basePriceCopper: 100000,
          minimumCasterLevel: 5,
          constructHp: 30,
          constructMaterialCopper: 50000,
          constructExperience: 40,
          prerequisites: [],
        },
      },
    };
    await createD20CatalogStore(binding).publish(constructDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", constructDef.id, constructDef.name).run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?)",
      constructDef.id,
    ).run();
    await sql(
      "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) VALUES(?,'gp',1000,?)",
      builder.id,
      at,
    ).run();
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        builder.id,
        1,
        {
          ...base,
          experience: 100,
          details: {
            feats: [
              { featId: "craft-construct" },
              { featId: "craft-magic-arms-and-armor" },
              { featId: "craft-wondrous-item" },
            ],
            spellcasting: [
              {
                sourceId: "wizard",
                tradition: "arcane",
                casterLevel: 5,
                castingMode: "prepared",
                ability: "int",
                slots: [],
                spells: [],
              },
            ],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const bodyBuilder = await store.readSheet(owner.token, campaign.id, builder.id, now);
    if (!bodyBuilder || bodyBuilder.sheet.system !== CampaignSystem.Dnd35)
      throw Error("construct body builder");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...bodyBuilder.sheet,
        abilityScores: { ...bodyBuilder.sheet.abilityScores, int: 18 },
        skillRankHalves: [{ skillId: "craft-sculpting", halves: 30 }],
        details: { ...bodyBuilder.sheet.details, skillRulesMode: "core-class" },
      }),
      builder.id,
    ).run();
    const constructBuild = {
      ...craft,
      operationId: crypto.randomUUID(),
      characterId: builder.id,
      expectedRevision: 2,
      itemId: constructDef.id,
      sourceId: "wizard",
      stage: "start",
      workDay: 1,
      bodyCraft: { skillId: "craft-sculpting", toolQuality: "ordinary", take10: true },
    };
    expect(
      await casts.craftItem(
        owner.token,
        campaign.id,
        { ...constructBuild, bodyCraft: undefined },
        now,
      ),
    ).toBeNull();
    const constructPair = await Promise.all([
      casts.craftItem(owner.token, campaign.id, constructBuild, now),
      casts.craftItem(owner.token, campaign.id, constructBuild, now),
    ]);
    expect(constructPair[0]).toMatchObject({
      quantity: 1,
      copperSpent: 50000,
      experienceSpent: 40,
      craftedConstruct: { maximumHp: 30 },
    });
    expect(constructPair[1]).toEqual(constructPair[0]);
    const constructed = await store.readSheet(owner.token, campaign.id, builder.id, now);
    if (!constructed || constructed.sheet.system !== CampaignSystem.Dnd35)
      throw Error("construct not saved");
    const constructEntry = constructed.sheet.details?.craftedConstructs?.[0];
    if (!constructEntry) throw Error("construct state");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...constructed.sheet,
        details: {
          ...constructed.sheet.details,
          craftedConstructs: [{ ...constructEntry, currentHp: 20 }],
        },
      }),
      builder.id,
    ).run();
    const repairCmd = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: builder.id,
      expectedRevision: constructed.revision,
      itemRevision: 1,
      itemId: constructDef.id,
      inventoryEntryId: constructEntry.inventoryEntryId,
      repairHp: 5,
      repairDay: 2,
    };
    const repairPair = await Promise.all([
      casts.activateItem(owner.token, campaign.id, repairCmd, now),
      casts.activateItem(owner.token, campaign.id, repairCmd, now),
    ]);
    expect(repairPair[0]).toMatchObject({ repaired: 5, copperSpent: 25000 });
    expect(repairPair[1]).toEqual(repairPair[0]);
    expect(await store.readSheet(owner.token, campaign.id, builder.id, now)).toMatchObject({
      revision: constructed.revision + 1,
      sheet: { details: { craftedConstructs: [{ currentHp: 25, maximumHp: 30 }] } },
    });
    expect(
      await sql(
        "SELECT balance FROM character_coin_balances WHERE character_id=? AND denomination='gp'",
        builder.id,
      ).first(),
    ).toMatchObject({ balance: 250 });
    // Command an owned permanent construct in a fresh encounter with atomic replay protection.
    const killerDef = {
      ...constructDef,
      id: "srd35-crafted-psion-killer",
      name: "Fixture Psion-Killer",
      data: { category: "psionic-construct", price: { amount: 150000, denomination: "gp" } },
    };
    await createD20CatalogStore(binding).publish(killerDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", killerDef.id, killerDef.name).run();
    const killerEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      killerEntry,
      builder.id,
      killerDef.id,
    ).run();
    const beforeKiller = await store.readSheet(owner.token, campaign.id, builder.id, now);
    if (!beforeKiller || beforeKiller.sheet.system !== CampaignSystem.Dnd35)
      throw Error("killer sheet");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...beforeKiller.sheet,
        details: {
          ...beforeKiller.sheet.details,
          combat: {
            ...beforeKiller.sheet.details?.combat,
            hitPoints: { current: 30, maximum: 30 },
            initiative: {},
          },
          craftedConstructs: [
            ...(beforeKiller.sheet.details?.craftedConstructs ?? []),
            { inventoryEntryId: killerEntry, itemId: killerDef.id, currentHp: 112, maximumHp: 112 },
          ],
        },
      }),
      builder.id,
    ).run();
    const killTarget = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Permanent construct target" },
      now,
    );
    if (!killTarget) throw Error("killer target");
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        killTarget.id,
        1,
        {
          ...base,
          details: {
            combat: { hitPoints: { current: 100, maximum: 100 }, armorClass: {}, initiative: {} },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const areaVictim = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Dispel area second target" },
      now,
    );
    if (!areaVictim) throw Error("area victim");
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        areaVictim.id,
        1,
        {
          ...base,
          details: {
            combat: { hitPoints: { current: 100, maximum: 100 }, armorClass: {}, initiative: {} },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    let killerDie = 0;
    const killerClockStore = createCampaignEncounterStore(
      binding,
      () => [20, 10, 1][killerDie++ % 3],
    );
    const oldKillerClock = await killerClockStore.current(owner.token, campaign.id, now);
    if (!oldKillerClock) throw Error("killer old clock");
    let killerClock = await killerClockStore.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: oldKillerClock.version,
        participants: [
          { characterId: builder.id, sheetRevision: beforeKiller.revision },
          { characterId: killTarget.id, sheetRevision: 2 },
          { characterId: areaVictim.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!killerClock) throw Error("killer encounter");
    if (killerClock.order[killerClock.turn].characterId !== builder.id) {
      killerClock = await killerClockStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: killerClock.version,
          action: "advance",
        },
        now,
      );
      if (!killerClock) throw Error("killer turn");
    }
    const killerStore = createCampaignSpellStore(binding, (n) => (n === 20 ? 10 : n));
    const killerAction = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: builder.id,
      casterRevision: beforeKiller.revision,
      targetId: killTarget.id,
      targetRevision: 2,
      summonId: killerEntry,
      encounterId: killerClock.encounterId,
      encounterVersion: killerClock.version,
      fullNaturalAttack: true,
      craftedCommand: { ownerDistanceFeet: 60, targetDistanceFeet: 10, canSeeAndHear: true },
    };
    const killerPair = await Promise.all([
      killerStore.summonAttack(owner.token, campaign.id, killerAction, now),
      killerStore.summonAttack(owner.token, campaign.id, killerAction, now),
    ]);
    expect(killerPair[0]).toMatchObject({
      hit: true,
      damage: 60,
      remainingHp: 40,
      casterRevision: beforeKiller.revision + 1,
      targetRevision: 3,
    });
    expect(killerPair[1]).toEqual(killerPair[0]);
    expect(
      await killerStore.summonAttack(
        owner.token,
        campaign.id,
        {
          ...killerAction,
          operationId: crypto.randomUUID(),
          casterRevision: beforeKiller.revision + 1,
          targetRevision: 3,
        },
        now,
      ),
    ).toBeNull();
    const dispelTarget = await store.readSheet(owner.token, campaign.id, killTarget.id, now);
    if (!dispelTarget || dispelTarget.sheet.system !== CampaignSystem.Dnd35)
      throw Error("killer dispel target");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...dispelTarget.sheet,
        details: {
          ...dispelTarget.sheet.details,
          combat: {
            ...dispelTarget.sheet.details?.combat,
            hitPoints: { current: 100, maximum: 100 },
          },
          conditions: [
            {
              conditionId: "magic-modifier",
              sourceId: "fixture-ward",
              spellCasterLevel: 3,
              spellEncounterId: killerClock.encounterId,
              spellExpiresRound: 9,
              spellModifier: { statistic: "armorClass.normal", type: "deflection", amount: 1 },
            },
          ],
        },
      }),
      killTarget.id,
    ).run();
    const areaBefore = await store.readSheet(owner.token, campaign.id, areaVictim.id, now);
    if (!areaBefore || areaBefore.sheet.system !== CampaignSystem.Dnd35) throw Error("area before");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...areaBefore.sheet,
        details: {
          ...areaBefore.sheet.details,
          conditions: [
            {
              conditionId: "magic-modifier",
              sourceId: "fixture-area-ward",
              spellCasterLevel: 3,
              spellEncounterId: killerClock.encounterId,
              spellExpiresRound: 9,
              spellModifier: { statistic: "armorClass.normal", type: "deflection", amount: 1 },
            },
          ],
        },
      }),
      areaVictim.id,
    ).run();
    for (let n = 0; n < 3; n++) {
      killerClock = await killerClockStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: killerClock.version,
          action: "advance",
        },
        now,
      );
      if (!killerClock) throw Error("killer dispel turn");
    }
    const currentDispelTarget = await store.readSheet(owner.token, campaign.id, killTarget.id, now);
    if (!currentDispelTarget) throw Error("dispel target revision");
    const areaCurrent = await store.readSheet(owner.token, campaign.id, areaVictim.id, now);
    if (!areaCurrent) throw Error("area current");
    const dispelCommand = {
      ...killerAction,
      operationId: crypto.randomUUID(),
      casterRevision: beforeKiller.revision + 1,
      targetRevision: currentDispelTarget.revision,
      encounterVersion: killerClock.version,
      fullNaturalAttack: undefined,
      craftedCommand: {
        ...killerAction.craftedCommand,
        dispel: true,
        dispelTargets: [
          { characterId: areaVictim.id, revision: areaCurrent.revision, distanceFeet: 20 },
        ],
      },
    };
    const killerDispelPair = await Promise.all([
      killerStore.summonAttack(owner.token, campaign.id, dispelCommand, now),
      killerStore.summonAttack(owner.token, campaign.id, dispelCommand, now),
    ]);
    expect(killerDispelPair[0]).toMatchObject({
      dispelChecks: [{ sourceId: "fixture-ward", success: true }],
      secondary: [{ characterId: areaVictim.id, hit: true, damage: 0 }],
      casterRevision: beforeKiller.revision + 2,
    });
    expect(killerDispelPair[1]).toEqual(killerDispelPair[0]);
    expect(await store.readSheet(owner.token, campaign.id, killTarget.id, now)).toMatchObject({
      sheet: { details: { conditions: [] } },
    });
    expect(await store.readSheet(owner.token, campaign.id, areaVictim.id, now)).toMatchObject({
      sheet: { details: { conditions: [] } },
    });
    const wardDef = {
      ...constructDef,
      id: "ec-epic-warding-rod",
      name: "Fixture Warding Rod",
      data: { category: "rod", price: { amount: 300000, denomination: "gp" } },
      extension: { dnd35EpicRecipe: true },
    };
    await createD20CatalogStore(binding).publish(wardDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", wardDef.id, wardDef.name).run();
    const wardEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      wardEntry,
      builder.id,
      wardDef.id,
    ).run();
    for (let n = 0; n < 3; n++) {
      killerClock = await killerClockStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: killerClock.version,
          action: "advance",
        },
        now,
      );
      if (!killerClock) throw Error("ward turn");
    }
    const wardRequest = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: builder.id,
      expectedRevision: beforeKiller.revision + 2,
      inventoryEntryId: wardEntry,
      itemId: wardDef.id,
      itemRevision: 1,
      encounterId: killerClock.encounterId,
      encounterVersion: killerClock.version,
    };
    const wardPair = await Promise.all([
      casts.activateItem(owner.token, campaign.id, wardRequest, now),
      casts.activateItem(owner.token, campaign.id, wardRequest, now),
    ]);
    expect(wardPair[0]).toMatchObject({ deflectionBonus: 5, revision: beforeKiller.revision + 3 });
    expect(wardPair[1]).toEqual(wardPair[0]);
    expect(
      await casts.activateItem(
        owner.token,
        campaign.id,
        {
          ...wardRequest,
          operationId: crypto.randomUUID(),
          expectedRevision: beforeKiller.revision + 3,
        },
        now,
      ),
    ).toBeNull();
    const injuryCommand = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: builder.id,
      expectedRevision: beforeKiller.revision + 3,
      inventoryEntryId: killerEntry,
      itemId: killerDef.id,
      itemRevision: 1,
      encounterId: killerClock.encounterId,
      encounterVersion: killerClock.version,
      constructInjury: { amount: 25, type: "slashing", source: "ordinary", confirmed: true },
    };
    const injuryPair = await Promise.all([
      casts.activateItem(owner.token, campaign.id, injuryCommand, now),
      casts.activateItem(owner.token, campaign.id, injuryCommand, now),
    ]);
    expect(injuryPair[0]).toMatchObject({
      damage: 15,
      currentHp: 97,
      revision: beforeKiller.revision + 4,
    });
    expect(injuryPair[1]).toEqual(injuryPair[0]);
    expect(await store.readSheet(owner.token, campaign.id, builder.id, now)).toMatchObject({
      sheet: { details: { craftedConstructs: [{ currentHp: 25 }, { currentHp: 97 }] } },
    });
    expect(
      await killerClockStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: killerClock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });
    // A normal weapon attack may target an actual owned permanent construct,
    // without damaging the owner or bypassing the construct's armor and DR.
    const constructOwner = await store.readSheet(owner.token, campaign.id, builder.id, now),
      constructAttacker = await store.readSheet(owner.token, campaign.id, killTarget.id, now);
    if (
      !constructOwner ||
      !constructAttacker ||
      constructAttacker.sheet.system !== CampaignSystem.Dnd35 ||
      constructOwner.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("construct target fixture");
    const constructPrior = await killerClockStore.current(owner.token, campaign.id, now);
    if (!constructPrior) throw Error("construct prior");
    let constructClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let i = 0;
        return () => [20, 1][i++ % 2];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: constructPrior.version,
        participants: [
          { characterId: killTarget.id, sheetRevision: constructAttacker.revision },
          { characterId: builder.id, sheetRevision: constructOwner.revision },
        ],
      },
      now,
    );
    if (!constructClock) throw Error("construct target encounter");
    if (constructClock.order[constructClock.turn].characterId !== killTarget.id)
      constructClock = await killerClockStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: constructClock.version,
          action: "advance",
        },
        now,
      );
    if (!constructClock) throw Error("construct target turn");
    const ownerNow = await store.readSheet(owner.token, campaign.id, builder.id, now),
      attackNow = await store.readSheet(owner.token, campaign.id, killTarget.id, now);
    if (
      !ownerNow ||
      !attackNow ||
      attackNow.sheet.system !== CampaignSystem.Dnd35 ||
      ownerNow.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("construct revisions");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...attackNow.sheet,
        details: {
          ...attackNow.sheet.details,
          combat: {
            ...attackNow.sheet.details?.combat,
            attacks: [
              {
                id: "construct-test",
                label: "Test sword",
                mode: "melee",
                attackBonuses: [30],
                damage: "2d8+5",
                damageType: ["slashing"],
                wielding: "one-handed",
              },
            ],
          },
        },
      }),
      killTarget.id,
    ).run();
    const constructHit = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: killTarget.id,
      targetId: builder.id,
      attackerRevision: attackNow.revision,
      targetRevision: ownerNow.revision,
      attackId: "construct-test",
      targetConstructEntryId: killerEntry,
      encounterId: constructClock.encounterId,
      encounterVersion: constructClock.version,
      distanceFeet: 5,
    };
    const constructCombat = createCampaignCombatStore(binding, (n) => n);
    const constructTargetAttackPair = await Promise.all([
      constructCombat.attack(owner.token, campaign.id, constructHit, now),
      constructCombat.attack(owner.token, campaign.id, constructHit, now),
    ]);
    expect(constructTargetAttackPair[0]).toMatchObject({
      targetConstructEntryId: killerEntry,
      armorClass: 28,
      critical: false,
      damage: 11,
      damageReduced: 10,
    });
    expect(constructTargetAttackPair[1]).toEqual(constructTargetAttackPair[0]);
    expect(await store.readSheet(owner.token, campaign.id, builder.id, now)).toMatchObject({
      sheet: {
        details: {
          craftedConstructs: [{ currentHp: 25 }, { currentHp: 86 }],
          combat: { hitPoints: ownerNow.sheet.details?.combat?.hitPoints },
        },
      },
    });
    await killerClockStore.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: constructClock.version,
        action: "end",
      },
      now,
    );
    // Immovable Rod activation persists its anchored position and consumes a move action.
    const rodDef = {
      ...wardDef,
      id: "srd35-rod-rod-of-immovable",
      name: "Immovable rod",
      data: { category: "rod", price: { amount: 5000, denomination: "gp" } },
      extension: {},
    };
    await createD20CatalogStore(binding).publish(rodDef);
    await sql(
      "INSERT INTO items(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
      rodDef.id,
      rodDef.name,
    ).run();
    const rodEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      rodEntry,
      builder.id,
      rodDef.id,
    ).run();
    const rodActor = await store.readSheet(owner.token, campaign.id, builder.id, now),
      rodEnemy = await store.readSheet(owner.token, campaign.id, killTarget.id, now);
    if (!rodActor || rodActor.sheet.system !== CampaignSystem.Dnd35 || !rodEnemy)
      throw Error("rod fixture");
    const rodPrior = await killerClockStore.current(owner.token, campaign.id, now);
    if (!rodPrior) throw Error("rod prior");
    let rodClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let i = 0;
        return () => [20, 1][i++ % 2];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: rodPrior.version,
        participants: [
          { characterId: builder.id, sheetRevision: rodActor.revision },
          { characterId: killTarget.id, sheetRevision: rodEnemy.revision },
        ],
      },
      now,
    );
    if (!rodClock) throw Error("rod encounter");
    if (rodClock.order[rodClock.turn].characterId !== builder.id)
      rodClock = await killerClockStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: rodClock.version,
          action: "advance",
        },
        now,
      );
    if (!rodClock) throw Error("rod turn");
    const rodFresh = await store.readSheet(owner.token, campaign.id, builder.id, now);
    if (!rodFresh || rodFresh.sheet.system !== CampaignSystem.Dnd35) throw Error("rod sheet");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...rodFresh.sheet,
        details: {
          ...rodFresh.sheet.details,
          equipment: {
            ...rodFresh.sheet.details?.equipment,
            equipped: [{ slot: "hand", inventoryEntryId: rodEntry }],
          },
          featContext: {
            ...rodFresh.sheet.details?.featContext,
            tacticalPosition: { encounterId: rodClock.encounterId, x: 1, y: 0 },
          },
        },
      }),
      builder.id,
    ).run();
    const rodAction = {
      ...wardRequest,
      operationId: crypto.randomUUID(),
      expectedRevision: rodFresh.revision,
      inventoryEntryId: rodEntry,
      itemId: rodDef.id,
      encounterId: rodClock.encounterId,
      encounterVersion: rodClock.version,
      immovableRod: { action: "anchor", heightFeet: 5, confirmed: true },
    };
    const rodPair = await Promise.all([
      casts.activateItem(owner.token, campaign.id, rodAction, now),
      casts.activateItem(owner.token, campaign.id, rodAction, now),
    ]);
    expect(rodPair[0]).toMatchObject({ anchored: true, rod: { x: 1, y: 0, heightFeet: 5 } });
    expect(rodPair[1]).toEqual(rodPair[0]);
    expect(await store.readSheet(owner.token, campaign.id, builder.id, now)).toMatchObject({
      sheet: {
        details: {
          equipment: {
            itemUses: expect.arrayContaining([
              expect.objectContaining({
                inventoryEntryId: rodEntry,
                immovableRod: expect.objectContaining({ heightFeet: 5 }),
              }),
            ]),
          },
        },
      },
    });
    await killerClockStore.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: rodClock.version,
        action: "end",
      },
      now,
    );
    // Staff of Charming: a real held item and target revision are both protected.
    const charmStaff = {
      ...wardDef,
      id: "srd35-staff-staff-of-charming",
      name: "Staff of Charming",
      data: { category: "staff", maximumCharges: 50, price: { amount: 16500, denomination: "gp" } },
      extension: {},
    };
    await createD20CatalogStore(binding).publish(charmStaff);
    await sql(
      "INSERT INTO items(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
      charmStaff.id,
      charmStaff.name,
    ).run();
    const charmEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      charmEntry,
      builder.id,
      charmStaff.id,
    ).run();
    const charmActor = await store.readSheet(owner.token, campaign.id, builder.id, now),
      charmEnemy = await store.readSheet(owner.token, campaign.id, killTarget.id, now);
    if (
      !charmActor ||
      !charmEnemy ||
      charmActor.sheet.system !== CampaignSystem.Dnd35 ||
      charmEnemy.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("charm staff sheets");
    const charmPrior = await killerClockStore.current(owner.token, campaign.id, now);
    if (!charmPrior) throw Error("charm prior");
    let charmClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let i = 0;
        return () => [20, 1][i++ % 2];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: charmPrior.version,
        participants: [
          { characterId: builder.id, sheetRevision: charmActor.revision },
          { characterId: killTarget.id, sheetRevision: charmEnemy.revision },
        ],
      },
      now,
    );
    if (!charmClock) throw Error("charm encounter");
    if (charmClock.order[charmClock.turn].characterId !== builder.id)
      charmClock = await killerClockStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: charmClock.version,
          action: "advance",
        },
        now,
      );
    if (!charmClock) throw Error("charm turn");
    const charmFresh = await store.readSheet(owner.token, campaign.id, builder.id, now),
      charmVictim = await store.readSheet(owner.token, campaign.id, killTarget.id, now);
    if (
      !charmFresh ||
      !charmVictim ||
      charmFresh.sheet.system !== CampaignSystem.Dnd35 ||
      charmVictim.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("charm current");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...charmFresh.sheet,
        details: {
          ...charmFresh.sheet.details,
          spellcasting: [
            { sourceId: "wizard", tradition: "arcane", ability: "int", casterLevel: 8 },
          ],
          equipment: {
            ...charmFresh.sheet.details?.equipment,
            equipped: [{ slot: "hand", inventoryEntryId: charmEntry }],
          },
          featContext: {
            ...charmFresh.sheet.details?.featContext,
            tacticalPosition: { encounterId: charmClock.encounterId, x: 0, y: 0 },
          },
        },
      }),
      builder.id,
    ).run();
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...charmVictim.sheet,
        details: {
          ...charmVictim.sheet.details,
          identity: { creatureTypeId: "humanoid" },
          combat: { ...charmVictim.sheet.details?.combat, savingThrows: { will: { base: 0 } } },
          featContext: {
            ...charmVictim.sheet.details?.featContext,
            tacticalPosition: { encounterId: charmClock.encounterId, x: 1, y: 0 },
          },
        },
      }),
      killTarget.id,
    ).run();
    const charmCmd = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: builder.id,
      targetId: killTarget.id,
      expectedRevision: charmFresh.revision,
      targetRevision: charmVictim.revision,
      encounterId: charmClock.encounterId,
      encounterVersion: charmClock.version,
      confirmed: true,
      featureId: "staff-of-charming",
      staffCharm: {
        inventoryEntryId: charmEntry,
        itemRevision: 1,
        spellId: "charm-person",
        threatened: false,
      },
    };
    const charmStore = createCampaignSpellStore(binding, () => 1);
    const charmPair = await Promise.all([
      charmStore.specialAttack(owner.token, campaign.id, charmCmd, now),
      charmStore.specialAttack(owner.token, campaign.id, charmCmd, now),
    ]);
    expect(charmPair[0]).toMatchObject({
      charmed: true,
      chargesRemaining: 49,
      targetRevision: charmVictim.revision + 1,
    });
    expect(charmPair[1]).toEqual(charmPair[0]);
    expect(await store.readSheet(owner.token, campaign.id, killTarget.id, now)).toMatchObject({
      sheet: {
        details: {
          conditions: expect.arrayContaining([
            expect.objectContaining({ charmCasterId: builder.id }),
          ]),
        },
      },
    });
    // The charm is not domination and ends if its caster attempts an attack.
    for (let i = 0; i < 2; i++) {
      charmClock = await killerClockStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: charmClock.version,
          action: "advance",
        },
        now,
      );
      if (!charmClock) throw Error("charm break turn");
    }
    const breakCaster = await store.readSheet(owner.token, campaign.id, builder.id, now),
      breakTarget = await store.readSheet(owner.token, campaign.id, killTarget.id, now);
    if (
      !breakCaster ||
      breakCaster.sheet.system !== CampaignSystem.Dnd35 ||
      !breakTarget ||
      breakTarget.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("charm break sheets");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...breakCaster.sheet,
        details: {
          ...breakCaster.sheet.details,
          combat: {
            ...breakCaster.sheet.details?.combat,
            attacks: [
              {
                id: "charm-break",
                label: "Test unarmed strike",
                mode: "melee",
                attackBonuses: [0],
                damage: "1d3",
                damageType: ["bludgeoning"],
              },
            ],
          },
        },
      }),
      builder.id,
    ).run();
    const breakCharm = await createCampaignCombatStore(binding, () => 1).attack(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        attackerId: builder.id,
        targetId: killTarget.id,
        attackerRevision: breakCaster.revision,
        targetRevision: breakTarget.revision,
        attackId: "charm-break",
        encounterId: charmClock.encounterId,
        encounterVersion: charmClock.version,
        distanceFeet: 5,
      },
      now,
    );
    expect(breakCharm).toMatchObject({ hit: false, targetRevision: breakTarget.revision + 1 });
    expect(await store.readSheet(owner.token, campaign.id, killTarget.id, now)).toMatchObject({
      sheet: { details: { conditions: [] } },
    });
    await killerClockStore.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: charmClock.version,
        action: "end",
      },
      now,
    );
    // A staged scroll pays exact mixed denominations up front; concurrent
    // replay cannot mint any additional items or debit materials.
    const scrollDef = {
      ...craftDef,
      id: "fixture-crafted-scroll",
      data: { category: "scroll", price: { amount: 125, denomination: "sp" } },
      extension: {
        dnd35CraftRecipe: {
          family: "scroll",
          basePriceCopper: 1250,
          minimumCasterLevel: 1,
          prerequisites: [
            { spellId: "cure-light-wounds", ranks: [{ sourceId: "cleric", level: 1 }] },
          ],
        },
      },
    };
    await createD20CatalogStore(binding).publish(scrollDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", scrollDef.id, "Craft fixture scroll").run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?)",
      scrollDef.id,
    ).run();
    const scrollSheet = {
      ...craftSheet,
      experience: 100,
      details: { ...craftSheet.details, feats: [{ featId: "scribe-scroll" }] },
    };
    expect(
      await store.saveSheet(owner.token, campaign.id, craftActor.id, 3, scrollSheet, now),
    ).toMatchObject({ state: "saved" });
    const scroll = {
      ...craft,
      operationId: crypto.randomUUID(),
      itemId: scrollDef.id,
      expectedRevision: 4,
      stage: "start",
      workDay: 1,
    };
    expect(await casts.craftItem(player.token, campaign.id, scroll, now)).toBeNull();
    const scrollResults = await Promise.all([
      casts.craftItem(owner.token, campaign.id, scroll, now),
      casts.craftItem(owner.token, campaign.id, scroll, now),
    ]);
    expect(scrollResults[0]).toMatchObject({
      quantity: 1,
      copperSpent: 625,
      experienceSpent: 1,
      wallet: { gp: 68, sp: 7, cp: 5 },
      revision: 5,
    });
    expect(scrollResults[1]).toEqual(scrollResults[0]);
    expect(
      await casts.craftItem(
        owner.token,
        campaign.id,
        { ...scroll, operationId: crypto.randomUUID(), expectedRevision: 5 },
        now,
      ),
    ).toBeNull();
    expect(
      await sql(
        "SELECT sum(quantity) AS n FROM character_inventory WHERE character_id=? AND item_id=?",
        craftActor.id,
        scrollDef.id,
      ).first("n"),
    ).toBe(1);
    expect(
      await sql(
        "SELECT balance FROM character_coin_balances WHERE character_id=? AND denomination='cp'",
        craftActor.id,
      ).first("balance"),
    ).toBe(5);
    const masterDef = {
      ...craftDef,
      id: "srd35-masterwork-weapon-fixture",
      kind: "weapon",
      data: {
        price: { amount: 301, denomination: "gp" },
        damage: [{ dice: { count: 1, sides: 6 }, damageType: "slashing" }],
      },
      extension: { dnd35Masterwork: { basePriceCopper: 100, componentPriceCopper: 30000 } },
    };
    const plusDef = {
      ...craftDef,
      id: "fixture-enhanced-weapon",
      kind: "magic-item",
      data: {
        category: "weapon",
        price: { amount: 2301, denomination: "gp" },
        baseItem: {
          kind: "weapon",
          id: "srd35-weapon-fixture",
          revision: 1,
          ruleset: { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
        },
      },
      extension: {
        enhancement: 1,
        dnd35CraftRecipe: {
          family: "weapon",
          basePriceCopper: 200000,
          mundaneCostCopper: 30100,
          minimumCasterLevel: 3,
          prerequisites: [],
        },
      },
    };
    for (const def of [masterDef, plusDef]) {
      await createD20CatalogStore(binding).publish(def);
      await sql("INSERT INTO items(id,name) VALUES(?,?)", def.id, def.id).run();
      await sql(
        "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?)",
        def.id,
      ).run();
    }
    const upgradeEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity,created_at,updated_at) VALUES(?,?,?,1,?,?)",
      upgradeEntry,
      craftActor.id,
      masterDef.id,
      at,
      at,
    ).run();
    await sql(
      "UPDATE character_coin_balances SET balance=2000 WHERE character_id=? AND denomination='gp'",
      craftActor.id,
    ).run();
    const beforeUpgrade = await store.readSheet(owner.token, campaign.id, craftActor.id, now);
    if (!beforeUpgrade || beforeUpgrade.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing craft sheet");
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        craftActor.id,
        5,
        {
          ...beforeUpgrade.sheet,
          experience: 1000,
          details: {
            ...beforeUpgrade.sheet.details,
            feats: [{ featId: "craft-magic-arms-and-armor" }],
            spellcasting: [{ ...craftSheet.details.spellcasting[0], casterLevel: 5 }],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const upgrade = {
      ...craft,
      operationId: crypto.randomUUID(),
      itemId: plusDef.id,
      expectedRevision: 6,
      stage: "start",
      workDay: 2,
      upgradeEntryId: upgradeEntry,
    };
    const startedUpgrade = await casts.craftItem(owner.token, campaign.id, upgrade, now);
    expect(startedUpgrade).toMatchObject({
      quantity: 0,
      copperSpent: 100000,
      experienceSpent: 80,
      revision: 7,
    });
    expect(
      await sql("SELECT item_id FROM character_inventory WHERE id=?", upgradeEntry).first(
        "item_id",
      ),
    ).toBe(masterDef.id);
    const upgradeWork = {
      ...upgrade,
      operationId: crypto.randomUUID(),
      expectedRevision: 7,
      stage: "work",
      workDay: 3,
      projectId: upgrade.operationId,
    };
    const finishedUpgrades = await Promise.all([
      casts.craftItem(owner.token, campaign.id, upgradeWork, now),
      casts.craftItem(owner.token, campaign.id, upgradeWork, now),
    ]);
    expect(finishedUpgrades[0]).toMatchObject({
      quantity: 1,
      copperSpent: 0,
      inventoryEntryId: upgradeEntry,
      revision: 8,
    });
    expect(finishedUpgrades[0]).toEqual(finishedUpgrades[1]);
    expect(
      await sql("SELECT item_id FROM character_inventory WHERE id=?", upgradeEntry).first(
        "item_id",
      ),
    ).toBe(plusDef.id);
    expect(
      await sql(
        "SELECT count(*) FROM character_inventory WHERE character_id=? AND item_id=?",
        craftActor.id,
        plusDef.id,
      ).first("count(*)"),
    ).toBe(1);
    const resistanceDef = {
      ...plusDef,
      id: "srd35-wondrous-cloak-of-resistance-plus-1",
      data: { category: "wondrous", price: { amount: 1000, denomination: "gp" } },
      extension: {
        dnd35CraftRecipe: {
          family: "wondrous",
          basePriceCopper: 100000,
          minimumCasterLevel: 5,
          prerequisites: [],
        },
      },
    };
    await createD20CatalogStore(binding).publish(resistanceDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", resistanceDef.id, resistanceDef.id).run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?)",
      resistanceDef.id,
    ).run();
    const beforeEnchant = await store.readSheet(owner.token, campaign.id, craftActor.id, now);
    if (!beforeEnchant || beforeEnchant.sheet.system !== CampaignSystem.Dnd35)
      throw Error("enchant fixture");
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        craftActor.id,
        8,
        {
          ...beforeEnchant.sheet,
          experience: 1000,
          details: { ...beforeEnchant.sheet.details, feats: [{ featId: "craft-wondrous-item" }] },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const addEnchant = {
      ...craft,
      operationId: crypto.randomUUID(),
      itemId: resistanceDef.id,
      expectedRevision: 9,
      stage: "start",
      workDay: 4,
      upgradeEntryId: upgradeEntry,
      addEnchantment: true,
    };
    // Top up game currency to pay the additional 750 gp.
    await sql(
      "UPDATE character_coin_balances SET balance=2000 WHERE character_id=? AND denomination='gp'",
      craftActor.id,
    ).run();
    expect(await casts.craftItem(player.token, campaign.id, addEnchant, now)).toBeNull();
    const enchantStart = await casts.craftItem(owner.token, campaign.id, addEnchant, now);
    expect(enchantStart).toMatchObject({
      quantity: 0,
      enchantmentApplied: false,
      copperSpent: 75000,
      revision: 10,
    });
    const enchantWork = {
      ...addEnchant,
      operationId: crypto.randomUUID(),
      expectedRevision: 10,
      stage: "work",
      workDay: 5,
      projectId: addEnchant.operationId,
    };
    const applied = await Promise.all([
      casts.craftItem(owner.token, campaign.id, enchantWork, now),
      casts.craftItem(owner.token, campaign.id, enchantWork, now),
    ]);
    expect(applied[0]).toMatchObject({
      quantity: 0,
      enchantmentApplied: true,
      enchantedInventoryEntryId: upgradeEntry,
      revision: 11,
    });
    expect(applied[1]).toEqual(applied[0]);
    expect(
      await sql("SELECT item_id FROM character_inventory WHERE id=?", upgradeEntry).first(
        "item_id",
      ),
    ).toBe(plusDef.id);
    const enchanted = await store.readSheet(owner.token, campaign.id, craftActor.id, now);
    expect(enchanted).toMatchObject({
      sheet: {
        details: {
          wondrousEnchantments: [
            { inventoryEntryId: upgradeEntry, craftExperience: 60, recipeId: resistanceDef.id },
          ],
        },
      },
    });
    if (!enchanted || enchanted.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing enchantment");
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        craftActor.id,
        11,
        { ...enchanted.sheet, details: { ...enchanted.sheet.details, wondrousEnchantments: [] } },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    const nativeCloak = {
      ...addEnchant,
      operationId: crypto.randomUUID(),
      expectedRevision: 11,
      workDay: 6,
      upgradeEntryId: undefined,
      addEnchantment: undefined,
    };
    const nativePair = await Promise.all([
      casts.craftItem(owner.token, campaign.id, nativeCloak, now),
      casts.craftItem(owner.token, campaign.id, nativeCloak, now),
    ]);
    expect(nativePair[0]).toMatchObject({ quantity: 1, revision: 12 });
    expect(nativePair[1]).toEqual(nativePair[0]);
    expect(await store.readSheet(owner.token, campaign.id, craftActor.id, now)).toMatchObject({
      sheet: {
        details: {
          wondrousEnchantments: [
            { inventoryEntryId: upgradeEntry },
            {
              recipeId: resistanceDef.id,
              craftExperience: 0,
              effects: [
                { statistic: "save.fortitude", amount: 1 },
                { statistic: "save.reflex", amount: 1 },
                { statistic: "save.will", amount: 1 },
              ],
            },
          ],
        },
      },
    });
    const damagedWeapon = await store.readSheet(owner.token, campaign.id, craftActor.id, now);
    if (!damagedWeapon || damagedWeapon.sheet.system !== CampaignSystem.Dnd35)
      throw Error("mend sheet");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...damagedWeapon.sheet,
        details: {
          ...damagedWeapon.sheet.details,
          feats: [{ featId: "craft-magic-arms-and-armor" }],
          weaponDamage: [{ key: upgradeEntry, damage: 3 }],
        },
      }),
      craftActor.id,
    ).run();
    await sql(
      "UPDATE character_coin_balances SET balance=2000 WHERE character_id=? AND denomination='gp'",
      craftActor.id,
    ).run();
    const mend = {
      ...upgrade,
      operationId: crypto.randomUUID(),
      expectedRevision: 12,
      stage: "start",
      workDay: 7,
      itemId: plusDef.id,
      upgradeEntryId: upgradeEntry,
      mend: true,
    };
    const mendPair = await Promise.all([
      casts.craftItem(owner.token, campaign.id, mend, now),
      casts.craftItem(owner.token, campaign.id, mend, now),
    ]);
    expect(mendPair[0]).toMatchObject({
      quantity: 0,
      mended: true,
      copperSpent: 50000,
      experienceSpent: 40,
      revision: 13,
    });
    expect(mendPair[1]).toEqual(mendPair[0]);
    expect(await store.readSheet(owner.token, campaign.id, craftActor.id, now)).toMatchObject({
      sheet: { details: { weaponDamage: [] } },
    });
    expect(
      await sql("SELECT item_id FROM character_inventory WHERE id=?", upgradeEntry).first(
        "item_id",
      ),
    ).toBe(plusDef.id);
    const art = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Original Artificer fixture" },
      now,
    );
    if (!art) throw Error("missing Artificer fixture");
    const artSheet = {
      ...base,
      abilityScores: { ...base.abilityScores, int: 16 },
      details: { feats: [{ featId: "brew-potion" }], identity: { creatureTypeId: "humanoid" } },
    };
    expect(
      await store.saveSheet(player.token, campaign.id, art.id, 1, artSheet, now),
    ).toMatchObject({ state: "saved" });
    const startArt = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: art.id,
      expectedRevision: 2,
      discipline: "arcane",
      specialty: "runesmith",
    };
    expect(await casts.advanceArtificer(player.token, campaign.id, startArt, now)).toBeNull();
    const advanced = await Promise.all([
      casts.advanceArtificer(owner.token, campaign.id, startArt, now),
      casts.advanceArtificer(owner.token, campaign.id, startArt, now),
    ]);
    expect(advanced[0]).toMatchObject({
      revision: 3,
      artificer: { level: 1, craftExperience: 50 },
    });
    expect(advanced[1]).toEqual(advanced[0]);
    expect(
      await casts.advanceArtificer(
        owner.token,
        campaign.id,
        { ...startArt, operationId: crypto.randomUUID(), expectedRevision: 3 },
        now,
      ),
    ).toBeNull();
    const award = await createCampaignGameplayStore(binding).grantExperience(
      owner.token,
      campaign.id,
      { operationId: crypto.randomUUID(), characterId: art.id, amount: 3000 },
      now,
    );
    expect(award).toMatchObject({ state: "granted" });
    expect(
      await casts.advanceArtificer(
        owner.token,
        campaign.id,
        { ...startArt, operationId: crypto.randomUUID(), expectedRevision: 4 },
        now,
      ),
    ).toMatchObject({ revision: 5, artificer: { level: 2, craftExperience: 150 } });
    expect(
      await casts.advanceArtificer(
        owner.token,
        campaign.id,
        { ...startArt, operationId: crypto.randomUUID(), expectedRevision: 5 },
        now,
      ),
    ).toMatchObject({ revision: 6, artificer: { level: 3, craftExperience: 300 } });
    const artCurrent = await store.readSheet(player.token, campaign.id, art.id, now);
    if (!artCurrent || artCurrent.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing Artificer sheet");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        art.id,
        6,
        { ...artCurrent.sheet, experience: 999999 },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    const artSpell = {
      ...prepDef,
      id: "cure-light-wounds",
      data: {
        ...prepDef.data,
        level: 1,
        traditions: ["divine"],
        spellLists: [
          {
            source: { kind: "class", id: "cleric", ruleset: prepDef.ruleset, revision: 1 },
            level: 1,
          },
        ],
      },
    };
    await createD20CatalogStore(binding).publish(artSpell);
    const learnArt = {
      characterId: art.id,
      expectedRevision: 6,
      sourceId: "ec-artificer",
      day: 1,
      restOrPrayerConfirmed: true,
      learnOnly: true,
      preparations: [{ spellId: artSpell.id, level: 1, slotLevel: 1, count: 1 }],
    };
    expect(await casts.prepare(owner.token, campaign.id, learnArt, now)).toMatchObject({
      revision: 7,
    });
    expect(
      await casts.prepare(
        owner.token,
        campaign.id,
        {
          ...learnArt,
          expectedRevision: 7,
          learnOnly: undefined,
          authorizeOnly: true,
          preparations: [],
        },
        now,
      ),
    ).toMatchObject({ revision: 8, authorized: true });
    expect(
      await casts.prepare(
        player.token,
        campaign.id,
        { ...learnArt, expectedRevision: 8, learnOnly: undefined },
        now,
      ),
    ).toMatchObject({ revision: 9 });
    await sql(
      "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) VALUES(?,'gp',100,?)",
      art.id,
      at,
    ).run();
    const artCraft = {
      ...craft,
      operationId: crypto.randomUUID(),
      characterId: art.id,
      expectedRevision: 9,
      sourceId: "ec-artificer",
    };
    const artItem = await casts.craftItem(owner.token, campaign.id, artCraft, now);
    expect(artItem).toMatchObject({
      revision: 10,
      experienceSpent: 0,
      craftReserveSpent: 2,
      verifiedCraftExperience: 2,
    });
    const artCost = await store.readSheet(player.token, campaign.id, art.id, now);
    expect(artCost).toMatchObject({
      sheet: { experience: 3000, details: { artificer: { craftExperience: 298 } } },
    });
    // A player cannot perform salvage without the DM-authorized transaction.
    expect(
      await casts.salvageArtificer(
        player.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          characterId: art.id,
          expectedRevision: 10,
          inventoryEntryId: artItem.inventoryEntryId,
          confirmedWorkshop: true,
        },
        now,
      ),
    ).toBeNull();
    const artWand = {
      ...wandDef,
      id: "fixture-artificer-wand",
      data: { ...wandDef.data, price: { amount: 750, denomination: "gp" } },
    };
    await createD20CatalogStore(binding).publish(artWand);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", artWand.id, artWand.id).run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?)",
      artWand.id,
    ).run();
    // Use the real XP grant ledger, not player sheet writes.
    await createCampaignGameplayStore(binding).grantExperience(
      owner.token,
      campaign.id,
      { operationId: crypto.randomUUID(), characterId: art.id, amount: 7000 },
      now,
    );
    expect(
      await casts.advanceArtificer(
        owner.token,
        campaign.id,
        { ...startArt, operationId: crypto.randomUUID(), expectedRevision: 11 },
        now,
      ),
    ).toMatchObject({ revision: 12 });
    expect(
      await casts.advanceArtificer(
        owner.token,
        campaign.id,
        { ...startArt, operationId: crypto.randomUUID(), expectedRevision: 12 },
        now,
      ),
    ).toMatchObject({ revision: 13 });
    const artFeat = await store.readSheet(player.token, campaign.id, art.id, now);
    if (!artFeat || artFeat.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing Artificer feat sheet");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        art.id,
        13,
        {
          ...artFeat.sheet,
          details: {
            ...artFeat.sheet.details,
            feats: [...(artFeat.sheet.details?.feats ?? []), { featId: "craft-wand" }],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const prepDay = {
      ...learnArt,
      day: 2,
      expectedRevision: 14,
      learnOnly: undefined,
      authorizeOnly: true,
      preparations: [],
    };
    expect(await casts.prepare(owner.token, campaign.id, prepDay, now)).toMatchObject({
      revision: 15,
    });
    expect(
      await casts.prepare(
        player.token,
        campaign.id,
        { ...learnArt, day: 2, expectedRevision: 15, learnOnly: undefined },
        now,
      ),
    ).toMatchObject({ revision: 16 });
    await sql(
      "UPDATE character_coin_balances SET balance=1000 WHERE character_id=? AND denomination='gp'",
      art.id,
    ).run();
    const made = await casts.craftItem(
      owner.token,
      campaign.id,
      { ...artCraft, operationId: crypto.randomUUID(), expectedRevision: 16, itemId: artWand.id },
      now,
    );
    expect(made).toMatchObject({ revision: 17, craftReserveSpent: 30, experienceSpent: 0 });
    const salvage = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: art.id,
      expectedRevision: 17,
      inventoryEntryId: made.inventoryEntryId,
      confirmedWorkshop: true,
    };
    expect(await casts.salvageArtificer(player.token, campaign.id, salvage, now)).toBeNull();
    const recovered = await Promise.all([
      casts.salvageArtificer(owner.token, campaign.id, salvage, now),
      casts.salvageArtificer(owner.token, campaign.id, salvage, now),
    ]);
    expect(recovered[0]).toMatchObject({ revision: 18, recovered: 22, reserve: 740 });
    expect(recovered[1]).toEqual(recovered[0]);
    expect(
      await sql(
        "SELECT count(*) n FROM character_inventory WHERE id=?",
        made.inventoryEntryId,
      ).first("n"),
    ).toBe(0);
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", artWand.id).run();
    const workshop = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: art.id,
      expectedRevision: 18,
      action: "advance-day",
      gameDay: 3,
      workshopConfirmed: true,
    };
    expect(await casts.artificerWorkshop(player.token, campaign.id, workshop, now)).toBeNull();
    const workshopResult = await casts.artificerWorkshop(owner.token, campaign.id, workshop, now);
    expect(workshopResult).toMatchObject({ revision: 19, action: "advance-day" });
    expect(await casts.artificerWorkshop(owner.token, campaign.id, workshop, now)).toEqual(
      workshopResult,
    );
    // Advance the isolated Artificer to twelve with ledger XP and a single
    // workshop reagent stack; prove exact-once material spending and repair.
    const advanceAward = await createCampaignGameplayStore(binding).grantExperience(
      owner.token,
      campaign.id,
      { operationId: crypto.randomUUID(), characterId: art.id, amount: 56000 },
      now,
    );
    expect(advanceAward).toMatchObject({ state: "granted" });
    let artRevision = 20;
    for (let level = 6; level <= 12; level++) {
      expect(
        await casts.advanceArtificer(
          owner.token,
          campaign.id,
          { ...startArt, operationId: crypto.randomUUID(), expectedRevision: artRevision },
          now,
        ),
      ).toMatchObject({ revision: artRevision + 1, artificer: { level } });
      artRevision++;
    }
    await sql(
      "INSERT INTO items(id,name) VALUES('ec-artificer-reagent','Original reagent') ON CONFLICT DO NOTHING",
    ).run();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES('art-reagents',?,'ec-artificer-reagent',100)",
      art.id,
    ).run();
    const construct = {
      ...workshop,
      operationId: crypto.randomUUID(),
      expectedRevision: artRevision,
      action: "construct-create",
      gameDay: 3,
    };
    const madeConstruct = await Promise.all([
      casts.artificerWorkshop(owner.token, campaign.id, construct, now),
      casts.artificerWorkshop(owner.token, campaign.id, construct, now),
    ]);
    expect(madeConstruct[0]).toMatchObject({ revision: artRevision + 1, materialSpend: 40 });
    expect(madeConstruct[1]).toEqual(madeConstruct[0]);
    expect(
      await sql("SELECT quantity FROM character_inventory WHERE id='art-reagents'").first(
        "quantity",
      ),
    ).toBe(60);
    artRevision++;
    expect(
      await casts.artificerWorkshop(
        owner.token,
        campaign.id,
        { ...construct, operationId: crypto.randomUUID(), expectedRevision: artRevision },
        now,
      ),
    ).toBeNull();
    const dmg = {
      ...construct,
      operationId: crypto.randomUUID(),
      expectedRevision: artRevision,
      action: "track-damage",
      damage: 15,
    };
    expect(await casts.artificerWorkshop(owner.token, campaign.id, dmg, now)).toMatchObject({
      revision: artRevision + 1,
    });
    artRevision++;
    const fix = {
      ...construct,
      operationId: crypto.randomUUID(),
      expectedRevision: artRevision,
      action: "construct-repair",
    };
    expect(await casts.artificerWorkshop(owner.token, campaign.id, fix, now)).toMatchObject({
      revision: artRevision + 1,
      restored: 10,
      materialSpend: 10,
    });
    expect(
      await sql("SELECT quantity FROM character_inventory WHERE id='art-reagents'").first(
        "quantity",
      ),
    ).toBe(50);
    expect(await store.readSheet(player.token, campaign.id, art.id, now)).toMatchObject({
      sheet: { details: { artificer: { construct: { currentHp: 25, maximumHp: 30 } } } },
    });
    artRevision++;
    const constructTarget = await store.createCharacter(
      owner.token,
      campaign.id,
      { name: "Construct combat fixture" },
      now,
    );
    if (!constructTarget) throw Error("missing construct target");
    expect(
      await store.saveSheet(
        owner.token,
        campaign.id,
        constructTarget.id,
        1,
        {
          ...base,
          details: {
            combat: {
              hitPoints: { current: 30, maximum: 30 },
              armorClass: { armor: 1 },
              initiative: {},
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    let constructDie = 9;
    const encounterStore = createCampaignEncounterStore(binding, () => ++constructDie);
    const beforeConstruct = await encounterStore.current(owner.token, campaign.id, now);
    if (!beforeConstruct) throw Error("missing encounter");
    let constructEncounter = await encounterStore.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: beforeConstruct.version,
        participants: [
          { characterId: art.id, sheetRevision: artRevision },
          { characterId: constructTarget.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!constructEncounter) throw Error("missing construct encounter");
    if (constructEncounter.order[constructEncounter.turn].characterId !== art.id) {
      constructEncounter = await encounterStore.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: constructEncounter.version,
          action: "advance",
        },
        now,
      );
      if (!constructEncounter) throw Error("missing construct turn");
    }
    const constructAttack = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: art.id,
      casterRevision: artRevision,
      targetId: constructTarget.id,
      targetRevision: 2,
      summonId: construct.operationId,
      encounterId: constructEncounter.encounterId,
      encounterVersion: constructEncounter.version,
    };
    const companionStore = createCampaignSpellStore(binding, (sides) => (sides === 20 ? 15 : 4));
    const results = await Promise.all([
      companionStore.summonAttack(owner.token, campaign.id, constructAttack, now),
      companionStore.summonAttack(owner.token, campaign.id, constructAttack, now),
    ]);
    expect(results[0]).toMatchObject({
      hit: true,
      damage: 6,
      casterRevision: artRevision + 1,
      targetRevision: 3,
    });
    expect(results[1]).toEqual(results[0]);
    expect(
      await companionStore.summonAttack(
        owner.token,
        campaign.id,
        {
          ...constructAttack,
          operationId: crypto.randomUUID(),
          casterRevision: artRevision + 1,
          targetRevision: 3,
        },
        now,
      ),
    ).toBeNull();
    await encounterStore.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: constructEncounter.version,
        action: "end",
      },
      now,
    );
    expect(await store.readSheet(player.token, campaign.id, art.id, now)).toMatchObject({
      sheet: { details: { artificer: { construct: { active: true, currentHp: 25 } } } },
    });
    // Barbarian's level and rage are authoritative, not client-editable.
    const barb = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Barbarian fixture" },
      now,
    );
    if (!barb) throw Error("missing barbarian fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        barb.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, str: 16, con: 14 },
          details: {
            identity: { alignment: "cn" },
            combat: { armorClass: { armor: 2 }, initiative: { base: 100 }, speed: { land: 30 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const barbAdvance = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: barb.id,
      expectedRevision: 2,
      action: "advance",
    };
    expect(await casts.barbarianAction(player.token, campaign.id, barbAdvance, now)).toBeNull();
    const barbAdv = await Promise.all([
      casts.barbarianAction(owner.token, campaign.id, barbAdvance, now),
      casts.barbarianAction(owner.token, campaign.id, barbAdvance, now),
    ]);
    expect(barbAdv[0]).toMatchObject({ revision: 3, barbarian: { level: 1, usedRages: 0 } });
    expect(barbAdv[1]).toEqual(barbAdv[0]);
    const currentBarb = await store.readSheet(player.token, campaign.id, barb.id, now);
    if (!currentBarb || currentBarb.sheet.system !== CampaignSystem.Dnd35)
      throw Error("missing barbarian sheet");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        barb.id,
        3,
        {
          ...currentBarb.sheet,
          details: {
            ...currentBarb.sheet.details,
            barbarian: { ...currentBarb.sheet.details?.barbarian, usedRages: 6 },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    const barbClock = createCampaignEncounterStore(binding, () => 10);
    const preBarb = await barbClock.current(owner.token, campaign.id, now);
    if (!preBarb) throw Error("missing current encounter");
    const rageEncounter = await barbClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: preBarb.version,
        participants: [
          { characterId: barb.id, sheetRevision: 3 },
          { characterId: constructTarget.id, sheetRevision: 3 },
        ],
      },
      now,
    );
    if (!rageEncounter || rageEncounter.order[rageEncounter.turn].characterId !== barb.id)
      throw Error("barbarian turn missing");
    const rageCmd = {
      ...barbAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: 3,
      action: "rage-start",
      encounterId: rageEncounter.encounterId,
      encounterVersion: rageEncounter.version,
    };
    const rages = await Promise.all([
      casts.barbarianAction(player.token, campaign.id, rageCmd, now),
      casts.barbarianAction(player.token, campaign.id, rageCmd, now),
    ]);
    expect(rages[0]).toMatchObject({
      revision: 4,
      barbarian: { usedRages: 1, rage: { abilityBonus: 4, hpBonus: 2 } },
    });
    expect(rages[1]).toEqual(rages[0]);
    expect(
      await casts.barbarianAction(
        player.token,
        campaign.id,
        { ...rageCmd, operationId: crypto.randomUUID(), expectedRevision: 4 },
        now,
      ),
    ).toBeNull();
    const stopped = await barbClock.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: rageEncounter.version,
        action: "end",
      },
      now,
    );
    expect(stopped).toMatchObject({ status: "ended" });
    expect(await store.readSheet(player.token, campaign.id, barb.id, now)).toMatchObject({
      revision: 5,
      sheet: {
        details: {
          barbarian: { usedRages: 1 },
          combat: { hitPoints: { current: 14, maximum: 14 } },
        },
      },
    });
    const bard = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Bard fixture" },
      now,
    );
    if (!bard) throw Error("missing bard fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        bard.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, cha: 18 },
          details: {
            identity: { alignment: "cn" },
            combat: { armorClass: { armor: 1 }, initiative: { base: 100 }, speed: { land: 30 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const bardAdvance = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: bard.id,
      expectedRevision: 2,
      action: "advance",
    };
    expect(await casts.bardAction(player.token, campaign.id, bardAdvance, now)).toBeNull();
    expect(await casts.bardAction(owner.token, campaign.id, bardAdvance, now)).toMatchObject({
      revision: 3,
      bard: { level: 1, musicUsed: 0 },
    });
    expect(
      await casts.skillAllocation(
        player.token,
        campaign.id,
        {
          characterId: bard.id,
          expectedBranch: 0,
          expectedRevision: 3,
          command: {
            action: "allocate",
            classId: "bard",
            purchases: [{ skillId: "perform-sing", points: 3 }],
          },
        },
        now,
      ),
    ).toMatchObject({ revision: 4 });
    const song = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: bard.id,
      expectedRevision: 4,
      action: "start",
      song: "inspire-courage",
      performSkill: "perform-sing",
      targets: [
        {
          characterId: barb.id,
          revision: 5,
          distanceFeet: 10,
          canHear: true,
          canSee: true,
          willing: true,
        },
      ],
      gameDay: 1,
      round: 1,
      safeConfirmed: true,
    };
    expect(await casts.bardPerformance(player.token, campaign.id, song, now)).toBeNull();
    const songs = await Promise.all([
      casts.bardPerformance(owner.token, campaign.id, song, now),
      casts.bardPerformance(owner.token, campaign.id, song, now),
    ]);
    expect(songs[0]).toMatchObject({
      revision: 5,
      targetRevisions: [{ characterId: barb.id, revision: 6 }],
    });
    expect(songs[1]).toEqual(songs[0]);
    expect(await store.readSheet(player.token, campaign.id, barb.id, now)).toMatchObject({
      sheet: { details: { bardEffects: [{ song: "inspire-courage", amount: 1 }] } },
    });
    const stopSong = {
      ...song,
      operationId: crypto.randomUUID(),
      expectedRevision: 5,
      action: "stop",
      round: 2,
      targets: [{ ...song.targets[0], revision: 6 }],
    };
    expect(await casts.bardPerformance(owner.token, campaign.id, stopSong, now)).toMatchObject({
      revision: 6,
    });

    const cleric = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Cleric fixture" },
      now,
    );
    const undead = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Undead fixture" },
      now,
    );
    if (!cleric || !undead) throw Error("Cleric fixtures");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        cleric.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, wis: 18, cha: 14 },
          details: { identity: { alignment: "ng" }, combat: { initiative: { base: 100 } } },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        undead.id,
        1,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "undead" },
            advancement: { racialHitDice: 1 },
            combat: { hitPoints: { current: 10, maximum: 10 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const cAdvance = {
      operationId: crypto.randomUUID(),
      characterId: cleric.id,
      expectedBranch: 0,
      expectedRevision: 2,
      action: "advance",
      domains: ["healing", "sun"],
      conversion: "cure",
      prayerHour: 6,
    };
    expect(await casts.clericAction(player.token, campaign.id, cAdvance, now)).toBeNull();
    const clericAdvanced = await Promise.all([
      casts.clericAction(owner.token, campaign.id, cAdvance, now),
      casts.clericAction(owner.token, campaign.id, cAdvance, now),
    ]);
    expect(clericAdvanced[0]).toMatchObject({
      revision: 3,
      cleric: { level: 1, turningUsed: 0, domains: ["healing", "sun"] },
    });
    expect(clericAdvanced[1]).toEqual(clericAdvanced[0]);
    const preCleric = await barbClock.current(owner.token, campaign.id, now);
    if (!preCleric) throw Error("missing encounter");
    const clericEncounter = await barbClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: preCleric.version,
        participants: [
          { characterId: cleric.id, sheetRevision: 3 },
          { characterId: undead.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!clericEncounter || clericEncounter.order[clericEncounter.turn].characterId !== cleric.id)
      throw Error("Cleric turn missing");
    const clericCasts = createCampaignSpellStore(binding, (sides) => sides);
    const turn = {
      operationId: crypto.randomUUID(),
      characterId: cleric.id,
      expectedBranch: 0,
      expectedRevision: 3,
      encounterId: clericEncounter.encounterId,
      encounterVersion: clericEncounter.version,
      round: clericEncounter.round,
      mode: "turn",
      greater: true,
      targets: [{ characterId: undead.id, revision: 2, distanceFeet: 5, lineOfEffect: true }],
    };
    expect(await clericCasts.clericTurning(owner.token, campaign.id, turn, now)).toBeNull();
    await sql(
      "INSERT INTO items(id,name) VALUES('srd35-equipment-holy-symbol-wooden','Holy symbol') ON CONFLICT DO NOTHING",
    ).run();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity,updated_at) VALUES(?,?,?,?,?)",
      crypto.randomUUID(),
      cleric.id,
      "srd35-equipment-holy-symbol-wooden",
      1,
      now.getTime(),
    ).run();
    const turned = await Promise.all([
      clericCasts.clericTurning(owner.token, campaign.id, turn, now),
      clericCasts.clericTurning(owner.token, campaign.id, turn, now),
    ]);
    expect(turned[0]).toMatchObject({
      revision: 4,
      targetRevisions: [{ characterId: undead.id, revision: 3 }],
      results: [expect.any(Object), { characterId: undead.id, outcome: "destroyed", hitDice: 1 }],
    });
    expect(turned[1]).toEqual(turned[0]);
    expect(await store.readSheet(player.token, campaign.id, undead.id, now)).toMatchObject({
      sheet: { details: { conditions: [{ conditionId: "dead", managedCondition: true }] } },
    });
    await barbClock.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: clericEncounter.version,
        action: "end",
      },
      now,
    );

    const domainCleric = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Domain cleric fixture" },
      now,
    );
    if (!domainCleric) throw Error("domain cleric");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        domainCleric.id,
        1,
        {
          ...base,
          details: {
            identity: { alignment: "ng" },
            combat: { armorClass: { armor: 0 }, hitPoints: { current: 10, maximum: 10 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const domStart = {
      operationId: crypto.randomUUID(),
      characterId: domainCleric.id,
      expectedBranch: 0,
      expectedRevision: 2,
      action: "advance",
      domains: ["protection", "luck"],
      conversion: "cure",
      prayerHour: 6,
    };
    expect(await casts.clericAction(owner.token, campaign.id, domStart, now)).toMatchObject({
      revision: 3,
    });
    const wardCmd = {
      operationId: crypto.randomUUID(),
      characterId: domainCleric.id,
      expectedBranch: 0,
      expectedRevision: 3,
      power: "protection",
      targetId: domainCleric.id,
      targetRevision: 3,
      touchConfirmed: true,
      gameMinute: 1,
    };
    const wards = await Promise.all([
      casts.clericPower(owner.token, campaign.id, wardCmd, now),
      casts.clericPower(owner.token, campaign.id, wardCmd, now),
    ]);
    expect(wards[0]).toMatchObject({ revision: 4 });
    expect(wards[1]).toEqual(wards[0]);
    expect(await store.readSheet(player.token, campaign.id, domainCleric.id, now)).toMatchObject({
      sheet: { details: { divineWard: { amount: 1, expiresMinute: 61 } } },
    });
    const luckCmd = {
      operationId: crypto.randomUUID(),
      characterId: domainCleric.id,
      expectedBranch: 0,
      expectedRevision: 4,
      power: "luck",
    };
    expect(await casts.clericPower(owner.token, campaign.id, luckCmd, now)).toMatchObject({
      revision: 5,
    });
    expect(await store.readSheet(player.token, campaign.id, domainCleric.id, now)).toMatchObject({
      sheet: { details: { cleric: { luckReady: true } } },
    });
    const luckCheck = {
      operationId: crypto.randomUUID(),
      characterId: domainCleric.id,
      expectedBranch: 0,
      expectedRevision: 5,
      skillId: "diplomacy",
      task: "influence-attitude",
      mode: "roll",
      luckReroll: true,
      context: { difficulty: 10 },
    };
    expect(await casts.skillAction(owner.token, campaign.id, luckCheck, now)).toMatchObject({
      characterRevision: 6,
    });
    expect(await store.readSheet(player.token, campaign.id, domainCleric.id, now)).toMatchObject({
      sheet: { details: { cleric: { luckReady: false } } },
    });
    const druid = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Druid fixture" },
      now,
    );
    if (!druid) throw Error("Druid fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        druid.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, wis: 18 },
          details: {
            identity: { alignment: "ng", size: "medium", creatureTypeId: "humanoid" },
            combat: { armorClass: { armor: 2 }, initiative: { base: 100 }, speed: { land: 30 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const druidAdvance = {
      operationId: crypto.randomUUID(),
      characterId: druid.id,
      expectedBranch: 0,
      expectedRevision: 2,
      action: "advance",
    };
    expect(await casts.druidAction(player.token, campaign.id, druidAdvance, now)).toBeNull();
    expect(await casts.druidAction(owner.token, campaign.id, druidAdvance, now)).toMatchObject({
      revision: 3,
      druid: { level: 1 },
    });
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: druid.id, amount: 10000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    let druidRev = 4;
    for (let level = 2; level <= 5; level++) {
      expect(
        await casts.druidAction(
          owner.token,
          campaign.id,
          { ...druidAdvance, operationId: crypto.randomUUID(), expectedRevision: druidRev },
          now,
        ),
      ).toMatchObject({ revision: druidRev + 1, druid: { level } });
      druidRev++;
    }
    const companionOp = {
      ...druidAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: druidRev,
      action: "companion",
      formId: "wolf",
      ceremonyConfirmed: true,
    };
    expect(await casts.druidAction(owner.token, campaign.id, companionOp, now)).toMatchObject({
      revision: ++druidRev,
      druid: { companion: { creatureId: "wolf" } },
    });
    const shapeOp = {
      ...druidAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: druidRev,
      action: "shape",
      formId: "wolf",
      familiarConfirmed: true,
      gameHour: 1,
    };
    const changes = await Promise.all([
      casts.druidAction(owner.token, campaign.id, shapeOp, now),
      casts.druidAction(owner.token, campaign.id, shapeOp, now),
    ]);
    expect(changes[0]).toMatchObject({
      revision: ++druidRev,
      druid: { shapeUsed: 1, shape: { formId: "wolf", expiresHour: 6 } },
    });
    expect(changes[1]).toEqual(changes[0]);
    const shaped = await store.readSheet(player.token, campaign.id, druid.id, now);
    expect(shaped).toMatchObject({
      sheet: {
        abilityScores: { str: 13, dex: 15, con: 15 },
        details: { combat: { attacks: [{ id: "wild-natural" }] } },
      },
    });
    expect(
      await casts.druidAction(
        owner.token,
        campaign.id,
        {
          ...druidAdvance,
          operationId: crypto.randomUUID(),
          expectedRevision: druidRev,
          action: "time",
          gameHour: 6,
        },
        now,
      ),
    ).toMatchObject({ revision: ++druidRev });
    expect(await store.readSheet(player.token, campaign.id, druid.id, now)).toMatchObject({
      sheet: {
        abilityScores: {
          str: base.abilityScores.str,
          dex: base.abilityScores.dex,
          con: base.abilityScores.con,
        },
        details: { combat: { armorClass: { armor: 2 } } },
      },
    });

    const trick = {
      ...druidAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: druidRev,
      action: "companion-trick",
      trick: "attack",
    };
    expect(await casts.druidAction(owner.token, campaign.id, trick, now)).toMatchObject({
      revision: ++druidRev,
      druid: { companion: { tricks: ["attack"] } },
    });
    const injury = {
      ...druidAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: druidRev,
      action: "companion-damage",
      amount: 4,
    };
    expect(await casts.druidAction(owner.token, campaign.id, injury, now)).toMatchObject({
      revision: ++druidRev,
    });
    const companionCare = {
      ...druidAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: druidRev,
      action: "companion-care",
      amount: 4,
      gameDay: 1,
      careConfirmed: true,
    };
    const cared = await Promise.all([
      casts.druidAction(owner.token, campaign.id, companionCare, now),
      casts.druidAction(owner.token, campaign.id, companionCare, now),
    ]);
    expect(cared[0]).toMatchObject({
      revision: ++druidRev,
      druid: { companion: { lastCareDay: 1 } },
    });
    expect(cared[1]).toEqual(cared[0]);

    const shareDef = {
      ...definition,
      id: "synthetic-share-companion",
      extension: undefined,
      data: {
        level: 1,
        traditions: ["divine"],
        spellLists: [
          {
            source: { kind: "class", id: "druid", revision: 1, ruleset: definition.ruleset },
            level: 1,
          },
        ],
        targeting: { mode: "touch" },
        persistence: { mode: "instantaneous" },
        resolution: {
          effects: [{ kind: "healing", amount: { kind: "dice", dice: { count: 1, sides: 8 } } }],
        },
      },
    };
    await createD20CatalogStore(binding).publish(shareDef);
    const sharePrep = {
      characterId: druid.id,
      expectedRevision: druidRev,
      sourceId: "druid",
      day: 1,
      restOrPrayerConfirmed: true,
      preparations: [{ spellId: shareDef.id, level: 1, slotLevel: 1, count: 1 }],
    };
    expect(await casts.prepare(owner.token, campaign.id, sharePrep, now)).toMatchObject({
      revision: ++druidRev,
    });
    const shareHurt = {
      ...druidAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: druidRev,
      action: "companion-damage",
      amount: 4,
    };
    expect(await casts.druidAction(owner.token, campaign.id, shareHurt, now)).toMatchObject({
      revision: ++druidRev,
    });
    const shareActor = await store.readSheet(player.token, campaign.id, druid.id, now);
    const companionId = shareActor?.sheet.details?.druid?.companion?.id;
    if (!companionId) throw Error("share companion fixture");
    const shareCast = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: druid.id,
      targetId: druid.id,
      casterRevision: druidRev,
      targetRevision: druidRev,
      sourceId: "druid",
      spellId: shareDef.id,
      spellRevision: 1,
      level: 1,
      shareCompanion: { companionId, mode: "both", distanceFeet: 5 },
    };
    const shares = await Promise.all([
      casts.cast(owner.token, campaign.id, shareCast, now),
      casts.cast(owner.token, campaign.id, shareCast, now),
    ]);
    expect(shares[0]).toMatchObject({
      casterRevision: ++druidRev,
      targetRevision: druidRev,
      slotsUsed: 1,
      sharedCompanion: { companionId, healing: 4 },
    });
    expect(shares[1]).toEqual(shares[0]);
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", shareDef.id).run();
    const monk = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Monk fixture" },
      now,
    );
    const monkTarget = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Monk target fixture" },
      now,
    );
    if (!monk || !monkTarget) throw Error("Monk fixtures");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        monk.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, str: 16, wis: 16 },
          details: {
            identity: { alignment: "ln", size: "medium" },
            combat: { armorClass: {}, initiative: { base: 100 }, speed: { land: 30 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        monkTarget.id,
        1,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: {
              armorClass: { armor: 0 },
              hitPoints: { current: 1000, maximum: 1000 },
              savingThrows: { fortitude: { base: 0 } },
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const monkAdvance = {
      operationId: crypto.randomUUID(),
      characterId: monk.id,
      expectedBranch: 0,
      expectedRevision: 2,
      action: "advance",
    };
    expect(await casts.monkAction(player.token, campaign.id, monkAdvance, now)).toBeNull();
    const monkEnroll = await Promise.all([
      casts.monkAction(owner.token, campaign.id, monkAdvance, now),
      casts.monkAction(owner.token, campaign.id, monkAdvance, now),
    ]);
    expect(monkEnroll[0]).toMatchObject({ revision: 3, monk: { level: 1 } });
    expect(monkEnroll[1]).toEqual(monkEnroll[0]);
    const monkFeat = {
      ...monkAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: 3,
      action: "choose-feat",
      bonusLevel: 1,
      featId: "stunning-fist",
    };
    expect(await casts.monkAction(owner.token, campaign.id, monkFeat, now)).toMatchObject({
      revision: 4,
      monk: { bonusChoices: [1] },
    });
    const preMonk = await barbClock.current(owner.token, campaign.id, now);
    if (!preMonk) throw Error("monk encounter");
    const monkEncounter = await barbClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: preMonk.version,
        participants: [
          { characterId: monk.id, sheetRevision: 4 },
          { characterId: monkTarget.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!monkEncounter || monkEncounter.order[monkEncounter.turn].characterId !== monk.id)
      throw Error("monk turn missing");
    const monkCombat = createCampaignCombatStore(binding, (sides) => sides);
    const monkFlurry = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: monk.id,
      attackerRevision: 4,
      targetId: monkTarget.id,
      targetRevision: 2,
      attackId: "monk-flurry",
      attackIndex: 0,
      fullAttack: true,
      encounterId: monkEncounter.encounterId,
      encounterVersion: monkEncounter.version,
    };
    const blows = await Promise.all([
      monkCombat.attack(owner.token, campaign.id, monkFlurry, now),
      monkCombat.attack(owner.token, campaign.id, monkFlurry, now),
    ]);
    expect(blows[0]).toMatchObject({
      hit: true,
      targetRevision: 3,
      fullAttack: [expect.objectContaining({ hit: true }), expect.objectContaining({ hit: true })],
    });
    expect(blows[1]).toEqual(blows[0]);
    await barbClock.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: monkEncounter.version,
        action: "end",
      },
      now,
    );

    const preStun = await barbClock.current(owner.token, campaign.id, now);
    if (!preStun) throw Error("stun encounter");
    const stunClock = await barbClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: preStun.version,
        participants: [
          { characterId: monk.id, sheetRevision: 4 },
          { characterId: monkTarget.id, sheetRevision: 3 },
        ],
      },
      now,
    );
    if (!stunClock) throw Error("stun start");
    const expertiseMonk = await store.readSheet(player.token, campaign.id, monk.id, now);
    if (!expertiseMonk || expertiseMonk.sheet.system !== CampaignSystem.Dnd35)
      throw Error("expertise monk sheet");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...expertiseMonk.sheet,
        abilityScores: { ...expertiseMonk.sheet.abilityScores, int: 13 },
        details: {
          ...expertiseMonk.sheet.details,
          feats: [...(expertiseMonk.sheet.details?.feats ?? []), { featId: "combat-expertise" }],
          combat: {
            ...expertiseMonk.sheet.details?.combat,
            baseAttackBonus: Math.max(1, expertiseMonk.sheet.details?.combat?.baseAttackBonus ?? 0),
          },
        },
      }),
      monk.id,
    ).run();
    const stunRolls = [20, 20, 6, 6, 1];
    const stunStore = createCampaignCombatStore(binding, () => stunRolls.shift() ?? 1);
    const stun = {
      ...monkFlurry,
      operationId: crypto.randomUUID(),
      targetRevision: 3,
      attackId: "monk-unarmed",
      fullAttack: undefined,
      monkStrike: { kind: "stunning-fist", gameDay: 1 },
      combatExpertise: 1,
      encounterId: stunClock.encounterId,
      encounterVersion: stunClock.version,
    };
    const stunned = await stunStore.attack(owner.token, campaign.id, stun, now);
    expect(stunned).toMatchObject({
      attackerRevision: 5,
      targetRevision: 4,
      monkStrike: { marked: false, save: { success: false } },
    });
    expect(await stunStore.attack(owner.token, campaign.id, stun, now)).toEqual(stunned);
    expect(await store.readSheet(player.token, campaign.id, monk.id, now)).toMatchObject({
      sheet: { details: { monk: { stunningUsed: 1 }, featContext: { expertise: { amount: 1 } } } },
    });
    await barbClock.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: stunClock.version,
        action: "end",
      },
      now,
    );
    const palmXp = await createCampaignGameplayStore(binding).grantExperience(
      owner.token,
      campaign.id,
      { operationId: crypto.randomUUID(), characterId: monk.id, amount: 105000 },
      now,
    );
    expect(palmXp).toMatchObject({ state: "granted" });
    let monkRev = (await store.readSheet(player.token, campaign.id, monk.id, now))?.revision;
    if (monkRev === undefined) throw Error("monk progression revision");
    for (let level = 2; level <= 15; level++) {
      expect(
        await casts.monkAction(
          owner.token,
          campaign.id,
          { ...monkAdvance, operationId: crypto.randomUUID(), expectedRevision: monkRev },
          now,
        ),
      ).toMatchObject({ revision: monkRev + 1, monk: { level } });
      monkRev++;
    }
    const victimRev = (await store.readSheet(player.token, campaign.id, monkTarget.id, now))
      ?.revision;
    const prePalm = await barbClock.current(owner.token, campaign.id, now);
    if (!prePalm || !victimRev) throw Error("palm start");
    const palmClock = await barbClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: prePalm.version,
        participants: [
          { characterId: monk.id, sheetRevision: monkRev },
          { characterId: monkTarget.id, sheetRevision: victimRev },
        ],
      },
      now,
    );
    if (!palmClock) throw Error("palm encounter");
    const palm = {
      ...monkFlurry,
      operationId: crypto.randomUUID(),
      attackerRevision: monkRev,
      targetRevision: victimRev,
      attackId: "monk-unarmed",
      fullAttack: undefined,
      monkStrike: { kind: "quivering-palm", gameDay: 2 },
      encounterId: palmClock.encounterId,
      encounterVersion: palmClock.version,
    };
    expect(await monkCombat.attack(owner.token, campaign.id, palm, now)).toMatchObject({
      attackerRevision: ++monkRev,
      targetRevision: victimRev + 1,
      monkStrike: { marked: true },
    });
    const release = {
      operationId: crypto.randomUUID(),
      characterId: monk.id,
      expectedBranch: 0,
      expectedRevision: monkRev,
      targetId: monkTarget.id,
      targetRevision: victimRev + 1,
      gameDay: 2,
    };
    const palmStore = createCampaignSpellStore(binding, () => 1);
    const releases = await Promise.all([
      palmStore.monkPalmRelease(owner.token, campaign.id, release, now),
      palmStore.monkPalmRelease(owner.token, campaign.id, release, now),
    ]);
    expect(releases[0]).toMatchObject({
      revision: monkRev + 1,
      targetRevision: victimRev + 2,
      save: { success: false },
    });
    expect(releases[1]).toEqual(releases[0]);
    expect(await store.readSheet(player.token, campaign.id, monkTarget.id, now)).toMatchObject({
      sheet: { details: { conditions: [{ conditionId: "dead" }] } },
    });
    await barbClock.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: palmClock.version,
        action: "end",
      },
      now,
    );
    const pal = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Paladin fixture" },
      now,
    );
    if (!pal) throw Error("Paladin fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        pal.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, cha: 16, wis: 14 },
          details: {
            identity: { alignment: "lg", size: "medium", creatureTypeId: "humanoid" },
            combat: {
              armorClass: {},
              hitPoints: { current: 1, maximum: 10 },
              attacks: [
                {
                  id: "paladin-test-sword",
                  label: "Test sword",
                  mode: "melee",
                  attackBonuses: [20],
                  damage: "1d4+1",
                  damageType: ["slashing"],
                },
              ],
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const palEnroll = {
      operationId: crypto.randomUUID(),
      expectedRevision: 2,
      expectedBranch: 0,
      characterId: pal.id,
      action: "advance",
    };
    expect(await casts.paladinAction(player.token, campaign.id, palEnroll, now)).toBeNull();
    const palEnrolls = await Promise.all([
      casts.paladinAction(owner.token, campaign.id, palEnroll, now),
      casts.paladinAction(owner.token, campaign.id, palEnroll, now),
    ]);
    expect(palEnrolls[0]).toMatchObject({ revision: 3, paladin: { level: 1 } });
    expect(palEnrolls[1]).toEqual(palEnrolls[0]);
    const palDetect = {
      operationId: crypto.randomUUID(),
      expectedRevision: 3,
      expectedBranch: 0,
      characterId: pal.id,
      power: "detect-evil",
      confirmed: true,
    };
    expect(await casts.paladinPower(player.token, campaign.id, palDetect, now)).toBeNull();
    const palDetects = await Promise.all([
      casts.paladinPower(owner.token, campaign.id, palDetect, now),
      casts.paladinPower(owner.token, campaign.id, palDetect, now),
    ]);
    expect(palDetects[0]).toMatchObject({ revision: 4, results: { evil: false } });
    expect(palDetects[1]).toEqual(palDetects[0]);
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: pal.id, amount: 1000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    expect(
      await casts.paladinAction(
        owner.token,
        campaign.id,
        { ...palEnroll, operationId: crypto.randomUUID(), expectedRevision: 5 },
        now,
      ),
    ).toMatchObject({ revision: 6, paladin: { level: 2 } });
    const palHeal = {
      ...palDetect,
      operationId: crypto.randomUUID(),
      expectedRevision: 6,
      power: "lay-on-hands",
      amount: 3,
    };
    const palHeals = await Promise.all([
      casts.paladinPower(owner.token, campaign.id, palHeal, now),
      casts.paladinPower(owner.token, campaign.id, palHeal, now),
    ]);
    expect(palHeals[0]).toMatchObject({ revision: 7, results: { healed: 3 } });
    expect(palHeals[1]).toEqual(palHeals[0]);
    expect(await store.readSheet(player.token, campaign.id, pal.id, now)).toMatchObject({
      sheet: { details: { paladin: { healingUsed: 3 } } },
    });
    expect(
      await casts.paladinPower(
        owner.token,
        campaign.id,
        { ...palHeal, operationId: crypto.randomUUID(), expectedRevision: 7, amount: 4 },
        now,
      ),
    ).toBeNull();
    const palVictim = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Paladin evil fixture" },
      now,
    );
    if (!palVictim) throw Error("Paladin evil fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        palVictim.id,
        1,
        {
          ...base,
          details: {
            identity: { alignment: "ne", creatureTypeId: "humanoid" },
            combat: { armorClass: {}, hitPoints: { current: 50, maximum: 50 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const palSmite = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: pal.id,
      targetId: palVictim.id,
      attackerRevision: 7,
      targetRevision: 2,
      attackId: "paladin-test-sword",
      paladinSmite: true,
    };
    const palCombat = createCampaignCombatStore(binding, () => 2);
    const palHits = await Promise.all([
      palCombat.attack(owner.token, campaign.id, palSmite, now),
      palCombat.attack(owner.token, campaign.id, palSmite, now),
    ]);
    expect(palHits[0]).toMatchObject({ hit: true, attackerRevision: 8, damage: 5 });
    expect(palHits[1]).toEqual(palHits[0]);
    expect(await store.readSheet(player.token, campaign.id, pal.id, now)).toMatchObject({
      sheet: { details: { paladin: { smiteUsed: 1 } } },
    });
    expect(
      await palCombat.attack(
        owner.token,
        campaign.id,
        { ...palSmite, operationId: crypto.randomUUID(), attackerRevision: 8, targetRevision: 3 },
        now,
      ),
    ).toBeNull();
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: pal.id, amount: 9000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    let palRev = 9;
    for (let level = 3; level <= 5; level++) {
      expect(
        await casts.paladinAction(
          owner.token,
          campaign.id,
          { ...palEnroll, expectedRevision: palRev, operationId: crypto.randomUUID() },
          now,
        ),
      ).toMatchObject({ revision: ++palRev, paladin: { level } });
    }
    const mountKey = crypto.randomUUID(),
      palCall = {
        ...palEnroll,
        operationId: crypto.randomUUID(),
        expectedRevision: palRev,
        action: "call-mount",
        confirmed: true,
        gameDay: 1,
        gameHour: 0,
        mountId: mountKey,
      };
    const palCalls = await Promise.all([
      casts.paladinAction(owner.token, campaign.id, palCall, now),
      casts.paladinAction(owner.token, campaign.id, palCall, now),
    ]);
    expect(palCalls[0]).toMatchObject({
      revision: ++palRev,
      paladin: { mount: { id: mountKey, currentHp: 46 } },
    });
    expect(palCalls[1]).toEqual(palCalls[0]);
    const mountInjury = {
      ...palCall,
      operationId: crypto.randomUUID(),
      expectedRevision: palRev,
      action: "mount-injury",
      amount: 5,
    };
    const mountInjuries = await Promise.all([
      casts.paladinAction(owner.token, campaign.id, mountInjury, now),
      casts.paladinAction(owner.token, campaign.id, mountInjury, now),
    ]);
    expect(mountInjuries[0]).toMatchObject({
      revision: ++palRev,
      paladin: { mount: { currentHp: 41 } },
    });
    expect(mountInjuries[1]).toEqual(mountInjuries[0]);
    const mountDistance = {
      ...palCall,
      operationId: crypto.randomUUID(),
      expectedRevision: palRev,
      action: "mount-distance",
      distanceFeet: 6,
    };
    expect(await casts.paladinAction(owner.token, campaign.id, mountDistance, now)).toMatchObject({
      revision: ++palRev,
      paladin: { mount: { distanceFeet: 6 } },
    });
    const palSave = {
      ...palCall,
      operationId: crypto.randomUUID(),
      expectedRevision: palRev,
      action: "mount-save",
      saveKind: "reflex",
      saveDc: 100,
      saveForHalf: true,
      amount: 10,
    };
    const palSaves = await Promise.all([
      casts.paladinAction(owner.token, campaign.id, palSave, now),
      casts.paladinAction(owner.token, campaign.id, palSave, now),
    ]);
    expect(palSaves[0]).toMatchObject({
      revision: ++palRev,
      paladin: { lastMountSave: { success: false, damage: 5 }, mount: { currentHp: 36 } },
    });
    expect(palSaves[1]).toEqual(palSaves[0]);
    const palScan = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedRevision: palRev,
      characterId: pal.id,
      power: "detect-evil",
      confirmed: true,
      scanRounds: 3,
      scanTargets: [
        { characterId: palVictim.id, revision: 3, distanceFeet: 10, lineOfEffect: true },
      ],
    };
    const palScans = await Promise.all([
      casts.paladinPower(owner.token, campaign.id, palScan, now),
      casts.paladinPower(owner.token, campaign.id, palScan, now),
    ]);
    expect(palScans[0]).toMatchObject({
      revision: ++palRev,
      results: { evil: false, auraCount: 0, strongest: 0, locations: [] },
    });
    expect(palScans[1]).toEqual(palScans[0]);
    expect(
      await casts.paladinPower(
        owner.token,
        campaign.id,
        {
          ...palScan,
          operationId: crypto.randomUUID(),
          expectedRevision: palRev,
          scanTargets: [{ ...palScan.scanTargets[0], revision: 2 }],
        },
        now,
      ),
    ).toBeNull();
    const rng = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Ranger fixture" },
      now,
    );
    if (!rng) throw Error("Ranger fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        rng.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, wis: 16 },
          details: {
            identity: { alignment: "ng", creatureTypeId: "humanoid" },
            combat: {
              armorClass: {},
              initiative: { base: 100 },
              speed: { land: 30 },
              hitPoints: { current: 10, maximum: 10 },
              attacks: [
                {
                  id: "ranger-bow",
                  label: "Test longbow",
                  mode: "ranged",
                  rangeKind: "projectile",
                  rangeIncrementFeet: 100,
                  damage: "1d8+1",
                  damageType: ["piercing"],
                  attackBonuses: [20],
                },
              ],
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const rngEnroll = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedRevision: 2,
      characterId: rng.id,
      action: "advance",
      enemy: "undead",
    };
    expect(await casts.rangerAction(player.token, campaign.id, rngEnroll, now)).toBeNull();
    const rngEnrolls = await Promise.all([
      casts.rangerAction(owner.token, campaign.id, rngEnroll, now),
      casts.rangerAction(owner.token, campaign.id, rngEnroll, now),
    ]);
    expect(rngEnrolls[0]).toMatchObject({
      revision: 3,
      ranger: { level: 1, enemies: [{ id: "undead", bonus: 2 }] },
    });
    expect(rngEnrolls[1]).toEqual(rngEnrolls[0]);
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: rng.id, amount: 6000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    let rngRev = 4;
    for (let level = 2; level <= 4; level++) {
      expect(
        await casts.rangerAction(
          owner.token,
          campaign.id,
          {
            operationId: crypto.randomUUID(),
            expectedBranch: 0,
            characterId: rng.id,
            expectedRevision: rngRev,
            action: "advance",
            ...(level === 2 ? { style: "archery" } : {}),
          },
          now,
        ),
      ).toMatchObject({ revision: ++rngRev, ranger: { level } });
    }
    const rngComp = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedRevision: rngRev,
      characterId: rng.id,
      action: "companion",
      formId: "wolf",
      ceremonyConfirmed: true,
    };
    const rngComps = await Promise.all([
      casts.rangerAction(owner.token, campaign.id, rngComp, now),
      casts.rangerAction(owner.token, campaign.id, rngComp, now),
    ]);
    expect(rngComps[0]).toMatchObject({
      revision: ++rngRev,
      ranger: { companion: { id: rngComp.operationId, creatureId: "wolf", currentHp: 13 } },
    });
    expect(rngComps[1]).toEqual(rngComps[0]);
    expect(
      await casts.rangerAction(
        owner.token,
        campaign.id,
        { ...rngComp, operationId: crypto.randomUUID(), expectedRevision: rngRev },
        now,
      ),
    ).toBeNull();
    const rangerTarget = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Ranger undead fixture" },
      now,
    );
    if (!rangerTarget) throw Error("Ranger target fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        rangerTarget.id,
        1,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "undead" },
            combat: {
              armorClass: {},
              hitPoints: { current: 100, maximum: 100 },
              initiative: { base: 0 },
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const rngSave = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedRevision: rngRev,
      characterId: rng.id,
      action: "companion-save",
      confirmed: true,
      saveKind: "reflex",
      saveDc: 100,
      saveForHalf: true,
      amount: 4,
    };
    const rngSaves = await Promise.all([
      casts.rangerAction(owner.token, campaign.id, rngSave, now),
      casts.rangerAction(owner.token, campaign.id, rngSave, now),
    ]);
    expect(rngSaves[0]).toMatchObject({
      revision: ++rngRev,
      ranger: { lastCompanionSave: { success: false, damage: 4 }, companion: { currentHp: 9 } },
    });
    expect(rngSaves[1]).toEqual(rngSaves[0]);
    expect(
      await casts.rangerAction(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedRevision: rngRev,
          characterId: rng.id,
          action: "position",
          confirmed: true,
          position: { x: 0, y: 0 },
        },
        now,
      ),
    ).toMatchObject({ revision: ++rngRev, ranger: { position: { x: 0, y: 0 } } });
    const rngPrior = await barbClock.current(owner.token, campaign.id, now);
    if (!rngPrior) throw Error("Ranger clock");
    const rngClock = await barbClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: rngPrior.version,
        participants: [
          { characterId: rng.id, sheetRevision: rngRev },
          { characterId: rangerTarget.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!rngClock) throw Error("Ranger start");
    const rngAttack = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: rng.id,
      targetId: rangerTarget.id,
      attackerRevision: rngRev,
      targetRevision: 2,
      attackId: "ranger-bow",
      distanceFeet: 20,
      fullAttack: true,
      rangerStyle: "rapid-shot",
      encounterId: rngClock.encounterId,
      encounterVersion: rngClock.version,
    };
    const rngCombat = createCampaignCombatStore(binding, (sides) => (sides === 20 ? 10 : 2));
    const rngHits = await Promise.all([
      rngCombat.attack(owner.token, campaign.id, rngAttack, now),
      rngCombat.attack(owner.token, campaign.id, rngAttack, now),
    ]);
    expect(rngHits[0]).toMatchObject({
      hit: true,
      damage: 10,
      targetRevision: 3,
      fullAttack: [expect.objectContaining({ damage: 5 }), expect.objectContaining({ damage: 5 })],
    });
    expect(rngHits[1]).toEqual(rngHits[0]);
    const rngNatural = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: rng.id,
      casterRevision: rngRev,
      targetId: rangerTarget.id,
      targetRevision: 3,
      summonId: rngComp.operationId,
      encounterId: rngClock.encounterId,
      encounterVersion: rngClock.version,
      fullNaturalAttack: true,
    };
    const rngNaturalStore = createCampaignSpellStore(binding, (sides) => (sides === 20 ? 15 : 2));
    const rngNaturals = await Promise.all([
      rngNaturalStore.summonAttack(owner.token, campaign.id, rngNatural, now),
      rngNaturalStore.summonAttack(owner.token, campaign.id, rngNatural, now),
    ]);
    expect(rngNaturals[0]).toMatchObject({
      hit: true,
      casterRevision: ++rngRev,
      targetRevision: 4,
      attacks: [expect.objectContaining({ damage: 3 })],
    });
    expect(rngNaturals[1]).toEqual(rngNaturals[0]);
    const rngEnd = await barbClock.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: rngClock.version,
        action: "end",
      },
      now,
    );
    expect(rngEnd?.status).toBe("ended");
    const fig = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Fighter fixture" },
      now,
    );
    if (!fig) throw Error("Fighter fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        fig.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, str: 16, dex: 14, int: 13 },
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: {
              armorClass: {},
              hitPoints: { current: 10, maximum: 10 },
              attacks: [
                {
                  id: "fighter-sword",
                  label: "Test longsword",
                  weaponDefinitionId: "srd35-weapon-longsword",
                  mode: "melee",
                  damage: "1d8+1",
                  damageType: ["slashing"],
                  attackBonuses: [20],
                },
              ],
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const figEnroll = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedRevision: 2,
      characterId: fig.id,
      action: "advance",
    };
    expect(await casts.fighterAction(player.token, campaign.id, figEnroll, now)).toBeNull();
    const figEnrolls = await Promise.all([
      casts.fighterAction(owner.token, campaign.id, figEnroll, now),
      casts.fighterAction(owner.token, campaign.id, figEnroll, now),
    ]);
    expect(figEnrolls[0]).toMatchObject({ revision: 3, fighter: { level: 1, bonusChoices: [] } });
    expect(figEnrolls[1]).toEqual(figEnrolls[0]);
    const figFocus = {
      ...figEnroll,
      operationId: crypto.randomUUID(),
      expectedRevision: 3,
      action: "choose-feat",
      bonusLevel: 1,
      featId: "weapon-focus",
      choice: "longsword",
    };
    const figFoci = await Promise.all([
      casts.fighterAction(owner.token, campaign.id, figFocus, now),
      casts.fighterAction(owner.token, campaign.id, figFocus, now),
    ]);
    expect(figFoci[0]).toMatchObject({
      revision: 4,
      fighter: { bonusChoices: [{ level: 1, featId: "weapon-focus", choice: "longsword" }] },
    });
    expect(figFoci[1]).toEqual(figFoci[0]);
    expect(
      await casts.fighterAction(
        owner.token,
        campaign.id,
        {
          ...figFocus,
          operationId: crypto.randomUUID(),
          expectedRevision: 4,
          featId: "power-attack",
          choice: undefined,
        },
        now,
      ),
    ).toBeNull();
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: fig.id, amount: 6000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    let figRev = 5;
    for (let level = 2; level <= 4; level++) {
      expect(
        await casts.fighterAction(
          owner.token,
          campaign.id,
          { ...figEnroll, operationId: crypto.randomUUID(), expectedRevision: figRev },
          now,
        ),
      ).toMatchObject({ revision: ++figRev, fighter: { level } });
    }
    expect(
      await casts.fighterAction(
        owner.token,
        campaign.id,
        {
          ...figFocus,
          operationId: crypto.randomUUID(),
          expectedRevision: figRev,
          bonusLevel: 4,
          featId: "weapon-specialization",
        },
        now,
      ),
    ).toMatchObject({ revision: ++figRev });
    const figTarget = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Fighter target fixture" },
      now,
    );
    if (!figTarget) throw Error("Fighter target");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        figTarget.id,
        1,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: {
              armorClass: {},
              hitPoints: { current: 50, maximum: 50 },
              savingThrows: { will: { base: 0 } },
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const figAttack = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: fig.id,
      targetId: figTarget.id,
      attackerRevision: figRev,
      targetRevision: 2,
      attackId: "fighter-sword",
    };
    const figCombat = createCampaignCombatStore(binding, () => 2);
    const figHits = await Promise.all([
      figCombat.attack(owner.token, campaign.id, figAttack, now),
      figCombat.attack(owner.token, campaign.id, figAttack, now),
    ]);
    expect(figHits[0]).toMatchObject({ attackBonus: 21, damage: 5, targetRevision: 3 });
    expect(figHits[1]).toEqual(figHits[0]);
    const sor = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Sorcerer fixture" },
      now,
    );
    if (!sor) throw Error("Sorcerer fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        sor.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, cha: 18, con: 12 },
          details: {
            identity: { creatureTypeId: "humanoid", alignment: "ng" },
            combat: { armorClass: {}, hitPoints: { current: 1, maximum: 10 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const sorEnroll = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      expectedRevision: 2,
      characterId: sor.id,
      action: "advance",
    };
    expect(await casts.sorcererAction(player.token, campaign.id, sorEnroll, now)).toBeNull();
    const sorEnrolls = await Promise.all([
      casts.sorcererAction(owner.token, campaign.id, sorEnroll, now),
      casts.sorcererAction(owner.token, campaign.id, sorEnroll, now),
    ]);
    expect(sorEnrolls[0]).toMatchObject({ revision: 3, sorcerer: { level: 1 } });
    expect(sorEnrolls[1]).toEqual(sorEnrolls[0]);
    const sorDef = {
      ...shareDef,
      id: "synthetic-sorcerer-known",
      data: {
        ...shareDef.data,
        traditions: ["arcane"],
        spellLists: [
          {
            source: { kind: "class", id: "sorcerer", revision: 1, ruleset: definition.ruleset },
            level: 1,
          },
        ],
      },
    };
    await createD20CatalogStore(binding).publish(sorDef);
    const sorLearn = {
      characterId: sor.id,
      expectedRevision: 3,
      sourceId: "sorcerer",
      day: 1,
      restOrPrayerConfirmed: true,
      learnOnly: true,
      preparations: [{ spellId: sorDef.id, level: 1, slotLevel: 1, count: 1 }],
    };
    expect(await casts.prepare(owner.token, campaign.id, sorLearn, now)).toMatchObject({
      revision: 4,
    });
    const famCall = {
      ...sorEnroll,
      operationId: crypto.randomUUID(),
      expectedRevision: 4,
      action: "familiar",
      familiarKind: "cat",
      confirmed: true,
      gameDay: 1,
      ceremonyHours: 24,
    };
    expect(await casts.sorcererAction(owner.token, campaign.id, famCall, now)).toBeNull();
    await sql(
      "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) VALUES(?,'gp',90,?),(?,'pp',1,?)",
    )
      .bind(sor.id, now.toISOString(), sor.id, now.toISOString())
      .run();
    const famCalls = await Promise.all([
      casts.sorcererAction(owner.token, campaign.id, famCall, now),
      casts.sorcererAction(owner.token, campaign.id, famCall, now),
    ]);
    expect(famCalls[0]).toMatchObject({
      revision: 5,
      sorcerer: { familiar: { id: famCall.operationId, creatureId: "cat" } },
      wallet: { gp: 0, pp: 0, sp: 0, cp: 0 },
    });
    expect(famCalls[1]).toEqual(famCalls[0]);
    const famInjury = {
      ...famCall,
      operationId: crypto.randomUUID(),
      expectedRevision: 5,
      action: "familiar-injury",
      amount: 4,
    };
    expect(await casts.sorcererAction(owner.token, campaign.id, famInjury, now)).toMatchObject({
      revision: 6,
      sorcerer: { familiar: { currentHp: 3 } },
    });
    const famCast = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: sor.id,
      targetId: sor.id,
      casterRevision: 6,
      targetRevision: 6,
      sourceId: "sorcerer",
      spellId: sorDef.id,
      spellRevision: 1,
      level: 1,
      shareCompanion: { companionId: famCall.operationId, mode: "both", distanceFeet: 0 },
    };
    const famCasts = await Promise.all([
      casts.cast(owner.token, campaign.id, famCast, now),
      casts.cast(owner.token, campaign.id, famCast, now),
    ]);
    expect(famCasts[0]).toMatchObject({
      casterRevision: 7,
      targetRevision: 7,
      slotsUsed: 1,
      sharedCompanion: { healing: 4, remainingHp: 7 },
    });
    expect(famCasts[1]).toEqual(famCasts[0]);
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: sor.id, amount: 3000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    let sorRev = 8;
    for (let level = 2; level <= 3; level++) {
      expect(
        await casts.sorcererAction(
          owner.token,
          campaign.id,
          { ...sorEnroll, operationId: crypto.randomUUID(), expectedRevision: sorRev },
          now,
        ),
      ).toMatchObject({ revision: ++sorRev, sorcerer: { level } });
    }
    const touchDef = {
      ...sorDef,
      id: "synthetic-familiar-touch",
      data: {
        ...sorDef.data,
        resolution: {
          attack: "melee-touch",
          effects: [
            {
              kind: "damage",
              damageType: "electricity",
              amount: { kind: "dice", dice: { count: 1, sides: 6 } },
            },
          ],
        },
      },
    };
    await createD20CatalogStore(binding).publish(touchDef);
    expect(
      await casts.prepare(
        owner.token,
        campaign.id,
        {
          ...sorLearn,
          expectedRevision: sorRev,
          preparations: [{ spellId: touchDef.id, level: 1, slotLevel: 1, count: 1 }],
        },
        now,
      ),
    ).toMatchObject({ revision: ++sorRev });
    const famPrior = await barbClock.current(owner.token, campaign.id, now);
    if (!famPrior) throw Error("familiar prior");
    let famClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => (++n === 1 ? 20 : 1);
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: famPrior.version,
        participants: [
          { characterId: sor.id, sheetRevision: sorRev },
          { characterId: figTarget.id, sheetRevision: 3 },
        ],
      },
      now,
    );
    if (!famClock) throw Error("familiar encounter");
    if (famClock.order[famClock.turn].characterId !== sor.id) {
      famClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: famClock.version,
          action: "advance",
        },
        now,
      );
      if (!famClock || famClock.order[famClock.turn].characterId !== sor.id)
        throw Error("familiar turn");
    }
    const charge = {
      ...famCast,
      shareCompanion: undefined,
      operationId: crypto.randomUUID(),
      casterRevision: sorRev,
      targetRevision: sorRev,
      spellId: touchDef.id,
      encounterId: famClock.encounterId,
      encounterVersion: famClock.version,
      familiarTouch: { mode: "charge", familiarId: famCall.operationId, contactConfirmed: true },
    };
    const famDice = createCampaignSpellStore(binding, (sides) => (sides === 20 ? 15 : 4));
    const charges = await Promise.all([
      famDice.cast(owner.token, campaign.id, charge, now),
      famDice.cast(owner.token, campaign.id, charge, now),
    ]);
    expect(charges[0]).toMatchObject({
      casterRevision: ++sorRev,
      familiarTouch: { mode: "charge", holding: true },
    });
    expect(charges[1]).toEqual(charges[0]);
    const delivery = {
      ...charge,
      operationId: crypto.randomUUID(),
      casterRevision: sorRev,
      targetId: figTarget.id,
      targetRevision: 3,
      familiarTouch: { ...charge.familiarTouch, mode: "deliver" },
    };
    const deliveries = await Promise.all([
      famDice.cast(owner.token, campaign.id, delivery, now),
      famDice.cast(owner.token, campaign.id, delivery, now),
    ]);
    expect(deliveries[0]).toMatchObject({
      casterRevision: ++sorRev,
      targetRevision: 4,
      damage: 4,
      familiarTouch: { mode: "deliver", holding: false, hit: true },
    });
    expect(deliveries[1]).toEqual(deliveries[0]);
    expect(
      await famDice.cast(
        owner.token,
        campaign.id,
        {
          ...delivery,
          operationId: crypto.randomUUID(),
          casterRevision: sorRev,
          targetRevision: 4,
        },
        now,
      ),
    ).toBeNull();
    const endFam = await barbClock.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: famClock.version,
        action: "end",
      },
      now,
    );
    expect(endFam).toMatchObject({ status: "ended" });
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?").bind(touchDef.id).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?").bind(sorDef.id).run();
    const physicalBookId = "srd35-equipment-spellbook-wizard-s-blank";
    await sql("INSERT INTO items(id,name) VALUES(?,?) ON CONFLICT DO NOTHING")
      .bind(physicalBookId, "Blank wizard spellbook")
      .run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?) ON CONFLICT DO NOTHING",
    )
      .bind(physicalBookId)
      .run();
    const wiz = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Wizard fixture" },
      now,
    );
    if (!wiz) throw Error("wizard fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        wiz.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, int: 18, con: 12 },
          details: {
            identity: { creatureTypeId: "humanoid", alignment: "ng" },
            combat: { armorClass: {}, hitPoints: { current: 10, maximum: 10 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const wizStart = {
      ...sorEnroll,
      characterId: wiz.id,
      operationId: crypto.randomUUID(),
      specialization: "evocation",
      prohibitedSchools: ["illusion", "necromancy"],
    };
    expect(await casts.wizardAction(player.token, campaign.id, wizStart, now)).toBeNull();
    const wizStarts = await Promise.all([
      casts.wizardAction(owner.token, campaign.id, wizStart, now),
      casts.wizardAction(owner.token, campaign.id, wizStart, now),
    ]);
    expect(wizStarts[0]).toMatchObject({
      revision: 3,
      wizard: { level: 1, specialization: "evocation", freeSpells: [{ remaining: 7 }] },
    });
    expect(wizStarts[1]).toEqual(wizStarts[0]);
    expect(
      await sql(
        "SELECT quantity FROM character_inventory WHERE id=? AND character_id=? AND item_id=?",
      )
        .bind(wizStart.operationId, wiz.id, physicalBookId)
        .first(),
    ).toEqual({ quantity: 1 });

    const wizDef = {
      ...shareDef,
      id: "synthetic-wizard-known",
      data: {
        ...shareDef.data,
        school: "evocation",
        traditions: ["arcane"],
        spellLists: [
          {
            source: { kind: "class", id: "wizard", revision: 1, ruleset: definition.ruleset },
            level: 1,
          },
        ],
      },
    };
    const wizCopyDef = { ...wizDef, id: "synthetic-wizard-copy" };
    await createD20CatalogStore(binding).publish(wizDef);
    await createD20CatalogStore(binding).publish(wizCopyDef);
    const wizLearn = {
      ...sorLearn,
      characterId: wiz.id,
      expectedRevision: 3,
      sourceId: "wizard",
      preparations: [{ spellId: wizDef.id, level: 1, slotLevel: 1, count: 1 }],
    };
    expect(await casts.prepare(owner.token, campaign.id, wizLearn, now)).toMatchObject({
      revision: 4,
    });
    expect(
      await casts.skillAllocation(
        player.token,
        campaign.id,
        {
          characterId: wiz.id,
          expectedBranch: 0,
          expectedRevision: 4,
          command: {
            action: "allocate",
            classId: "wizard",
            purchases: [{ skillId: "spellcraft", points: 4 }],
          },
        },
        now,
      ),
    ).toMatchObject({ revision: 5 });
    await sql(
      "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) VALUES(?,'gp',190,?),(?,'pp',1,?)",
    )
      .bind(wiz.id, now.toISOString(), wiz.id, now.toISOString())
      .run();
    const copy = {
      ...sorEnroll,
      characterId: wiz.id,
      expectedRevision: 5,
      operationId: crypto.randomUUID(),
      action: "copy-spell",
      confirmed: true,
      copySpellId: wizCopyDef.id,
      copySpellRevision: 1,
      gameDay: 1,
      studyHours: 24,
    };
    const wizStore = createCampaignSpellStore(binding, () => 20);
    const copies = await Promise.all([
      wizStore.wizardAction(owner.token, campaign.id, copy, now),
      wizStore.wizardAction(owner.token, campaign.id, copy, now),
    ]);
    expect(copies[0]).toMatchObject({
      revision: 6,
      wizard: { lastCopy: { success: true } },
      wallet: { cp: 0, sp: 0, gp: 90, pp: 1 },
    });
    expect(copies[1]).toEqual(copies[0]);
    const wizFam = {
      ...famCall,
      characterId: wiz.id,
      expectedRevision: 6,
      operationId: crypto.randomUUID(),
    };
    const wizFams = await Promise.all([
      casts.wizardAction(owner.token, campaign.id, wizFam, now),
      casts.wizardAction(owner.token, campaign.id, wizFam, now),
    ]);
    expect(wizFams[0]).toMatchObject({
      revision: 7,
      wizard: { familiar: { id: wizFam.operationId } },
      wallet: { cp: 0, sp: 0, gp: 0, pp: 0 },
    });
    expect(wizFams[1]).toEqual(wizFams[0]);
    const wizPrep = {
      ...wizLearn,
      expectedRevision: 7,
      learnOnly: undefined,
      authorizeOnly: true,
      preparations: [],
    };
    expect(await casts.prepare(owner.token, campaign.id, wizPrep, now)).toMatchObject({
      revision: 8,
      authorized: true,
    });
    const prepWizard = {
      ...wizPrep,
      expectedRevision: 8,
      authorizeOnly: undefined,
      preparations: [
        { spellId: wizDef.id, level: 1, slotLevel: 1, count: 1 },
        { spellId: wizDef.id, level: 1, slotLevel: 1, count: 1, specialistSlot: true },
      ],
    };
    expect(await casts.prepare(player.token, campaign.id, prepWizard, now)).toMatchObject({
      revision: 9,
    });
    const wizCast = {
      ...famCast,
      operationId: crypto.randomUUID(),
      casterId: wiz.id,
      targetId: wiz.id,
      casterRevision: 9,
      targetRevision: 9,
      sourceId: "wizard",
      spellId: wizDef.id,
      shareCompanion: { mode: "both", companionId: wizFam.operationId, distanceFeet: 0 },
      specialistSlot: true,
    };
    const wizCasts = await Promise.all([
      casts.cast(owner.token, campaign.id, wizCast, now),
      casts.cast(owner.token, campaign.id, wizCast, now),
    ]);
    expect(wizCasts[0]).toMatchObject({
      casterRevision: 10,
      specialistSlotUsed: true,
      sharedCompanion: { companionId: wizFam.operationId },
    });
    expect(wizCasts[1]).toEqual(wizCasts[0]);
    // Purchase, backup and destroy a physical book; keep one usable duplicate.
    await sql(
      "UPDATE character_coin_balances SET balance=65 WHERE character_id=? AND denomination='gp'",
    )
      .bind(wiz.id)
      .run();
    const purchaseBook = {
      ...sorEnroll,
      characterId: wiz.id,
      expectedRevision: 10,
      operationId: crypto.randomUUID(),
      action: "buy-spellbook",
      confirmed: true,
    };
    const books = await Promise.all([
      casts.wizardAction(owner.token, campaign.id, purchaseBook, now),
      casts.wizardAction(owner.token, campaign.id, purchaseBook, now),
    ]);
    expect(books[0]).toMatchObject({
      revision: 11,
      wallet: { gp: 50 },
      wizard: { books: expect.arrayContaining([{ id: purchaseBook.operationId, entries: [] }]) },
    });
    expect(books[1]).toEqual(books[0]);
    const backupBook = {
      ...purchaseBook,
      expectedRevision: 11,
      operationId: crypto.randomUUID(),
      action: "duplicate-spell",
      copySpellId: wizDef.id,
      bookId: purchaseBook.operationId,
      studyHours: 24,
    };
    const backups = await Promise.all([
      casts.wizardAction(owner.token, campaign.id, backupBook, now),
      casts.wizardAction(owner.token, campaign.id, backupBook, now),
    ]);
    expect(backups[0]).toMatchObject({
      revision: 12,
      wallet: { gp: 0 },
      wizard: {
        books: expect.arrayContaining([
          { id: purchaseBook.operationId, entries: [{ spellId: wizDef.id, level: 1 }] },
        ]),
      },
    });
    expect(backups[1]).toEqual(backups[0]);
    const loseBook = {
      ...purchaseBook,
      expectedRevision: 12,
      operationId: crypto.randomUUID(),
      action: "lose-spellbook",
      bookId: wizStart.operationId,
    };
    expect(await casts.wizardAction(owner.token, campaign.id, loseBook, now)).toMatchObject({
      revision: 13,
    });
    expect(
      await sql("SELECT id FROM character_inventory WHERE id=?").bind(wizStart.operationId).first(),
    ).toBeNull();
    const nextPrep = { ...prepWizard, day: 2, expectedRevision: 13, preparations: [] };
    expect(
      await casts.prepare(owner.token, campaign.id, { ...nextPrep, authorizeOnly: true }, now),
    ).toMatchObject({ revision: 14 });
    expect(
      await casts.prepare(
        player.token,
        campaign.id,
        {
          ...nextPrep,
          expectedRevision: 14,
          preparations: [{ spellId: wizCopyDef.id, level: 1, slotLevel: 1, count: 1 }],
        },
        now,
      ),
    ).toBeNull();
    expect(
      await casts.prepare(
        player.token,
        campaign.id,
        {
          ...nextPrep,
          expectedRevision: 14,
          preparations: [{ spellId: wizDef.id, level: 1, slotLevel: 1, count: 1 }],
        },
        now,
      ),
    ).toMatchObject({ revision: 15 });

    const savant = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "School Savant fixture" },
      now,
    );
    if (!savant) throw Error("savant fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        savant.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, int: 18, con: 12 },
          details: {
            identity: { creatureTypeId: "humanoid", alignment: "ng" },
            combat: { armorClass: {}, hitPoints: { current: 10, maximum: 10 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const savantStart = {
      ...wizStart,
      characterId: savant.id,
      operationId: crypto.randomUUID(),
      wizardVariant: "school-savant",
    };
    expect(await casts.wizardAction(owner.token, campaign.id, savantStart, now)).toMatchObject({
      revision: 3,
      wizard: { variant: "school-savant", prohibitedSchools: ["illusion", "necromancy"] },
    });
    expect(
      await casts.prepare(owner.token, campaign.id, { ...wizLearn, characterId: savant.id }, now),
    ).toMatchObject({ revision: 4 });
    const savantPrep = { ...wizPrep, characterId: savant.id, expectedRevision: 4 };
    expect(await casts.prepare(owner.token, campaign.id, savantPrep, now)).toMatchObject({
      revision: 5,
      authorized: true,
    });
    expect(
      await casts.prepare(
        player.token,
        campaign.id,
        {
          ...savantPrep,
          expectedRevision: 5,
          authorizeOnly: undefined,
          preparations: [
            { spellId: wizDef.id, level: 1, slotLevel: 1, count: 2, specialistSlot: true },
          ],
        },
        now,
      ),
    ).toMatchObject({ revision: 6 });
    const savantCast = {
      ...wizCast,
      operationId: crypto.randomUUID(),
      casterId: savant.id,
      targetId: savant.id,
      casterRevision: 6,
      targetRevision: 6,
      shareCompanion: undefined,
    };
    const savantCasts = await Promise.all([
      casts.cast(owner.token, campaign.id, savantCast, now),
      casts.cast(owner.token, campaign.id, savantCast, now),
    ]);
    expect(savantCasts[0]).toMatchObject({
      casterRevision: 7,
      slotsUsed: 1,
      specialistSlotUsed: true,
    });
    expect(savantCasts[1]).toEqual(savantCasts[0]);
    expect(
      await casts.cast(
        owner.token,
        campaign.id,
        { ...savantCast, operationId: crypto.randomUUID(), casterRevision: 7, targetRevision: 7 },
        now,
      ),
    ).toMatchObject({ casterRevision: 8, slotsUsed: 2, specialistSlotUsed: true });
    expect(
      await casts.cast(
        owner.token,
        campaign.id,
        { ...savantCast, operationId: crypto.randomUUID(), casterRevision: 8, targetRevision: 8 },
        now,
      ),
    ).toBeNull();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?").bind(wizDef.id).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?").bind(wizCopyDef.id).run();
    const psionHero = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Psion class fixture" },
      now,
    );
    if (!psionHero) throw Error("psion fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        psionHero.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, int: 18, con: 14 },
          details: { identity: { languages: ["common"] } },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const psionStore = createCampaignSpellStore(binding, () => 12);
    const psionAdvance = {
      operationId: crypto.randomUUID(),
      characterId: psionHero.id,
      expectedBranch: 0,
      expectedRevision: 2,
      action: "advance",
      discipline: "psychometabolism",
    };
    expect(await psionStore.psionAction(player.token, campaign.id, psionAdvance, now)).toBeNull();
    const psionPair = await Promise.all([
      psionStore.psionAction(owner.token, campaign.id, psionAdvance, now),
      psionStore.psionAction(owner.token, campaign.id, psionAdvance, now),
    ]);
    expect(psionPair[0]).toMatchObject({
      revision: 3,
      psion: { level: 1, discipline: "psychometabolism" },
    });
    expect(psionPair[1]).toEqual(psionPair[0]);
    const psionFeat = {
      ...psionAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: 3,
      action: "choose-feat",
      bonusLevel: 1,
      featId: "psicrystal-affinity",
    };
    expect(await psionStore.psionAction(owner.token, campaign.id, psionFeat, now)).toMatchObject({
      revision: 4,
    });
    const crystal = {
      ...psionAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: 4,
      action: "create-crystal",
      personality: "hero",
      language: "common",
    };
    expect(await psionStore.psionAction(owner.token, campaign.id, crystal, now)).toMatchObject({
      revision: 5,
      psion: { psicrystal: { personality: "hero" } },
    });
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: psionHero.id, amount: 10000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    let psionRev = 6;
    for (let i = 2; i <= 5; i++)
      expect(
        await psionStore.psionAction(
          owner.token,
          campaign.id,
          { ...psionAdvance, operationId: crypto.randomUUID(), expectedRevision: psionRev },
          now,
        ),
      ).toMatchObject({ revision: ++psionRev, psion: { level: i } });
    const psionLearn = {
      ...psionAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: psionRev,
      action: "learn",
      powerIds: ["srd35-power-body-adjustment"],
    };
    expect(await psionStore.psionAction(owner.token, campaign.id, psionLearn, now)).toMatchObject({
      revision: ++psionRev,
    });
    const manifest = {
      ...psionAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: psionRev,
      action: "manifest",
      powerId: "srd35-power-body-adjustment",
      points: 5,
      confirmed: true,
    };
    const manifestations = await Promise.all([
      psionStore.psionAction(owner.token, campaign.id, manifest, now),
      psionStore.psionAction(owner.token, campaign.id, manifest, now),
    ]);
    expect(manifestations[0]).toMatchObject({ revision: ++psionRev });
    expect(manifestations[1]).toEqual(manifestations[0]);
    const psionSaved = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    if (!psionSaved || psionSaved.sheet.system !== CampaignSystem.Dnd35) throw Error("psion saved");
    expect(psionSaved.sheet.details?.psionics?.currentPowerPoints).toBe(30);
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        psionHero.id,
        psionRev,
        {
          ...psionSaved.sheet,
          details: {
            ...psionSaved.sheet.details,
            psionics: { ...psionSaved.sheet.details?.psionics, currentPowerPoints: 35 },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    const crystalCall = async (action: string, extra: Record<string, unknown> = {}) =>
      psionStore.psionAction(
        owner.token,
        campaign.id,
        {
          ...psionAdvance,
          operationId: crypto.randomUUID(),
          expectedRevision: psionRev,
          action,
          confirmed: true,
          ...extra,
        },
        now,
      );
    expect(
      await crystalCall("choose-feat", { featId: "psicrystal-containment", bonusLevel: 5 }),
    ).toMatchObject({ revision: ++psionRev });
    expect(
      await crystalCall("learn", {
        powerIds: ["srd35-power-dissipating-touch", "srd35-power-vigor", "srd35-power-mind-thrust"],
      }),
    ).toMatchObject({ revision: ++psionRev });
    expect(await crystalCall("crystal-propel")).toMatchObject({ revision: ++psionRev });
    const crystalFocus = {
      ...psionAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: psionRev,
      action: "crystal-focus",
      confirmed: true,
    };
    const crystalDiceStore = createCampaignSpellStore(binding, (sides) => sides);
    const crystalFocusPair = await Promise.all([
      crystalDiceStore.psionAction(owner.token, campaign.id, crystalFocus, now),
      crystalDiceStore.psionAction(owner.token, campaign.id, crystalFocus, now),
    ]);
    expect(crystalFocusPair[0]).toMatchObject({
      revision: ++psionRev,
      psion: { psicrystal: { focus: true } },
    });
    expect(crystalFocusPair[1]).toEqual(crystalFocusPair[0]);
    expect(await crystalCall("crystal-spend-focus", { dc: 15 })).toMatchObject({
      revision: ++psionRev,
      psion: { psicrystal: { focus: false, lastSkill: { roll: 15 } } },
    });
    const crystalPrior = await barbClock.current(owner.token, campaign.id, now);
    if (!crystalPrior) throw Error("crystal prior");
    const crystalTarget = await store.readSheet(player.token, campaign.id, figTarget.id, now);
    if (!crystalTarget) throw Error("crystal target");
    let crystalClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => (++n === 1 ? 20 : 1);
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: crystalPrior.version,
        participants: [
          { characterId: psionHero.id, sheetRevision: psionRev },
          { characterId: figTarget.id, sheetRevision: crystalTarget.revision },
        ],
      },
      now,
    );
    if (!crystalClock) throw Error("crystal encounter");
    if (crystalClock.order[crystalClock.turn].characterId !== psionHero.id) {
      crystalClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: crystalClock.version,
          action: "advance",
        },
        now,
      );
      if (!crystalClock || crystalClock.order[crystalClock.turn].characterId !== psionHero.id)
        throw Error("crystal turn");
    }
    const clockFields = {
      encounterId: crystalClock.encounterId,
      encounterVersion: crystalClock.version,
    };
    expect(await crystalCall("crystal-touch-charge", { ...clockFields, points: 2 })).toMatchObject({
      revision: ++psionRev,
      psion: { psicrystal: { heldTouch: { points: 2 } } },
    });
    for (let n = 0; n < 2; n++) {
      crystalClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: crystalClock.version,
          action: "advance",
        },
        now,
      );
      if (!crystalClock) throw Error("advance crystal");
    }
    const afterTarget = await store.readSheet(player.token, campaign.id, figTarget.id, now);
    if (!afterTarget) throw Error("missing target");
    const crystalDelivery = {
      operationId: crypto.randomUUID(),
      characterId: psionHero.id,
      targetId: figTarget.id,
      expectedRevision: psionRev,
      targetRevision: afterTarget.revision,
      expectedBranch: 0,
      encounterId: crystalClock.encounterId,
      encounterVersion: crystalClock.version,
      mode: "touch",
      confirmed: true,
      distanceFeet: 0,
    };
    expect(
      await crystalDiceStore.crystalDelivery(outsider.token, campaign.id, crystalDelivery, now),
    ).toBeNull();
    const deliveredCrystal = await Promise.all([
      crystalDiceStore.crystalDelivery(owner.token, campaign.id, crystalDelivery, now),
      crystalDiceStore.crystalDelivery(owner.token, campaign.id, crystalDelivery, now),
    ]);
    expect(deliveredCrystal[0]).toMatchObject({
      revision: ++psionRev,
      hit: true,
      damage: 12,
      targetRevision: afterTarget.revision + 1,
    });
    expect(deliveredCrystal[1]).toEqual(deliveredCrystal[0]);
    const crystalAfter = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    if (!crystalAfter || crystalAfter.sheet.system !== CampaignSystem.Dnd35)
      throw Error("crystal saved");
    expect(crystalAfter.sheet.details?.psionics?.currentPowerPoints).toBe(28);
    expect(crystalAfter.sheet.details?.psion?.psicrystal?.heldTouch).toBeUndefined();
    const mindThrust = {
      operationId: crypto.randomUUID(),
      characterId: psionHero.id,
      targetId: figTarget.id,
      expectedRevision: psionRev,
      targetRevision: afterTarget.revision + 1,
      expectedBranch: 0,
      encounterId: crystalClock.encounterId,
      encounterVersion: crystalClock.version,
      confirmed: true,
      powerId: "srd35-power-mind-thrust",
      points: 3,
      distanceFeet: 10,
      lineOfSight: true,
    };
    const mindPair = await Promise.all([
      crystalDiceStore.targetedPower(owner.token, campaign.id, mindThrust, now),
      crystalDiceStore.targetedPower(owner.token, campaign.id, mindThrust, now),
    ]);
    expect(mindPair[0]).toMatchObject({
      revision: ++psionRev,
      pointsSpent: 3,
      damage: 0,
      save: { success: true },
    });
    expect(mindPair[1]).toEqual(mindPair[0]);
    const afterMind = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    if (!afterMind || afterMind.sheet.system !== CampaignSystem.Dnd35)
      throw Error("mind thrust saved");
    expect(afterMind.sheet.details?.psionics?.currentPowerPoints).toBe(25);
    const dorjeDef = {
      ...crystalDef,
      id: "fixture-crafted-dorje",
      name: "Crafted Mind Thrust Dorje",
      data: { category: "dorje", price: { amount: 2250, denomination: "gp" }, maximumCharges: 50 },
      extension: {
        dnd35PsionicCraftRecipe: {
          category: "dorje",
          marketCopper: 225000,
          minimumManifester: 3,
          capacity: 50,
          powers: [{ id: "srd35-power-mind-thrust", level: 1, points: 3 }],
        },
      },
    };
    await createD20CatalogStore(binding).publish(dorjeDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", dorjeDef.id, dorjeDef.name).run();
    const dorjeId = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      dorjeId,
      psionHero.id,
      dorjeDef.id,
    ).run();
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...afterMind.sheet,
        details: {
          ...afterMind.sheet.details,
          equipment: { equipped: [{ slot: "hand", inventoryEntryId: dorjeId }] },
          psionicItems: [
            {
              inventoryEntryId: dorjeId,
              itemId: dorjeDef.id,
              category: "dorje",
              capacity: 50,
              remaining: 2,
            },
          ],
        },
      }),
      psionHero.id,
    ).run();
    for (let n = 0; n < 2; n++) {
      crystalClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: crystalClock.version,
          action: "advance",
        },
        now,
      );
      if (!crystalClock) throw Error("dorje turn");
    }
    const useDorje = {
      ...mindThrust,
      operationId: crypto.randomUUID(),
      expectedRevision: psionRev,
      encounterVersion: crystalClock.version,
      storedInventoryEntryId: dorjeId,
    };
    const dorjePair = await Promise.all([
      crystalDiceStore.targetedPower(owner.token, campaign.id, useDorje, now),
      crystalDiceStore.targetedPower(owner.token, campaign.id, useDorje, now),
    ]);
    expect(dorjePair[0]).toMatchObject({
      revision: ++psionRev,
      pointsSpent: 0,
      itemChargesSpent: 1,
      damage: 0,
    });
    expect(dorjePair[1]).toEqual(dorjePair[0]);
    expect(await store.readSheet(player.token, campaign.id, psionHero.id, now)).toMatchObject({
      revision: psionRev,
      sheet: {
        details: { psionics: { currentPowerPoints: 25 }, psionicItems: [{ remaining: 1 }] },
      },
    });

    const trainedDorjeBefore = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    if (!trainedDorjeBefore || trainedDorjeBefore.sheet.system !== CampaignSystem.Dnd35)
      throw Error("trained dorje fixture");
    for (let i = 0; i < 2; i++) {
      crystalClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: crystalClock.version,
          action: "advance",
        },
        now,
      );
      if (!crystalClock) throw Error("trained dorje turn");
    }
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...trainedDorjeBefore.sheet,
        skillRankHalves: [{ skillId: "use-psionic-device", halves: 8 }],
        details: {
          ...trainedDorjeBefore.sheet.details,
          psion: undefined,
          psionics: undefined,
          advancement: undefined,
        },
      }),
      psionHero.id,
    ).run();
    const deviceUse = {
      ...useDorje,
      operationId: crypto.randomUUID(),
      expectedRevision: psionRev,
      encounterVersion: crystalClock.version,
      usePsionicDevice: true,
      gameMinute: 30,
    };
    const deviceRollStore = createCampaignSpellStore(binding, (n) => (n === 20 ? 20 : n));
    const devicePair = await Promise.all([
      deviceRollStore.targetedPower(owner.token, campaign.id, deviceUse, now),
      deviceRollStore.targetedPower(owner.token, campaign.id, deviceUse, now),
    ]);
    expect(devicePair[0]).toMatchObject({
      revision: ++psionRev,
      itemChargesSpent: 1,
      deviceCheck: { success: true, dc: 20 },
    });
    expect(devicePair[1]).toEqual(devicePair[0]);
    expect(await store.readSheet(player.token, campaign.id, psionHero.id, now)).toMatchObject({
      sheet: { details: { psionicItems: [{ remaining: 0 }] } },
    });
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify(trainedDorjeBefore.sheet),
      psionHero.id,
    ).run();
    const vigorDef = {
      ...dorjeDef,
      id: "fixture-crafted-vigor",
      name: "Vigor Dorje",
      extension: {
        dnd35PsionicCraftRecipe: {
          category: "dorje",
          marketCopper: 225000,
          minimumManifester: 3,
          capacity: 50,
          powers: [{ id: "srd35-power-vigor", level: 1, points: 3 }],
        },
      },
    };
    await createD20CatalogStore(binding).publish(vigorDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", vigorDef.id, vigorDef.name).run();
    const vigorEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      vigorEntry,
      psionHero.id,
      vigorDef.id,
    ).run();
    const vigorBefore = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    if (!vigorBefore || vigorBefore.sheet.system !== CampaignSystem.Dnd35)
      throw Error("vigor sheet");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...vigorBefore.sheet,
        details: {
          ...vigorBefore.sheet.details,
          equipment: { equipped: [{ slot: "hand", inventoryEntryId: vigorEntry }] },
          psionicItems: [
            ...(vigorBefore.sheet.details?.psionicItems ?? []),
            {
              inventoryEntryId: vigorEntry,
              itemId: vigorDef.id,
              category: "dorje",
              capacity: 50,
              remaining: 1,
            },
          ],
        },
      }),
      psionHero.id,
    ).run();
    for (let n = 0; n < 2; n++) {
      crystalClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: crystalClock.version,
          action: "advance",
        },
        now,
      );
      if (!crystalClock) throw Error("vigor turn");
    }
    const vigorRequest = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: psionHero.id,
      expectedRevision: psionRev,
      action: "item-vigor",
      storedInventoryEntryId: vigorEntry,
      confirmed: true,
      encounterId: crystalClock.encounterId,
      encounterVersion: crystalClock.version,
    };
    const vigorPair = await Promise.all([
      crystalDiceStore.psionAction(owner.token, campaign.id, vigorRequest, now),
      crystalDiceStore.psionAction(owner.token, campaign.id, vigorRequest, now),
    ]);
    expect(vigorPair[0]).toMatchObject({ revision: ++psionRev });
    expect(vigorPair[1]).toEqual(vigorPair[0]);
    expect(await store.readSheet(player.token, campaign.id, psionHero.id, now)).toMatchObject({
      sheet: {
        details: {
          psionics: { currentPowerPoints: 25 },
          psionicItems: [{ remaining: 1 }, { remaining: 0 }],
          combat: { hitPoints: { temporary: 15 } },
        },
      },
    });
    // A Psychic Warrior may trigger the same class-list power without knowing it.
    const warriorDorjeEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      warriorDorjeEntry,
      psionHero.id,
      vigorDef.id,
    ).run();
    for (let i = 0; i < 2; i++) {
      crystalClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: crystalClock.version,
          action: "advance",
        },
        now,
      );
      if (!crystalClock) throw Error("warrior dorje turn");
    }
    const warriorDorjeSheet = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    if (!warriorDorjeSheet || warriorDorjeSheet.sheet.system !== CampaignSystem.Dnd35)
      throw Error("warrior dorje sheet");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...warriorDorjeSheet.sheet,
        details: {
          ...warriorDorjeSheet.sheet.details,
          psion: undefined,
          psychicWarrior: { level: 1, bonusChoices: [] },
          advancement: { classLevels: [{ classId: "psychic-warrior", level: 1 }] },
          psionics: {
            ability: "wis",
            manifesterLevel: 1,
            currentPowerPoints: 0,
            maximumPowerPoints: 0,
          },
          equipment: { equipped: [{ slot: "hand", inventoryEntryId: warriorDorjeEntry }] },
          psionicItems: [
            {
              inventoryEntryId: warriorDorjeEntry,
              itemId: vigorDef.id,
              category: "dorje",
              capacity: 50,
              remaining: 1,
            },
          ],
        },
      }),
      psionHero.id,
    ).run();
    const warriorDorje = {
      ...vigorRequest,
      operationId: crypto.randomUUID(),
      expectedRevision: warriorDorjeSheet.revision,
      encounterVersion: crystalClock.version,
      storedInventoryEntryId: warriorDorjeEntry,
    };
    const warriorDorjePair = await Promise.all([
      crystalDiceStore.psionAction(owner.token, campaign.id, warriorDorje, now),
      crystalDiceStore.psionAction(owner.token, campaign.id, warriorDorje, now),
    ]);
    expect(warriorDorjePair[0]).toMatchObject({ revision: ++psionRev });
    expect(warriorDorjePair[1]).toEqual(warriorDorjePair[0]);
    expect(await store.readSheet(player.token, campaign.id, psionHero.id, now)).toMatchObject({
      sheet: {
        details: {
          psionics: { currentPowerPoints: 0 },
          psionicItems: [{ remaining: 0 }],
          combat: { hitPoints: { temporary: 15 } },
        },
      },
    });
    // The trained device path also works for self-targeted Vigor. A failed natural
    // one locks this exact item for a day without charging it or increasing HP.
    for (let i = 0; i < 2; i++) {
      crystalClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: crystalClock.version,
          action: "advance",
        },
        now,
      );
      if (!crystalClock) throw Error("device vigor turn");
    }
    const deviceVigorSheet = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    if (!deviceVigorSheet || deviceVigorSheet.sheet.system !== CampaignSystem.Dnd35)
      throw Error("device vigor fixture");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...deviceVigorSheet.sheet,
        skillRankHalves: [{ skillId: "use-psionic-device", halves: 8 }],
        details: {
          ...deviceVigorSheet.sheet.details,
          psychicWarrior: undefined,
          psionics: undefined,
          advancement: undefined,
          equipment: { equipped: [{ slot: "hand", inventoryEntryId: warriorDorjeEntry }] },
          psionicItems: [
            {
              inventoryEntryId: warriorDorjeEntry,
              itemId: vigorDef.id,
              category: "dorje",
              capacity: 50,
              remaining: 1,
            },
          ],
        },
      }),
      psionHero.id,
    ).run();
    const failVigor = {
      ...warriorDorje,
      operationId: crypto.randomUUID(),
      expectedRevision: psionRev,
      encounterVersion: crystalClock.version,
      usePsionicDevice: true,
      gameMinute: 30,
    };
    const failVigorStore = createCampaignSpellStore(binding, () => 1);
    const failVigorPair = await Promise.all([
      failVigorStore.psionAction(owner.token, campaign.id, failVigor, now),
      failVigorStore.psionAction(owner.token, campaign.id, failVigor, now),
    ]);
    expect(failVigorPair[0]).toMatchObject({
      revision: ++psionRev,
      deviceCheck: { success: false, roll: 1, dc: 20 },
    });
    expect(failVigorPair[1]).toEqual(failVigorPair[0]);
    expect(await store.readSheet(player.token, campaign.id, psionHero.id, now)).toMatchObject({
      sheet: { details: { psionicItems: [{ remaining: 1, deviceLockedUntilMinute: 1470 }] } },
    });
    // Preserve original fixture revisions for subsequent scenarios.
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify(vigorBefore.sheet),
      psionHero.id,
    ).run();
    expect(
      await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: crystalClock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });

    // Targeted manifestation provokes a nearby enemy, fails concentration,
    // spends points once, and does not damage the chosen target.
    const provPsiBefore = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    const provPsiEnemy = await store.readSheet(player.token, campaign.id, figTarget.id, now);
    if (
      !provPsiBefore ||
      provPsiBefore.sheet.system !== CampaignSystem.Dnd35 ||
      !provPsiEnemy ||
      provPsiEnemy.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("psionic reaction fixture");
    const provPrior = await barbClock.current(owner.token, campaign.id, now);
    if (!provPrior) throw Error("psionic reaction prior");
    let provClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => [20, 1][n++ % 2];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: provPrior.version,
        participants: [
          { characterId: psionHero.id, sheetRevision: provPsiBefore.revision },
          { characterId: figTarget.id, sheetRevision: provPsiEnemy.revision },
        ],
      },
      now,
    );
    if (!provClock) throw Error("psionic reaction encounter");
    for (let i = 0; i < 2 && provClock.order[provClock.turn].characterId !== psionHero.id; i++) {
      provClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: provClock.version,
          action: "advance",
        },
        now,
      );
      if (!provClock) throw Error("psionic reaction turn");
    }
    // Combat Reflexes lets a flat-footed foe threaten in round one.
    const provId = provClock.encounterId;
    const fixtureWrite = (id: string, sheet: unknown) =>
      sql(
        "UPDATE character_sheets SET sheet=? WHERE character_id=?",
        JSON.stringify(sheet),
        id,
      ).run();
    await fixtureWrite(psionHero.id, {
      ...provPsiBefore.sheet,
      details: {
        ...provPsiBefore.sheet.details,
        featContext: { tacticalPosition: { encounterId: provId, side: "party", x: 0, y: 0 } },
        combat: {
          ...provPsiBefore.sheet.details?.combat,
          armorClass: {},
          hitPoints: { current: 100, maximum: 100 },
        },
      },
    });
    await fixtureWrite(figTarget.id, {
      ...provPsiEnemy.sheet,
      details: {
        ...provPsiEnemy.sheet.details,
        conditions: [],
        feats: [{ featId: "combat-reflexes" }],
        featContext: { tacticalPosition: { encounterId: provId, side: "enemy", x: 1, y: 0 } },
        combat: {
          ...provPsiEnemy.sheet.details?.combat,
          attacks: [
            {
              id: "claw",
              label: "Claw",
              mode: "natural",
              damage: "1d6+15",
              damageType: ["slashing"],
              attackBonuses: [30],
            },
          ],
        },
      },
    });
    const provPower = {
      ...mindThrust,
      operationId: crypto.randomUUID(),
      expectedRevision: provPsiBefore.revision,
      targetRevision: provPsiEnemy.revision,
      encounterId: provId,
      encounterVersion: provClock.version,
      distanceFeet: 5,
    };
    const psiReactionPair = await Promise.all([
      crystalDiceStore.targetedPower(owner.token, campaign.id, provPower, now),
      crystalDiceStore.targetedPower(owner.token, campaign.id, provPower, now),
    ]);
    expect(psiReactionPair[0]).toMatchObject({
      revision: ++psionRev,
      pointsSpent: 3,
      damage: 0,
      interrupted: true,
      provoked: [{ characterId: figTarget.id, hit: true, damage: 42 }],
    });
    expect(psiReactionPair[1]).toEqual(psiReactionPair[0]);
    expect(await store.readSheet(player.token, campaign.id, psionHero.id, now)).toMatchObject({
      revision: psionRev,
      sheet: {
        details: { psionics: { currentPowerPoints: 22 }, combat: { hitPoints: { current: 58 } } },
      },
    });
    const grappleBefore = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    if (!grappleBefore || grappleBefore.sheet.system !== CampaignSystem.Dnd35)
      throw Error("grapple fixture");
    await fixtureWrite(psionHero.id, {
      ...grappleBefore.sheet,
      details: {
        ...grappleBefore.sheet.details,
        conditions: [{ conditionId: "grappling" }],
        feats: [...(grappleBefore.sheet.details?.feats ?? []), { featId: "combat-manifestation" }],
        combat: {
          ...grappleBefore.sheet.details?.combat,
          hitPoints: { current: 58, maximum: 100 },
        },
      },
    });
    for (let n = 0; n < 2; n++) {
      provClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: provClock.version,
          action: "advance",
        },
        now,
      );
      if (!provClock) throw Error("grapple turn");
    }
    const grappleCaster = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    const grappleEnemy = await store.readSheet(player.token, campaign.id, figTarget.id, now);
    if (!grappleCaster || !grappleEnemy) throw Error("grapple read");
    psionRev = grappleCaster.revision;
    const grappleAction = {
      ...provPower,
      operationId: crypto.randomUUID(),
      expectedRevision: psionRev,
      targetRevision: grappleEnemy.revision,
      encounterVersion: provClock.version,
    };
    const grapplePair = await Promise.all([
      crystalDiceStore.targetedPower(owner.token, campaign.id, grappleAction, now),
      crystalDiceStore.targetedPower(owner.token, campaign.id, grappleAction, now),
    ]);
    expect(grapplePair[0]).toMatchObject({ revision: ++psionRev, pointsSpent: 3, damage: 0 });
    expect(grapplePair[1]).toEqual(grapplePair[0]);
    expect(await store.readSheet(player.token, campaign.id, psionHero.id, now)).toMatchObject({
      sheet: {
        details: { psionics: { currentPowerPoints: 19 }, combat: { hitPoints: { current: 58 } } },
      },
    });
    expect(
      await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: provClock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });
    // Reset synthetic fixture content for the independent chain scenario.
    await fixtureWrite(psionHero.id, provPsiBefore.sheet);
    await fixtureWrite(figTarget.id, provPsiEnemy.sheet);
    // A fresh encounter verifies both secondary damage and the focus charge.
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: psionHero.id, amount: 35000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    psionRev++;
    for (let n = 6; n <= 10; n++)
      expect(await crystalCall("advance")).toMatchObject({ revision: ++psionRev });
    expect(
      await crystalCall("choose-feat", { featId: "chain-power", bonusLevel: 10 }),
    ).toMatchObject({ revision: ++psionRev });
    expect(await crystalCall("learn", { powerIds: ["srd35-power-energy-ray"] })).toMatchObject({
      revision: ++psionRev,
    });
    const focusChain = await crystalDiceStore.skillAction(
      owner.token,
      campaign.id,
      {
        ...specialized,
        operationId: crypto.randomUUID(),
        characterId: psionHero.id,
        expectedRevision: psionRev,
        skillId: "concentration",
        task: "gain-psionic-focus",
        mode: "roll",
      },
      now,
    );
    expect(focusChain).toMatchObject({ characterRevision: ++psionRev, psionicFocus: true });
    const arcTarget = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Chain Power secondary" },
      now,
    );
    if (!arcTarget) throw Error("chain target");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        arcTarget.id,
        1,
        {
          ...base,
          details: { combat: { hitPoints: { current: 40, maximum: 40 }, armorClass: {} } },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const primaryChain = await store.readSheet(player.token, campaign.id, figTarget.id, now);
    const chainPrior = await barbClock.current(owner.token, campaign.id, now);
    if (!primaryChain || !chainPrior) throw Error("chain setup");
    let chainClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => [20, 10, 1][n++ % 3];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: chainPrior.version,
        participants: [
          { characterId: psionHero.id, sheetRevision: psionRev },
          { characterId: figTarget.id, sheetRevision: primaryChain.revision },
          { characterId: arcTarget.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!chainClock) throw Error("chain clock");
    for (let k = 0; k < 3 && chainClock.order[chainClock.turn].characterId !== psionHero.id; k++) {
      chainClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: chainClock.version,
          action: "advance",
        },
        now,
      );
      if (!chainClock) throw Error("chain turn");
    }
    const chainRequest = {
      ...mindThrust,
      operationId: crypto.randomUUID(),
      expectedRevision: psionRev,
      targetRevision: primaryChain.revision,
      encounterId: chainClock.encounterId,
      encounterVersion: chainClock.version,
      powerId: "srd35-power-energy-ray",
      points: 3,
      energy: "fire",
      chain: [{ characterId: arcTarget.id, revision: 2, distanceFeet: 10 }],
    };
    const chainReplay = await Promise.all([
      crystalDiceStore.targetedPower(owner.token, campaign.id, chainRequest, now),
      crystalDiceStore.targetedPower(owner.token, campaign.id, chainRequest, now),
    ]);
    expect(chainReplay[0]).toMatchObject({
      revision: ++psionRev,
      damage: 21,
      pointsSpent: 9,
      secondary: [{ characterId: arcTarget.id, damage: 10, revision: 3 }],
    });
    expect(chainReplay[1]).toEqual(chainReplay[0]);
    expect(await store.readSheet(player.token, campaign.id, arcTarget.id, now)).toMatchObject({
      sheet: { details: { combat: { hitPoints: { current: 30 } } } },
    });
    expect(
      await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: chainClock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });

    const delayedBefore = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    const delayedEnemy = await store.readSheet(player.token, campaign.id, figTarget.id, now);
    const delayedPrior = await barbClock.current(owner.token, campaign.id, now);
    if (
      !delayedBefore ||
      delayedBefore.sheet.system !== CampaignSystem.Dnd35 ||
      !delayedEnemy ||
      !delayedPrior
    )
      throw Error("delay fixture");
    await fixtureWrite(psionHero.id, {
      ...delayedBefore.sheet,
      details: {
        ...delayedBefore.sheet.details,
        feats: [...(delayedBefore.sheet.details?.feats ?? []), { featId: "delay-power" }],
        psionics: { ...delayedBefore.sheet.details?.psionics, psionicFocus: true },
        combat: {
          ...delayedBefore.sheet.details?.combat,
          hitPoints: { current: 10, maximum: 100 },
        },
      },
    });
    await fixtureWrite(figTarget.id, {
      ...delayedEnemy.sheet,
      details: {
        ...delayedEnemy.sheet.details,
        combat: {
          ...delayedEnemy.sheet.details?.combat,
          hitPoints: { current: 100, maximum: 100 },
        },
        conditions: [],
      },
    });
    let delayClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => [20, 1][n++ % 2];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: delayedPrior.version,
        participants: [
          { characterId: psionHero.id, sheetRevision: delayedBefore.revision },
          { characterId: figTarget.id, sheetRevision: delayedEnemy.revision },
        ],
      },
      now,
    );
    if (!delayClock) throw Error("delay clock");
    if (delayClock.order[delayClock.turn].characterId !== psionHero.id) {
      delayClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: delayClock.version,
          action: "advance",
        },
        now,
      );
      if (!delayClock) throw Error("delay turn");
    }
    const delayRequest = {
      ...psionAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: delayedBefore.revision,
      action: "delay-personal-power",
      powerId: "srd35-power-body-adjustment",
      points: 7,
      confirmed: true,
      delayTrigger: "automatic",
      encounterId: delayClock.encounterId,
      encounterVersion: delayClock.version,
    };
    const delayedPair = await Promise.all([
      crystalDiceStore.psionAction(owner.token, campaign.id, delayRequest, now),
      crystalDiceStore.psionAction(owner.token, campaign.id, delayRequest, now),
    ]);
    expect(delayedPair[0]).toMatchObject({ revision: delayedBefore.revision + 1 });
    expect(delayedPair[1]).toEqual(delayedPair[0]);
    expect(await store.readSheet(player.token, campaign.id, psionHero.id, now)).toMatchObject({
      sheet: {
        details: {
          combat: { hitPoints: { current: 10 } },
          psionics: {
            psionicFocus: false,
            delayedPowers: [{ id: delayRequest.operationId, releaseRound: 6 }],
          },
        },
      },
    });
    expect(
      await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: delayClock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });
    const carriedDelay = await store.readSheet(player.token, campaign.id, psionHero.id, now);
    if (!carriedDelay) throw Error("delayed carry");
    expect(carriedDelay).toMatchObject({
      sheet: {
        details: {
          combat: { hitPoints: { current: 10 } },
          psionics: { delayedPowers: [{ releaseRound: 5 }] },
        },
      },
    });
    const delayedElapsed = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: psionHero.id,
      expectedRevision: carriedDelay.revision,
      action: "advance-time",
      elapsedRounds: 5,
      confirmed: true,
    };
    const delayElapsedPair = await Promise.all([
      casts.alchemyResolve(owner.token, campaign.id, delayedElapsed, now),
      casts.alchemyResolve(owner.token, campaign.id, delayedElapsed, now),
    ]);
    expect(delayElapsedPair[0]).toMatchObject({ elapsedRounds: 5 });
    expect(delayElapsedPair[1]).toEqual(delayElapsedPair[0]);
    expect(await store.readSheet(player.token, campaign.id, psionHero.id, now)).toMatchObject({
      sheet: {
        details: { combat: { hitPoints: { current: 22 } }, psionics: { delayedPowers: [] } },
      },
    });

    // The shaper is a separately advanced actual class, not a forged sheet.
    const shaper = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Astral construct fixture" },
      now,
    );
    if (!shaper) throw Error("shaper");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        shaper.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, int: 18 },
          details: { identity: { languages: ["common"] } },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const shaperCmd = { ...psionAdvance, characterId: shaper.id, discipline: "metacreativity" };
    let shaperRevision = 2;
    const shaperAct = (action: string, extra: Record<string, unknown> = {}) =>
      crystalDiceStore.psionAction(
        owner.token,
        campaign.id,
        {
          ...shaperCmd,
          operationId: crypto.randomUUID(),
          expectedRevision: shaperRevision,
          action,
          confirmed: true,
          ...extra,
        },
        now,
      );
    expect(await shaperAct("advance")).toMatchObject({ revision: ++shaperRevision });
    expect(await shaperAct("learn", { powerIds: ["srd35-power-astral-construct"] })).toMatchObject({
      revision: ++shaperRevision,
    });
    expect(
      await shaperAct("choose-feat", { bonusLevel: 1, featId: "boost-construct" }),
    ).toMatchObject({ revision: ++shaperRevision });
    const oldClock = await barbClock.current(owner.token, campaign.id, now);
    const astralTarget = await store.readSheet(player.token, campaign.id, arcTarget.id, now);
    const secondAstralTarget = await store.readSheet(player.token, campaign.id, figTarget.id, now);
    if (!oldClock || !astralTarget || !secondAstralTarget) throw Error("astral setup");
    let astralClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => [20, 10, 1][n++ % 3];
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: oldClock.version,
        participants: [
          { characterId: shaper.id, sheetRevision: shaperRevision },
          { characterId: arcTarget.id, sheetRevision: astralTarget.revision },
          { characterId: figTarget.id, sheetRevision: secondAstralTarget.revision },
        ],
      },
      now,
    );
    if (!astralClock) throw Error("astral clock");
    for (let i = 0; i < 3 && astralClock.order[astralClock.turn].characterId !== shaper.id; i++) {
      astralClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: astralClock.version,
          action: "advance",
        },
        now,
      );
      if (!astralClock) throw Error("astral turn");
    }
    const crownDef = {
      ...crystalDef,
      id: "fixture-crafted-crown",
      name: "Fixture astral crown",
      data: { category: "psicrown", price: { amount: 47250, denomination: "gp" } },
      extension: {
        dnd35PsionicCraftRecipe: {
          category: "psicrown",
          marketCopper: 4725000,
          minimumManifester: 18,
          capacity: 900,
          powers: [{ id: "srd35-power-astral-construct", level: 1, points: 17 }],
        },
      },
    };
    await createD20CatalogStore(binding).publish(crownDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", crownDef.id, crownDef.name).run();
    const crownEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      crownEntry,
      shaper.id,
      crownDef.id,
    ).run();
    const crownBefore = await store.readSheet(player.token, campaign.id, shaper.id, now);
    if (!crownBefore || crownBefore.sheet.system !== CampaignSystem.Dnd35)
      throw Error("crown sheet");
    await fixtureWrite(shaper.id, {
      ...crownBefore.sheet,
      details: {
        ...crownBefore.sheet.details,
        equipment: { equipped: [{ slot: "head", inventoryEntryId: crownEntry }] },
        psionicItems: [
          {
            inventoryEntryId: crownEntry,
            itemId: crownDef.id,
            category: "psicrown",
            capacity: 900,
            remaining: 900,
          },
        ],
      },
    });
    const crownUse = {
      ...shaperCmd,
      operationId: crypto.randomUUID(),
      expectedRevision: shaperRevision,
      action: "astral-construct",
      confirmed: true,
      points: 3,
      distanceFeet: 10,
      astralChoices: [{ menu: "a", ability: "buff" }],
      encounterId: astralClock.encounterId,
      encounterVersion: astralClock.version,
      storedInventoryEntryId: crownEntry,
    };
    const crownPair = await Promise.all([
      crystalDiceStore.psionAction(owner.token, campaign.id, crownUse, now),
      crystalDiceStore.psionAction(owner.token, campaign.id, crownUse, now),
    ]);
    expect(crownPair[0]).toMatchObject({ revision: ++shaperRevision });
    expect(crownPair[1]).toEqual(crownPair[0]);
    expect(await store.readSheet(player.token, campaign.id, shaper.id, now)).toMatchObject({
      sheet: {
        details: {
          psionics: { currentPowerPoints: 4 },
          psionicItems: [{ remaining: 897 }],
          summonedCreatures: [{ summonId: crownUse.operationId, astral: { level: 2 } }],
        },
      },
    });
    // A trained non-manifester uses the crown through the same protected action.
    for (let i = 0; i < 3; i++) {
      astralClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: astralClock.version,
          action: "advance",
        },
        now,
      );
      if (!astralClock) throw Error("trained crown turn");
    }
    const trainedCrownSheet = await store.readSheet(player.token, campaign.id, shaper.id, now);
    if (!trainedCrownSheet || trainedCrownSheet.sheet.system !== CampaignSystem.Dnd35)
      throw Error("trained crown fixture");
    await fixtureWrite(shaper.id, {
      ...trainedCrownSheet.sheet,
      skillRankHalves: [{ skillId: "use-psionic-device", halves: 8 }],
      details: {
        ...trainedCrownSheet.sheet.details,
        psion: undefined,
        psionics: undefined,
        advancement: undefined,
      },
    });
    const trainedCrown = {
      ...crownUse,
      operationId: crypto.randomUUID(),
      expectedRevision: trainedCrownSheet.revision,
      encounterVersion: astralClock.version,
      usePsionicDevice: true,
      gameMinute: 30,
    };
    const trainedCrownStore = createCampaignSpellStore(binding, () => 20);
    const trainedCrownPair = await Promise.all([
      trainedCrownStore.psionAction(owner.token, campaign.id, trainedCrown, now),
      trainedCrownStore.psionAction(owner.token, campaign.id, trainedCrown, now),
    ]);
    shaperRevision = trainedCrownSheet.revision + 1;
    expect(trainedCrownPair[0]).toMatchObject({
      revision: shaperRevision,
      deviceCheck: { success: true, dc: 20 },
    });
    expect(trainedCrownPair[1]).toEqual(trainedCrownPair[0]);
    expect(await store.readSheet(player.token, campaign.id, shaper.id, now)).toMatchObject({
      sheet: {
        details: {
          psionicItems: [{ remaining: 894 }],
          summonedCreatures: expect.arrayContaining([
            expect.objectContaining({
              summonId: trainedCrown.operationId,
              astral: expect.objectContaining({ level: 2 }),
            }),
          ]),
        },
      },
    });
    // Reset synthetic fixture for the original boosted construct scenario.
    await fixtureWrite(shaper.id, crownBefore.sheet);
    for (let i = 0; i < 3; i++) {
      astralClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: astralClock.version,
          action: "advance",
        },
        now,
      );
      if (!astralClock) throw Error("crown turn");
    }
    const astralAction = {
      ...shaperCmd,
      operationId: crypto.randomUUID(),
      expectedRevision: shaperRevision,
      action: "astral-construct",
      confirmed: true,
      points: 1,
      distanceFeet: 10,
      astralChoices: [
        { menu: "a", ability: "buff" },
        { menu: "a", ability: "celerity" },
      ],
      boostConstruct: true,
      encounterId: astralClock.encounterId,
      encounterVersion: astralClock.version,
    };
    const astralPair = await Promise.all([
      crystalDiceStore.psionAction(owner.token, campaign.id, astralAction, now),
      crystalDiceStore.psionAction(owner.token, campaign.id, astralAction, now),
    ]);
    expect(astralPair[0]).toMatchObject({ revision: ++shaperRevision });
    expect(astralPair[1]).toEqual(astralPair[0]);
    const madeAstral = await store.readSheet(player.token, campaign.id, shaper.id, now);
    expect(madeAstral).toMatchObject({
      sheet: {
        details: {
          summonedCreatures: [
            { summonId: astralAction.operationId, hitPoints: 20, astral: { boosted: true } },
          ],
          psionics: { currentPowerPoints: 3 },
        },
      },
    });
    for (let i = 0; i < 3; i++) {
      astralClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: astralClock.version,
          action: "advance",
        },
        now,
      );
      if (!astralClock) throw Error("astral advance");
    }
    const readyAstral = await store.readSheet(player.token, campaign.id, shaper.id, now);
    if (!readyAstral) throw Error("astral ready");
    const astralStrike = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      casterId: shaper.id,
      casterRevision: readyAstral.revision,
      targetId: arcTarget.id,
      targetRevision: astralTarget.revision,
      summonId: astralAction.operationId,
      encounterId: astralClock.encounterId,
      encounterVersion: astralClock.version,
    };
    const strikePair = await Promise.all([
      crystalDiceStore.summonAttack(owner.token, campaign.id, astralStrike, now),
      crystalDiceStore.summonAttack(owner.token, campaign.id, astralStrike, now),
    ]);
    expect(strikePair[0]).toMatchObject({ damage: 14, remainingHp: 16 });
    expect(strikePair[1]).toEqual(strikePair[0]);
    // Isolated fixture: exercise a level-seven construct against two saved targets
    // independently of the real level-one summoning test above.
    const multiOwner = await store.readSheet(player.token, campaign.id, shaper.id, now);
    const firstVictim = await store.readSheet(player.token, campaign.id, arcTarget.id, now);
    const secondVictim = await store.readSheet(player.token, campaign.id, figTarget.id, now);
    if (
      !multiOwner ||
      multiOwner.sheet.system !== CampaignSystem.Dnd35 ||
      !firstVictim ||
      firstVictim.sheet.system !== CampaignSystem.Dnd35 ||
      !secondVictim ||
      secondVictim.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("multi fixture");
    const multiId = crypto.randomUUID(),
      encounterId = astralClock.encounterId;
    const writeFixture = (id: string, sheet: unknown) =>
      sql(
        "UPDATE character_sheets SET sheet=? WHERE character_id=?",
        JSON.stringify(sheet),
        id,
      ).run();
    await writeFixture(shaper.id, {
      ...multiOwner.sheet,
      details: {
        ...multiOwner.sheet.details,
        summonedCreatures: [
          {
            summonId: multiId,
            creatureId: "srd35-astral-construct-7",
            creatureRevision: 1,
            spellId: "srd35-power-astral-construct",
            encounterId,
            expiresRound: astralClock.round + 10,
            hitPoints: 101,
            maximumHitPoints: 101,
            quantity: 1,
            astral: {
              level: 7,
              choices: [{ menu: "c", ability: "energy-bolt-fire" }],
              boosted: false,
              position: { x: 0, y: 0 },
            },
          },
        ],
      },
    });
    for (const [i, v] of [firstVictim, secondVictim].entries()) {
      if (v.sheet.system !== CampaignSystem.Dnd35) throw Error("wrong edition");
      await writeFixture(i === 0 ? arcTarget.id : figTarget.id, {
        ...v.sheet,
        details: {
          ...v.sheet.details,
          conditions: [],
          featContext: { tacticalPosition: { encounterId, x: i + 1, y: 0 } },
          combat: {
            armorClass: {},
            hitPoints: { current: 100, maximum: 100 },
            savingThrows: { reflex: { base: 0 } },
          },
        },
      });
    }
    const multiRequest = {
      ...astralStrike,
      operationId: crypto.randomUUID(),
      summonId: multiId,
      casterRevision: multiOwner.revision,
      targetRevision: firstVictim.revision,
      astralMultiMode: "energy-bolt",
      astralVisible: true,
      astralAdditionalTargets: [{ characterId: figTarget.id, revision: secondVictim.revision }],
    };
    const stale = {
      ...multiRequest,
      operationId: crypto.randomUUID(),
      astralAdditionalTargets: [{ characterId: figTarget.id, revision: secondVictim.revision + 1 }],
    };
    expect(await crystalDiceStore.summonAttack(owner.token, campaign.id, stale, now)).toBeNull();
    const multiPair = await Promise.all([
      crystalDiceStore.summonAttack(owner.token, campaign.id, multiRequest, now),
      crystalDiceStore.summonAttack(owner.token, campaign.id, multiRequest, now),
    ]);
    expect(multiPair[0]).toMatchObject({
      hit: true,
      secondary: [{ characterId: figTarget.id, hit: true }],
    });
    expect(multiPair[1]).toEqual(multiPair[0]);
    expect(await store.readSheet(player.token, campaign.id, figTarget.id, now)).toMatchObject({
      revision: secondVictim.revision + 1,
    });

    // Side-aware movement: the primary Spring Attack target cannot react,
    // but a separate enemy threatens the approach and retreat. The server
    // derives that enemy from encounter sheets, not from request fields.
    const springOwner = await store.readSheet(player.token, campaign.id, shaper.id, now);
    const springTarget = await store.readSheet(player.token, campaign.id, arcTarget.id, now);
    const springEnemy = await store.readSheet(player.token, campaign.id, figTarget.id, now);
    if (
      !springOwner ||
      springOwner.sheet.system !== CampaignSystem.Dnd35 ||
      !springTarget ||
      springTarget.sheet.system !== CampaignSystem.Dnd35 ||
      !springEnemy ||
      springEnemy.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("spring fixture");
    const springId = crypto.randomUUID();
    await writeFixture(shaper.id, {
      ...springOwner.sheet,
      details: {
        ...springOwner.sheet.details,
        featContext: { tacticalPosition: { encounterId, x: 0, y: -2, side: "party" } },
        summonedCreatures: [
          {
            summonId: springId,
            creatureId: "srd35-astral-construct-7",
            creatureRevision: 1,
            spellId: "srd35-power-astral-construct",
            encounterId,
            expiresRound: astralClock.round + 10,
            hitPoints: 101,
            maximumHitPoints: 101,
            quantity: 1,
            astral: {
              level: 7,
              choices: [{ menu: "c", ability: "spring-attack" }],
              boosted: false,
              position: { x: 0, y: 0 },
            },
          },
        ],
      },
    });
    for (const [id, entry, x, y] of [
      [arcTarget.id, springTarget, 3, 0],
      [figTarget.id, springEnemy, 1, -1],
    ] as const) {
      if (entry.sheet.system !== CampaignSystem.Dnd35) throw Error("spring edition");
      await writeFixture(id, {
        ...entry.sheet,
        details: {
          ...entry.sheet.details,
          conditions: [],
          featContext: { tacticalPosition: { encounterId, x, y, side: "enemy" } },
          combat: {
            armorClass: {},
            hitPoints: { current: 100, maximum: 100 },
            attacks: [
              {
                id: "strike",
                label: "Strike",
                mode: "natural",
                attackBonuses: [30],
                damage: "1d6+15",
                damageType: ["slashing"],
              },
            ],
          },
        },
      });
    }
    const springRequest = {
      ...astralStrike,
      operationId: crypto.randomUUID(),
      summonId: springId,
      casterRevision: springOwner.revision,
      targetRevision: springTarget.revision,
      astralSpring: { approach: [{ x: 1, y: 0 }], retreat: [{ x: 0, y: 0 }] },
    };
    const springPair = await Promise.all([
      crystalDiceStore.summonAttack(owner.token, campaign.id, springRequest, now),
      crystalDiceStore.summonAttack(owner.token, campaign.id, springRequest, now),
    ]);
    expect(springPair[0]).toMatchObject({
      hit: true,
      movementReactions: [{ characterId: figTarget.id, hit: true, damage: 11 }],
    });
    expect(springPair[1]).toEqual(springPair[0]);
    expect(await store.readSheet(player.token, campaign.id, figTarget.id, now)).toMatchObject({
      revision: springEnemy.revision + 1,
      sheet: {
        details: { featContext: { movementReactions: { round: astralClock.round, used: 1 } } },
      },
    });
    expect(await store.readSheet(player.token, campaign.id, shaper.id, now)).toMatchObject({
      revision: springOwner.revision + 1,
      sheet: {
        details: { summonedCreatures: [{ hitPoints: 90, astral: { position: { x: 0, y: 0 } } }] },
      },
    });
    // The next distinct construct move uses the same per-enemy budget;
    // the primary previous target can react now (ordinary move).
    const afterSpring = await store.readSheet(player.token, campaign.id, shaper.id, now);
    if (!afterSpring || afterSpring.sheet.system !== CampaignSystem.Dnd35)
      throw Error("after spring");
    const walker = crypto.randomUUID();
    await writeFixture(shaper.id, {
      ...afterSpring.sheet,
      details: {
        ...afterSpring.sheet.details,
        summonedCreatures: [
          {
            summonId: walker,
            creatureId: "srd35-astral-construct-3",
            creatureRevision: 1,
            spellId: "srd35-power-astral-construct",
            encounterId,
            expiresRound: astralClock.round + 10,
            hitPoints: 36,
            maximumHitPoints: 36,
            quantity: 1,
            astral: {
              level: 3,
              choices: [{ menu: "a", ability: "mobility" }],
              boosted: false,
              position: { x: 2, y: 0 },
            },
          },
        ],
      },
    });
    const moveRequest = {
      ...shaperCmd,
      operationId: crypto.randomUUID(),
      expectedRevision: afterSpring.revision,
      action: "astral-move",
      confirmed: true,
      astralId: walker,
      movementMode: "walk",
      path: [
        { x: 1, y: 0 },
        { x: 0, y: 0 },
      ],
      encounterId,
      encounterVersion: astralClock.version,
    };
    const movePair = await Promise.all([
      crystalDiceStore.psionAction(owner.token, campaign.id, moveRequest, now),
      crystalDiceStore.psionAction(owner.token, campaign.id, moveRequest, now),
    ]);
    expect(movePair[0]).toMatchObject({
      revision: afterSpring.revision + 1,
      movementReactions: [{ characterId: arcTarget.id, hit: true, damage: 21 }],
      movementStopped: false,
    });
    expect(movePair[1]).toEqual(movePair[0]);
    expect(await store.readSheet(player.token, campaign.id, shaper.id, now)).toMatchObject({
      sheet: {
        details: {
          summonedCreatures: [
            {
              hitPoints: 15,
              astral: { position: { x: 0, y: 0 }, automaticReactionVersion: astralClock.version },
            },
          ],
        },
      },
    });
    expect(
      await crystalDiceStore.psionAction(
        owner.token,
        campaign.id,
        {
          ...moveRequest,
          operationId: crypto.randomUUID(),
          expectedRevision: afterSpring.revision + 1,
          action: "astral-injury",
          path: undefined,
          damage: 6,
          damageType: "slashing",
          astralOpportunityAttack: { attackRoll: 20, attackBonus: 30, damage: 6 },
        },
        now,
      ),
    ).toBeNull();

    // Ordinary character movement shares the very same per-round reaction ledger.
    const walkerSheet = await store.readSheet(player.token, campaign.id, shaper.id, now);
    const threat = await store.readSheet(player.token, campaign.id, arcTarget.id, now);
    if (
      !walkerSheet ||
      walkerSheet.sheet.system !== CampaignSystem.Dnd35 ||
      !threat ||
      threat.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("character move fixture");
    await writeFixture(shaper.id, {
      ...walkerSheet.sheet,
      details: {
        ...walkerSheet.sheet.details,
        conditions: [],
        featContext: { tacticalPosition: { encounterId, side: "party", x: 3, y: -1 } },
        combat: { armorClass: {}, hitPoints: { current: 100, maximum: 100 }, speed: { land: 30 } },
      },
    });
    await writeFixture(arcTarget.id, {
      ...threat.sheet,
      details: {
        ...threat.sheet.details,
        featContext: { tacticalPosition: { encounterId, side: "enemy", x: 3, y: 0 } },
      },
    });
    const tacticalWalking = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: shaper.id,
      expectedRevision: walkerSheet.revision,
      action: "tactical-move",
      confirmed: true,
      encounterId,
      encounterVersion: astralClock.version,
      path: [
        { x: 4, y: -1 },
        { x: 5, y: -1 },
      ],
    };
    const walkingPair = await Promise.all([
      crystalDiceStore.firstTenFeat(owner.token, campaign.id, tacticalWalking, now),
      crystalDiceStore.firstTenFeat(owner.token, campaign.id, tacticalWalking, now),
    ]);
    expect(walkingPair[0]).toMatchObject({
      movementStopped: false,
      tacticalPosition: { x: 5, y: -1 },
      movementReactions: [{ characterId: arcTarget.id, hit: true, damage: 42 }],
    });
    expect(walkingPair[1]).toEqual(walkingPair[0]);
    expect(await store.readSheet(player.token, campaign.id, shaper.id, now)).toMatchObject({
      revision: walkerSheet.revision + 1,
      sheet: { details: { combat: { hitPoints: { current: 58 } } } },
    });
    expect(
      await crystalDiceStore.firstTenFeat(
        owner.token,
        campaign.id,
        {
          ...tacticalWalking,
          operationId: crypto.randomUUID(),
          expectedRevision: walkerSheet.revision + 1,
          path: [{ x: 6, y: -1 }],
        },
        now,
      ),
    ).toBeNull();
    // A ranged attack provokes even after a normal move; a lethal reaction
    // prevents the ranged damage and stores the hostile reaction exactly once.
    const arch = await store.readSheet(player.token, campaign.id, shaper.id, now);
    const enemy = await store.readSheet(player.token, campaign.id, arcTarget.id, now);
    if (
      !arch ||
      arch.sheet.system !== CampaignSystem.Dnd35 ||
      !enemy ||
      enemy.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("provocation fixture");
    await writeFixture(shaper.id, {
      ...arch.sheet,
      details: {
        ...arch.sheet.details,
        featContext: { tacticalPosition: { encounterId, side: "party", x: 3, y: -1 } },
        combat: {
          armorClass: {},
          hitPoints: { current: 5, maximum: 100 },
          speed: { land: 30 },
          attacks: [
            {
              id: "bow",
              label: "Bow",
              mode: "ranged",
              attackBonuses: [20],
              damage: "1d6",
              damageType: ["piercing"],
              rangeKind: "projectile",
              rangeIncrementFeet: 100,
            },
          ],
        },
      },
    });
    await writeFixture(arcTarget.id, {
      ...enemy.sheet,
      details: {
        ...enemy.sheet.details,
        featContext: { tacticalPosition: { encounterId, side: "enemy", x: 3, y: 0 } },
      },
    });
    const provokedAttack = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: shaper.id,
      targetId: arcTarget.id,
      attackerRevision: arch.revision,
      targetRevision: enemy.revision,
      encounterId,
      encounterVersion: astralClock.version,
      attackId: "bow",
      distanceFeet: 5,
    };
    const provocationStore = createCampaignCombatStore(binding, (n) => n);
    const shots = await Promise.all([
      provocationStore.attack(owner.token, campaign.id, provokedAttack, now),
      provocationStore.attack(owner.token, campaign.id, provokedAttack, now),
    ]);
    expect(shots[0]).toMatchObject({
      interrupted: true,
      hit: false,
      damage: 0,
      provoked: [{ characterId: arcTarget.id, hit: true, damage: 42 }],
    });
    expect(shots[1]).toEqual(shots[0]);
    expect(await store.readSheet(player.token, campaign.id, shaper.id, now)).toMatchObject({
      revision: arch.revision + 1,
      sheet: { details: { combat: { hitPoints: { current: -37 } } } },
    });
    expect(await store.readSheet(player.token, campaign.id, arcTarget.id, now)).toMatchObject({
      revision: enemy.revision + 1,
      sheet: {
        details: {
          combat: { hitPoints: { current: enemy.sheet.details?.combat?.hitPoints?.current } },
          featContext: { movementReactions: { used: 1 } },
        },
      },
    });
    // Verify the epic archery feat exempts a real bow, after a fresh turn.
    const afterShot = await store.readSheet(player.token, campaign.id, shaper.id, now);
    const afterEnemy = await store.readSheet(player.token, campaign.id, arcTarget.id, now);
    if (
      !afterShot ||
      afterShot.sheet.system !== CampaignSystem.Dnd35 ||
      !afterEnemy ||
      afterEnemy.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("combat archery sheets");
    const verifiedBow = {
      ...mundane,
      kind: "weapon",
      id: "srd35-weapon-longbow",
      name: "Longbow",
      data: {
        price: { amount: 75, denomination: "gp" },
        damage: [{ dice: { count: 1, sides: 8 }, damageType: "piercing" }],
        critical: { threatMinimum: 20, multiplier: 3 },
        range: 100,
      },
    };
    await createD20CatalogStore(binding).publish(verifiedBow);
    await sql(
      "INSERT INTO items(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
      verifiedBow.id,
      verifiedBow.name,
    ).run();
    const verifiedBowEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      verifiedBowEntry,
      shaper.id,
      verifiedBow.id,
    ).run();
    await writeFixture(shaper.id, {
      ...afterShot.sheet,
      experience: 400000,
      details: {
        ...afterShot.sheet.details,
        advancement: {
          classLevels: [
            { classId: "fighter", level: 20 },
            { classId: "wizard", level: 1 },
          ],
        },
        feats: ["combat-archery", "dodge", "mobility", "point-blank-shot"].map((featId) => ({
          featId,
        })),
        conditions: [],
        equipment: { equipped: [{ slot: "main-hand", inventoryEntryId: verifiedBowEntry }] },
        combat: {
          ...afterShot.sheet.details?.combat,
          hitPoints: { current: 100, maximum: 100 },
          attacks: [
            {
              id: "bow",
              label: "not a bow label",
              weaponDefinitionId: "srd35-weapon-longbow",
              inventoryEntryId: verifiedBowEntry,
              mode: "ranged",
              attackBonuses: [30],
              damage: "1d8",
              damageType: ["piercing"],
              rangeKind: "projectile",
              rangeIncrementFeet: 100,
            },
          ],
        },
      },
    });
    await writeFixture(arcTarget.id, {
      ...afterEnemy.sheet,
      details: {
        ...afterEnemy.sheet.details,
        conditions: [],
        combat: { ...afterEnemy.sheet.details?.combat, hitPoints: { current: 100, maximum: 100 } },
      },
    });
    for (let n = 0; n < astralClock.order.length; n++) {
      astralClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: astralClock.version,
          action: "advance",
        },
        now,
      );
      if (!astralClock) throw Error("combat archery turn");
    }
    const epicBowCaster = await store.readSheet(player.token, campaign.id, shaper.id, now);
    const epicBowEnemy = await store.readSheet(player.token, campaign.id, arcTarget.id, now);
    if (!epicBowCaster || !epicBowEnemy) throw Error("combat archery current");
    const epicBow = {
      ...provokedAttack,
      operationId: crypto.randomUUID(),
      attackerRevision: epicBowCaster.revision,
      targetRevision: epicBowEnemy.revision,
      encounterVersion: astralClock.version,
    };
    const epicBowPair = await Promise.all([
      provocationStore.attack(owner.token, campaign.id, epicBow, now),
      provocationStore.attack(owner.token, campaign.id, epicBow, now),
    ]);
    // Triple critical includes the +1 Point Blank Shot damage on each roll.
    expect(epicBowPair[0]).toMatchObject({ hit: true, critical: true, damage: 27 });
    expect(epicBowPair[1]).toEqual(epicBowPair[0]);
    expect(await store.readSheet(player.token, campaign.id, shaper.id, now)).toMatchObject({
      sheet: { details: { combat: { hitPoints: { current: 100 } } } },
    });
    expect(
      await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: astralClock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });
    const warrior = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Psychic Warrior fixture" },
      now,
    );
    if (!warrior) throw Error("warrior fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        warrior.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, str: 16, dex: 14, wis: 18 },
          details: { identity: { raceId: "human" } },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const warriorCmd = {
      operationId: crypto.randomUUID(),
      characterId: warrior.id,
      expectedRevision: 2,
      expectedBranch: 0,
      action: "advance",
    };
    expect(await casts.psychicWarriorAction(player.token, campaign.id, warriorCmd, now)).toBeNull();
    const warriorStart = await Promise.all([
      casts.psychicWarriorAction(owner.token, campaign.id, warriorCmd, now),
      casts.psychicWarriorAction(owner.token, campaign.id, warriorCmd, now),
    ]);
    expect(warriorStart[0]).toMatchObject({ revision: 3, psychicWarrior: { level: 1 } });
    expect(warriorStart[1]).toEqual(warriorStart[0]);
    let warriorRev = 3;
    const warriorAction = async (action: string, extra: Record<string, unknown> = {}) =>
      casts.psychicWarriorAction(
        owner.token,
        campaign.id,
        {
          ...warriorCmd,
          operationId: crypto.randomUUID(),
          expectedRevision: warriorRev,
          action,
          ...extra,
        },
        now,
      );
    expect(
      await warriorAction("learn", { powerIds: ["srd35-power-anchored-navigation"] }),
    ).toBeNull();
    expect(await warriorAction("learn", { powerIds: ["srd35-power-vigor"] })).toMatchObject({
      revision: ++warriorRev,
    });
    expect(
      await warriorAction("choose-feat", { bonusLevel: 1, featId: "power-attack" }),
    ).toMatchObject({ revision: ++warriorRev });
    expect(
      await warriorAction("choose-feat", { bonusLevel: 1, featId: "psionic-talent" }),
    ).toBeNull();
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: warrior.id, amount: 1000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    warriorRev++;
    expect(await warriorAction("advance")).toMatchObject({
      revision: ++warriorRev,
      psychicWarrior: { level: 2 },
    });
    expect(
      await warriorAction("choose-feat", { bonusLevel: 2, featId: "psionic-talent" }),
    ).toMatchObject({ revision: ++warriorRev });
    const warriorSaved = await store.readSheet(player.token, campaign.id, warrior.id, now);
    if (!warriorSaved || warriorSaved.sheet.system !== CampaignSystem.Dnd35)
      throw Error("warrior state");
    expect(warriorSaved.sheet.details?.psionics).toMatchObject({
      currentPowerPoints: 7,
      maximumPowerPoints: 7,
      ability: "wis",
    });
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        warrior.id,
        warriorRev,
        {
          ...warriorSaved.sheet,
          details: {
            ...warriorSaved.sheet.details,
            psionics: { ...warriorSaved.sheet.details?.psionics, currentPowerPoints: 999 },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "invalid" });
    const knife = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Soulknife fixture" },
      now,
    );
    if (!knife) throw Error("knife fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        knife.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, str: 16, dex: 14, wis: 14 },
          details: { identity: { raceId: "human", size: "medium", creatureTypeId: "humanoid" } },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const knifeStart = {
      operationId: crypto.randomUUID(),
      characterId: knife.id,
      expectedRevision: 2,
      expectedBranch: 0,
      action: "advance",
    };
    expect(await casts.soulknifeAction(player.token, campaign.id, knifeStart, now)).toBeNull();
    const knifePair = await Promise.all([
      casts.soulknifeAction(owner.token, campaign.id, knifeStart, now),
      casts.soulknifeAction(owner.token, campaign.id, knifeStart, now),
    ]);
    expect(knifePair[0]).toMatchObject({ revision: 3, soulknife: { level: 1 } });
    expect(knifePair[1]).toEqual(knifePair[0]);
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: knife.id, amount: 36000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    let knifeRev = 4;
    const knifeAction = async (action: string, extra: Record<string, unknown> = {}) =>
      casts.soulknifeAction(
        owner.token,
        campaign.id,
        {
          ...knifeStart,
          operationId: crypto.randomUUID(),
          expectedRevision: knifeRev,
          action,
          ...extra,
        },
        now,
      );
    for (let i = 2; i <= 9; i++)
      expect(await knifeAction("advance")).toMatchObject({
        revision: ++knifeRev,
        soulknife: { level: i },
      });
    expect(await knifeAction("draw")).toMatchObject({
      revision: ++knifeRev,
      soulknife: { manifested: true },
    });
    expect(await knifeAction("charge")).toMatchObject({
      revision: ++knifeRev,
      soulknife: { charge: { dice: 2 } },
    });
    const knifePrior = await barbClock.current(owner.token, campaign.id, now);
    if (!knifePrior) throw Error("knife prior");
    const knifeVictim = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Knife target fixture" },
      now,
    );
    if (!knifeVictim) throw Error("knife target");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        knifeVictim.id,
        1,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: { armorClass: {}, hitPoints: { maximum: 100, current: 100 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    let knifeClock = await createCampaignEncounterStore(
      binding,
      (() => {
        let n = 0;
        return () => (++n === 1 ? 20 : 1);
      })(),
    ).start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: knifePrior.version,
        participants: [
          { characterId: knife.id, sheetRevision: knifeRev },
          { characterId: knifeVictim.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!knifeClock) throw Error("knife encounter");
    if (knifeClock.order[knifeClock.turn].characterId !== knife.id) {
      knifeClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: knifeClock.version,
          action: "advance",
        },
        now,
      );
      if (!knifeClock || knifeClock.order[knifeClock.turn].characterId !== knife.id)
        throw Error("knife turn");
    }
    const knifeAttack = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: knife.id,
      targetId: knifeVictim.id,
      attackerRevision: knifeRev,
      targetRevision: 2,
      encounterId: knifeClock.encounterId,
      encounterVersion: knifeClock.version,
      attackId: "mind-blade",
      attackIndex: 0,
    };
    const knifeStore = createCampaignCombatStore(binding, (sides) => (sides === 20 ? 15 : sides));
    const knifeHit = await Promise.all([
      knifeStore.attack(owner.token, campaign.id, knifeAttack, now),
      knifeStore.attack(owner.token, campaign.id, knifeAttack, now),
    ]);
    expect(knifeHit[0]).toMatchObject({
      attackerRevision: ++knifeRev,
      targetRevision: 3,
      hit: true,
      psychicStrike: { dice: 2, damage: 16 },
    });
    expect(knifeHit[1]).toEqual(knifeHit[0]);
    for (let n = 0; n < 2; n++) {
      knifeClock = await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: knifeClock.version,
          action: "advance",
        },
        now,
      );
      if (!knifeClock) throw Error("knife advance");
    }
    const knifeVictimState = await store.readSheet(player.token, campaign.id, knifeVictim.id, now);
    if (!knifeVictimState) throw Error("knife victim state");
    const wind = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: knife.id,
      expectedRevision: knifeRev,
      encounterId: knifeClock.encounterId,
      encounterVersion: knifeClock.version,
      confirmed: true,
      targets: [
        { characterId: knifeVictim.id, revision: knifeVictimState.revision, distanceFeet: 5 },
      ],
    };
    const windPair = await Promise.all([
      casts.bladewind(owner.token, campaign.id, wind, now),
      casts.bladewind(owner.token, campaign.id, wind, now),
    ]);
    expect(windPair[0]).toMatchObject({
      revision: ++knifeRev,
      targets: [{ characterId: knifeVictim.id }],
    });
    expect(windPair[1]).toEqual(windPair[0]);
    expect(
      await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: knifeClock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });
    const propertyActor = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Weapon properties fixture" },
      now,
    );
    const propertyVictim = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Weapon property target" },
      now,
    );
    if (!propertyActor || !propertyVictim) throw Error("weapon property fixture");
    const propertyId = "synthetic-enchanted-weapon",
      propertyEntry = "synthetic-weapon-entry",
      propertyBase = "srd35-weapon-longsword";
    const weaponDef = {
      schemaVersion: 1,
      kind: "magic-item",
      id: propertyId,
      revision: 1,
      ruleset: { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
      name: "Synthetic property weapon",
      metadata: {
        visibility: "catalog",
        tags: ["weapon"],
        source: {
          key: "original",
          locator: "test",
          license: "original",
          attributionKey: "original",
        },
      },
      data: {
        category: "weapon",
        baseItem: {
          kind: "weapon",
          id: propertyBase,
          revision: 1,
          ruleset: { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
        },
        casterLevel: 10,
      },
      extension: { enhancement: 2, properties: ["vicious", "wounding", "flaming"] },
    };
    await createD20CatalogStore(binding).publish(weaponDef);
    await sql(
      "INSERT INTO items(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
      propertyId,
      "Synthetic property weapon",
    ).run();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity,created_at,updated_at) VALUES(?,?,?,1,?,?)",
      propertyEntry,
      propertyActor.id,
      propertyId,
      now.getTime(),
      now.getTime(),
    ).run();
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        propertyActor.id,
        1,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "humanoid" },
            equipment: { equipped: [{ slot: "hand", inventoryEntryId: propertyEntry }] },
            combat: {
              armorClass: {},
              hitPoints: { maximum: 50, current: 50 },
              attacks: [
                {
                  id: "property-sword",
                  label: "Test sword",
                  mode: "melee",
                  inventoryEntryId: propertyEntry,
                  weaponDefinitionId: propertyBase,
                  attackBonuses: [10],
                  damage: "1d8+5",
                  damageType: ["slashing"],
                  enhancement: 2,
                  wielding: "one-handed",
                },
              ],
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        propertyVictim.id,
        1,
        {
          ...base,
          details: {
            identity: { creatureTypeId: "humanoid" },
            combat: {
              armorClass: {},
              hitPoints: { maximum: 100, current: 100 },
              energyResistance: [{ typeId: "fire", amount: 3 }],
            },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const propertyAttack = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: propertyActor.id,
      targetId: propertyVictim.id,
      attackerRevision: 2,
      targetRevision: 2,
      attackId: "property-sword",
      attackIndex: 0,
    };
    const propStore = createCampaignCombatStore(binding, (sides) => (sides === 20 ? 15 : sides));
    const propHits = await Promise.all([
      propStore.attack(owner.token, campaign.id, propertyAttack, now),
      propStore.attack(owner.token, campaign.id, propertyAttack, now),
    ]);
    expect(propHits[0]).toMatchObject({
      attackerRevision: 3,
      targetRevision: 3,
      hit: true,
      damage: 28,
      weaponImpact: { selfDamage: 6, constitutionDamage: 1, extraDamage: 15 },
    });
    expect(propHits[1]).toEqual(propHits[0]);
    const propVictim = await store.readSheet(player.token, campaign.id, propertyVictim.id, now);
    expect(propVictim).toMatchObject({ sheet: { details: { abilities: { damage: { con: 1 } } } } });
    await sql("DELETE FROM character_inventory WHERE id=?", propertyEntry).run();
    expect(
      await propStore.attack(
        owner.token,
        campaign.id,
        {
          ...propertyAttack,
          operationId: crypto.randomUUID(),
          attackerRevision: 3,
          targetRevision: 3,
        },
        now,
      ),
    ).toBeNull();
    // Separate encounter: the same melee attack can cleave only after dropping a foe.
    const cleaver = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Cleave actor" },
      now,
    );
    const cleaveA = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Cleave target A" },
      now,
    );
    const cleaveB = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Cleave target B" },
      now,
    );
    if (!cleaver || !cleaveA || !cleaveB) throw Error("cleave fixture");
    for (const ch of [cleaver, cleaveA, cleaveB]) {
      const actor = ch.id === cleaver.id;
      expect(
        await store.saveSheet(
          player.token,
          campaign.id,
          ch.id,
          1,
          {
            ...base,
            abilityScores: { ...base.abilityScores, dex: actor ? 18 : 10 },
            details: {
              feats: actor ? [{ featId: "cleave" }, { featId: "improved-sunder" }] : [],
              combat: {
                armorClass: {},
                initiative: { base: actor ? 12 : ch.id === cleaveA.id ? 1 : 0 },
                hitPoints: { maximum: actor ? 50 : 4, current: actor ? 50 : 4 },
                attacks: [
                  {
                    id: "cleave-sword",
                    label: "Sword",
                    mode: "melee",
                    attackBonuses: [10],
                    damage: "2d8+8",
                    damageType: ["slashing"],
                    wielding: "two-handed",
                  },
                ],
              },
            },
          },
          now,
        ),
      ).toMatchObject({ state: "saved" });
    }
    const beforeCleave = await barbClock.current(owner.token, campaign.id, now);
    if (!beforeCleave) throw Error("cleave clock");
    const cleaveClock = await barbClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: beforeCleave.version,
        participants: [cleaver, cleaveA, cleaveB].map((ch) => ({
          characterId: ch.id,
          sheetRevision: 2,
        })),
      },
      now,
    );
    if (!cleaveClock || cleaveClock.order[cleaveClock.turn].characterId !== cleaver.id)
      throw Error("cleave turn");
    const initialCleave = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      attackerId: cleaver.id,
      targetId: cleaveA.id,
      attackerRevision: 2,
      targetRevision: 2,
      attackId: "cleave-sword",
      encounterId: cleaveClock.encounterId,
      encounterVersion: cleaveClock.version,
    };
    expect(
      await propStore.attack(
        owner.token,
        campaign.id,
        { ...initialCleave, cleaveFrom: crypto.randomUUID() },
        now,
      ),
    ).toBeNull();
    expect(await propStore.attack(owner.token, campaign.id, initialCleave, now)).toMatchObject({
      hit: true,
      damage: 24,
    });
    const extraCleave = {
      ...initialCleave,
      operationId: crypto.randomUUID(),
      targetId: cleaveB.id,
      cleaveFrom: initialCleave.operationId,
    };
    const cleaves = await Promise.all([
      propStore.attack(owner.token, campaign.id, extraCleave, now),
      propStore.attack(owner.token, campaign.id, extraCleave, now),
    ]);
    expect(cleaves[0]).toMatchObject({ hit: true, damage: 24 });
    expect(cleaves[1]).toEqual(cleaves[0]);
    expect(
      await propStore.attack(
        owner.token,
        campaign.id,
        { ...extraCleave, operationId: crypto.randomUUID(), targetRevision: 3 },
        now,
      ),
    ).toBeNull();
    expect(
      await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: cleaveClock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });
    // Reuse a synthetic reviewed magic weapon as the target of a sunder.
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity,created_at,updated_at) VALUES(?,?,?,1,?,?)",
      propertyEntry,
      propertyActor.id,
      propertyId,
      now.getTime(),
      now.getTime(),
    ).run();
    const beforeSunder = await barbClock.current(owner.token, campaign.id, now);
    if (!beforeSunder) throw Error("sunder clock");
    const sunderClock = await barbClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: beforeSunder.version,
        participants: [
          { characterId: cleaver.id, sheetRevision: 2 },
          { characterId: propertyActor.id, sheetRevision: 3 },
        ],
      },
      now,
    );
    if (!sunderClock || sunderClock.order[sunderClock.turn].characterId !== cleaver.id)
      throw Error("sunder turn");
    const sunderCmd = {
      ...initialCleave,
      operationId: crypto.randomUUID(),
      targetId: propertyActor.id,
      targetRevision: 3,
      encounterId: sunderClock.encounterId,
      encounterVersion: sunderClock.version,
      sunderTargetAttackId: "property-sword",
    };
    const sunders = await Promise.all([
      propStore.attack(owner.token, campaign.id, sunderCmd, now),
      propStore.attack(owner.token, campaign.id, sunderCmd, now),
    ]);
    expect(sunders[0]).toMatchObject({
      hit: true,
      sunder: { hardness: 14, objectMaximum: 25, objectRemaining: 15, destroyed: false },
    });
    expect(sunders[1]).toEqual(sunders[0]);
    expect(
      await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: sunderClock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });
    await sql("DELETE FROM character_inventory WHERE id=?", propertyEntry).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", propertyId).run();
    const wildHero = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Wilder class fixture" },
      now,
    );
    if (!wildHero) throw Error("wilder fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        wildHero.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, cha: 18, con: 14, dex: 18 },
          details: { identity: { languages: ["common"] }, combat: { initiative: { base: 20 } } },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const wildAdvance = {
      operationId: crypto.randomUUID(),
      characterId: wildHero.id,
      expectedBranch: 0,
      expectedRevision: 2,
      action: "advance",
    };
    const wstore = createCampaignSpellStore(binding, (sides) => sides);
    const wildPair = await Promise.all([
      wstore.wilderAction(owner.token, campaign.id, wildAdvance, now),
      wstore.wilderAction(owner.token, campaign.id, wildAdvance, now),
    ]);
    expect(wildPair[0]).toMatchObject({ revision: 3, wilder: { level: 1 } });
    expect(wildPair[1]).toEqual(wildPair[0]);
    expect(
      await createCampaignGameplayStore(binding).grantExperience(
        owner.token,
        campaign.id,
        { operationId: crypto.randomUUID(), characterId: wildHero.id, amount: 15000 },
        now,
      ),
    ).toMatchObject({ state: "granted" });
    let wildRev = 4;
    for (let i = 2; i <= 6; i++)
      expect(
        await wstore.wilderAction(
          owner.token,
          campaign.id,
          { ...wildAdvance, operationId: crypto.randomUUID(), expectedRevision: wildRev },
          now,
        ),
      ).toMatchObject({ revision: ++wildRev, wilder: { level: i } });
    expect(
      await wstore.wilderAction(
        owner.token,
        campaign.id,
        {
          ...wildAdvance,
          operationId: crypto.randomUUID(),
          expectedRevision: wildRev,
          action: "learn",
          powerIds: ["srd35-power-body-adjustment"],
        },
        now,
      ),
    ).toMatchObject({ revision: ++wildRev });
    const wprev = await barbClock.current(owner.token, campaign.id, now);
    if (!wprev) throw Error("wilder clock");
    const wclock = await barbClock.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: wprev.version,
        participants: [
          { characterId: wildHero.id, sheetRevision: wildRev },
          { characterId: cleaver.id, sheetRevision: 2 },
        ],
      },
      now,
    );
    if (!wclock || wclock.order[wclock.turn].characterId !== wildHero.id)
      throw Error("wilder turn");
    const wildCast = {
      ...wildAdvance,
      operationId: crypto.randomUUID(),
      expectedRevision: wildRev,
      action: "manifest",
      powerId: "srd35-power-body-adjustment",
      points: 7,
      surge: 2,
      confirmed: true,
      encounterId: wclock.encounterId,
      encounterVersion: wclock.version,
    };
    const ws = await Promise.all([
      wstore.wilderAction(owner.token, campaign.id, wildCast, now),
      wstore.wilderAction(owner.token, campaign.id, wildCast, now),
    ]);
    expect(ws[0]).toMatchObject({
      revision: ++wildRev,
      wilder: { lastSurge: { intensity: 2, enervated: false }, euphoria: { bonus: 1 } },
    });
    expect(ws[1]).toEqual(ws[0]);
    expect(
      await wstore.wilderAction(
        owner.token,
        campaign.id,
        { ...wildCast, operationId: crypto.randomUUID(), expectedRevision: wildRev },
        now,
      ),
    ).toBeNull();
    const wildSaved = await store.readSheet(player.token, campaign.id, wildHero.id, now);
    expect(wildSaved).toMatchObject({
      sheet: { details: { psionics: { currentPowerPoints: 42 } } },
    });
    expect(
      await barbClock.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: wclock.version,
          action: "end",
        },
        now,
      ),
    ).toMatchObject({ status: "ended" });
    const wildEnded = await store.readSheet(player.token, campaign.id, wildHero.id, now);
    if (!wildEnded || wildEnded.sheet.system !== CampaignSystem.Dnd35) throw Error("wilder end");
    expect(wildEnded.sheet.details?.wilder?.euphoria).toBeUndefined();
    const featHero = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "First ten feat fixture" },
      now,
    );
    if (!featHero) throw Error("feat fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        featHero.id,
        1,
        {
          ...base,
          details: {
            identity: { alignment: "cg" },
            featRulesMode: "derived",
            features: [{ featureId: "breath", category: "supernatural", specialAttack: true }],
            combat: {
              baseAttackBonus: 8,
              armorClass: {},
              hitPoints: { maximum: 50, current: 50 },
              attacks: [
                {
                  id: "feat-sword",
                  label: "Sword",
                  mode: "melee",
                  attackBonuses: [10],
                  damage: "1d8+3",
                  damageType: ["slashing"],
                },
              ],
            },
            psionics: { maximumPowerPoints: 2, currentPowerPoints: 2 },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const newFeat = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: featHero.id,
      expectedRevision: 2,
      action: "grant-feat",
      confirmed: true,
      featId: "ability-focus",
      choice: "breath",
    };
    expect(await casts.firstTenFeat(player.token, campaign.id, newFeat, now)).toBeNull();
    const focusFeats = await Promise.all([
      casts.firstTenFeat(owner.token, campaign.id, newFeat, now),
      casts.firstTenFeat(owner.token, campaign.id, newFeat, now),
    ]);
    expect(focusFeats[0]).toMatchObject({ revision: 3, featId: "ability-focus", choice: "breath" });
    expect(focusFeats[1]).toEqual(focusFeats[0]);
    expect(
      await casts.firstTenFeat(
        owner.token,
        campaign.id,
        { ...newFeat, operationId: crypto.randomUUID(), expectedRevision: 3 },
        now,
      ),
    ).toBeNull();
    const variant = {
      ...newFeat,
      operationId: crypto.randomUUID(),
      expectedRevision: 3,
      action: "enable-spelltouched",
      featId: undefined,
      choice: undefined,
    };
    expect(await casts.firstTenFeat(owner.token, campaign.id, variant, now)).toMatchObject({
      revision: 4,
      spelltouchedEnabled: true,
    });
    expect(
      await casts.firstTenFeat(
        owner.token,
        campaign.id,
        {
          ...variant,
          operationId: crypto.randomUUID(),
          expectedRevision: 4,
          action: "record-exposure",
          spell: "teleport",
          saveRequired: false,
        },
        now,
      ),
    ).toMatchObject({ revision: 5, exposure: "teleport" });
    expect(
      await casts.firstTenFeat(
        owner.token,
        campaign.id,
        {
          ...newFeat,
          operationId: crypto.randomUUID(),
          expectedRevision: 5,
          featId: "accurate-jaunt",
          choice: undefined,
        },
        now,
      ),
    ).toMatchObject({ revision: 6 });
    const travel = {
      ...variant,
      operationId: crypto.randomUUID(),
      expectedRevision: 6,
      action: "travel-roll",
      spell: "teleport",
      familiarity: "very",
    };
    const travelStore = createCampaignSpellStore(binding, () => 15);
    const travelPair = await Promise.all([
      travelStore.firstTenFeat(owner.token, campaign.id, travel, now),
      travelStore.firstTenFeat(owner.token, campaign.id, travel, now),
    ]);
    expect(travelPair[0]).toMatchObject({
      revision: 7,
      rolls: [15, 15],
      outcomes: ["on-target", "on-target"],
    });
    expect(travelPair[1]).toEqual(travelPair[0]);
    expect(
      await casts.firstTenFeat(
        owner.token,
        campaign.id,
        {
          ...newFeat,
          operationId: crypto.randomUUID(),
          expectedRevision: 7,
          featId: "aligned-attack",
          choice: "good",
        },
        now,
      ),
    ).toMatchObject({ revision: 8 });
    const arrival = {
      ...variant,
      operationId: crypto.randomUUID(),
      expectedRevision: 8,
      action: "travel-arrive",
      travelOperationId: travel.operationId,
      destination: "city-gate",
    };
    const arrivals = await Promise.all([
      casts.firstTenFeat(owner.token, campaign.id, arrival, now),
      casts.firstTenFeat(owner.token, campaign.id, arrival, now),
    ]);
    expect(arrivals[0]).toMatchObject({ revision: 9, locationId: "city-gate" });
    expect(arrivals[1]).toEqual(arrivals[0]);
    expect(await store.readSheet(player.token, campaign.id, featHero.id, now)).toMatchObject({
      sheet: { details: { featContext: { locationId: "city-gate" } } },
    });
    const epicFeatHero = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Epic feat fixture" },
      now,
    );
    if (!epicFeatHero) throw Error("epic feat fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        epicFeatHero.id,
        1,
        {
          ...base,
          experience: 500000,
          abilityScores: { ...base.abilityScores, int: 25 },
          skillRankHalves: [
            { skillId: "craft-alchemy", halves: 48 },
            { skillId: "spellcraft", halves: 60 },
          ],
          details: {
            featRulesMode: "derived",
            advancement: { classLevels: [{ classId: "wizard", level: 30 }] },
            combat: { armorClass: { natural: 2 }, hitPoints: { maximum: 80, current: 80 } },
            feats: [
              { featId: "quicken-spell" },
              { featId: "silent-spell" },
              { featId: "still-spell" },
              { featId: "spell-focus", choice: "conjuration" },
            ],
            spellcasting: [
              {
                sourceId: "wizard",
                tradition: "arcane",
                casterLevel: 20,
                ability: "int",
                castingMode: "prepared",
                slots: [{ level: 9, base: 4, used: 0 }],
                spells: [],
              },
            ],
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const epicGrant = {
      ...newFeat,
      operationId: crypto.randomUUID(),
      characterId: epicFeatHero.id,
      expectedRevision: 2,
      featId: "armor-skin",
      choice: undefined,
    };
    const skins = await Promise.all([
      casts.firstTenFeat(owner.token, campaign.id, epicGrant, now),
      casts.firstTenFeat(owner.token, campaign.id, epicGrant, now),
    ]);
    expect(skins[0]).toMatchObject({ revision: 3, featId: "armor-skin" });
    expect(skins[1]).toEqual(skins[0]);
    expect(
      await casts.firstTenFeat(
        owner.token,
        campaign.id,
        { ...epicGrant, operationId: crypto.randomUUID(), expectedRevision: 3 },
        now,
      ),
    ).toMatchObject({ revision: 4 });
    expect(
      await casts.firstTenFeat(
        owner.token,
        campaign.id,
        {
          ...epicGrant,
          operationId: crypto.randomUUID(),
          expectedRevision: 4,
          featId: "automatic-quicken-spell",
        },
        now,
      ),
    ).toMatchObject({ revision: 5 });
    expect(
      await casts.firstTenFeat(
        owner.token,
        campaign.id,
        {
          ...epicGrant,
          operationId: crypto.randomUUID(),
          expectedRevision: 5,
          featId: "augmented-alchemy",
        },
        now,
      ),
    ).toMatchObject({ revision: 6 });
    const thirdFeat = await store.createCharacter(
      player.token,
      campaign.id,
      { name: "Body Fuel fixture" },
      now,
    );
    if (!thirdFeat) throw Error("third feat fixture");
    expect(
      await store.saveSheet(
        player.token,
        campaign.id,
        thirdFeat.id,
        1,
        {
          ...base,
          abilityScores: { ...base.abilityScores, str: 16, dex: 16, con: 16 },
          details: {
            identity: { alignment: "cg", creatureTypeId: "humanoid" },
            psionics: { maximumPowerPoints: 10, currentPowerPoints: 4, manifesterLevel: 3 },
            combat: { armorClass: {}, hitPoints: { maximum: 30, current: 30 } },
          },
        },
        now,
      ),
    ).toMatchObject({ state: "saved" });
    const thirdGrant = {
      ...newFeat,
      operationId: crypto.randomUUID(),
      characterId: thirdFeat.id,
      expectedRevision: 2,
      featId: "body-fuel",
      choice: undefined,
    };
    expect(await casts.firstTenFeat(owner.token, campaign.id, thirdGrant, now)).toMatchObject({
      revision: 3,
      featId: "body-fuel",
    });
    const fuel = {
      ...thirdGrant,
      operationId: crypto.randomUUID(),
      expectedRevision: 3,
      action: "body-fuel",
      featId: undefined,
      units: 2,
    };
    const fuelPair = await Promise.all([
      casts.firstTenFeat(owner.token, campaign.id, fuel, now),
      casts.firstTenFeat(owner.token, campaign.id, fuel, now),
    ]);
    expect(fuelPair[0]).toMatchObject({ revision: 4, powerPointsRecovered: 4 });
    expect(fuelPair[1]).toEqual(fuelPair[0]);
    const fuelSaved = await store.readSheet(player.token, campaign.id, thirdFeat.id, now);
    expect(fuelSaved).toMatchObject({
      sheet: {
        details: {
          abilities: { burn: { str: 2, dex: 2, con: 2 } },
          psionics: { currentPowerPoints: 8 },
        },
      },
    });
    const naturalRest = {
      ...fuel,
      operationId: crypto.randomUUID(),
      expectedRevision: 4,
      action: "recover-burn",
      units: undefined,
      gameDay: 1,
      restHours: 8,
    };
    const naturalRestPair = await Promise.all([
      casts.firstTenFeat(owner.token, campaign.id, naturalRest, now),
      casts.firstTenFeat(owner.token, campaign.id, naturalRest, now),
    ]);
    expect(naturalRestPair[0]).toMatchObject({ revision: 5, burnRecoveredPerAbility: 1 });
    expect(naturalRestPair[1]).toEqual(naturalRestPair[0]);
    expect(
      await casts.firstTenFeat(
        owner.token,
        campaign.id,
        { ...naturalRest, operationId: crypto.randomUUID(), expectedRevision: 5 },
        now,
      ),
    ).toBeNull();
    expect(await store.readSheet(player.token, campaign.id, thirdFeat.id, now)).toMatchObject({
      sheet: { details: { abilities: { burn: { str: 1, dex: 1, con: 1 } } } },
    });
    // Audit fixture: trusted catalog item and a persisted augmented instance, plus exact-once use.
    const auditAlchemy = {
      ...mundane,
      id: "srd35-equipment-acid",
      name: "Acid",
      data: { price: { amount: 10, denomination: "gp" } },
    };
    await createD20CatalogStore(binding).publish(auditAlchemy);
    await sql(
      "INSERT INTO items(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
      auditAlchemy.id,
      auditAlchemy.name,
    ).run();
    await sql(
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,?) ON CONFLICT DO NOTHING",
      auditAlchemy.id,
    ).run();
    const auditEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      auditEntry,
      featHero.id,
      auditAlchemy.id,
    ).run();
    const auditSheet = await store.readSheet(player.token, campaign.id, featHero.id, now);
    if (!auditSheet || auditSheet.sheet.system !== CampaignSystem.Dnd35)
      throw Error("audit sheet missing");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...auditSheet.sheet,
        details: {
          ...auditSheet.sheet.details,
          augmentedAlchemyItems: [
            { inventoryEntryId: auditEntry, itemId: auditAlchemy.id, damage: 12 },
          ],
        },
      }),
      featHero.id,
    ).run();
    const auditTarget = await store.readSheet(player.token, campaign.id, thirdFeat.id, now);
    if (!auditTarget || auditTarget.sheet.system !== CampaignSystem.Dnd35)
      throw Error("audit target missing");
    const splashVictim = await store.readSheet(player.token, campaign.id, epicFeatHero.id, now);
    if (!splashVictim) throw Error("splash victim");
    let audDie = 8;
    const auditEnc = createCampaignEncounterStore(binding, () => ++audDie);
    const previousAudit = await auditEnc.current(owner.token, campaign.id, now);
    if (!previousAudit) throw Error("audit encounter missing");
    let auditClock = await auditEnc.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: previousAudit.version,
        participants: [
          { characterId: featHero.id, sheetRevision: auditSheet.revision },
          { characterId: thirdFeat.id, sheetRevision: auditTarget.revision },
          { characterId: epicFeatHero.id, sheetRevision: splashVictim.revision },
        ],
      },
      now,
    );
    if (!auditClock) throw Error("audit start failed");
    for (
      let i = 0;
      i < 2 && auditClock && auditClock.order[auditClock.turn].characterId !== featHero.id;
      i++
    ) {
      auditClock = await auditEnc.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: auditClock.version,
          action: "advance",
        },
        now,
      );
    }
    if (!auditClock) throw Error("audit turn missing");
    const actionAudit = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: featHero.id,
      expectedRevision: auditSheet.revision,
      targetId: thirdFeat.id,
      targetRevision: auditTarget.revision,
      inventoryEntryId: auditEntry,
      itemId: auditAlchemy.id,
      itemRevision: 1,
      encounterId: auditClock.encounterId,
      encounterVersion: auditClock.version,
      confirmed: true,
      distanceFeet: 10,
      impactConfirmed: true,
      splashTargets: [
        { characterId: epicFeatHero.id, revision: splashVictim.revision, distanceFeet: 5 },
      ],
    };
    const auditCast = createCampaignSpellStore(binding, (n) => n);
    const auditPair = await Promise.all([
      auditCast.alchemyUse(owner.token, campaign.id, actionAudit, now),
      auditCast.alchemyUse(owner.token, campaign.id, actionAudit, now),
    ]);
    expect(auditPair[0]).toMatchObject({
      hit: true,
      damage: 12,
      augmented: true,
      revision: auditSheet.revision + 1,
    });
    expect(auditPair[1]).toEqual(auditPair[0]);
    expect(await store.readSheet(player.token, campaign.id, epicFeatHero.id, now)).toMatchObject({
      sheet: { details: { combat: { hitPoints: { current: 78 } } } },
    });
    expect(
      await sql("SELECT count(*) AS count FROM character_inventory WHERE id=?", auditEntry).first(),
    ).toMatchObject({ count: 0 });
    // Trigger the feat from a real alchemical fire hit; direct damage still applies.
    const fireDef = {
      ...auditAlchemy,
      id: "srd35-equipment-alchemist-s-fire",
      name: "Alchemist Fire",
    };
    await createD20CatalogStore(binding).publish(fireDef);
    await sql(
      "INSERT INTO items(id,name) VALUES(?,?) ON CONFLICT DO NOTHING",
      fireDef.id,
      fireDef.name,
    ).run();
    const fireEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      fireEntry,
      featHero.id,
      fireDef.id,
    ).run();
    const beforeFire = await store.readSheet(player.token, campaign.id, thirdFeat.id, now);
    const fireCaster = await store.readSheet(player.token, campaign.id, featHero.id, now);
    if (!beforeFire || beforeFire.sheet.system !== CampaignSystem.Dnd35 || !fireCaster)
      throw Error("fire fixture");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...beforeFire.sheet,
        details: {
          ...beforeFire.sheet.details,
          feats: [...(beforeFire.sheet.details?.feats ?? []), { featId: "controlled-immolation" }],
          featContext: {
            ...beforeFire.sheet.details?.featContext,
            spelltouchedEnabled: true,
            spellExposure: ["fireball"],
          },
        },
      }),
      thirdFeat.id,
    ).run();
    for (let i = 0; i < 3; i++) {
      auditClock = await auditEnc.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: auditClock.version,
          action: "advance",
        },
        now,
      );
      if (!auditClock) throw Error("fire turn");
    }
    const fireRequest = {
      ...actionAudit,
      operationId: crypto.randomUUID(),
      expectedRevision: fireCaster.revision,
      targetRevision: beforeFire.revision,
      inventoryEntryId: fireEntry,
      itemId: fireDef.id,
      encounterVersion: auditClock.version,
      splashTargets: undefined,
    };
    const firePair = await Promise.all([
      auditCast.alchemyUse(owner.token, campaign.id, fireRequest, now),
      auditCast.alchemyUse(owner.token, campaign.id, fireRequest, now),
    ]);
    expect(firePair[0]).toMatchObject({ hit: true, damage: 6 });
    expect(firePair[1]).toEqual(firePair[0]);
    expect(await store.readSheet(player.token, campaign.id, thirdFeat.id, now)).toMatchObject({
      sheet: { details: { featContext: { immolation: { encounterId: auditClock.encounterId } } } },
    });
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify(beforeFire.sheet),
      thirdFeat.id,
    ).run();
    // The next turn uses the same protected two-sheet transaction for a targeted dispel.
    const postAlchemy = await store.readSheet(player.token, campaign.id, featHero.id, now);
    const postTarget = await store.readSheet(player.token, campaign.id, thirdFeat.id, now);
    if (
      !postAlchemy ||
      postAlchemy.sheet.system !== CampaignSystem.Dnd35 ||
      !postTarget ||
      postTarget.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("audit post sheets");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...postAlchemy.sheet,
        details: {
          ...postAlchemy.sheet.details,
          conditions: [
            {
              conditionId: "shaken",
              sourceId: "fixture-spell",
              spellCasterLevel: 8,
              spellEncounterId: auditClock.encounterId,
              spellExpiresRound: 10,
              antipsionicDispel: true,
            },
          ],
        },
      }),
      featHero.id,
    ).run();
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...postTarget.sheet,
        abilityScores: { ...postTarget.sheet.abilityScores, int: 18 },
        details: {
          ...postTarget.sheet.details,
          psionics: {
            ...postTarget.sheet.details?.psionics,
            manifesterLevel: 10,
            currentPowerPoints: 10,
            maximumPowerPoints: 20,
            powers: [{ powerId: "srd35-power-dispel-psionics", level: 3 }],
          },
        },
      }),
      thirdFeat.id,
    ).run();
    let dispelClock = await auditEnc.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: auditClock.version,
        action: "advance",
      },
      now,
    );
    if (dispelClock && dispelClock.order[dispelClock.turn].characterId !== thirdFeat.id)
      dispelClock = await auditEnc.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: dispelClock.version,
          action: "advance",
        },
        now,
      );
    if (!dispelClock) throw Error("dispel turn missing");
    const refreshedCaster = await store.readSheet(player.token, campaign.id, thirdFeat.id, now);
    const refreshedTarget = await store.readSheet(player.token, campaign.id, featHero.id, now);
    if (!refreshedCaster || !refreshedTarget) throw Error("dispel revision missing");
    const dispelDraft = {
      operationId: crypto.randomUUID(),
      characterId: thirdFeat.id,
      targetId: featHero.id,
      expectedBranch: 0,
      expectedRevision: refreshedCaster.revision,
      targetRevision: refreshedTarget.revision,
      encounterId: dispelClock.encounterId,
      encounterVersion: dispelClock.version,
      confirmed: true,
      distanceFeet: 10,
      points: 5,
    };
    const dsp = await Promise.all([
      auditCast.psionicDispel(owner.token, campaign.id, dispelDraft, now),
      auditCast.psionicDispel(owner.token, campaign.id, dispelDraft, now),
    ]);
    expect(dsp[0]).toMatchObject({ removed: 1, points: 5, checks: [{ dc: 23, success: true }] });
    expect(dsp[1]).toEqual(dsp[0]);
    expect(await store.readSheet(player.token, campaign.id, thirdFeat.id, now)).toMatchObject({
      sheet: { details: { psionics: { currentPowerPoints: 5 } } },
    });
    const timeSheet = await store.readSheet(player.token, campaign.id, featHero.id, now);
    if (!timeSheet || timeSheet.sheet.system !== CampaignSystem.Dnd35)
      throw Error("time sheet missing");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...timeSheet.sheet,
        details: {
          ...timeSheet.sheet.details,
          alchemicalEffects: [
            {
              kind: "antitoxin",
              encounterId: dispelClock.encounterId,
              expiresRound: dispelClock.round + 20,
              amount: 5,
            },
          ],
        },
      }),
      featHero.id,
    ).run();
    auditClock = dispelClock;
    await auditEnc.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: auditClock.version,
        action: "end",
      },
      now,
    );
    const afterEnd = await store.readSheet(player.token, campaign.id, featHero.id, now);
    expect(afterEnd).toMatchObject({
      sheet: { details: { alchemicalEffects: [{ kind: "antitoxin", expiresRound: 20 }] } },
    });
    if (!afterEnd) throw Error("after end missing");
    const elapsed = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: featHero.id,
      expectedRevision: afterEnd.revision,
      confirmed: true,
      action: "advance-time",
      elapsedRounds: 10,
    };
    const elapsedPair = await Promise.all([
      auditCast.alchemyResolve(owner.token, campaign.id, elapsed, now),
      auditCast.alchemyResolve(owner.token, campaign.id, elapsed, now),
    ]);
    expect(elapsedPair[0]).toMatchObject({ revision: afterEnd.revision + 1, elapsedRounds: 10 });
    expect(elapsedPair[1]).toEqual(elapsedPair[0]);
    expect(await store.readSheet(player.token, campaign.id, featHero.id, now)).toMatchObject({
      sheet: { details: { alchemicalEffects: [{ expiresRound: 10 }] } },
    });
    const registeredAttack = {
      ...newFeat,
      operationId: crypto.randomUUID(),
      expectedRevision: afterEnd.revision + 1,
      action: "register-special-attack",
      featId: undefined,
      choice: undefined,
      specialFeature: {
        featureId: "audit-breath",
        dc: 15,
        kind: "reflex",
        effect: { kind: "damage", type: "fire", count: 2, sides: 6, halfOnSave: true },
        uses: 1,
      },
    };
    expect(await casts.firstTenFeat(player.token, campaign.id, registeredAttack, now)).toBeNull();
    expect(await casts.firstTenFeat(owner.token, campaign.id, registeredAttack, now)).toMatchObject(
      { featureId: "audit-breath" },
    );
    expect(
      await casts.firstTenFeat(
        owner.token,
        campaign.id,
        {
          ...newFeat,
          operationId: crypto.randomUUID(),
          expectedRevision: afterEnd.revision + 2,
          featId: "ability-focus",
          choice: "audit-breath",
        },
        now,
      ),
    ).toMatchObject({ featId: "ability-focus" });
    const specialActor = await store.readSheet(player.token, campaign.id, featHero.id, now),
      specialVictim = await store.readSheet(player.token, campaign.id, thirdFeat.id, now);
    if (
      !specialActor ||
      specialActor.sheet.system !== CampaignSystem.Dnd35 ||
      !specialVictim ||
      specialVictim.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("special fixture");
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...specialVictim.sheet,
        details: {
          ...specialVictim.sheet.details,
          combat: { ...specialVictim.sheet.details?.combat, savingThrows: { reflex: { base: 0 } } },
        },
      }),
      thirdFeat.id,
    ).run();
    const priorSpecial = await auditEnc.current(owner.token, campaign.id, now);
    if (!priorSpecial) throw Error("special encounter");
    let specialClock = await auditEnc.start(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: priorSpecial.version,
        participants: [
          { characterId: featHero.id, sheetRevision: specialActor.revision },
          { characterId: thirdFeat.id, sheetRevision: specialVictim.revision },
        ],
      },
      now,
    );
    if (!specialClock) throw Error("special start");
    if (specialClock.order[specialClock.turn].characterId !== featHero.id)
      specialClock = await auditEnc.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: specialClock.version,
          action: "advance",
        },
        now,
      );
    if (!specialClock) throw Error("special turn");
    const specialFresh = await store.readSheet(player.token, campaign.id, featHero.id, now),
      victimFresh = await store.readSheet(player.token, campaign.id, thirdFeat.id, now);
    if (!specialFresh || !victimFresh) throw Error("special revisions");
    // Convert the synthetic registered breath to electricity for this test,
    // and enable Conductivity on the victim with a qualifying recorded exposure.
    if (
      specialFresh.sheet.system !== CampaignSystem.Dnd35 ||
      victimFresh.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("conductivity fixture");
    const electricEnc = specialClock.encounterId;
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...specialFresh.sheet,
        details: {
          ...specialFresh.sheet.details,
          featContext: {
            ...specialFresh.sheet.details?.featContext,
            tacticalPosition: { encounterId: electricEnc, side: "a", x: 0, y: 0 },
          },
          combat: { ...specialFresh.sheet.details?.combat, savingThrows: { reflex: { base: 0 } } },
          features: specialFresh.sheet.details?.features?.map((f) =>
            f.featureId === "audit-breath"
              ? {
                  ...f,
                  specialSave: {
                    ...f.specialSave!,
                    effect: {
                      kind: "damage",
                      type: "electricity",
                      count: 2,
                      sides: 6,
                      halfOnSave: false,
                    },
                  },
                }
              : f,
          ),
        },
      }),
      featHero.id,
    ).run();
    await sql(
      "UPDATE character_sheets SET sheet=? WHERE character_id=?",
      JSON.stringify({
        ...victimFresh.sheet,
        details: {
          ...victimFresh.sheet.details,
          feats: [...(victimFresh.sheet.details?.feats ?? []), { featId: "conductivity" }],
          featContext: {
            ...victimFresh.sheet.details?.featContext,
            spelltouchedEnabled: true,
            spellExposure: ["lightning-bolt"],
            tacticalPosition: { encounterId: electricEnc, side: "b", x: 1, y: 0 },
          },
        },
      }),
      thirdFeat.id,
    ).run();
    const specialAction = {
      operationId: crypto.randomUUID(),
      expectedBranch: 0,
      characterId: featHero.id,
      targetId: thirdFeat.id,
      expectedRevision: specialFresh.revision,
      targetRevision: victimFresh.revision,
      encounterId: specialClock.encounterId,
      encounterVersion: specialClock.version,
      confirmed: true,
      featureId: "audit-breath",
    };
    const specialCast = createCampaignSpellStore(binding, (n) => (n === 20 ? 10 : n));
    const specialPair = await Promise.all([
      specialCast.specialAttack(owner.token, campaign.id, specialAction, now),
      specialCast.specialAttack(owner.token, campaign.id, specialAction, now),
    ]);
    expect(specialPair[0]).toMatchObject({
      dc: 17,
      damage: 12,
      targetRevision: victimFresh.revision + 1,
    });
    expect(specialPair[1]).toEqual(specialPair[0]);
    const reflected = {
      ...specialAction,
      operationId: crypto.randomUUID(),
      characterId: thirdFeat.id,
      targetId: featHero.id,
      expectedRevision: victimFresh.revision + 1,
      targetRevision: specialFresh.revision + 1,
      featureId: "conductivity",
    };
    const reflectedPair = await Promise.all([
      specialCast.specialAttack(owner.token, campaign.id, reflected, now),
      specialCast.specialAttack(owner.token, campaign.id, reflected, now),
    ]);
    expect(reflectedPair[0]).toMatchObject({
      sourceOperationId: specialAction.operationId,
      damage: 6,
    });
    expect(reflectedPair[1]).toEqual(reflectedPair[0]);
    expect(
      await specialCast.specialAttack(
        owner.token,
        campaign.id,
        {
          ...reflected,
          operationId: crypto.randomUUID(),
          expectedRevision: reflected.expectedRevision + 1,
          targetRevision: reflected.targetRevision + 1,
        },
        now,
      ),
    ).toBeNull();
    // The same reaction must be available after a real enchanted weapon hit.
    // The original breath used this turn's standard action; advance to the next round.
    for (let i = 0; i < 2; i++) {
      specialClock = await auditEnc.transition(
        owner.token,
        campaign.id,
        {
          operationId: crypto.randomUUID(),
          expectedBranch: 0,
          expectedVersion: specialClock.version,
          action: "advance",
        },
        now,
      );
      if (!specialClock) throw Error("shock turn");
    }
    const shockActor = await store.readSheet(player.token, campaign.id, featHero.id, now),
      shockVictim = await store.readSheet(player.token, campaign.id, thirdFeat.id, now);
    if (
      !shockActor ||
      shockActor.sheet.system !== CampaignSystem.Dnd35 ||
      !shockVictim ||
      shockVictim.sheet.system !== CampaignSystem.Dnd35
    )
      throw Error("shock fixture");
    const shockDef = {
      ...weaponDef,
      id: "synthetic-shock-weapon",
      extension: { enhancement: 2, properties: ["shock"] },
    };
    await createD20CatalogStore(binding).publish(shockDef);
    await sql("INSERT INTO items(id,name) VALUES(?,?)", shockDef.id, shockDef.name).run();
    const shockEntry = crypto.randomUUID();
    await sql(
      "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES(?,?,?,1)",
      shockEntry,
      featHero.id,
      shockDef.id,
    ).run();
    await writeFixture(featHero.id, {
      ...shockActor.sheet,
      details: {
        ...shockActor.sheet.details,
        conditions: [],
        equipment: { equipped: [{ slot: "hand", inventoryEntryId: shockEntry }] },
        combat: {
          ...shockActor.sheet.details?.combat,
          hitPoints: { current: 100, maximum: 100 },
          attacks: [
            {
              id: "shock-sword",
              label: "Shock sword",
              mode: "melee",
              inventoryEntryId: shockEntry,
              weaponDefinitionId: propertyBase,
              enhancement: 2,
              attackBonuses: [30],
              damage: "1d8",
              damageType: ["slashing"],
              wielding: "one-handed",
            },
          ],
        },
      },
    });
    await writeFixture(thirdFeat.id, {
      ...shockVictim.sheet,
      details: {
        ...shockVictim.sheet.details,
        conditions: [],
        combat: {
          ...shockVictim.sheet.details?.combat,
          hitPoints: { current: 100, maximum: 100 },
          energyResistance: [{ typeId: "electricity", amount: 2 }],
        },
      },
    });
    const shockAttack = {
      ...propertyAttack,
      operationId: crypto.randomUUID(),
      attackerId: featHero.id,
      targetId: thirdFeat.id,
      attackerRevision: shockActor.revision,
      targetRevision: shockVictim.revision,
      attackId: "shock-sword",
      encounterId: specialClock.encounterId,
      encounterVersion: specialClock.version,
      distanceFeet: 5,
    };
    const shockPair = await Promise.all([
      propStore.attack(owner.token, campaign.id, shockAttack, now),
      propStore.attack(owner.token, campaign.id, shockAttack, now),
    ]);
    expect(shockPair[0]).toMatchObject({ hit: true, weaponImpact: { electricityDamage: 4 } });
    expect(shockPair[1]).toEqual(shockPair[0]);
    expect(await store.readSheet(player.token, campaign.id, thirdFeat.id, now)).toMatchObject({
      sheet: {
        details: {
          featContext: { conductivity: { damage: 4, operationId: shockAttack.operationId } },
        },
      },
    });
    await auditEnc.transition(
      owner.token,
      campaign.id,
      {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        expectedVersion: specialClock.version,
        action: "end",
      },
      now,
    );
    const artBeforeClaim = await store.readSheet(player.token, campaign.id, art.id, now);
    if (!artBeforeClaim || artBeforeClaim.sheet.system !== CampaignSystem.Dnd35)
      throw Error("feat claim fixture");
    const featClaim = {
      ...startArt,
      operationId: crypto.randomUUID(),
      expectedRevision: artBeforeClaim.revision,
      action: "claim-feat",
      workshopFeat: "scribe-scroll",
    };
    expect(await casts.advanceArtificer(player.token, campaign.id, featClaim, now)).toBeNull();
    const claims = await Promise.all([
      casts.advanceArtificer(owner.token, campaign.id, featClaim, now),
      casts.advanceArtificer(owner.token, campaign.id, featClaim, now),
    ]);
    expect(claims[0]).toMatchObject({
      revision: artBeforeClaim.revision + 1,
      pendingCraftingFeats: 5,
      artificer: { level: 12 },
    });
    expect(claims[1]).toEqual(claims[0]);
    expect(
      await casts.advanceArtificer(
        owner.token,
        campaign.id,
        {
          ...featClaim,
          operationId: crypto.randomUUID(),
          expectedRevision: artBeforeClaim.revision + 1,
        },
        now,
      ),
    ).toBeNull();
    await sql("DELETE FROM character_inventory WHERE character_id=?", art.id).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", artSpell.id).run();
    await sql("DELETE FROM character_inventory WHERE character_id=?", craftActor.id).run();
    await sql(
      "DELETE FROM d20_catalog_entities WHERE entity_id IN (?,?)",
      craftDef.id,
      scrollDef.id,
    ).run();
    await sql("DELETE FROM character_inventory WHERE id=?", wandDef.id + "-owned").run();
    for (const item of [itemDef, wandDef])
      await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", item.id).run();
    await sql(
      "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT 'inventory',coalesce(max(revision),0)+1,0,?,'Synthetic activation complete' FROM feature_flag_changes WHERE key='inventory'",
      ids[0],
    ).run();
    await sql("DELETE FROM character_inventory WHERE id=?", "planar-focus-owned").run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", allyDef.id).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", outsiderDef.id).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", summonDef.id).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", summonCreature.id).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", incomingId).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", concId).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", areaId).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", effectId).run();
    await sql("DELETE FROM d20_catalog_entities WHERE entity_id=?", definition.id).run();
    await sql("DELETE FROM campaign_memories WHERE campaign_id=?", campaign.id).run();
    for (const key of ["campaigns", "characters"])
      await sql(
        "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT ?,coalesce(max(revision),0)+1,0,?,'Synthetic combat test complete' FROM feature_flag_changes WHERE key=?",
        key,
        ids[0],
        key,
      ).run();
  }, 90000);
  it("commits one server-issued gameplay check and memory under concurrent retries, refuses stale and unauthorized actions", async () => {
    const now = new Date(),
      at = now.getTime();
    const ids = ["action-owner", "action-player", "action-visitor"];
    await Promise.all(ids.map((id) => createAuthorizationUser(binding, id, at)));
    const auth = createAuthWebSessionStore(binding);
    const [owner, player, visitor] = await Promise.all(
      ids.map((id) => auth.create(id, now, new Date(at + 600000))),
    );
    const sql = (s: string, ...a: (string | number)[]) => binding.prepare(s).bind(...a);
    for (const key of ["campaigns", "characters"])
      await sql(
        "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT ?,coalesce(max(revision),0)+1,1,?,'Synthetic check test' FROM feature_flag_changes WHERE key=?",
        key,
        ids[0],
        key,
      ).run();
    const store = createCampaignPersistenceStore(binding);
    const campaign = await store.createCampaign(
      owner.token,
      { name: "Check fixture", system: CampaignSystem.Dnd35 },
      now,
    );
    if (!campaign) throw new Error("Missing campaign");
    await sql(
      "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)",
      campaign.id,
      ids[1],
      at,
    ).run();
    const hero = await store.createCharacter(player.token, campaign.id, { name: "Hero" }, now);
    if (!hero) throw new Error("Missing hero");
    const rolls = vi.fn().mockReturnValueOnce(17).mockReturnValue(2);
    const checks = createCampaignActionChecks(binding, rolls);
    const draft = {
      operationId: crypto.randomUUID(),
      characterId: hero.id,
      expectedBranch: 0,
      expectedRevision: 1,
      statistic: "ability.str.modifier",
      action: "Move a fictional boulder",
    };
    expect(await checks.pending(visitor.token, campaign.id, now)).toBeNull();
    expect(await checks.submit(visitor.token, campaign.id, draft, now)).toBeNull();
    expect(await checks.submit(owner.token, campaign.id, draft, now)).toBeNull();
    expect(
      await checks.submit(player.token, campaign.id, { ...draft, statistic: "skill.unknown" }, now),
    ).toBeNull();
    expect(
      await checks.submit(player.token, campaign.id, { ...draft, expectedBranch: 1 }, now),
    ).toBeNull();
    expect(await checks.submit(player.token, campaign.id, draft, now)).toMatchObject({
      operationId: draft.operationId,
    });
    expect(
      await checks.submit(player.token, campaign.id, { ...draft, action: "Different action" }, now),
    ).toBeNull();
    const approval = { operationId: draft.operationId, difficulty: 10 },
      receipt = { operationId: draft.operationId };
    expect(await checks.approve(player.token, campaign.id, approval, now)).toBeNull();
    expect(await checks.resolve(player.token, campaign.id, receipt, now)).toBeNull();
    expect(rolls).not.toHaveBeenCalled();
    expect(await checks.approve(owner.token, campaign.id, approval, now)).toMatchObject({
      difficulty: 10,
    });
    const [a, b] = await Promise.all([
      checks.resolve(player.token, campaign.id, receipt, now),
      checks.resolve(player.token, campaign.id, receipt, now),
    ]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ operationId: draft.operationId });
    expect(
      await sql(
        "SELECT count(*) n FROM campaign_memories WHERE campaign_id=? AND operation_id=?",
        campaign.id,
        draft.operationId,
      ).first("n"),
    ).toBe(1);
    const prior = rolls.mock.calls.length;
    expect(await checks.resolve(player.token, campaign.id, receipt, now)).toEqual(a);
    expect(rolls.mock.calls.length).toBe(prior);
    const next = { ...draft, operationId: crypto.randomUUID() };
    expect(await checks.submit(player.token, campaign.id, next, now)).toBeTruthy();
    expect(
      await checks.approve(
        owner.token,
        campaign.id,
        { operationId: next.operationId, difficulty: 10 },
        now,
      ),
    ).toBeTruthy();
    const saved = await store.saveSheet(
      player.token,
      campaign.id,
      hero.id,
      1,
      newBuiltInSheet(CampaignSystem.Dnd35),
      now,
    );
    expect(saved).toMatchObject({ state: "saved" });
    expect(
      await checks.resolve(player.token, campaign.id, { operationId: next.operationId }, now),
    ).toBeNull();
    await sql("UPDATE auth_web_sessions SET revoked_at=? WHERE user_id=?", at, ids[1]).run();
    expect(await checks.resolve(player.token, campaign.id, receipt, now)).toBeNull();
    expect(await checks.pending(player.token, campaign.id, now)).toBeNull();
    await sql("DELETE FROM campaign_memories WHERE campaign_id=?", campaign.id).run();
    for (const key of ["campaigns", "characters"])
      await sql(
        "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT ?,coalesce(max(revision),0)+1,0,?,'Synthetic check test complete' FROM feature_flag_changes WHERE key=?",
        key,
        ids[0],
        key,
      ).run();
  });
  it("journals XP once per action and enforces recipient, campaign, and reward authority", async () => {
    const ownerId = "reward-test-owner";
    const memberId = "reward-test-member";
    const extraId = "reward-test-other";
    const now = new Date(Date.now() - 100);
    const at = now.getTime();
    await Promise.all(
      [ownerId, memberId, extraId].map((id) => createAuthorizationUser(binding, id, at)),
    );
    const auth = createAuthWebSessionStore(binding);
    const [owner, member, extra] = await Promise.all(
      [ownerId, memberId, extraId].map((id) => auth.create(id, now, new Date(at + 600_000))),
    );
    const sql = (query: string, ...values: (string | number)[]) =>
      binding.prepare(query).bind(...values);
    for (const flag of ["campaigns", "characters", "inventory"])
      await sql(
        `INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason)
      SELECT ?1,coalesce(max(revision),0)+1,1,?2,'Synthetic reward test' FROM feature_flag_changes WHERE key=?1`,
        flag,
        ownerId,
      ).run();
    try {
      const persistence = createCampaignPersistenceStore(binding);
      const gameplay = createCampaignGameplayStore(binding);
      const c = await persistence.createCampaign(
        owner.token,
        { name: "Rewards preview", system: CampaignSystem.Dnd35 },
        now,
      );
      const other = await persistence.createCampaign(
        owner.token,
        { name: "Separate campaign", system: CampaignSystem.Pathfinder2eRemaster },
        now,
      );
      if (!c || !other) throw new Error("Expected campaign fixtures.");
      for (const id of [memberId, extraId])
        await sql(
          "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)",
          c.id,
          id,
          at,
        ).run();
      const hero = await persistence.createCharacter(
        member.token,
        c.id,
        { name: "Reward hero" },
        now,
      );
      const separate = await persistence.createCharacter(
        owner.token,
        other.id,
        { name: "Other hero" },
        now,
      );
      if (!hero || !separate) throw new Error("Expected character fixtures.");

      expect(await gameplay.rewardTargets(owner.token, c.id, "", now)).toEqual({
        items: [{ id: hero.id, name: "Reward hero" }],
        next: null,
      });
      expect(await gameplay.rewardTargets(member.token, c.id, "", now)).toBeNull();
      expect(await gameplay.rewardTargets(member.token, other.id, "", now)).toBeNull();
      expect(await gameplay.rewardTargets(owner.token, c.id, hero.id, now)).toEqual({
        items: [],
        next: null,
      });
      await sql(
        "INSERT INTO campaign_assistant_roles(campaign_id,user_id,appointed_at) VALUES(?,?,?)",
        c.id,
        extraId,
        at,
      ).run();
      await sql(
        "INSERT INTO campaign_assistant_grants(campaign_id,user_id,permission,granted_at) VALUES(?,?,'rewards',?)",
        c.id,
        extraId,
        at,
      ).run();
      expect(await gameplay.rewardTargets(extra.token, c.id, "", now)).toMatchObject({
        items: [{ id: hero.id, name: "Reward hero" }],
      });
      await sql(
        "DELETE FROM campaign_assistant_roles WHERE campaign_id=? AND user_id=?",
        c.id,
        extraId,
      ).run();
      expect(await gameplay.rewardTargets(extra.token, c.id, "", now)).toBeNull();

      const catalog = createCampaignEquipmentCatalog(binding);
      const standard = await catalog.list(member.token, c.id, "", "", now);
      expect(standard).toMatchObject({
        system: CampaignSystem.Dnd35,
        rulesetVersion: 1,
        next: null,
      });
      expect(standard?.items.map((item) => item.id)).toEqual(
        starterEquipment
          .filter((row) => row.system === CampaignSystem.Dnd35)
          .map((item) => item.id),
      );
      expect(await catalog.list(member.token, other.id, "", "", now)).toBeNull();
      expect(await catalog.list(owner.token, other.id, "", "ROPE", now)).toEqual({
        system: CampaignSystem.Pathfinder2eRemaster,
        rulesetVersion: 1,
        items: [
          {
            id: "pf2remaster-starter-rope",
            name: "Rope",
            sourceKey: "endless-codex-generic-equipment-v1",
          },
        ],
        next: null,
      });
      expect((await catalog.list(owner.token, other.id, "", "%", now))?.items).toEqual([]);
      expect(
        (
          await catalog.list(owner.token, other.id, "pf2remaster-starter-chalk", "", now)
        )?.items.map((row) => row.id),
      ).toEqual(["pf2remaster-starter-rope"]);
      expect(
        await createCampaignGameplayStore(binding).grantItem(
          owner.token,
          c.id,
          {
            operationId: crypto.randomUUID(),
            characterId: hero.id,
            itemId: "pf2remaster-starter-rope",
            amount: 1,
          },
          now,
        ),
      ).toEqual({ state: "missing" });
      const op = { operationId: crypto.randomUUID(), characterId: hero.id, amount: 50 };
      expect(await gameplay.grantExperience(member.token, c.id, op, now)).toEqual({
        state: "missing",
      });
      expect(
        await gameplay.grantExperience(owner.token, c.id, { ...op, characterId: separate.id }, now),
      ).toEqual({ state: "missing" });
      const attempts = await Promise.all([
        gameplay.grantExperience(owner.token, c.id, op, now),
        gameplay.grantExperience(owner.token, c.id, op, now),
      ]);
      expect(attempts.map((result) => result.state).sort()).toEqual(["already-granted", "granted"]);
      for (const result of attempts)
        expect(result).toMatchObject({
          event: { operationId: op.operationId, sequence: 1, experience: 50, sheetRevision: 2 },
        });
      expect(await gameplay.grantExperience(owner.token, c.id, { ...op, amount: 51 }, now)).toEqual(
        { state: "conflict" },
      );
      expect(await persistence.readSheet(member.token, c.id, hero.id, now)).toMatchObject({
        revision: 2,
        sheet: { experience: 50 },
      });
      expect(await persistence.saveSheet(member.token, c.id, hero.id, 1, hero.sheet, now)).toEqual({
        state: "conflict",
      });
      expect(await gameplay.journal(extra.token, c.id, 0, now)).toEqual({ events: [], next: null });
      expect(await gameplay.journal(member.token, c.id, 0, now)).toMatchObject({
        events: [{ amount: 50 }],
      });
      expect(await gameplay.journal(member.token, other.id, 0, now)).toBeNull();
      await binding.batch([
        sql(
          "INSERT INTO campaign_assistant_roles(campaign_id,user_id,appointed_at) VALUES(?,?,?)",
          c.id,
          extraId,
          at,
        ),
        sql(
          "INSERT INTO campaign_assistant_grants(campaign_id,user_id,permission,granted_at) VALUES(?,?,'rewards',?)",
          c.id,
          extraId,
          at,
        ),
      ]);
      expect(
        await gameplay.grantExperience(
          extra.token,
          c.id,
          { ...op, operationId: crypto.randomUUID(), amount: 5 },
          now,
        ),
      ).toMatchObject({ state: "granted", event: { sequence: 2, experience: 55 } });
      await sql(
        "DELETE FROM campaign_assistant_roles WHERE campaign_id=? AND user_id=?",
        c.id,
        extraId,
      ).run();
      expect(
        await gameplay.grantExperience(
          extra.token,
          c.id,
          { ...op, operationId: crypto.randomUUID() },
          now,
        ),
      ).toEqual({ state: "missing" });
      expect(
        await gameplay.grantExperience(
          owner.token,
          c.id,
          { ...op, operationId: crypto.randomUUID(), amount: 99999999 },
          now,
        ),
      ).toEqual({ state: "missing" });
      await expect(
        sql(
          `INSERT INTO campaign_gameplay_events(campaign_id,operation_id,sequence,kind,actor_id,character_id,amount,resulting_experience,resulting_sheet_revision,recorded_at)
        VALUES(?,?,3,'grant-experience',?,?,1,56,200,?)`,
          c.id,
          crypto.randomUUID(),
          ownerId,
          hero.id,
          at,
        ).run(),
      ).rejects.toThrow(/did not update/);
      expect(await gameplay.journal(owner.token, c.id, 2, now)).toEqual({ events: [], next: null });
      expect(await persistence.readSheet(member.token, c.id, hero.id, now)).toMatchObject({
        revision: 3,
        sheet: { experience: 55 },
      });
      const app = createApp();
      const origin = "http://localhost:5173";
      const env = {
        DB: binding,
        APP_ENV: "test",
        AUTH_OAUTH_PREVIEW_ORIGIN: origin,
        AUTH_PRODUCT_ROUTES_ENABLED: "true",
        AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "true",
        ANONYMOUS_RATE_LIMITER: { limit: async () => ({ success: true }) },
      } as unknown as Env;
      const post = (procedure: string, body: unknown, proof?: string) =>
        app.request(
          origin + "/api/v1/trpc/" + procedure,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "CF-Connecting-IP": "192.0.2.7",
              Origin: origin,
              Cookie: "authjs.session-token=" + owner.token,
              ...(proof ? { "X-CSRF-Token": proof } : {}),
            },
            body: JSON.stringify(body),
          },
          env,
        );
      const csrf = (
        await (
          await post("authorization.csrf", null)
        ).json<{ result: { data: { csrfToken: string } } }>()
      ).result.data.csrfToken;
      expect((await post("campaigns.grantExperience", { campaignId: c.id, ...op })).status).toBe(
        403,
      );

      const readXP = (campaignId: string, characterId: string, token?: string) =>
        app.request(
          origin +
            "/api/v1/trpc/characters.experienceTable?input=" +
            encodeURIComponent(JSON.stringify({ campaignId, characterId })),
          {
            headers: {
              "CF-Connecting-IP": "192.0.2.7",
              ...(token ? { Cookie: "authjs.session-token=" + token } : {}),
            },
          },
          env,
        );
      const xp = await readXP(c.id, hero.id, member.token);
      expect(xp.status).toBe(200);
      const xpJson = await xp.json<{
        result: {
          data: {
            revision: number;
            progression: unknown;
            table: { level: number; minimumExperience: number; nextLevelCost: number | null }[];
          };
        };
      }>();
      expect(xpJson.result.data).toMatchObject({
        revision: 3,
        progression: { level: 1, experience: 55, experienceToNext: 945 },
      });
      expect(xpJson.result.data.table).toHaveLength(200);
      expect(xpJson.result.data.table.at(-1)).toEqual({
        level: 200,
        minimumExperience: 19900000,
        nextLevelCost: null,
      });
      expect((await readXP(c.id, hero.id, owner.token)).status).toBe(404);
      expect((await readXP(other.id, hero.id, member.token)).status).toBe(404);
      expect((await readXP(c.id, hero.id)).status).toBe(401);
      const campaignCursor = { kind: "campaign", campaignId: c.id } as const;
      const heroCursor = { kind: "character", campaignId: c.id, characterId: hero.id } as const;
      const readCursor = (input: unknown, token?: string, bindings = env) =>
        app.request(
          origin +
            "/api/v1/trpc/campaigns.syncState?input=" +
            encodeURIComponent(JSON.stringify(input)),
          {
            headers: {
              "CF-Connecting-IP": "192.0.2.7",
              ...(token ? { Cookie: "authjs.session-token=" + token } : {}),
            },
          },
          bindings,
        );
      const parseCursor = async (response: Response) => {
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        return (await response.json<{ result: { data: { version: number; marker: string } } }>())
          .result.data;
      };
      const privateCursor = await parseCursor(await readCursor(heroCursor, member.token));
      expect(privateCursor).toEqual({
        version: 1,
        marker: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      expect(await parseCursor(await readCursor(heroCursor, member.token))).toEqual(privateCursor);
      expect((await readCursor(heroCursor, owner.token)).status).toBe(404);
      expect((await readCursor({ ...heroCursor, campaignId: other.id }, member.token)).status).toBe(
        404,
      );
      expect(
        (await readCursor({ ...campaignCursor, campaignId: other.id }, member.token)).status,
      ).toBe(404);
      expect((await readCursor(campaignCursor)).status).toBe(401);
      expect(
        (
          await readCursor(campaignCursor, member.token, {
            ...env,
            AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "false",
          })
        ).status,
      ).toBe(404);
      const sharedCursor = await parseCursor(await readCursor(campaignCursor, member.token));
      expect(await parseCursor(await readCursor(campaignCursor, owner.token))).not.toEqual(
        sharedCursor,
      );
      const retried = await post("campaigns.grantExperience", { campaignId: c.id, ...op }, csrf);
      expect(retried.status).toBe(200);
      expect(await retried.json()).toMatchObject({
        result: { data: { state: "already-granted", event: { experience: 50, sequence: 1 } } },
      });
      await binding.batch([
        sql(
          "INSERT INTO items(id,name) VALUES('material-dnd-rope','Synthetic rope'),('material-pf-kit','Synthetic kit')",
        ),
        sql(
          "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES('dnd-3.5',1,'material-dnd-rope'),('pathfinder-2e-remaster',1,'material-pf-kit')",
        ),
      ]);
      const item = {
        operationId: crypto.randomUUID(),
        characterId: hero.id,
        itemId: "material-dnd-rope",
        amount: 2,
      };
      expect(await gameplay.grantItem(member.token, c.id, item, now)).toEqual({ state: "missing" });
      expect(
        await gameplay.grantItem(owner.token, c.id, { ...item, itemId: "material-pf-kit" }, now),
      ).toEqual({ state: "missing" });
      expect(
        await gameplay.grantItem(owner.token, c.id, { ...item, characterId: separate.id }, now),
      ).toEqual({ state: "missing" });
      const repeated = await Promise.all([
        gameplay.grantItem(owner.token, c.id, item, now),
        gameplay.grantItem(owner.token, c.id, item, now),
      ]);
      expect(repeated.map((entry) => entry.state).sort()).toEqual(["already-granted", "granted"]);
      const firstItem = await sql(
        "SELECT quantity FROM character_inventory WHERE character_id=? AND item_id=?",
        hero.id,
        item.itemId,
      ).first("quantity");
      expect(firstItem).toBe(2);
      expect(
        await gameplay.grantItem(
          owner.token,
          c.id,
          { ...item, operationId: crypto.randomUUID(), amount: 1 },
          now,
        ),
      ).toMatchObject({ state: "granted", event: { balance: 3, sequence: 4 } });
      expect(
        await sql(
          "SELECT COUNT(*) AS stacks FROM character_inventory WHERE character_id=? AND item_id=?",
          hero.id,
          item.itemId,
        ).first("stacks"),
      ).toBe(1);
      const coins = {
        operationId: crypto.randomUUID(),
        characterId: hero.id,
        denomination: "gp",
        amount: 20,
      };
      expect(
        await gameplay.grantCurrency(
          owner.token,
          c.id,
          { ...coins, operationId: item.operationId },
          now,
        ),
      ).toEqual({ state: "conflict" });
      expect(await gameplay.grantCurrency(owner.token, c.id, coins, now)).toMatchObject({
        state: "granted",
        event: { balance: 20, sequence: 5 },
      });
      expect(await gameplay.grantCurrency(owner.token, c.id, coins, now)).toMatchObject({
        state: "already-granted",
        event: { balance: 20 },
      });
      expect(
        await gameplay.grantCurrency(
          owner.token,
          c.id,
          { ...coins, operationId: crypto.randomUUID(), denomination: "sp", amount: 3 },
          now,
        ),
      ).toMatchObject({ state: "granted", event: { balance: 3, sequence: 6 } });
      expect(await gameplay.coins(member.token, c.id, hero.id, now)).toEqual({
        coins: [
          { denomination: "gp", balance: 20 },
          { denomination: "sp", balance: 3 },
        ],
      });
      expect(await gameplay.coins(extra.token, c.id, hero.id, now)).toBeNull();
      expect(await gameplay.journal(member.token, c.id, 4, now)).toMatchObject({
        events: [
          { kind: "grant-currency", denomination: "gp" },
          { kind: "grant-currency", denomination: "sp" },
        ],
      });
      expect((await post("campaigns.grantItem", { campaignId: c.id, ...item }, csrf)).status).toBe(
        200,
      );
      expect(
        (await post("campaigns.grantCurrency", { campaignId: c.id, ...coins }, csrf)).status,
      ).toBe(200);

      const recentRewards = await gameplay.journal(
        owner.token,
        c.id,
        Number.MAX_SAFE_INTEGER,
        now,
        "before",
      );
      expect(recentRewards?.events.slice(0, 3)).toMatchObject([
        { kind: "grant-currency", recipientName: "Reward hero", sequence: 6 },
        { sequence: 5 },
        { sequence: 4 },
      ]);
      const priorDelegateJournal = await gameplay.journal(
        extra.token,
        c.id,
        Number.MAX_SAFE_INTEGER,
        now,
        "before",
      );
      expect(priorDelegateJournal?.events.map((event) => event.sequence)).toEqual([2]);

      const checkpoints = createCampaignCheckpointStore(binding);
      expect(await checkpoints.list(owner.token, c.id, now)).toEqual({ checkpoints: [] });
      expect(await checkpoints.list(member.token, c.id, now)).toBeNull();

      const playId = crypto.randomUUID();
      const activePlay = { active: { id: playId, startedAt: at } };
      expect(await checkpoints.playSession(member.token, c.id, now)).toBeNull();
      expect(await checkpoints.startPlaySession(member.token, c.id, playId, now)).toBeNull();
      expect(await checkpoints.startPlaySession(owner.token, other.id, playId, now)).toMatchObject({
        id: playId,
        endedAt: null,
      });
      expect(
        await checkpoints.startPlaySession(owner.token, other.id, crypto.randomUUID(), now),
      ).toBeNull();
      expect(await checkpoints.playSession(owner.token, other.id, now)).toEqual(activePlay);
      expect(await checkpoints.endPlaySession(member.token, other.id, playId, now)).toEqual({
        state: "missing",
      });
      expect(await checkpoints.endPlaySession(owner.token, c.id, playId, now)).toEqual({
        state: "missing",
      });
      expect(
        (await post("campaigns.endPlaySession", { campaignId: other.id, sessionId: playId }))
          .status,
      ).toBe(403);
      for (let tick = 0; tick < 4; tick++) {
        const id = crypto.randomUUID();
        expect(
          await checkpoints.create(
            owner.token,
            other.id,
            { checkpointId: id, name: "Pinned " + tick },
            now,
          ),
        ).toMatchObject({
          state: "created",
        });
        expect(await checkpoints.pin(owner.token, other.id, id, true, now)).toMatchObject({
          pinned: true,
        });
      }
      expect(await checkpoints.endPlaySession(owner.token, other.id, playId, now)).toEqual({
        state: "slots-pinned",
      });
      expect(await checkpoints.playSession(owner.token, other.id, now)).toEqual(activePlay);
      const replaceable = (await checkpoints.list(owner.token, other.id, now))?.checkpoints[0]?.id;
      if (!replaceable) throw new Error("Expected regular slots");
      await checkpoints.pin(owner.token, other.id, replaceable, false, now);
      await sql(`CREATE TRIGGER test_end_failure BEFORE UPDATE OF ended_at ON campaign_play_sessions
        BEGIN SELECT RAISE(ABORT,'synthetic play session write failure'); END`).run();
      try {
        await expect(
          checkpoints.endPlaySession(owner.token, other.id, playId, now),
        ).rejects.toThrow(/synthetic play session write failure/);
      } finally {
        await sql("DROP TRIGGER test_end_failure").run();
      }
      expect(await checkpoints.playSession(owner.token, other.id, now)).toEqual(activePlay);
      expect(
        (await checkpoints.list(owner.token, other.id, now))?.checkpoints.map((cp) => cp.id),
      ).toContain(replaceable);
      const [finishA, finishB] = await Promise.all([
        checkpoints.endPlaySession(owner.token, other.id, playId, now),
        checkpoints.endPlaySession(owner.token, other.id, playId, now),
      ]);
      expect([finishA.state, finishB.state].sort()).toEqual(["ended", "existing"]);
      if (!("checkpointId" in finishA)) throw new Error("Expected stable receipt");
      expect(finishB).toMatchObject({ checkpointId: finishA.checkpointId });
      expect(await checkpoints.playSession(owner.token, other.id, now)).toEqual({ active: null });
      expect(
        (await checkpoints.list(owner.token, other.id, now))?.checkpoints.filter(
          (cp) => cp.kind === "automatic",
        ),
      ).toEqual([expect.objectContaining({ id: finishA.checkpointId })]);
      await checkpoints.create(
        owner.token,
        other.id,
        { checkpointId: crypto.randomUUID(), name: "Rotate session save" },
        new Date(at + 1),
      );
      expect(
        (await checkpoints.list(owner.token, other.id, now))?.checkpoints.map((cp) => cp.id),
      ).not.toContain(finishA.checkpointId);
      const newerPlay = crypto.randomUUID();
      await checkpoints.startPlaySession(owner.token, other.id, newerPlay, now);
      expect(await checkpoints.endPlaySession(owner.token, other.id, playId, now)).toMatchObject({
        state: "existing",
        checkpointId: finishA.checkpointId,
      });
      expect(await checkpoints.playSession(owner.token, other.id, now)).toMatchObject({
        active: { id: newerPlay },
      });

      const initialProgress = {
        skillWorld: [
          {
            kind: "npc" as const,
            id: crypto.randomUUID(),
            title: "Restore fixture NPC",
            attitude: "hostile" as const,
          },
        ],
        quests: [{ id: crypto.randomUUID(), title: "Find the crossing", status: "open" as const }],
        encounters: [
          { id: crypto.randomUUID(), title: "River crossing", status: "active" as const, round: 1 },
        ],
      };
      expect(await checkpoints.readProgress(member.token, c.id, now)).toBeNull();
      expect(
        await checkpoints.saveProgress(
          member.token,
          c.id,
          { revision: 0, document: initialProgress },
          now,
        ),
      ).toBeNull();
      expect(
        await checkpoints.saveProgress(
          owner.token,
          c.id,
          { revision: 0, document: initialProgress },
          now,
        ),
      ).toEqual({
        revision: 1,
        document: initialProgress,
      });
      expect(
        await checkpoints.saveProgress(
          owner.token,
          c.id,
          { revision: 0, document: initialProgress },
          now,
        ),
      ).toBeNull();
      const beforeDetails = await persistence.readSheet(member.token, c.id, hero.id, now);
      if (!beforeDetails) throw new Error("Expected sheet before checkpoint");
      const checkpointDetails = {
        combat: { hitPoints: { maximum: 30, current: 22 } },
        feats: [{ featId: "fixture-feat" }],
      };
      expect(
        await persistence.saveSheet(
          member.token,
          c.id,
          hero.id,
          beforeDetails.revision,
          { ...beforeDetails.sheet, details: checkpointDetails },
          now,
        ),
      ).toMatchObject({ state: "saved" });

      const memories = createCampaignMemoryStore(binding);
      const draftMemory = {
        operationId: crypto.randomUUID(),
        expectedBranch: 0,
        key: "crossing-npc",
        kind: "npc",
        audience: "party",
        title: "Ferryman",
        summary: "The ferryman is friendly",
        characterId: hero.id,
      };
      const oldMemory = await memories.append(owner.token, c.id, draftMemory, now);
      expect(oldMemory).toMatchObject({ sequence: 1, branch: 0 });
      expect(await memories.append(member.token, c.id, draftMemory, now)).toBeNull();
      expect(
        await memories.append(owner.token, c.id, { ...draftMemory, summary: "conflict" }, now),
      ).toBeNull();
      expect(
        await memories.append(
          owner.token,
          c.id,
          { ...draftMemory, operationId: crypto.randomUUID(), characterId: "not-in-campaign" },
          now,
        ),
      ).toBeNull();
      const privateMemory = await memories.append(
        owner.token,
        c.id,
        {
          ...draftMemory,
          operationId: crypto.randomUUID(),
          audience: "owner",
          summary: "Hidden motivation",
        },
        now,
      );
      expect(privateMemory).toMatchObject({ sequence: 2 });
      expect(await memories.list(member.token, c.id, now)).toEqual([oldMemory]);
      expect(await memories.list(extra.token, "nonexistent-campaign", now)).toBeNull();
      const opening = { checkpointId: crypto.randomUUID(), name: "Before the crossing" };

      expect(await checkpoints.create(member.token, c.id, opening, now)).toEqual({
        state: "missing",
      });
      const initial = await checkpoints.create(owner.token, c.id, opening, now);
      expect(initial).toMatchObject({
        state: "created",
        checkpoint: { name: opening.name, kind: "manual", eventSequence: 6 },
      });
      expect(
        (await post("campaigns.createCheckpoint", { campaignId: c.id, ...opening })).status,
      ).toBe(403);
      const replay = await post(
        "campaigns.createCheckpoint",
        { campaignId: c.id, ...opening },
        csrf,
      );
      expect(replay.status).toBe(200);
      expect(await replay.json()).toMatchObject({ result: { data: { state: "existing" } } });

      const newMemory = await memories.append(
        owner.token,
        c.id,
        { ...draftMemory, operationId: crypto.randomUUID(), summary: "The ferryman turns hostile" },
        now,
      );
      expect(newMemory).toMatchObject({ sequence: 3 });
      expect(await memories.list(member.token, c.id, now)).toEqual([newMemory]);
      const rawSnapshot = await sql(
        "SELECT snapshot FROM campaign_checkpoints WHERE id=?",
        opening.checkpointId,
      ).first<string>("snapshot");
      expect(rawSnapshot).toBeTruthy();
      const snapshot = JSON.parse(rawSnapshot ?? "{}");
      expect(snapshot).toMatchObject({
        system: CampaignSystem.Dnd35,
        sheetVersion: 1,
        journalSequence: 6,
        memorySequence: 2,
        characters: [
          {
            id: hero.id,
            sheet: { experience: 55 },
            inventory: [{ itemId: item.itemId, quantity: 3 }],
            coins: [
              { denomination: "gp", balance: 20 },
              { denomination: "sp", balance: 3 },
            ],
          },
        ],
      });
      for (const key of ["ownerId", "roles", "billing", "name", "chat"])
        expect(snapshot.characters[0]).not.toHaveProperty(key);
      expect(await checkpoints.pin(member.token, c.id, opening.checkpointId, true, now)).toBeNull();
      expect(
        await checkpoints.pin(owner.token, c.id, opening.checkpointId, true, now),
      ).toMatchObject({ pinned: true });
      const ordinary = [];
      for (let tick = 1; tick <= 4; tick++) {
        const draft = { checkpointId: crypto.randomUUID(), name: "Automatic " + tick };
        ordinary.push(draft.checkpointId);
        expect(
          await checkpoints.createAutomatic(owner.token, c.id, draft, new Date(at + tick)),
        ).toMatchObject({ state: "created", checkpoint: { kind: "automatic" } });
      }
      const safety = crypto.randomUUID();
      await sql(
        `INSERT INTO campaign_checkpoints(id,campaign_id,name,kind,pinned,snapshot,event_sequence,created_at)
        SELECT ?,campaign_id,'Before restore','safety',0,snapshot,event_sequence,? FROM campaign_checkpoints WHERE id=?`,
        safety,
        at + 6,
        opening.checkpointId,
      ).run();
      const saved = await checkpoints.list(owner.token, c.id, new Date(at + 7));
      expect(saved?.checkpoints).toHaveLength(5);
      expect(saved?.checkpoints.map((row) => row.id)).toEqual([
        safety,
        ordinary[3],
        ordinary[2],
        ordinary[1],
        opening.checkpointId,
      ]);
      expect(saved?.checkpoints.every((row) => !Object.hasOwn(row, "snapshot"))).toBe(true);
      expect(await checkpoints.pin(owner.token, c.id, safety, true, now)).toBeNull();
      for (const id of ordinary.slice(1))
        expect(await checkpoints.pin(owner.token, c.id, id, true, now)).toMatchObject({
          pinned: true,
        });
      expect(
        await checkpoints.create(
          owner.token,
          c.id,
          { checkpointId: crypto.randomUUID(), name: "Nothing to evict" },
          now,
        ),
      ).toEqual({ state: "slots-pinned" });
      expect(await checkpoints.list(owner.token, c.id, new Date(at + 7))).toEqual({
        checkpoints: saved?.checkpoints.map((row) => ({ ...row, pinned: row.kind !== "safety" })),
      });
      await expect(
        sql("UPDATE campaign_checkpoints SET snapshot='{}' WHERE id=?", opening.checkpointId).run(),
      ).rejects.toThrow(/immutable/);
      const baseline = await checkpoints.preview(owner.token, c.id, opening.checkpointId, now);
      expect(baseline).toMatchObject({
        changes: { characterSheets: 0, inventories: 0, coinPurses: 0, laterJournalEntries: 0 },
      });
      expect(await checkpoints.preview(member.token, c.id, opening.checkpointId, now)).toBeNull();
      expect(
        await checkpoints.preview(owner.token, other.id, opening.checkpointId, now),
      ).toBeNull();
      expect(await checkpoints.preview(owner.token, c.id, opening.checkpointId, now)).toEqual(
        baseline,
      );

      if (!baseline) throw new Error("Expected owner preview");
      const requestId = crypto.randomUUID();
      expect(
        await checkpoints.ask(member.token, c.id, opening.checkpointId, requestId, now),
      ).toBeNull();
      expect(await checkpoints.appoint(member.token, c.id, ownerId, now)).toBeNull();
      expect(await checkpoints.appoint(owner.token, c.id, ownerId, now)).toBeNull();
      expect(await checkpoints.appoint(owner.token, c.id, memberId, now)).toEqual({
        userId: memberId,
      });
      expect((await checkpoints.queue(member.token, c.id, now))?.canRequest).toBe(true);
      expect(await checkpoints.queue(extra.token, c.id, now)).toBeNull();
      expect(
        await checkpoints.ask(owner.token, c.id, opening.checkpointId, requestId, now),
      ).toBeNull();
      expect(
        await checkpoints.ask(member.token, c.id, opening.checkpointId, requestId, now),
      ).toMatchObject({ id: requestId, requestedBy: memberId, approvedAt: null });
      expect(
        await checkpoints.ask(member.token, c.id, opening.checkpointId, crypto.randomUUID(), now),
      ).toBeNull();
      expect((await checkpoints.queue(owner.token, c.id, now))?.requests).toMatchObject([
        { id: requestId, requestedBy: memberId },
      ]);
      expect(
        await checkpoints.approve(
          member.token,
          c.id,
          opening.checkpointId,
          requestId,
          baseline.stateFingerprint,
          now,
        ),
      ).toBeNull();

      const advancedProgress = {
        skillWorld: [{ ...initialProgress.skillWorld[0], attitude: "friendly" as const }],
        quests: [{ ...initialProgress.quests[0]!, status: "completed" as const }],
        encounters: [{ ...initialProgress.encounters[0]!, round: 4 }],
      };
      expect(
        await checkpoints.saveProgress(
          owner.token,
          c.id,
          { revision: 1, document: advancedProgress },
          now,
        ),
      ).toMatchObject({ revision: 2 });
      const progressOnly = await checkpoints.preview(owner.token, c.id, opening.checkpointId, now);
      expect(progressOnly).toMatchObject({
        changes: { quests: 1, encounters: 1, characterSheets: 0, coinPurses: 0 },
      });
      expect(progressOnly?.stateFingerprint).not.toBe(baseline.stateFingerprint);
      const latest = await persistence.readSheet(member.token, c.id, hero.id, now);
      if (!latest) throw new Error("Expected current sheet");
      expect(
        await persistence.saveSheet(
          member.token,
          c.id,
          hero.id,
          latest.revision,
          {
            ...latest.sheet,
            experience: 57,
            details: { ...checkpointDetails, combat: { hitPoints: { maximum: 30, current: 10 } } },
          },
          now,
        ),
      ).toMatchObject({ state: "saved" });
      expect(
        await gameplay.grantCurrency(
          owner.token,
          c.id,
          { ...coins, operationId: crypto.randomUUID(), amount: 5 },
          now,
        ),
      ).toMatchObject({ state: "granted" });
      expect(await parseCursor(await readCursor(heroCursor, member.token))).not.toEqual(
        privateCursor,
      );
      expect(await parseCursor(await readCursor(campaignCursor, member.token))).toEqual(
        sharedCursor,
      );
      expect(
        await persistence.saveWorld(
          owner.token,
          c.id,
          0,
          { name: "Sync fixture world", premise: "", startingLocation: "" },
          now,
        ),
      ).toMatchObject({ revision: 1 });
      expect(await parseCursor(await readCursor(campaignCursor, member.token))).not.toEqual(
        sharedCursor,
      );

      const diff = await checkpoints.preview(owner.token, c.id, opening.checkpointId, now);
      expect(diff).toMatchObject({
        changes: { characterSheets: 1, inventories: 0, coinPurses: 1, laterJournalEntries: 1 },
      });
      expect(diff?.stateFingerprint).not.toBe(baseline?.stateFingerprint);

      if (!diff) throw new Error("Expected updated owner preview");
      expect(
        await checkpoints.approve(
          owner.token,
          c.id,
          opening.checkpointId,
          requestId,
          baseline.stateFingerprint,
          now,
        ),
      ).toBeNull();
      const owners = await Promise.all([
        checkpoints.approve(
          owner.token,
          c.id,
          opening.checkpointId,
          requestId,
          diff.stateFingerprint,
          now,
        ),
        checkpoints.approve(
          owner.token,
          c.id,
          opening.checkpointId,
          requestId,
          diff.stateFingerprint,
          now,
        ),
      ]);
      expect(owners.filter(Boolean)).toEqual([
        expect.objectContaining({ approvedBy: ownerId, approvedAt: at }),
      ]);
      expect((await checkpoints.queue(owner.token, c.id, now))?.requests).toMatchObject([
        { id: requestId, approvedBy: ownerId },
      ]);
      expect(await checkpoints.preview(owner.token, c.id, opening.checkpointId, now)).toEqual(diff);
      const revokedRequest = crypto.randomUUID();
      expect(
        await checkpoints.ask(member.token, c.id, opening.checkpointId, revokedRequest, now),
      ).toBeTruthy();
      expect(await checkpoints.revoke(owner.token, c.id, now)).toEqual({ userId: memberId });
      expect(await checkpoints.appoint(owner.token, c.id, memberId, now)).toBeTruthy();
      expect(
        await checkpoints.approve(
          owner.token,
          c.id,
          opening.checkpointId,
          revokedRequest,
          diff.stateFingerprint,
          now,
        ),
      ).toBeNull();
      expect(diff).not.toHaveProperty("snapshot");
      expect(await persistence.readSheet(member.token, c.id, hero.id, now)).toMatchObject({
        sheet: { experience: 57 },
      });

      const undoableId = crypto.randomUUID();
      expect(
        await checkpoints.ask(member.token, c.id, opening.checkpointId, undoableId, now),
      ).toBeTruthy();
      expect(
        await checkpoints.approve(
          owner.token,
          c.id,
          opening.checkpointId,
          undoableId,
          diff.stateFingerprint,
          now,
        ),
      ).toBeTruthy();
      expect(
        await checkpoints.executeRestore(
          member.token,
          c.id,
          opening.checkpointId,
          undoableId,
          diff.stateFingerprint,
          now,
        ),
      ).toBeNull();

      const lateReward = { ...coins, operationId: crypto.randomUUID(), amount: 1 };
      expect(await gameplay.grantCurrency(owner.token, c.id, lateReward, now)).toMatchObject({
        state: "granted",
      });
      const quantity = () =>
        sql(
          "SELECT quantity FROM character_inventory WHERE character_id=? AND item_id=?",
          hero.id,
          item.itemId,
        ).first("quantity");
      await sql(
        "UPDATE character_inventory SET quantity=7 WHERE character_id=? AND item_id=?",
        hero.id,
        item.itemId,
      ).run();
      const reviewed = await checkpoints.preview(owner.token, c.id, opening.checkpointId, now);
      if (!reviewed) throw new Error("Expected fresh pre-restore preview");
      expect(
        await checkpoints.executeRestore(
          owner.token,
          c.id,
          opening.checkpointId,
          undoableId,
          diff.stateFingerprint,
          now,
        ),
      ).toBeNull();
      expect(
        await checkpoints.executeRestore(
          owner.token,
          c.id,
          opening.checkpointId,
          undoableId,
          reviewed.stateFingerprint,
          now,
        ),
      ).toBeNull();

      const fresh = crypto.randomUUID();
      expect(
        await checkpoints.ask(member.token, c.id, opening.checkpointId, fresh, now),
      ).toBeTruthy();
      expect(
        await checkpoints.approve(
          owner.token,
          c.id,
          opening.checkpointId,
          fresh,
          reviewed.stateFingerprint,
          now,
        ),
      ).toBeTruthy();

      // A failure at the last step must undo intervening sheet and purse writes.
      await sql(`CREATE TRIGGER test_safety_failure BEFORE INSERT ON campaign_checkpoints
        WHEN NEW.kind='safety' BEGIN SELECT RAISE(ABORT,'synthetic safety write failure'); END`).run();
      try {
        await expect(
          checkpoints.executeRestore(
            owner.token,
            c.id,
            opening.checkpointId,
            fresh,
            reviewed.stateFingerprint,
            now,
          ),
        ).rejects.toThrow(/synthetic safety write failure/);
      } finally {
        await sql("DROP TRIGGER test_safety_failure").run();
      }
      expect(await persistence.readSheet(member.token, c.id, hero.id, now)).toMatchObject({
        sheet: { experience: 57 },
      });
      expect(await gameplay.coins(member.token, c.id, hero.id, now)).toMatchObject({
        coins: [
          { denomination: "gp", balance: 26 },
          { denomination: "sp", balance: 3 },
        ],
      });
      expect(
        (await checkpoints.list(owner.token, c.id, now))?.checkpoints.some(
          (checkpoint) => checkpoint.id === safety,
        ),
      ).toBe(true);
      expect(
        await sql(
          "SELECT count(*) AS runs FROM campaign_restore_runs WHERE campaign_id=?",
          c.id,
        ).first("runs"),
      ).toBe(0);

      expect(await quantity()).toBe(7);

      const applied = (
        await Promise.all([
          checkpoints.executeRestore(
            owner.token,
            c.id,
            opening.checkpointId,
            fresh,
            reviewed.stateFingerprint,
            now,
          ),
          checkpoints.executeRestore(
            owner.token,
            c.id,
            opening.checkpointId,
            fresh,
            reviewed.stateFingerprint,
            now,
          ),
        ])
      ).filter((row) => row !== null);
      expect(await checkpoints.readProgress(owner.token, c.id, now)).toEqual({
        revision: 3,
        document: initialProgress,
      });
      expect(
        await checkpoints.saveProgress(
          owner.token,
          c.id,
          { revision: 2, document: advancedProgress },
          now,
        ),
      ).toBeNull();
      expect(applied).toHaveLength(1);
      expect(await memories.list(member.token, c.id, now)).toEqual([oldMemory]);
      expect(await memories.authorized(owner.token, c.id, now)).toMatchObject({
        branch: 1,
        owner: 1,
      });
      expect(
        await memories.append(
          owner.token,
          c.id,
          { ...draftMemory, operationId: crypto.randomUUID() },
          now,
        ),
      ).toBeNull();
      const currentMemory = await memories.append(
        owner.token,
        c.id,
        {
          ...draftMemory,
          operationId: crypto.randomUUID(),
          expectedBranch: 1,
          key: "new-branch",
          summary: "The party finds a boat",
        },
        now,
      );
      expect(currentMemory).toMatchObject({ branch: 1, sequence: 4 });
      const vector = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
      const embed = vi.fn(async () => [vector]);
      const upsert = vi.fn(async (_: VectorizeVector[]) => ({ mutationId: "test" }));
      const match = (m: NonNullable<typeof oldMemory>) => ({
        id: m.fingerprint,
        score: 0.9,
        metadata: { fingerprint: m.fingerprint, sequence: m.sequence, branch: m.branch },
      });
      if (!oldMemory || !newMemory || !privateMemory || !currentMemory)
        throw new Error("Missing test memory");
      const query = vi.fn(async (_: number[], __?: VectorizeQueryOptions) => ({
        matches: [
          match(newMemory),
          match(privateMemory),
          match(oldMemory),
          match(oldMemory),
          match(currentMemory),
        ],
        count: 5,
      }));
      const service = createCampaignMemorySearch(memories, { upsert, query }, embed);
      expect(await service.indexNext(now)).toBe(true);
      expect(upsert.mock.calls[0][0][0].metadata).not.toHaveProperty("summary");
      expect(await service.recall(member.token, c.id, "ferryman", now)).toEqual([
        { memory: oldMemory, score: 0.9 },
        { memory: currentMemory, score: 0.9 },
      ]);
      expect(query).toHaveBeenCalledWith(vector, {
        namespace: await memoryNamespace(c.id, "party"),
        topK: 20,
        returnMetadata: "all",
        returnValues: false,
      });
      expect(await service.recall(owner.token, c.id, "ferryman", now, 1)).toEqual([
        { memory: privateMemory, score: 0.9 },
      ]);
      expect(await service.recall("invalid", c.id, "ferryman", now)).toBeNull();
      await expect(service.recall(owner.token, c.id, "", now)).rejects.toThrow(RangeError);
      embed.mockResolvedValueOnce([[1]]);
      await expect(service.recall(owner.token, c.id, "ferryman", now)).rejects.toThrow("embedding");
      expect(() => campaignMemorySearchFromEnv({ DB: binding })).toThrow("unavailable");

      expect(await quantity()).toBe(3);
      const after = await persistence.readSheet(member.token, c.id, hero.id, now);
      expect(after).toMatchObject({ sheet: { experience: 55, details: checkpointDetails } });
      expect(after?.revision).toBeGreaterThan(latest.revision);
      expect(await gameplay.coins(member.token, c.id, hero.id, now)).toMatchObject({
        coins: [
          { denomination: "gp", balance: 20 },
          { denomination: "sp", balance: 3 },
        ],
      });
      expect(await gameplay.journal(owner.token, c.id, 6, now)).toMatchObject({
        events: [
          { sequence: 7, onCurrentTimeline: false },
          { sequence: 8, onCurrentTimeline: false },
        ],
      });
      expect(await gameplay.grantCurrency(owner.token, c.id, lateReward, now)).toMatchObject({
        state: "already-granted",
      });
      expect((await checkpoints.queue(owner.token, c.id, now))?.requests).toContainEqual(
        expect.objectContaining({ id: fresh, appliedAt: at }),
      );
      const safetyId = applied[0]?.safetyId;
      if (!safetyId) throw new Error("Expected a safety checkpoint");
      expect(
        await sql(
          "SELECT count(*) AS saved FROM campaign_checkpoints WHERE campaign_id=? AND kind='safety'",
          c.id,
        ).first("saved"),
      ).toBe(1);
      const undo = await checkpoints.preview(owner.token, c.id, safetyId, now);
      if (!undo) throw new Error("Expected a safety preview");
      const undoId = crypto.randomUUID();
      expect(await checkpoints.ask(member.token, c.id, safetyId, undoId, now)).toBeTruthy();
      expect(
        await checkpoints.approve(owner.token, c.id, safetyId, undoId, undo.stateFingerprint, now),
      ).toBeTruthy();
      expect(
        await checkpoints.executeRestore(
          owner.token,
          c.id,
          safetyId,
          undoId,
          undo.stateFingerprint,
          now,
        ),
      ).toMatchObject({ requestId: undoId });
      expect(await memories.list(member.token, c.id, now)).toEqual([newMemory]);
      expect(await memories.authorized(owner.token, c.id, now)).toMatchObject({ branch: 2 });
      expect(await memories.list("invalid", c.id, now)).toBeNull();
      expect(await memories.append("invalid", c.id, draftMemory, now)).toBeNull();
      expect(await memories.append(owner.token, c.id, null, now)).toBeNull();
      expect(await service.indexNext(now)).toBe(true);
      expect(await service.indexNext(now)).toBe(true);
      expect(await service.indexNext(now)).toBe(true);
      expect(await service.indexNext(now)).toBe(false);
      expect(
        await campaignMemorySearchFromEnv({
          DB: binding,
          RULESET_PLUGIN_INDEX: { query, upsert } as unknown as VectorizeIndex,
          RULESET_EMBEDDINGS: { run: vi.fn() } as unknown as Ai,
        }),
      ).toBeDefined();

      expect(await persistence.readSheet(member.token, c.id, hero.id, now)).toMatchObject({
        sheet: { experience: 57 },
      });
      expect(await gameplay.coins(member.token, c.id, hero.id, now)).toMatchObject({
        coins: [
          { denomination: "gp", balance: 26 },
          { denomination: "sp", balance: 3 },
        ],
      });
      expect(await gameplay.journal(owner.token, c.id, 6, now)).toMatchObject({
        events: [
          { sequence: 7, onCurrentTimeline: true },
          { sequence: 8, onCurrentTimeline: true },
        ],
      });
      expect(await quantity()).toBe(7);
      expect(await checkpoints.readProgress(owner.token, c.id, now)).toEqual({
        revision: 4,
        document: advancedProgress,
      });

      await sql("UPDATE characters SET deleted_at=? WHERE id=?", at, hero.id).run();
      const missingHero = await checkpoints.preview(owner.token, c.id, opening.checkpointId, now);
      expect(missingHero?.changes.checkpointOnlyCharacters).toBe(1);
      if (!missingHero) throw new Error("Expected roster difference");
      const rosterRequest = crypto.randomUUID();
      expect(
        await checkpoints.ask(member.token, c.id, opening.checkpointId, rosterRequest, now),
      ).toBeTruthy();
      expect(
        await checkpoints.approve(
          owner.token,
          c.id,
          opening.checkpointId,
          rosterRequest,
          missingHero.stateFingerprint,
          now,
        ),
      ).toBeTruthy();
      expect(
        await checkpoints.executeRestore(
          owner.token,
          c.id,
          opening.checkpointId,
          rosterRequest,
          missingHero.stateFingerprint,
          now,
        ),
      ).toBeNull();
      expect(
        await sql("SELECT deleted_at FROM characters WHERE id=?", hero.id).first("deleted_at"),
      ).toBe(at);

      const lifecycle = createCampaignLifecycleStore(binding);
      const charScope = { kind: "character", campaignId: c.id } as const;
      const champScope = { kind: "campaign" } as const;
      expect(await lifecycle.change(charScope, hero.id, "recover", owner.token, now)).toBeNull();
      expect(await lifecycle.list(charScope, owner.token, "", now)).toEqual({
        items: [],
        next: null,
      });
      expect(await lifecycle.list(charScope, member.token, "", now)).toMatchObject({
        items: [{ id: hero.id, recoveryUntil: at + gameplayRecoveryWindowMs }],
      });
      expect(
        await lifecycle.change(charScope, hero.id, "recover", member.token, now),
      ).toMatchObject({ deletedAt: null });
      expect(await persistence.readSheet(member.token, c.id, hero.id, now)).toMatchObject({
        sheet: { experience: 57 },
      });
      const restoredFingerprint = await checkpoints.preview(
        owner.token,
        c.id,
        opening.checkpointId,
        now,
      );
      expect(restoredFingerprint?.stateFingerprint).not.toBe(missingHero.stateFingerprint);
      expect(await lifecycle.change(charScope, hero.id, "delete", owner.token, now)).toBeNull();
      expect(await lifecycle.change(charScope, hero.id, "delete", member.token, now)).toMatchObject(
        { deletedAt: at },
      );
      expect(await lifecycle.change(charScope, hero.id, "delete", member.token, now)).toBeNull();
      await sql(
        "UPDATE characters SET deleted_at=? WHERE id=?",
        at - gameplayRecoveryWindowMs,
        hero.id,
      ).run();
      expect(await lifecycle.list(charScope, member.token, "", now)).toEqual({
        items: [],
        next: null,
      });
      expect(await lifecycle.change(charScope, hero.id, "recover", member.token, now)).toBeNull();
      await sql(
        "UPDATE characters SET deleted_at=? WHERE id=?",
        at - gameplayRecoveryWindowMs + 1,
        hero.id,
      ).run();
      expect(
        await lifecycle.change(charScope, hero.id, "recover", member.token, now),
      ).toMatchObject({ deletedAt: null });
      const stablePreview = await checkpoints.preview(owner.token, c.id, opening.checkpointId, now);
      expect(await lifecycle.change(champScope, c.id, "delete", member.token, now)).toBeNull();
      expect(await lifecycle.change(champScope, c.id, "delete", owner.token, now)).toMatchObject({
        deletedAt: at,
      });
      expect(await lifecycle.list(champScope, member.token, "", now)).toEqual({
        items: [],
        next: null,
      });
      expect(await lifecycle.list(champScope, owner.token, "", now)).toMatchObject({
        items: [{ id: c.id, recoveryUntil: at + gameplayRecoveryWindowMs }],
      });
      expect(await persistence.readSheet(member.token, c.id, hero.id, now)).toBeNull();
      expect(await checkpoints.preview(owner.token, c.id, opening.checkpointId, now)).toBeNull();
      expect(await lifecycle.change(champScope, c.id, "recover", member.token, now)).toBeNull();
      expect(await lifecycle.change(champScope, c.id, "recover", owner.token, now)).toMatchObject({
        deletedAt: null,
      });
      expect(await persistence.readSheet(member.token, c.id, hero.id, now)).toMatchObject({
        sheet: { experience: 57 },
      });
      expect(
        (await checkpoints.preview(owner.token, c.id, opening.checkpointId, now))?.stateFingerprint,
      ).not.toBe(stablePreview?.stateFingerprint);
      const legacyId = crypto.randomUUID();
      await checkpoints.pin(owner.token, c.id, ordinary[3]!, false, now);
      await sql(
        `INSERT INTO campaign_checkpoints(id,campaign_id,name,kind,pinned,snapshot,event_sequence,created_at)
        SELECT ?,campaign_id,'Legacy checkpoint','manual',0,json_remove(snapshot,'$.progress'),event_sequence,?
        FROM campaign_checkpoints WHERE id=?`,
        legacyId,
        at,
        opening.checkpointId,
      ).run();
      const legacyPreview = await checkpoints.preview(owner.token, c.id, legacyId, now);
      expect(legacyPreview).toMatchObject({ changes: { quests: null, encounters: null } });
      if (!legacyPreview) throw new Error("Expected legacy checkpoint preview");
      const legacyRequest = crypto.randomUUID();
      expect(await checkpoints.ask(member.token, c.id, legacyId, legacyRequest, now)).toBeTruthy();
      expect(
        await checkpoints.approve(
          owner.token,
          c.id,
          legacyId,
          legacyRequest,
          legacyPreview.stateFingerprint,
          now,
        ),
      ).toBeTruthy();
      expect(
        await checkpoints.executeRestore(
          owner.token,
          c.id,
          legacyId,
          legacyRequest,
          legacyPreview.stateFingerprint,
          now,
        ),
      ).toBeTruthy();
      expect(await checkpoints.readProgress(owner.token, c.id, now)).toEqual({
        revision: 4,
        document: advancedProgress,
      });
      await sql(
        "UPDATE campaigns SET deleted_at=? WHERE id=?",
        at - gameplayRecoveryWindowMs,
        c.id,
      ).run();
      expect(await lifecycle.change(champScope, c.id, "recover", owner.token, now)).toBeNull();
      expect(await lifecycle.list(champScope, owner.token, "", now)).toEqual({
        items: [],
        next: null,
      });

      // Reconcile a synthetic older copy which still has a later-purged character.
      if (!rawSnapshot) throw new Error("Expected the old checkpoint payload");
      // Other integration scenarios can already have recorded a synthetic hard delete.
      const existingLedger = (
        await sql(
          "SELECT kind,entity_id AS entityId,campaign_id AS campaignId,recorded_at AS recordedAt FROM gameplay_deletion_tombstones",
        ).all()
      ).results;
      const manifests = async (generation: number, tombstones: unknown[]) => {
        const raw = JSON.stringify({
          version: 1,
          installationId: "local-restore-fixture",
          generation,
          tombstones: [...existingLedger, ...tombstones],
        });
        return {
          raw,
          head: {
            installationId: "local-restore-fixture",
            generation,
            manifestSha256: await hashOpaqueAuthToken(raw),
          },
        };
      };
      const emptyBackup = await manifests(1, []);
      const ledger = await manifests(2, [
        { kind: "character", entityId: hero.id, campaignId: c.id, recordedAt: at },
      ]);
      expect(
        await reconcileGameplayBackup(binding, "local-restore-fixture", ledger.raw, undefined),
      ).toMatchObject({ state: "rejected" });
      expect(
        await reconcileGameplayBackup(binding, "some-other-installation", ledger.raw, ledger.head),
      ).toMatchObject({ state: "rejected" });
      expect(
        await reconcileGameplayBackup(
          binding,
          "local-restore-fixture",
          emptyBackup.raw,
          ledger.head,
        ),
      ).toMatchObject({ state: "rejected" });
      expect(
        await reconcileGameplayBackup(binding, "local-restore-fixture", ledger.raw, ledger.head),
      ).toMatchObject({
        state: "blocked",
        campaigns: 0,
        characters: 1,
        checkpoints: 0,
      });
      expect(await lifecycle.list(charScope, member.token, "", now)).toEqual({
        items: [],
        next: null,
      });
      expect(await lifecycle.change(charScope, hero.id, "recover", member.token, now)).toBeNull();
      await expect(
        sql("UPDATE characters SET deleted_at=NULL WHERE id=?", hero.id).run(),
      ).rejects.toThrow(/permanently deleted/);
      await expect(
        sql(
          `INSERT INTO campaign_checkpoints(id,campaign_id,name,kind,pinned,snapshot,event_sequence,created_at)
        VALUES(?,?,'Copied old checkpoint','safety',0,?,6,?)`,
          crypto.randomUUID(),
          c.id,
          rawSnapshot,
          at,
        ).run(),
      ).rejects.toThrow(/checkpoint contains permanently deleted gameplay/);
      expect(
        await sql(
          "SELECT count(*) AS snapshots FROM campaign_checkpoints WHERE campaign_id=?",
          c.id,
        ).first("snapshots"),
      ).toBe(0);
      expect(await persistence.readSheet(owner.token, other.id, separate.id, now)).not.toBeNull();

      // Explicit scratch cleanup only. The verifier will not remove physical rows on its own.
      await sql("DELETE FROM character_inventory WHERE character_id=?", hero.id).run();
      await sql("DELETE FROM characters WHERE id=?", hero.id).run();
      await expect(
        sql(
          "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES (?,?,?,'Cannot return')",
          hero.id,
          c.id,
          memberId,
        ).run(),
      ).rejects.toThrow(/permanently deleted/);
      await expect(
        sql("DELETE FROM gameplay_deletion_tombstones WHERE entity_id=?", hero.id).run(),
      ).rejects.toThrow(/immutable/);
      expect(
        await reconcileGameplayBackup(binding, "local-restore-fixture", ledger.raw, ledger.head),
      ).toEqual({
        state: "verified",
        generation: 2,
        tombstones: existingLedger.length + 1,
      });
      const campaignLedger = await manifests(3, [
        { kind: "character", entityId: hero.id, campaignId: c.id, recordedAt: at },
        { kind: "campaign", entityId: other.id, campaignId: other.id, recordedAt: at },
      ]);
      expect(
        await reconcileGameplayBackup(
          binding,
          "local-restore-fixture",
          campaignLedger.raw,
          campaignLedger.head,
        ),
      ).toMatchObject({
        state: "blocked",
        campaigns: 1,
        characters: 1,
      });
      expect(await lifecycle.change(champScope, other.id, "recover", owner.token, now)).toBeNull();
      await expect(
        sql(
          "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES (?,?,?,'Blocked descendant')",
          crypto.randomUUID(),
          other.id,
          ownerId,
        ).run(),
      ).rejects.toThrow(/permanently deleted/);

      // A true scratch hard delete records an immutable ID automatically.
      const hardDeleted = "tombstone-hard-deleted-campaign";
      await sql(
        "INSERT INTO campaigns(id,owner_id,name) VALUES (?,?,'Synthetic hard-deleted campaign')",
        hardDeleted,
        ownerId,
      ).run();
      await sql("DELETE FROM campaigns WHERE id=?", hardDeleted).run();
      expect(
        await sql(
          "SELECT campaign_id FROM gameplay_deletion_tombstones WHERE kind='campaign' AND entity_id=?",
          hardDeleted,
        ).first("campaign_id"),
      ).toBe(hardDeleted);
      await expect(
        sql(
          "INSERT INTO campaigns(id,owner_id,name) VALUES (?,?,'Blocked old campaign')",
          hardDeleted,
          ownerId,
        ).run(),
      ).rejects.toThrow(/permanently deleted campaign/);
      await expect(
        sql(
          "INSERT OR REPLACE INTO gameplay_deletion_tombstones(kind,entity_id,campaign_id,recorded_at) VALUES('campaign',?,?,?)",
          hardDeleted,
          hardDeleted,
          1,
        ).run(),
      ).rejects.toThrow(/immutable/);
    } finally {
      await sql("DELETE FROM feature_flag_changes WHERE actor_id=?", ownerId).run();
    }
  }, 30_000);

  it("shares the verified dev identity preferences between the browser, Android and desktop", async () => {
    const access = createHostedDevAccountStore(binding);
    const subject = "synthetic-verified-access-subject";
    const other = "other-verified-access-subject";
    const now = new Date();
    const id = await access.prepare(subject, now);
    expect(await access.prepare(subject, now)).toBe(id);
    expect(await access.prepare(other, now)).not.toBe(id);
    await access.update(subject, { highContrast: true, textScale: 150 });
    const sessions = createAuthNativeSessionStore(binding);
    const web = await createAuthWebSessionStore(binding).create(
      id,
      now,
      new Date(now.getTime() + 900000),
    );
    const grants = createAuthNativeGrantStore(binding);
    async function client(clientId: string, redirectUri: string) {
      const binding = { clientId, redirectUri };
      const pkce = await createPkcePair();
      const grant = await grants.issue(web.token, binding, pkce.challenge, now);
      if (!grant) throw new Error("Expected sign-in grant");
      const result = await grants.redeem(grant.code, binding, pkce.verifier, now);
      if (!result) throw new Error("Expected native session");
      return result.accessToken;
    }
    const android = await client(
      "endless-codex-android",
      "https://dev.endless-codex.com/auth/native/android/callback",
    );
    const desktop = await client(
      "endless-codex-desktop",
      "http://127.0.0.1:49180/auth/native/desktop/callback",
    );
    expect(await sessions.readPreferences(android, "endless-codex-android", now)).toMatchObject({
      highContrast: true,
      textScale: 150,
    });
    await sessions.updatePreferences(
      android,
      "endless-codex-android",
      { reducedMotion: true },
      now,
    );
    expect(await sessions.readPreferences(desktop, "endless-codex-desktop", now)).toMatchObject({
      reducedMotion: true,
      textScale: 150,
    });
    await sessions.updatePreferences(desktop, "endless-codex-desktop", { textScale: 125 }, now);
    expect(await access.read(subject)).toMatchObject({
      textScale: 125,
      highContrast: true,
      reducedMotion: true,
    });
    expect(await access.read(other)).toMatchObject({
      textScale: 100,
      highContrast: false,
      reducedMotion: false,
    });
  });

  it("syncs one account across native platforms without opening another account or bypassing MFA", async () => {
    const now = new Date(Date.now() - 1000);
    const at = now.getTime();
    const grants = createAuthNativeGrantStore(binding);
    const browser = createAuthWebSessionStore(binding);
    const sessions = createAuthNativeSessionStore(binding);
    const primary = "preference-sync-primary";
    const secondary = "preference-sync-secondary";
    const desktop = {
      clientId: "endless-codex-desktop",
      redirectUri: "http://127.0.0.1:47637/auth/native/desktop/callback",
    };
    const android = {
      clientId: "endless-codex-android",
      redirectUri: "https://endless-codex.com/auth/native/android/callback",
    };

    for (const id of [primary, secondary]) {
      await binding.batch([
        binding.prepare("INSERT INTO users(id, display_name) VALUES (?, 'Sync fixture')").bind(id),
        binding
          .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,?,?)")
          .bind(id, id + "@example.test", at),
      ]);
    }

    async function signIn(userId: string, client: typeof android) {
      const web = await browser.create(userId, now, new Date(at + 900_000));
      const pkce = await createPkcePair();
      const grant = await grants.issue(web.token, client, pkce.challenge, now);
      if (!grant) throw new Error("Expected native sync grant");
      const result = await grants.redeem(grant.code, client, pkce.verifier, now);
      if (!result) throw new Error("Expected native sync session");
      return result;
    }

    const laptop = await signIn(primary, desktop);
    const phone = await signIn(primary, android);
    const otherPhone = await signIn(secondary, android);
    // The web editor stores partial values in this same row.
    await binding
      .prepare("INSERT INTO account_profile_settings (user_id,profile,preferences) VALUES (?,?,?)")
      .bind(primary, '{"biography":"private"}', '{"textScale":140}')
      .run();
    expect(await sessions.readPreferences(phone.accessToken, android.clientId, now)).toMatchObject({
      textScale: 140,
      highContrast: false,
      reducedMotion: false,
    });
    await Promise.all([
      sessions.updatePreferences(laptop.accessToken, desktop.clientId, { highContrast: true }, now),
      sessions.updatePreferences(phone.accessToken, android.clientId, { reducedMotion: true }, now),
    ]);
    const merged = await sessions.readPreferences(laptop.accessToken, desktop.clientId, now);
    expect(merged).toMatchObject({ textScale: 140, highContrast: true, reducedMotion: true });
    expect(merged).not.toHaveProperty("biography");
    await binding
      .prepare(
        "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT 'authEmailPassword',coalesce(max(revision),0)+1,1,?,'Native sync route fixture' FROM feature_flag_changes WHERE key='authEmailPassword'",
      )
      .bind(primary)
      .run();
    const env = {
      DB: binding,
      AUTH_NATIVE_SIGN_IN_PREVIEW_ENABLED: "true",
      AUTH_ANDROID_EMULATOR_PREVIEW_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ORIGIN: "http://localhost:4173",
    } as unknown as Env;
    const endpoint = (clientId: string, origin: string, access?: string, patch?: unknown) =>
      handleNativeAuthPreview(
        "preferences",
        new Request("http://localhost:4173/api/v1/auth/native/preferences", {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            ...(access ? { Authorization: "Bearer " + access } : {}),
          },
          body: JSON.stringify({ clientId, ...(patch ? { patch } : {}) }),
        }),
        env,
        "test",
      );
    expect((await endpoint(android.clientId, "http://tauri.localhost")).status).toBe(401);
    expect(
      (await endpoint(android.clientId, "http://tauri.localhost", laptop.accessToken)).status,
    ).toBe(401);
    const put = await endpoint(android.clientId, "http://tauri.localhost", phone.accessToken, {
      preferCaptions: false,
    });
    expect(put.status).toBe(200);
    expect(put.headers.get("Cache-Control")).toBe("no-store");
    const read = await endpoint(desktop.clientId, "http://localhost:4173", laptop.accessToken);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({
      preferCaptions: false,
      highContrast: true,
      reducedMotion: true,
    });

    const syncOrigin = "http://localhost:4173";
    const campaignWeb = await browser.create(primary, now, new Date(at + 900_000));
    const persist = createCampaignPersistenceStore(binding);
    for (const flag of ["campaigns", "characters"]) {
      await binding
        .prepare(
          "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT ?,coalesce(max(revision),0)+1,1,?,'Native campaign sync fixture' FROM feature_flag_changes WHERE key=?",
        )
        .bind(flag, primary, flag)
        .run();
    }
    const game = await persist.createCampaign(
      campaignWeb.token,
      { name: "Native campaign sync fixture", system: CampaignSystem.Dnd35 },
      now,
    );
    if (!game) throw new Error("Expected campaign");
    const hero = await persist.createCharacter(
      campaignWeb.token,
      game.id,
      { name: "Native sync hero" },
      now,
    );
    if (!hero) throw new Error("Expected character");
    const scope = { kind: "character", campaignId: game.id, characterId: hero.id } as const;
    const gameScope = { kind: "campaign", campaignId: game.id } as const;
    const nativeApp = createApp();
    const sync = (
      clientId: string,
      bearer: string | undefined,
      request: unknown,
      origin = "http://tauri.localhost",
      extra: Record<string, string> = {},
    ) =>
      nativeApp.request(
        syncOrigin + "/api/v1/auth/native/campaign-sync",
        {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
            ...extra,
          },
          body: JSON.stringify({ clientId, request }),
        },
        {
          ...env,
          APP_ENV: "test",
          AUTH_NATIVE_CAMPAIGN_SYNC_LOCAL_ENABLED: "true",
          AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED: "true",
        } as unknown as Env,
      );
    const authDesktop = (request: unknown) =>
      sync(desktop.clientId, laptop.accessToken, request, syncOrigin);
    const authAndroid = (request: unknown, access = phone.accessToken) =>
      sync(android.clientId, access, request);
    expect((await sync(android.clientId, undefined, scope)).status).toBe(401);
    expect(
      (await sync(android.clientId, phone.accessToken, scope, "https://external.example")).status,
    ).toBe(403);
    expect((await sync(android.clientId, laptop.accessToken, scope)).status).toBe(404);
    expect(
      (await sync(android.clientId, laptop.accessToken, { kind: "list-campaigns" })).status,
    ).toBe(404);
    expect((await authAndroid(scope, otherPhone.accessToken)).status).toBe(404);
    expect((await authAndroid({ kind: "list-campaigns" }, otherPhone.accessToken)).status).toBe(
      200,
    );
    const owned = await authAndroid({ kind: "list-characters", campaignId: game.id });
    expect(owned.status).toBe(200);
    expect(await owned.json()).toEqual({
      items: [{ id: hero.id, name: "Native sync hero" }],
      hasMore: false,
    });
    expect(
      await (
        await authAndroid({ kind: "list-characters", campaignId: game.id }, otherPhone.accessToken)
      ).json(),
    ).toEqual({ items: [], hasMore: false });
    const first = await authAndroid(scope);
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("no-store");
    const initial = await first.json();
    expect(initial).toEqual(await persist.readSyncMarker(campaignWeb.token, scope, now));
    expect(await (await authDesktop(scope)).json()).toEqual(initial);
    expect(await (await authAndroid(gameScope)).json()).toEqual(
      await (await authDesktop(gameScope)).json(),
    );
    const previous = await persist.readSheet(campaignWeb.token, game.id, hero.id, now);
    if (!previous) throw new Error("Expected initial sheet");
    await persist.saveSheet(
      campaignWeb.token,
      game.id,
      hero.id,
      previous.revision,
      { ...previous.sheet, experience: 10 },
      now,
    );
    const updated = await (await authDesktop(scope)).json();
    expect(updated).not.toEqual(initial);
    expect(await (await authAndroid(scope)).json()).toEqual(updated);

    const combined = await sessions.readPreferences(laptop.accessToken, desktop.clientId, now);

    expect(
      await binding
        .prepare("SELECT profile FROM account_profile_settings WHERE user_id=?")
        .bind(primary)
        .first("profile"),
    ).toBe('{"biography":"private"}');
    expect(
      await sessions.readPreferences(otherPhone.accessToken, android.clientId, now),
    ).toMatchObject({ textScale: 100, highContrast: false });
    expect(
      await sessions.updatePreferences(
        phone.accessToken,
        android.clientId,
        { userId: secondary, textScale: 125 },
        now,
      ),
    ).toBeNull();
    expect(
      await sessions.updatePreferences(
        phone.accessToken,
        desktop.clientId,
        { textScale: 125 },
        now,
      ),
    ).toBeNull();
    expect(await sessions.readPreferences(phone.refreshToken, android.clientId, now)).toBeNull();
    expect(
      await sessions.readPreferences(phone.accessToken, android.clientId, phone.accessExpiresAt),
    ).toBeNull();
    const rotation = await sessions.refresh(phone.refreshToken, android.clientId, now);
    if (!rotation) throw new Error("Expected rotation");
    expect(await sessions.readPreferences(phone.accessToken, android.clientId, now)).toBeNull();
    expect(await sessions.readPreferences(rotation.accessToken, android.clientId, now)).toEqual(
      combined,
    );
    const active = await sessions.findActive(rotation.accessToken, android.clientId, now);
    if (!active) throw new Error("Expected active family");
    await sessions.revokeFamily(primary, active.familyId, now);
    expect((await authAndroid(scope, rotation.accessToken)).status).toBe(404);
    expect(
      await sessions.updatePreferences(
        rotation.accessToken,
        android.clientId,
        { textScale: 125 },
        now,
      ),
    ).toBeNull();

    await binding
      .prepare(
        "INSERT INTO auth_totp_factors(user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES(?,?,?,1,?,?,?,0)",
      )
      .bind(primary, "sync-test-mfa", "0".repeat(96), at, at + 60000, at)
      .run();
    expect(await sessions.readPreferences(laptop.accessToken, desktop.clientId, now)).toBeNull();
    expect((await authDesktop(scope)).status).toBe(404);
    await binding
      .prepare(
        "DELETE FROM feature_flag_changes WHERE actor_id=? AND reason='Native campaign sync fixture'",
      )
      .bind(primary)
      .run();
    expect(
      await sessions.updatePreferences(
        laptop.accessToken,
        desktop.clientId,
        { textScale: 125 },
        now,
      ),
    ).toBeNull();
    await binding
      .prepare(
        "DELETE FROM feature_flag_changes WHERE key = 'authEmailPassword' AND actor_id = ? AND reason = 'Native sync route fixture'",
      )
      .bind(primary)
      .run();
  });

  it("redeems a native grant once with S256 and a matching registered redirect", async () => {
    const userId = "native-grant-fixture";
    const now = new Date("2026-01-01T00:00:00Z");
    const sessions = createAuthWebSessionStore(binding);
    const grants = createAuthNativeGrantStore(binding);
    const client = {
      clientId: "synthetic-desktop",
      redirectUri: "http://127.0.0.1:47637/callback",
    };
    await binding.batch([
      binding
        .prepare("INSERT INTO users(id,display_name) VALUES (?, 'Native fixture')")
        .bind(userId),
      binding
        .prepare(
          "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,'native-grant@example.test',1)",
        )
        .bind(userId),
    ]);
    const a = await createPkcePair();
    const b = await createPkcePair();
    const session = await sessions.create(userId, now, new Date(now.getTime() + 900_000));
    expect(
      await grants.issue(
        session.token,
        { ...client, redirectUri: "http://localhost:47637/callback" },
        a.challenge,
        now,
      ),
    ).toBeNull();
    expect(await grants.issue(session.token, client, a.challenge + "=", now)).toBeNull();
    const grant = await grants.issue(session.token, client, a.challenge, now);
    if (!grant) throw new Error("Expected native grant");
    expect(
      await grants.redeem(grant.code, { ...client, clientId: "other-fixture" }, a.verifier, now),
    ).toBeNull();
    expect(
      await grants.redeem(
        grant.code,
        { ...client, redirectUri: "http://127.0.0.1:47638/callback" },
        a.verifier,
        now,
      ),
    ).toBeNull();
    expect(await grants.redeem(grant.code, client, b.verifier, now)).toBeNull();
    expect(await grants.redeem(grant.code, client, a.challenge, now)).toBeNull();
    expect(await grants.redeem(grant.code, client, a.verifier, grant.expiresAt)).toBeNull();
    const attempts = await Promise.all(
      Array.from({ length: 3 }, () => grants.redeem(grant.code, client, a.verifier, now)),
    );
    const signedIn = attempts.filter((attempt) => attempt !== null);
    expect(signedIn).toHaveLength(1);
    const token = signedIn[0];
    const nativeSessions = createAuthNativeSessionStore(binding);
    const authenticated = await nativeSessions.findActive(token.accessToken, client.clientId, now);
    expect(authenticated).toMatchObject({ userId });
    expect(
      await nativeSessions.findActive(token.accessToken, client.clientId, token.accessExpiresAt),
    ).toBeNull();
    expect(await nativeSessions.findActive(token.refreshToken, client.clientId, now)).toBeNull();
    const minute = new Date(now.getTime() + 60_000);
    expect(await nativeSessions.refresh(token.refreshToken, "other-client", minute)).toBeNull();
    const rotation = await nativeSessions.refresh(token.refreshToken, client.clientId, minute);
    if (!rotation) throw new Error("Expected token rotation");
    expect(await nativeSessions.findActive(token.accessToken, client.clientId, minute)).toBeNull();
    expect(await nativeSessions.findActive(rotation.accessToken, client.clientId, minute)).toEqual(
      authenticated,
    );
    expect(await nativeSessions.refresh(token.refreshToken, client.clientId, minute)).toBeNull();
    expect(
      await nativeSessions.findActive(rotation.accessToken, client.clientId, minute),
    ).toBeNull();
    expect(await nativeSessions.refresh(rotation.refreshToken, client.clientId, minute)).toBeNull();

    const freshPair = await createPkcePair();
    const edgeGrant = await grants.issue(session.token, client, freshPair.challenge, now);
    if (!edgeGrant) throw new Error("Expected grant for family expiry test");
    const edgeTokens = await grants.redeem(edgeGrant.code, client, freshPair.verifier, now);
    if (!edgeTokens) throw new Error("Expected family for expiry test");
    const edge = await nativeSessions.refresh(
      edgeTokens.refreshToken,
      client.clientId,
      new Date(edgeTokens.refreshExpiresAt.getTime() - 5000),
    );
    expect(edge?.accessExpiresAt).toEqual(edgeTokens.refreshExpiresAt);
    expect(
      await nativeSessions.refresh(
        edgeTokens.refreshToken,
        client.clientId,
        edgeTokens.refreshExpiresAt,
      ),
    ).toBeNull();
    const stillPending = await grants.issue(session.token, client, b.challenge, now);
    if (!stillPending) throw new Error("Expected second native grant");
    await sessions.revoke(session.token, now);
    expect(await grants.redeem(stillPending.code, client, b.verifier, now)).toBeNull();
  });

  it("checks email passcodes atomically with expiration, browser binding, and a five-guess limit", async () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const email = "mfa-email-code@example.test";
    const userId = "email-otp-fixture";
    const key = await crypto.subtle.generateKey(
      { name: "HMAC", hash: "SHA-256", length: 256 },
      false,
      ["sign"],
    );
    const codes = createAuthEmailCodeStore(binding, key);
    const browser = "e".repeat(64);
    await binding.batch([
      binding
        .prepare("INSERT INTO users(id,display_name) VALUES (?, 'Email passcode fixture')")
        .bind(userId),
      binding
        .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,?,NULL)")
        .bind(userId, email),
    ]);
    expect(await codes.issue(email, browser, now)).toBeNull();
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at = ? WHERE user_id = ?")
      .bind(now.getTime(), userId)
      .run();
    const issued = await codes.issue(email, browser, now);
    const guess = await codes.issue(email, "f".repeat(64), now);
    if (!issued || !guess) throw new Error("Expected verified email passcodes");
    expect(issued.address).toBe(email);
    expect(issued.code).toMatch(/^[0-9]{6}$/);
    expect(await codes.issue(email, browser, now)).toBeNull();
    expect(await codes.verify("d".repeat(64), issued.code, now)).toBeNull();
    expect(await codes.verify(browser, issued.code, new Date(now.getTime() + 600_000))).toBeNull();
    const race = await Promise.all([
      codes.verify(browser, issued.code, now),
      codes.verify(browser, issued.code, now),
    ]);
    expect(race.filter(Boolean)).toEqual([{ userId }]);
    const wrong = guess.code === "000000" ? "000001" : "000000";
    for (let count = 0; count < 5; count++)
      expect(await codes.verify("f".repeat(64), wrong, now)).toBeNull();
    expect(await codes.verify("f".repeat(64), guess.code, now)).toBeNull();
    const verified = await binding
      .prepare("SELECT code_mac,attempts FROM auth_email_codes WHERE user_id = ?")
      .bind(userId)
      .all<{ code_mac: string; attempts: number }>();
    expect(verified.results.map(({ attempts }) => attempts).sort()).toEqual([1, 5]);
    expect(verified.results.every(({ code_mac }) => /^[0-9a-f]{64}$/.test(code_mac))).toBe(true);
    expect(
      await binding
        .prepare("SELECT id FROM auth_web_sessions WHERE user_id = ?")
        .bind(userId)
        .first(),
    ).toBeNull();
  });

  it("links only the selected provider to the current verified browser once and never transfers an identity", async () => {
    const credentials = createAuthCredentialStore(binding);
    const sessions = createAuthWebSessionStore(binding);
    const connections = createAuthConnectionStore(binding);
    const now = new Date("2026-01-01T00:00:00Z");
    const expires = new Date(now.getTime() + 900_000);
    const policy = { termsVersion: "terms-test-v1", privacyVersion: "privacy-test-v1" };
    const email = "account-connections@example.test";
    const password = "synthetic connection password";
    const { userId } = await credentials.register(
      {
        ...policy,
        email,
        password,
        displayName: "Connection fixture",
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at=? WHERE user_id=?")
      .bind(now.getTime(), userId)
      .run();
    const proof = await credentials.verifyFirstFactor(email, password);
    if (!proof) throw new Error("Expected verified password proof");
    const browser = await sessions.create(userId, now, expires);
    const other = await sessions.create(userId, now, expires);
    const providers = ["discord", "google", "github"] as const;
    for (const provider of providers) {
      const state = "fixture.oauth-state." + provider.repeat(6);
      const intent = await connections.begin(proof, browser.token, provider, now);
      if (!intent) throw new Error("Expected link intent");
      const subject = provider + "-external-1";
      expect(await connections.complete(intent, browser.token, provider, state, subject, now)).toBe(
        false,
      );
      expect(await connections.bindOAuthState(intent, other.token, provider, state, now)).toBe(
        false,
      );
      expect(await connections.bindOAuthState(intent, browser.token, provider, state, now)).toBe(
        true,
      );
      expect(
        await connections.complete(intent, browser.token, provider, state + "-wrong", subject, now),
      ).toBe(false);
      expect(await connections.complete(intent, other.token, provider, state, subject, now)).toBe(
        false,
      );
      const attempts = await Promise.all([
        connections.complete(intent, browser.token, provider, state, subject, now),
        connections.complete(intent, browser.token, provider, state, subject, now),
      ]);
      expect(attempts.filter(Boolean)).toHaveLength(1);
      expect(await connections.complete(intent, browser.token, provider, state, subject, now)).toBe(
        false,
      );
    }
    const record = await binding
      .prepare(
        "SELECT provider,action FROM auth_connection_events WHERE user_id=? ORDER BY provider",
      )
      .bind(userId)
      .all();
    expect(record.results).toEqual(
      [...providers].sort().map((provider) => ({ provider, action: "linked" })),
    );

    const otherEmail = "no-transfer@example.test";
    const second = await credentials.register(
      {
        ...policy,
        email: otherEmail,
        password,
        displayName: "No transfer fixture",
        ageAttested: true,
        acceptsTerms: true,
        acceptsPrivacy: true,
      },
      policy,
      now,
    );
    await binding
      .prepare("UPDATE auth_identities SET email_verified_at=? WHERE user_id=?")
      .bind(now.getTime(), second.userId)
      .run();
    const otherProof = await credentials.verifyFirstFactor(otherEmail, password);
    if (!otherProof) throw new Error("Expected separate account proof");
    const otherBrowser = await sessions.create(second.userId, now, expires);
    const collision = await connections.begin(otherProof, otherBrowser.token, "github", now);
    if (!collision) throw new Error("Expected link attempt by second user");
    const state = "synthetic.oauth.state.two.collision";
    expect(
      await connections.bindOAuthState(collision, otherBrowser.token, "github", state, now),
    ).toBe(true);
    expect(
      await connections.complete(
        collision,
        otherBrowser.token,
        "github",
        state,
        "github-external-1",
        now,
      ),
    ).toBe(false);
    expect(
      await binding
        .prepare(
          "SELECT user_id FROM auth_provider_accounts WHERE provider='github' AND provider_account_id='github-external-1'",
        )
        .first("user_id"),
    ).toBe(userId);
    await sessions.revoke(otherBrowser.token, now);
    expect(
      await connections.complete(
        collision,
        otherBrowser.token,
        "github",
        state,
        "unique-callback",
        now,
      ),
    ).toBe(false);
  });

  it("gates the Auth.js preview and completes a prelinked GitHub OAuth flow with a mock provider", async () => {
    const origin = "http://localhost:8787";
    const base = origin + "/api/v1/auth";
    const env = {
      DB: binding,
      APP_ENV: "test",
      AUTH_OAUTH_PREVIEW_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
      AUTH_SECRET: "only-a-synthetic-test-secret-at-least-thirty-two-bytes",
      AUTH_GITHUB_ID: "synthetic-id",
      AUTH_GITHUB_SECRET: "synthetic-secret",
    } as unknown as Env;
    const app = createApp();
    expect((await app.request(base + "/providers", {}, env)).status).toBe(404);
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
      .bind("oauth-preview", "Preview")
      .run();
    await binding
      .prepare("INSERT INTO auth_identities (user_id, email, email_verified_at) VALUES (?, ?, ?)")
      .bind("oauth-preview", "local@example.test", 1)
      .run();
    await binding
      .prepare(
        "INSERT INTO auth_provider_accounts (user_id, provider, provider_account_id) VALUES (?, ?, ?)",
      )
      .bind("oauth-preview", "github", "123")
      .run();
    await binding
      .prepare(
        "INSERT INTO feature_flag_changes (key, revision, enabled, actor_id, reason) VALUES ('authGitHub', 1, 1, 'oauth-preview', 'Synthetic preview')",
      )
      .run();

    const list = await app.request(base + "/providers", {}, env);
    expect(list.status).toBe(200);
    expect(list.headers.get("cache-control")).toBe("no-store");
    expect(list.headers.get("referrer-policy")).toBe("no-referrer");
    const signInPage = await app.request(base + "/signin", {}, env);
    expect(signInPage.status).toBe(200);
    expect(signInPage.headers.get("referrer-policy")).toBe("strict-origin");
    expect(Object.keys((await list.json()) as object)).toEqual(["github"]);
    expect(
      (await app.request("http://other.example.test/api/v1/auth/providers", {}, env)).status,
    ).toBe(404);
    const production = {
      ...env,
      APP_ENV: "production",
      ANONYMOUS_RATE_LIMITER: {
        async limit() {
          return { success: true };
        },
      },
    } as unknown as Env;
    expect(
      (
        await app.request(
          base + "/providers",
          { headers: { "cf-connecting-ip": "192.0.2.1" } },
          production,
        )
      ).status,
    ).toBe(404);

    const jar = new Map<string, string>();
    const acceptCookies = (response: Response) => {
      for (const value of response.headers.getSetCookie()) {
        const part = value.split(";", 1)[0];
        const at = part.indexOf("=");
        if (at >= 0) jar.set(part.slice(0, at), part.slice(at + 1));
      }
    };
    const headers = () => ({ origin, cookie: [...jar].map(([k, v]) => k + "=" + v).join("; ") });
    const csrf = await app.request(base + "/csrf", {}, env);
    acceptCookies(csrf);
    const { csrfToken } = (await csrf.json()) as { csrfToken: string };
    expect(csrfToken).toBeTruthy();
    const badStart = await app.request(
      base + "/signin/github",
      { method: "POST", headers: headers(), body: new URLSearchParams({ csrfToken: "wrong" }) },
      env,
    );
    expect(badStart.headers.get("location") ?? "").not.toContain("github.com");

    const originalFetch = globalThis.fetch;
    const providerCalls: string[] = [];
    let externalId = 123;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
        return originalFetch(input, init);
      providerCalls.push(url.hostname + url.pathname);
      if (url.hostname === "github.com" && url.pathname === "/login/oauth/access_token") {
        return Response.json({ access_token: "synthetic-provider-token", token_type: "Bearer" });
      }
      if (url.hostname === "api.github.com" && url.pathname === "/user") {
        return Response.json({
          id: externalId,
          login: "synthetic-user",
          name: "External",
          email: "local@example.test",
        });
      }
      throw new Error("Unexpected OAuth network destination");
    });
    try {
      const callback = async () => {
        const start = await app.request(
          base + "/signin/github",
          {
            method: "POST",
            headers: headers(),
            body: new URLSearchParams({ csrfToken, callbackUrl: origin }),
          },
          env,
        );
        expect(
          start.headers.get("location"),
          "OAuth initiation status " +
            start.status +
            ": " +
            (await start.clone().text()).slice(0, 160),
        ).toBeTruthy();
        const authorize = new URL(start.headers.get("location") ?? "");
        expect(authorize.hostname).toBe("github.com");
        acceptCookies(start);
        const qp = new URLSearchParams({ code: "synthetic-code" });
        const state = authorize.searchParams.get("state");
        if (state) qp.set("state", state);
        return app.request(base + "/callback/github?" + qp, { headers: headers() }, env);
      };

      // The same email from a different GitHub identity must not link or sign in.
      externalId = 999;
      const denied = await callback();
      expect(
        denied.headers.get("location") ?? "",
        "OAuth refusal status " +
          denied.status +
          ": " +
          (await denied.clone().text()).slice(0, 180) +
          " calls " +
          providerCalls.join(","),
      ).toContain("AccessDenied");
      expect(denied.headers.getSetCookie().some((v) => v.startsWith("authjs.session-token="))).toBe(
        false,
      );
      acceptCookies(denied);

      externalId = 123;
      const signedIn = await callback();
      expect(new URL(signedIn.headers.get("location") ?? "").href).toBe(origin + "/");
      acceptCookies(signedIn);
      expect(jar.get("authjs.session-token")).toMatch(/^[0-9a-f]{64}$/);
      const session = await app.request(base + "/session", { headers: headers() }, env);
      expect(await session.json()).toMatchObject({
        user: { id: "oauth-preview", name: "Preview" },
      });
      const signout = await app.request(
        base + "/signout",
        {
          method: "POST",
          headers: headers(),
          body: new URLSearchParams({ csrfToken, callbackUrl: origin }),
        },
        env,
      );
      expect(signout.status).toBe(302);
      expect(
        await (await app.request(base + "/session", { headers: headers() }, env)).json(),
      ).toBeNull();
      expect(providerCalls).toEqual([
        "github.com/login/oauth/access_token",
        "api.github.com/user",
        "github.com/login/oauth/access_token",
        "api.github.com/user",
      ]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("persists flag changes and audit history, rejects stale edits and concurrent writes", async () => {
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
      .bind("flag-actor", "Test administrator")
      .run();
    const repo = createFeatureFlagRepository(createDatabase(binding));
    expect(await repo.read("billing")).toEqual({ key: "billing", enabled: false, revision: 0 });
    const change = {
      key: "billing" as const,
      enabled: true,
      expectedRevision: 0,
      reason: "Release review",
    };
    const writes = await Promise.all([
      repo.append(change, "flag-actor"),
      repo.append(change, "flag-actor"),
    ]);
    expect(writes.filter(Boolean)).toHaveLength(1);
    expect(await repo.read("billing")).toEqual({ key: "billing", enabled: true, revision: 1 });
    expect(await repo.append(change, "flag-actor")).toBeNull();
    expect(await repo.append({ ...change, expectedRevision: 1 }, "flag-actor")).toBeNull();
    await expect(
      repo.append({ ...change, enabled: false, expectedRevision: 1 }, "missing-actor"),
    ).rejects.toThrow();
    expect(
      await repo.append({ ...change, enabled: false, expectedRevision: 1 }, "flag-actor"),
    ).toEqual({ key: "billing", enabled: false, revision: 2 });
    const history = await binding
      .prepare(
        "SELECT revision, enabled, actor_id, reason FROM feature_flag_changes WHERE key = ? ORDER BY revision",
      )
      .bind("billing")
      .all();
    expect(history.results).toEqual([
      { revision: 1, enabled: 1, actor_id: "flag-actor", reason: "Release review" },
      { revision: 2, enabled: 0, actor_id: "flag-actor", reason: "Release review" },
    ]);
  });

  it("enforces relational integrity and rolls back a failed D1 batch", async () => {
    await expect(
      binding.batch([
        binding
          .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
          .bind("rollback", "Test"),
        binding
          .prepare("INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)")
          .bind("orphan", "missing", "rollback", "Test"),
      ]),
    ).rejects.toThrow();
    expect(await createRepositories(createDatabase(binding)).users.findById("rollback")).toBeNull();
    expect((await binding.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  });

  it("reads real Drizzle rows and hides soft-deleted campaigns and characters without destroying inventory", async () => {
    await binding.batch([
      binding
        .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
        .bind("u", "Test player"),
      binding
        .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
        .bind("other", "Other player"),
      binding
        .prepare("INSERT INTO campaigns (id, owner_id, name) VALUES (?, ?, ?)")
        .bind("c", "u", "Test campaign"),
      binding
        .prepare("INSERT INTO campaigns (id, owner_id, name) VALUES (?, ?, ?)")
        .bind("other-c", "other", "Other campaign"),
      binding
        .prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES (?, ?)")
        .bind("c", "u"),
      binding
        .prepare("INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)")
        .bind("ch", "c", "u", "Test character"),
      binding.prepare("INSERT INTO items (id, name) VALUES (?, ?)").bind("i", "Test item"),
      binding
        .prepare(
          "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES (?, ?, ?, ?)",
        )
        .bind("inv", "ch", "i", 2),
    ]);
    const repos = createRepositories(createDatabase(binding));
    expect(await repos.users.findById("u")).toEqual({ id: "u", displayName: "Test player" });
    expect(await repos.users.findById("absent")).toBeNull();
    expect((await repos.campaigns.listActiveForOwner("u")).map((row) => row.id)).toEqual(["c"]);
    expect((await repos.campaigns.findActiveById("c"))?.deletedAt).toBeNull();
    expect((await repos.characters.listActiveForCampaign("c")).map((row) => row.id)).toEqual([
      "ch",
    ]);
    expect((await repos.characters.findActiveById("ch"))?.campaignId).toBe("c");
    expect(await repos.inventory.listForActiveCharacter("ch")).toEqual([
      { id: "inv", characterId: "ch", itemId: "i", quantity: 2 },
    ]);
    await expect(
      binding
        .prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES ('c', 'u')")
        .run(),
    ).rejects.toThrow();
    await expect(
      binding
        .prepare(
          "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES ('bad', 'ch', 'i', 0)",
        )
        .run(),
    ).rejects.toThrow();
    await expect(binding.prepare("DELETE FROM campaigns WHERE id = 'c'").run()).rejects.toThrow();
    const at = new Date("2026-01-01T00:00:00Z");
    expect(await repos.campaigns.softDelete("c", at)).toBe(true);
    expect(await repos.campaigns.softDelete("c", at)).toBe(false);
    expect(await repos.campaigns.findActiveById("c")).toBeNull();
    expect(await repos.characters.findActiveById("ch")).toBeNull();
    expect(await repos.characters.listActiveForCampaign("c")).toEqual([]);
    expect(await repos.inventory.listForActiveCharacter("ch")).toEqual([]);
    expect(
      await binding
        .prepare("SELECT quantity FROM character_inventory WHERE id = 'inv'")
        .first("quantity"),
    ).toBe(2);
    // Local recovery simulation only; no application restore API is authorized.
    await binding.prepare("UPDATE campaigns SET deleted_at = NULL WHERE id = 'c'").run();
    expect((await repos.inventory.listForActiveCharacter("ch")).length).toBe(1);
    expect(await repos.characters.softDelete("ch", at)).toBe(true);
    expect(await repos.characters.softDelete("ch", at)).toBe(false);
    expect(await repos.characters.findActiveById("ch")).toBeNull();
    expect(await repos.inventory.listForActiveCharacter("ch")).toEqual([]);
    expect(
      await binding
        .prepare("SELECT deleted_at FROM characters WHERE id = 'ch'")
        .first("deleted_at"),
    ).toBe(at.getTime());
  });

  it("propagates query failures and isolates databases", async () => {
    const repos = createRepositories(createDatabase(isolated));
    await expect(repos.users.findById("u")).rejects.toThrow();
    await isolated.batch(statements.map((sql) => isolated.prepare(sql)));
    expect(await repos.users.findById("u")).toBeNull();
  });

  it("reports local D1 readiness through the Hono health endpoint", async () => {
    const response = await createApp().request(
      "https://endless-codex.com/api/v1/health/detailed",
      {},
      { APP_ENV: "test", DB: binding } as never,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as { checks: { database: { status: string } } };
    expect(body.checks.database.status).toBe("ok");
  });
  it("requires a post-grant MFA session for staff action and denies the next request after revocation", async () => {
    const user = "authz-staff";
    const now = new Date();
    const at = now.getTime();
    const store = createAuthorizationStore(binding);
    const sessions = createAuthWebSessionStore(binding);
    await createAuthorizationUser(binding, user, at - 10_000);
    await binding
      .prepare(
        "INSERT INTO staff_role_assignments (user_id, role, granted_at) VALUES (?, 'finance', ?)",
      )
      .bind(user, at - 2_000)
      .run();
    const expiredPrivilegeSession = await sessions.create(
      user,
      new Date(at - 3_000),
      new Date(at + 60_000),
    );
    const fresh = await sessions.create(user, new Date(at - 1_000), new Date(at + 60_000));
    const missingMfa = await sessions.create(user, new Date(at - 500), new Date(at + 60_000));
    await binding
      .prepare(
        "INSERT INTO auth_totp_factors (user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES (?, 'authz-factor', ?, 1, ?, ?, ?, 2)",
      )
      .bind(user, "a".repeat(96), at - 9_000, at + 2_000, at - 5_000)
      .run();
    await binding
      .prepare(
        "UPDATE auth_web_sessions SET mfa_verified_factor_id = 'authz-factor' WHERE id IN (?, ?)",
      )
      .bind(expiredPrivilegeSession.id, fresh.id)
      .run();

    expect(await store.allowsStaff(missingMfa.token, "review-billing-dispute", now)).toBe(false);
    expect(
      await store.allowsStaff(expiredPrivilegeSession.token, "review-billing-dispute", now),
    ).toBe(false);
    expect(await store.allowsStaff(fresh.token, "review-billing-dispute", now)).toBe(true);
    expect(await store.allowsStaff(fresh.token, "refund", now)).toBe(false);
    await binding
      .prepare("UPDATE staff_role_assignments SET revoked_at = ? WHERE user_id = ?")
      .bind(at, user)
      .run();
    expect(await store.allowsStaff(fresh.token, "review-billing-dispute", now)).toBe(false);
  });

  it("scopes campaign grants to the signed-in member and never reuses revoked or removed grants", async () => {
    const now = new Date();
    const at = now.getTime();
    const owner = "authz-dm";
    const member = "authz-assistant";
    for (const user of [owner, member]) await createAuthorizationUser(binding, user, at - 2000);
    for (const id of ["authz-campaign", "authz-other"]) {
      await binding
        .prepare("INSERT INTO campaigns (id, owner_id, name) VALUES (?, ?, ?)")
        .bind(id, owner, id)
        .run();
      await binding
        .prepare("INSERT INTO campaign_members (campaign_id,user_id,joined_at) VALUES (?, ?, ?)")
        .bind(id, owner, at - 2000)
        .run();
    }
    const id = "authz-campaign";
    await binding.batch([
      binding
        .prepare("INSERT INTO campaign_members (campaign_id,user_id,joined_at) VALUES (?, ?, ?)")
        .bind(id, member, at - 2000),
      binding
        .prepare(
          "INSERT INTO campaign_assistant_roles (campaign_id,user_id,appointed_at) VALUES (?, ?, ?)",
        )
        .bind(id, member, at - 1000),
      binding
        .prepare(
          "INSERT INTO campaign_assistant_grants (campaign_id,user_id,permission,granted_at) VALUES (?, ?, 'combat', ?)",
        )
        .bind(id, member, at - 500),
    ]);
    const { token } = await createAuthWebSessionStore(binding).create(
      member,
      new Date(at - 1),
      new Date(at + 60000),
    );
    const store = createAuthorizationStore(binding);
    expect(await store.readCampaign(token, id, now)).toEqual({ id, name: id });
    expect(await store.allowsCampaign(token, id, "combat", now)).toBe(true);
    expect(await store.allowsCampaign(token, "authz-other", "combat", now)).toBe(false);
    expect(await store.allowsCampaign(token, id, "delegate-permission", now, owner)).toBe(false);
    await expect(
      binding
        .prepare(
          "INSERT INTO campaign_assistant_grants (campaign_id,user_id,permission,granted_at) VALUES (?, ?, 'transfer-ownership', ?)",
        )
        .bind(id, member, at)
        .run(),
    ).rejects.toThrow();
    await binding
      .prepare("DELETE FROM campaign_assistant_roles WHERE campaign_id = ? AND user_id = ?")
      .bind(id, member)
      .run();
    expect(await store.allowsCampaign(token, id, "combat", now)).toBe(false);
    expect(await store.readCampaign(token, id, now)).not.toBeNull();
    expect(
      await binding
        .prepare(
          "SELECT count(*) AS n FROM campaign_assistant_grants WHERE campaign_id = ? AND user_id = ?",
        )
        .bind(id, member)
        .first("n"),
    ).toBe(0);
    await binding
      .prepare("DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ?")
      .bind(id, member)
      .run();
    expect(await store.readCampaign(token, id, now)).toBeNull();
  });

  it("gates campaign reads on the actual local Worker route without leaking private campaigns", async () => {
    const at = Date.now();
    const owner = "authz-route-owner";
    const outsider = "authz-route-outsider";
    const id = "authz-route-campaign";
    for (const user of [owner, outsider]) await createAuthorizationUser(binding, user, at - 1000);
    await binding.batch([
      binding
        .prepare("INSERT INTO campaigns (id,owner_id,name) VALUES (?,?,'Local private campaign')")
        .bind(id, owner),
      binding
        .prepare("INSERT INTO campaign_members (campaign_id,user_id,joined_at) VALUES (?,?,?)")
        .bind(id, owner, at - 1000),
      binding
        .prepare(
          "INSERT INTO feature_flag_changes (key,revision,enabled,actor_id,reason) SELECT 'authEmailPassword',coalesce(max(revision),0)+1,1,?,'Synthetic role test' FROM feature_flag_changes WHERE key='authEmailPassword'",
        )
        .bind(owner),
    ]);
    const sessions = createAuthWebSessionStore(binding);
    const make = (user: string) => sessions.create(user, new Date(at - 1), new Date(at + 60_000));
    const [allowed, denied] = await Promise.all([make(owner), make(outsider)]);
    const origin = "http://localhost:8787";
    const url = origin + "/api/v1/auth/authorization/campaign/" + id;
    const app = createApp();
    const env = {
      DB: binding,
      APP_ENV: "test",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
      AUTH_AUTHORIZATION_PREVIEW_ENABLED: "true",
    } as unknown as Env;
    const request = (token: string, target = env, requestOrigin = origin, path = url) =>
      app.request(
        path,
        {
          method: "POST",
          headers: { origin: requestOrigin, cookie: "authjs.session-token=" + token },
        },
        target,
      );
    expect(
      (
        await request(allowed.token, {
          ...env,
          AUTH_AUTHORIZATION_PREVIEW_ENABLED: "false",
        } as unknown as Env)
      ).status,
    ).toBe(404);
    expect((await request(allowed.token, env, "http://other.test")).status).toBe(403);
    expect((await request(denied.token)).status).toBe(404);
    expect((await request(allowed.token, env, origin, url + "-missing")).status).toBe(404);
    const result = await request(allowed.token);
    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toEqual({ id, name: "Local private campaign" });
    await sessions.revoke(allowed.token, new Date());
    expect((await request(allowed.token)).status).toBe(404);
  });
  it("audits scoped role changes, revokes immediately, and transfers only with two current MFA sessions", async () => {
    const at = Date.now(),
      now = new Date(at);
    const [owner, player, other] = [
      "campaign-action-owner",
      "campaign-action-player",
      "campaign-action-other",
    ];
    const [campaign, second] = ["campaign-action-main", "campaign-action-secondary"];
    const sessions = createAuthWebSessionStore(binding);
    for (const who of [owner, player, other]) {
      await createAuthorizationUser(binding, who, at - 600_000);
      await binding
        .prepare(
          "INSERT INTO auth_totp_factors (user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES (?, ?, ?, 1, ?, ?, ?, 2)",
        )
        .bind(who, who + "-factor", "a".repeat(96), at - 600_000, at - 580_000, at - 590_000)
        .run();
    }
    for (const id of [campaign, second]) {
      await binding
        .prepare("INSERT INTO campaigns (id,owner_id,name) VALUES (?,?,?)")
        .bind(id, owner, id)
        .run();
      for (const who of id === campaign ? [owner, player, other] : [owner]) {
        await binding
          .prepare("INSERT INTO campaign_members (campaign_id,user_id,joined_at) VALUES (?,?,?)")
          .bind(id, who, at - 600_000)
          .run();
      }
    }
    async function token(who: string, age: number) {
      const s = await sessions.create(who, new Date(at - age), new Date(at + 600_000));
      await binding
        .prepare("UPDATE auth_web_sessions SET mfa_verified_factor_id=? WHERE id=?")
        .bind(who + "-factor", s.id)
        .run();
      return s.token;
    }
    const dm = await token(owner, 500),
      member = await token(player, 500);
    const wrong = await token(other, 500),
      stale = await token(owner, 300_000);
    const actions = createCampaignAuthorizationActions(binding);
    const checks = createAuthorizationStore(binding);
    const role = {
      kind: "save-role",
      role: "chronicler",
      name: "Chronicler",
      permissions: ["story"],
    };
    const assign = { kind: "set-custom", role: "chronicler", target: player };
    const assistant = { kind: "set-assistant", target: player, permissions: ["combat"] };
    expect(await actions.execute(stale, campaign, role, now)).toBeNull();
    expect(await actions.execute(dm, second, assign, now)).toBeNull();
    expect(await actions.execute(dm, campaign, { ...assistant, target: owner }, now)).toBeNull();
    expect(
      await actions.execute(
        dm,
        campaign,
        { ...assistant, permissions: ["transfer-ownership"] },
        now,
      ),
    ).toBeNull();
    expect(await actions.execute(member, campaign, role, now)).toBeNull();
    expect(await actions.ownHistory(dm, campaign, now)).toEqual([]);
    expect(await actions.execute(dm, campaign, role, now)).not.toBeNull();
    expect(await actions.execute(dm, campaign, assign, now)).not.toBeNull();
    expect(await checks.allowsCampaign(member, campaign, "story", now)).toBe(true);
    expect(await checks.allowsCampaign(member, campaign, "combat", now)).toBe(false);
    expect(await checks.allowsCampaign(member, second, "story", now)).toBe(false);
    expect(await actions.execute(dm, campaign, { ...role, permissions: [] }, now)).not.toBeNull();
    expect(await checks.allowsCampaign(member, campaign, "story", now)).toBe(false);
    expect(await actions.execute(dm, campaign, assistant, now)).not.toBeNull();
    expect(await checks.allowsCampaign(member, campaign, "combat", now)).toBe(true);
    expect(
      await actions.execute(dm, campaign, { kind: "remove-assistant", target: player }, now),
    ).not.toBeNull();
    expect(await checks.allowsCampaign(member, campaign, "combat", now)).toBe(false);
    expect(
      (await actions.ownHistory(member, campaign, now)).map((event) => event.kind).sort(),
    ).toEqual(["remove-assistant", "set-assistant", "set-custom"]);
    expect(await actions.ownHistory(wrong, campaign, now)).toEqual([]);

    // The app requires pinned origin, session-bound CSRF, and explicit confirmation.
    const app = createApp();
    const origin = "http://localhost:8787";
    const base = origin + "/api/v1/auth/authorization/campaign/" + campaign;
    const env = {
      DB: binding,
      APP_ENV: "test",
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
      AUTH_AUTHORIZATION_PREVIEW_ENABLED: "true",
    } as unknown as Env;
    await binding
      .prepare(
        "INSERT INTO feature_flag_changes (key,revision,enabled,actor_id,reason) SELECT 'authEmailPassword',coalesce(max(revision),0)+1,1,?,'Synthetic campaign authorization test' FROM feature_flag_changes WHERE key='authEmailPassword'",
      )
      .bind(owner)
      .run();
    function req(
      path: string,
      cookie: string,
      body: object,
      csrf?: string,
      requestOrigin = origin,
    ) {
      const headers: Record<string, string> = {
        origin: requestOrigin,
        cookie: "authjs.session-token=" + cookie,
        "content-type": "application/json",
      };
      if (csrf) headers["x-csrf-token"] = csrf;
      return app.request(
        base + "/" + path,
        { method: "POST", headers, body: JSON.stringify(body) },
        env,
      );
    }
    const initiate = { kind: "offer-transfer", target: player, confirm: true };
    const readCsrf = async (cookie: string) =>
      ((await (await req("csrf", cookie, {})).json()) as { csrfToken: string }).csrfToken;
    const dmCsrf = await readCsrf(dm);
    expect((await req("command", dm, initiate)).status).toBe(403);
    expect((await req("command", dm, initiate, dmCsrf, "http://external.test")).status).toBe(403);
    expect((await req("command", dm, { ...initiate, confirm: false }, dmCsrf)).status).toBe(400);
    expect(
      (await req("command", dm, { kind: "save-role", name: "x".repeat(5000) }, dmCsrf)).status,
    ).toBe(400);
    const offered = await req("command", dm, initiate, dmCsrf);
    expect(offered.status).toBe(200);
    const { id: offer } = (await offered.json()) as { id: string };
    expect(await actions.pendingOffer(wrong, campaign, now)).toBeNull();
    expect(await actions.pendingOffer(member, campaign, now)).toMatchObject({
      id: offer,
      targetUserId: player,
    });
    const accept = { kind: "accept-transfer", offer, confirm: true };
    expect(await actions.execute(wrong, campaign, accept, now)).toBeNull();
    expect(await actions.execute(member, second, accept, now)).toBeNull();
    const memberCsrf = await readCsrf(member);
    const concurrent = await Promise.all([
      req("command", member, accept, memberCsrf),
      req("command", member, accept, memberCsrf),
    ]);
    expect(concurrent.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(await actions.pendingOffer(member, campaign, new Date())).toBeNull();
    expect(await checks.allowsCampaign(dm, campaign, "world", new Date())).toBe(false);
    expect(await checks.allowsCampaign(member, campaign, "world", new Date())).toBe(true);
    expect(
      (await actions.ownHistory(member, campaign, new Date())).filter(
        (e) => e.kind === "accept-transfer",
      ),
    ).toHaveLength(1);
    expect(await actions.execute(dm, campaign, role, new Date())).toBeNull();
  });
  async function authorizationFixture(prefix: string) {
    const now = new Date(),
      at = now.getTime();
    const users = Object.fromEntries(
      await Promise.all(
        ["owner", "helper", "player", "other"].map(async (role) => {
          const id = prefix + "-" + role;
          await createAuthorizationUser(binding, id, at - 20_000);
          const session = await createAuthWebSessionStore(binding).create(
            id,
            new Date(at - 1000),
            new Date(at + 600_000),
          );
          if (role !== "player") {
            await binding.batch([
              binding
                .prepare(
                  "INSERT INTO auth_totp_factors (user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES (?,?,?,1,?,?,?,2)",
                )
                .bind(id, id + "-factor", "b".repeat(96), at - 10_000, at + 1000, at - 5000),
              binding
                .prepare("UPDATE auth_web_sessions SET mfa_verified_factor_id=? WHERE id=?")
                .bind(id + "-factor", session.id),
            ]);
          }
          return [role, { id, token: session.token }] as const;
        }),
      ),
    );
    return {
      now,
      at,
      owner: users.owner!,
      helper: users.helper!,
      player: users.player!,
      other: users.other!,
    };
  }

  it("restricts staff changes to a fresh owner and audits assignments and revocations", async () => {
    const { at, now, owner, helper, player, other } = await authorizationFixture("staff-action");
    await binding
      .prepare("INSERT INTO staff_role_assignments (user_id,role,granted_at) VALUES (?,'owner',?)")
      .bind(owner.id, at - 3000)
      .run();
    await expect(
      binding
        .prepare(
          "INSERT INTO staff_role_assignments (user_id,role,granted_at) VALUES (?,'owner',?)",
        )
        .bind(other.id, at - 3000)
        .run(),
    ).rejects.toThrow();
    const web = createAuthWebSessionStore(binding);
    const grants = createAuthNativeGrantStore(binding);
    const native = createAuthNativeSessionStore(binding);
    const client = {
      clientId: "staff-test-desktop",
      redirectUri: "http://127.0.0.1:47637/callback",
    };
    const pair = await createPkcePair();
    const [issued, pending] = await Promise.all([
      grants.issue(helper.token, client, pair.challenge, now),
      grants.issue(helper.token, client, pair.challenge, now),
    ]);
    const existing = await grants.redeem(issued!.code, client, pair.verifier, now);
    expect(existing).not.toBeNull();
    expect(await native.findActive(existing!.accessToken, client.clientId, now)).not.toBeNull();
    expect(await web.saveVerifiedOAuth("a".repeat(64), owner.id, now, new Date(at + 60_000))).toBe(
      false,
    );
    expect(await grants.issue(owner.token, client, pair.challenge, now)).toBeNull();
    const store = createStaffAuthorizationActions(binding);
    const needsOwner = { kind: "assign", target: helper.id, role: "finance", confirm: true };
    expect(await store.listTargets(other.token, now)).toBeNull();
    expect(await store.listTargets("invalid", now)).toBeNull();
    const empty = await store.listTargets(owner.token, now, "zzzzzzzzzzzzzzzzzzzzzz");
    expect(empty).toEqual({ items: [], next: null });
    const app = createApp();
    const roleOrigin = "http://localhost:8787";
    const roleEnv = {
      DB: binding,
      APP_ENV: "test",
      AUTH_PRODUCT_ROUTES_ENABLED: "true",
      AUTH_OAUTH_PREVIEW_ORIGIN: roleOrigin,
      ANONYMOUS_RATE_LIMITER: { limit: async () => ({ success: true }) },
    } as unknown as Env;
    for (const key of ["adminConsole", "adminUsers"])
      await binding
        .prepare(
          "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT ?,coalesce(max(revision),0)+1,1,?,'Role directory fixture' FROM feature_flag_changes WHERE key=?",
        )
        .bind(key, owner.id, key)
        .run();
    const directory = (token: string, input: object) =>
      app.request(
        roleOrigin +
          "/api/v1/trpc/authorization.staffTargets?input=" +
          encodeURIComponent(JSON.stringify(input)),
        { headers: { Cookie: "authjs.session-token=" + token, "CF-Connecting-IP": "192.0.2.7" } },
        roleEnv,
      );
    expect((await directory(other.token, {})).status).toBe(404);
    expect((await directory(owner.token, { after: "zzzzzzzzzzzzzzzzzzzzzz" })).status).toBe(200);
    expect((await directory(owner.token, {})).status).toBe(200);
    const targets = await store.listTargets(owner.token, now);
    expect(targets?.items.some((item) => item.id === owner.id)).toBe(false);
    expect(targets?.items.find((item) => item.id === helper.id)).toMatchObject({
      role: "player",
      mfaReady: 1,
    });
    expect(targets?.items.find((item) => item.id === player.id)).toMatchObject({
      role: "player",
      mfaReady: 0,
    });

    expect(await store.execute(other.token, needsOwner, now)).toBeNull();
    expect(await store.execute(owner.token, { ...needsOwner, target: owner.id }, now)).toBeNull();
    expect(await store.execute(owner.token, { ...needsOwner, target: player.id }, now)).toBeNull();
    expect(await store.execute(owner.token, { ...needsOwner, role: "owner" }, now)).toBeNull();
    expect(await store.execute(owner.token, needsOwner, now)).not.toBeNull();
    expect(await store.execute(owner.token, needsOwner, now)).toBeNull();
    expect(await web.findActive(helper.token, now)).toBeNull();
    expect(await grants.redeem(pending!.code, client, pair.verifier, now)).toBeNull();
    expect(await native.findActive(existing!.accessToken, client.clientId, now)).toBeNull();
    expect(await native.refresh(existing!.refreshToken, client.clientId, now)).toBeNull();
    const checks = createAuthorizationStore(binding);
    expect(await checks.allowsStaff(helper.token, "review-billing-dispute", now)).toBe(false);
    const fresh = await createAuthWebSessionStore(binding).create(
      helper.id,
      new Date(at + 1),
      new Date(at + 600_000),
    );
    await binding
      .prepare("UPDATE auth_web_sessions SET mfa_verified_factor_id=? WHERE id=?")
      .bind(helper.id + "-factor", fresh.id)
      .run();
    const later = new Date(at + 2);
    expect(await checks.allowsStaff(fresh.token, "review-billing-dispute", later)).toBe(true);
    const revoke = { kind: "revoke", target: helper.id, confirm: true };
    expect(await store.execute(owner.token, revoke, later)).not.toBeNull();
    expect(await checks.allowsStaff(fresh.token, "review-billing-dispute", later)).toBe(false);
    expect(await native.findActive(existing!.accessToken, client.clientId, later)).toBeNull();
    expect(await native.refresh(existing!.refreshToken, client.clientId, later)).toBeNull();
    expect(await store.execute(owner.token, revoke, later)).toBeNull();
    const { results } = await binding
      .prepare(
        "SELECT previous_role, next_role FROM staff_authorization_audit WHERE actor_id=? ORDER BY recorded_at",
      )
      .bind(owner.id)
      .all();
    expect(results).toEqual([
      { previous_role: null, next_role: "finance" },
      { previous_role: "finance", next_role: null },
    ]);
  });

  it("scopes delegated membership, private notifications and dispute records to the right accounts", async () => {
    const { at, now, owner, helper, player, other } =
      await authorizationFixture("membership-action");
    const campaign = "membership-campaign";
    await binding.batch([
      binding
        .prepare("INSERT INTO campaigns (id,owner_id,name) VALUES (?,?,?)")
        .bind(campaign, owner.id, campaign),
      ...[owner, helper, other].map(({ id }) =>
        binding
          .prepare("INSERT INTO campaign_members (campaign_id,user_id,joined_at) VALUES (?,?,?)")
          .bind(campaign, id, at - 10_000),
      ),
    ]);
    const roles = createCampaignAuthorizationActions(binding);
    const membership = createCampaignMembershipActions(binding);
    const access = createAuthorizationStore(binding);
    const invite = { kind: "invite", target: player.id };
    expect(await membership.execute(helper.token, campaign, invite, now)).toBeNull();
    const setAssistant = {
      kind: "set-assistant",
      target: helper.id,
      permissions: ["invite-members", "remove-members"],
    };
    expect(await roles.execute(owner.token, campaign, setAssistant, now)).not.toBeNull();

    const invitation = await membership.execute(helper.token, campaign, invite, now);
    expect(invitation).not.toBeNull();
    expect(await membership.execute(helper.token, campaign, invite, now)).toBeNull();
    expect(await membership.inbox(other.token, now)).toEqual([]);
    expect(await membership.inbox(player.token, now)).toEqual([
      {
        kind: "invite",
        campaignId: campaign,
        invitationId: invitation!.id,
        recordedAt: at,
      },
    ]);
    const accept = { kind: "accept-invite", invitation: invitation!.id, confirm: true };
    expect(await membership.execute(other.token, campaign, accept, now)).toBeNull();
    expect(
      await roles.execute(
        owner.token,
        campaign,
        { ...setAssistant, permissions: ["remove-members"] },
        now,
      ),
    ).not.toBeNull();
    expect(await membership.execute(player.token, campaign, accept, now)).toBeNull();
    await roles.execute(owner.token, campaign, setAssistant, now);
    expect(await membership.execute(player.token, campaign, accept, now)).not.toBeNull();
    expect(await membership.execute(player.token, campaign, accept, now)).toBeNull();
    expect(await access.readCampaign(player.token, campaign, now)).not.toBeNull();

    const dispute = await membership.execute(
      player.token,
      campaign,
      { kind: "open-dispute", summary: "Clarify the rules" },
      now,
    );
    expect(dispute).not.toBeNull();
    const resolve = {
      kind: "resolve-dispute",
      dispute: dispute!.id,
      resolution: "Use the house rules",
    };
    expect(await membership.disputes(helper.token, campaign, now)).toEqual([]);
    expect(await membership.execute(helper.token, campaign, resolve, now)).toBeNull();
    expect(await membership.execute(owner.token, campaign, resolve, now)).not.toBeNull();
    expect(await membership.execute(owner.token, campaign, resolve, now)).toBeNull();
    expect(await membership.disputes(player.token, campaign, now)).toMatchObject([
      { summary: "Clarify the rules", resolution: "Use the house rules" },
    ]);

    const remove = { kind: "remove-member", target: player.id, confirm: true };
    expect(
      await membership.execute(helper.token, campaign, { ...remove, target: owner.id }, now),
    ).toBeNull();
    expect(await membership.execute(helper.token, campaign, remove, now)).not.toBeNull();
    expect(await access.readCampaign(player.token, campaign, now)).toBeNull();
    expect(await membership.disputes(player.token, campaign, now)).toEqual([]);
    expect((await membership.inbox(player.token, now)).map((item) => item.kind).sort()).toEqual([
      "accept-invite",
      "remove-member",
      "resolve-dispute",
    ]);
  });
  it("enforces role changes and resource permissions on the mounted product tRPC API", async () => {
    const { at, owner, helper, player, other } = await authorizationFixture("product-auth");
    const campaign = "product-campaign",
      second = "product-other-campaign";
    const hero = "product-hero",
      otherHero = "product-other-hero";
    const feature = (key: string, enabled: number) =>
      binding
        .prepare(
          "INSERT INTO feature_flag_changes (key,revision,enabled,actor_id,reason) SELECT ?,coalesce(max(revision),0)+1,?,?,'Synthetic product authorization test' FROM feature_flag_changes WHERE key=?",
        )
        .bind(key, enabled, owner.id, key)
        .run();
    await binding.batch([
      ...[campaign, second].map((id) =>
        binding
          .prepare("INSERT INTO campaigns (id,owner_id,name) VALUES (?,?,?)")
          .bind(id, owner.id, id),
      ),
      ...[owner, helper, player].map(({ id }) =>
        binding
          .prepare("INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES (?,?,?)")
          .bind(campaign, id, at - 10_000),
      ),
      binding
        .prepare("INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES (?,?,?)")
        .bind(second, owner.id, at - 10_000),
      binding
        .prepare(
          "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES (?,?,?,'Private hero')",
        )
        .bind(hero, campaign, player.id),
      binding
        .prepare("INSERT INTO characters(id,campaign_id,owner_id,name) VALUES (?,?,?,'Other hero')")
        .bind(otherHero, second, owner.id),
      binding.prepare("INSERT INTO items(id,name) VALUES ('product-item','Sword')"),
      binding
        .prepare(
          "INSERT INTO character_inventory(id,character_id,item_id,quantity) VALUES ('product-inventory',?,'product-item',2)",
        )
        .bind(hero),
    ]);
    for (const key of ["campaigns", "characters", "inventory", "adminConsole", "adminUsers"])
      await feature(key, 1);
    const origin = "http://localhost:8787";
    const app = createApp();
    const env = {
      DB: binding,
      APP_ENV: "test",
      AUTH_PRODUCT_ROUTES_ENABLED: "true",
      ANONYMOUS_RATE_LIMITER: { limit: async () => ({ success: true }) },
      AUTH_OAUTH_PREVIEW_ORIGIN: origin,
    } as unknown as Env;
    const path = origin + "/api/v1/trpc/";
    const cookie = (token: string) => "authjs.session-token=" + token;
    function get(
      procedure: string,
      input: unknown,
      token?: string,
      target = env,
      extra?: Record<string, string>,
    ) {
      const query = new URLSearchParams({ input: JSON.stringify(input) });
      return app.request(
        path + procedure + "?" + query,
        {
          headers: {
            "CF-Connecting-IP": "192.0.2.5",
            ...(token ? { Cookie: cookie(token) } : {}),
            ...extra,
          },
        },
        target,
      );
    }
    function post(
      procedure: string,
      input: unknown,
      token: string,
      proof?: string,
      requestOrigin = origin,
    ) {
      return app.request(
        path + procedure,
        {
          method: "POST",
          headers: {
            Origin: requestOrigin,
            "CF-Connecting-IP": "192.0.2.5",
            Cookie: cookie(token),
            "Content-Type": "application/json",
            ...(proof ? { "X-CSRF-Token": proof } : {}),
          },
          body: JSON.stringify(input),
        },
        env,
      );
    }
    const bootstrap = async (token: string) => {
      const response = await post("authorization.csrf", null, token);
      expect(response.status).toBe(200);
      return ((await response.json()) as { result: { data: { csrfToken: string } } }).result.data
        .csrfToken;
    };
    const scope = { campaignId: campaign };
    const productInv = { ...scope, characterId: hero };
    expect((await get("campaigns.get", scope)).status).toBe(401);
    for (const override of [
      { AUTH_PRODUCT_ROUTES_ENABLED: "false" },
      { APP_ENV: "production" },
      { APP_ENV: "staging" },
      { AUTH_OAUTH_PREVIEW_ORIGIN: "http://127.0.0.1:8787" },
    ])
      expect(
        (await get("campaigns.get", scope, owner.token, { ...env, ...override } as Env)).status,
      ).toBe(404);
    expect(
      (await get("campaigns.get", scope, owner.token, env, { Authorization: "Bearer synthetic" }))
        .status,
    ).toBe(401);
    expect(
      (await get("campaigns.get", scope, owner.token, env, { Origin: "http://wrong.test" })).status,
    ).toBe(403);
    expect((await get("campaigns.get", scope, other.token)).status).toBe(404);
    expect(
      (await get("campaigns.get", { campaignId: "unknown-product-campaign" }, owner.token)).status,
    ).toBe(404);
    const joined = await get("campaigns.list", {}, helper.token);
    expect(joined.status).toBe(200);
    expect(await joined.json()).toMatchObject({
      result: { data: { items: [{ id: campaign, name: campaign }], next: null } },
    });
    const noMemberships = await get("campaigns.list", {}, other.token);
    expect(await noMemberships.json()).toMatchObject({
      result: { data: { items: [], next: null } },
    });
    const owned = await get("characters.listOwn", scope, player.token);
    expect(owned.status).toBe(200);
    expect(owned.headers.get("Cache-Control")).toBe("no-store");
    expect(await owned.json()).toMatchObject({
      result: { data: { items: [{ id: hero, name: "Private hero" }], next: null } },
    });
    expect(await (await get("characters.listOwn", scope, helper.token)).json()).toMatchObject({
      result: { data: { items: [], next: null } },
    });
    expect((await get("inventory.list", productInv, player.token)).status).toBe(200);
    expect((await get("inventory.list", productInv, helper.token)).status).toBe(404);
    expect(
      (await get("inventory.list", { ...scope, characterId: otherHero }, owner.token)).status,
    ).toBe(404);

    const dmProof = await bootstrap(owner.token),
      helperProof = await bootstrap(helper.token);
    const grant = {
      ...scope,
      command: { kind: "set-assistant", target: helper.id, permissions: ["inventory"] },
    };
    expect((await post("campaigns.changeRole", grant, owner.token)).status).toBe(403);
    expect((await post("campaigns.changeRole", grant, owner.token, helperProof)).status).toBe(403);
    expect(
      (await post("campaigns.changeRole", grant, owner.token, dmProof, "http://wrong.test")).status,
    ).toBe(403);
    expect((await post("campaigns.changeRole", grant, helper.token, helperProof)).status).toBe(404);
    expect(
      (
        await post(
          "authorization.changeStaffRole",
          { kind: "assign", target: player.id, role: "administrator", confirm: true },
          helper.token,
          helperProof,
        )
      ).status,
    ).toBe(404);
    await feature("campaigns", 0);
    expect((await post("campaigns.changeRole", grant, owner.token, dmProof)).status).toBe(404);
    expect((await get("campaigns.get", scope, owner.token)).status).toBe(404);
    await feature("campaigns", 1);
    expect((await post("campaigns.changeRole", grant, owner.token, dmProof)).status).toBe(200);
    const granted = await get("inventory.list", productInv, helper.token);
    expect(granted.status).toBe(200);
    expect(await granted.json()).toMatchObject({
      result: {
        data: { items: [{ itemId: "product-item", name: "Sword", quantity: 2 }], next: null },
      },
    });
    expect(
      (await get("inventory.list", { campaignId: second, characterId: hero }, helper.token)).status,
    ).toBe(404);
    await feature("inventory", 0);
    expect((await get("inventory.list", productInv, helper.token)).status).toBe(404);
    await feature("inventory", 1);
    expect(
      (
        await post(
          "campaigns.changeRole",
          { ...scope, command: { kind: "remove-assistant", target: helper.id } },
          owner.token,
          dmProof,
        )
      ).status,
    ).toBe(200);
    expect((await get("inventory.list", productInv, helper.token)).status).toBe(404);
    const history = await get("campaigns.history", scope, helper.token);
    expect(history.status).toBe(200);
    const historyBody = (await history.json()) as { result: { data: Array<{ kind: string }> } };
    expect(historyBody.result.data.map(({ kind }) => kind).sort()).toEqual([
      "remove-assistant",
      "set-assistant",
    ]);
    expect(
      (
        await post(
          "campaigns.changeMembership",
          { ...scope, command: { kind: "remove-member", target: player.id, confirm: true } },
          owner.token,
          dmProof,
        )
      ).status,
    ).toBe(200);
    expect((await get("campaigns.get", scope, player.token)).status).toBe(404);
    expect((await get("inventory.list", productInv, player.token)).status).toBe(404);
    await createAuthWebSessionStore(binding).revoke(owner.token, new Date());
    expect((await get("campaigns.get", scope, owner.token)).status).toBe(404);
    expect((await post("authorization.csrf", null, owner.token)).status).toBe(401);
  });
});
