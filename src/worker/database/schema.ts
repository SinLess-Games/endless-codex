import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * Phase 2.7 persistence schema. Table shapes are intentionally independent of
 * authentication, game rules and HTTP DTOs.
 *
 * IDs are application-assigned opaque strings. Timestamps are Unix milliseconds.
 * Foreign keys restrict physical deletion; gameplay deletion is a soft delete.
 */
const timestamp = (name: string) =>
  integer(name, { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`);

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  displayName: text("display_name").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const campaigns = sqliteTable(
  "campaigns",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("campaigns_owner_id_idx").on(table.ownerId)],
);

export const campaignMembers = sqliteTable(
  "campaign_members",
  {
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    joinedAt: timestamp("joined_at"),
  },
  (table) => [
    primaryKey({ columns: [table.campaignId, table.userId] }),
    index("campaign_members_user_id_idx").on(table.userId),
  ],
);

export const characters = sqliteTable(
  "characters",
  {
    id: text("id").primaryKey(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("characters_campaign_id_idx").on(table.campaignId),
    index("characters_owner_id_idx").on(table.ownerId),
    index("characters_campaign_deleted_idx").on(table.campaignId, table.deletedAt),
  ],
);

export const items = sqliteTable("items", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});

export const characterInventory = sqliteTable(
  "character_inventory",
  {
    id: text("id").primaryKey(),
    characterId: text("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "restrict" }),
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull().default(1),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
  },
  (table) => [
    index("character_inventory_character_idx").on(table.characterId),
    index("character_inventory_item_idx").on(table.itemId),
    check("character_inventory_quantity_positive", sql`${table.quantity} > 0`),
  ],
);

// An append-only change ledger makes the flag state and its audit entry a
// single atomic insert. Missing records represent disabled revision zero.
export const featureFlagChanges = sqliteTable(
  "feature_flag_changes",
  {
    key: text("key").notNull(),
    revision: integer("revision").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at"),
  },
  (table) => [
    primaryKey({ columns: [table.key, table.revision] }),
    check(
      "feature_flag_revision_positive",
      sql`${table.revision} > 0 AND ${table.revision} <= 2147483647`,
    ),
    check("feature_flag_enabled_boolean", sql`${table.enabled} IN (0, 1)`),
    check("feature_flag_reason_length", sql`length(trim(${table.reason})) BETWEEN 1 AND 500`),
  ],
);

// Phase 4.3 auth persistence. Gameplay and auth share the same canonical user.
export const authIdentities = sqliteTable(
  "auth_identities",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    email: text("email").notNull(),
    emailVerifiedAt: integer("email_verified_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("auth_identities_email_unique").on(table.email),
    // The service is responsible for canonicalizing the address before insert.
    check(
      "auth_identities_email_canonical",
      sql`length(${table.email}) BETWEEN 3 AND 254 AND ${table.email} = lower(trim(${table.email})) AND instr(${table.email}, '@') > 1`,
    ),
    check(
      "auth_identities_verified_at_positive",
      sql`${table.emailVerifiedAt} IS NULL OR ${table.emailVerifiedAt} > 0`,
    ),
  ],
);

export const authProviderAccounts = sqliteTable(
  "auth_provider_accounts",
  {
    provider: text("provider", { enum: ["discord", "github", "google"] }).notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    linkedAt: timestamp("linked_at"),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.providerAccountId] }),
    index("auth_provider_accounts_user_idx").on(table.userId),
    check(
      "auth_provider_accounts_provider",
      sql`${table.provider} IN ('discord', 'github', 'google')`,
    ),
    check(
      "auth_provider_accounts_external_id",
      sql`length(trim(${table.providerAccountId})) BETWEEN 1 AND 255`,
    ),
  ],
);

export const authWebSessions = sqliteTable(
  "auth_web_sessions",
  {
    id: text("id").primaryKey(),
    // Store a SHA-256 digest of a high-entropy session token, never the token.
    tokenHash: text("token_hash").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    createdAt: timestamp("created_at"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    totpFactorId: text("totp_factor_id"),
    mfaVerifiedFactorId: text("mfa_verified_factor_id"),
  },
  (table) => [
    uniqueIndex("auth_web_sessions_token_hash_unique").on(table.tokenHash),
    index("auth_web_sessions_user_idx").on(table.userId),
    index("auth_web_sessions_expiry_idx").on(table.expiresAt),
    check(
      "auth_web_sessions_digest_format",
      sql`length(${table.tokenHash}) = 64 AND ${table.tokenHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check("auth_web_sessions_expiry", sql`${table.expiresAt} > ${table.createdAt}`),
    check(
      "auth_web_sessions_revoked_at",
      sql`${table.revokedAt} IS NULL OR ${table.revokedAt} >= ${table.createdAt}`,
    ),
  ],
);

export const authActionPurposes = ["verify_email", "reset_password", "magic_sign_in"] as const;

export const authActionTokens = sqliteTable(
  "auth_action_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    purpose: text("purpose", { enum: authActionPurposes }).notNull(),
    // Bind this short-lived token to the address it was issued for.
    issuedTo: text("issued_to").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
    // Used to correlate a token claim with the protected update in one D1 batch.
    redemptionId: text("redemption_id"),
  },
  (table) => [
    index("auth_action_tokens_user_purpose_idx").on(table.userId, table.purpose),
    index("auth_action_tokens_expiry_idx").on(table.expiresAt),
    check(
      "auth_action_tokens_purpose",
      sql`${table.purpose} IN ('verify_email', 'reset_password', 'magic_sign_in')`,
    ),
    check(
      "auth_action_tokens_digest",
      sql`length(${table.tokenHash}) = 64 AND ${table.tokenHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check(
      "auth_action_tokens_lifetime",
      sql`${table.expiresAt} > ${table.createdAt} AND ${table.expiresAt} <= ${table.createdAt} + 900000`,
    ),
    check(
      "auth_action_tokens_consumed_at",
      sql`${table.consumedAt} IS NULL OR (${table.consumedAt} >= ${table.createdAt} AND ${table.consumedAt} < ${table.expiresAt})`,
    ),
  ],
);

export const authPasswordCredentials = sqliteTable(
  "auth_password_credentials",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    passwordHash: text("password_hash").notNull(),
    revision: integer("revision").notNull().default(1),
    updatedAt: timestamp("updated_at"),
  },
  (table) => [
    check("auth_password_credentials_revision", sql`${table.revision} >= 1`),
    check(
      "auth_password_credentials_hash",
      sql`length(${table.passwordHash}) = 107 AND substr(${table.passwordHash}, 1, 10) = 'scrypt-v1$'`,
    ),
  ],
);

export const authRegistrationAcceptances = sqliteTable(
  "auth_registration_acceptances",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    termsVersion: text("terms_version").notNull(),
    privacyVersion: text("privacy_version").notNull(),
    ageAttested: integer("age_attested", { mode: "boolean" }).notNull(),
    acceptedAt: timestamp("accepted_at"),
  },
  (table) => [
    check("auth_registration_acceptances_age", sql`${table.ageAttested} = 1`),
    check(
      "auth_registration_acceptances_versions",
      sql`length(${table.termsVersion}) BETWEEN 1 AND 64 AND length(${table.privacyVersion}) BETWEEN 1 AND 64`,
    ),
  ],
);

export const authTotpFactors = sqliteTable(
  "auth_totp_factors",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    factorId: text("factor_id").notNull().unique(),
    sealedSeed: text("sealed_seed").notNull(),
    keyVersion: integer("key_version").notNull(),
    createdAt: timestamp("created_at"),
    enrollmentExpiresAt: integer("enrollment_expires_at", { mode: "timestamp_ms" }).notNull(),
    confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" }),
    lastAcceptedStep: integer("last_accepted_step"),
    enrollmentSessionId: text("enrollment_session_id"),
    enrollmentPasswordRevision: integer("enrollment_password_revision"),
    confirmationId: text("confirmation_id"),
  },
  (table) => [
    check("auth_totp_key_version", sql`${table.keyVersion} >= 1`),
    check(
      "auth_totp_envelope",
      sql`length(${table.sealedSeed}) = 96 AND ${table.sealedSeed} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check(
      "auth_totp_enrollment_window",
      sql`${table.enrollmentExpiresAt} > ${table.createdAt} AND ${table.enrollmentExpiresAt} <= ${table.createdAt} + 600000`,
    ),
    check(
      "auth_totp_confirmed_step",
      sql`(${table.confirmedAt} IS NULL AND ${table.lastAcceptedStep} IS NULL) OR (${table.confirmedAt} IS NOT NULL AND ${table.lastAcceptedStep} IS NOT NULL AND ${table.confirmedAt} >= ${table.createdAt} AND ${table.confirmedAt} < ${table.enrollmentExpiresAt} AND ${table.lastAcceptedStep} >= 0)`,
    ),
  ],
);

export const authTotpChallenges = sqliteTable(
  "auth_totp_challenges",
  {
    tokenHash: text("token_hash").primaryKey(),
    browserHash: text("browser_hash").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    factorId: text("factor_id").notNull(),
    credentialRevision: integer("credential_revision").notNull(),
    createdAt: timestamp("created_at"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
    claimId: text("claim_id"),
  },
  (table) => [
    index("auth_totp_challenge_expiry_idx").on(table.expiresAt),
    check(
      "auth_totp_challenge_digest",
      sql`length(${table.tokenHash}) = 64 AND ${table.tokenHash} NOT GLOB '*[^0-9a-f]*' AND length(${table.browserHash}) = 64 AND ${table.browserHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check("auth_totp_challenge_revision", sql`${table.credentialRevision} >= 1`),
    check(
      "auth_totp_challenge_window",
      sql`${table.expiresAt} > ${table.createdAt} AND ${table.expiresAt} <= ${table.createdAt} + 300000`,
    ),
    check(
      "auth_totp_challenge_claim",
      sql`(${table.consumedAt} IS NULL AND ${table.claimId} IS NULL) OR (${table.consumedAt} IS NOT NULL AND ${table.claimId} IS NOT NULL AND ${table.consumedAt} >= ${table.createdAt} AND ${table.consumedAt} < ${table.expiresAt})`,
    ),
  ],
);

export const authRecoveryCodes = sqliteTable(
  "auth_recovery_codes",
  {
    codeHash: text("code_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    factorId: text("factor_id").notNull(),
    createdAt: timestamp("created_at"),
    consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("auth_recovery_codes_account_idx").on(table.userId, table.factorId),
    check(
      "auth_recovery_code_digest",
      sql`length(${table.codeHash}) = 64 AND ${table.codeHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check(
      "auth_recovery_code_consumed_at",
      sql`${table.consumedAt} IS NULL OR ${table.consumedAt} >= ${table.createdAt}`,
    ),
  ],
);

export const authAdmissionBuckets = sqliteTable(
  "auth_admission_buckets",
  {
    scopeHash: text("scope_hash").primaryKey(),
    windowStartedAt: timestamp("window_started_at"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    hits: integer("hits").notNull(),
  },
  (table) => [
    index("auth_admission_expiry_idx").on(table.expiresAt),
    check(
      "auth_admission_scope_digest",
      sql`length(${table.scopeHash}) = 64 AND ${table.scopeHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check(
      "auth_admission_window",
      sql`${table.expiresAt} > ${table.windowStartedAt} AND ${table.expiresAt} <= ${table.windowStartedAt} + 1800000`,
    ),
    check("auth_admission_hits", sql`${table.hits} BETWEEN 1 AND 6`),
  ],
);

export const authNativeGrants = sqliteTable(
  "auth_native_grants",
  {
    codeHash: text("code_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    webSessionId: text("web_session_id").notNull(),
    clientId: text("client_id").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    challenge: text("challenge").notNull(),
    createdAt: timestamp("created_at"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
    redemptionId: text("redemption_id"),
  },
  (table) => [
    index("auth_native_grants_expiry_idx").on(table.expiresAt),
    check(
      "auth_native_grants_code_digest",
      sql`length(${table.codeHash}) = 64 AND ${table.codeHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check(
      "auth_native_grants_binding",
      sql`length(${table.clientId}) BETWEEN 1 AND 64 AND length(${table.redirectUri}) BETWEEN 1 AND 512 AND length(${table.challenge}) = 43 AND ${table.challenge} NOT GLOB '*[^0-9A-Za-z_-]*'`,
    ),
    check(
      "auth_native_grants_lifetime",
      sql`${table.expiresAt} > ${table.createdAt} AND ${table.expiresAt} <= ${table.createdAt} + 120000`,
    ),
    check(
      "auth_native_grants_consumed_at",
      sql`${table.consumedAt} IS NULL OR (${table.consumedAt} >= ${table.createdAt} AND ${table.consumedAt} < ${table.expiresAt})`,
    ),
  ],
);

export const authNativeSessionFamilies = sqliteTable(
  "auth_native_session_families",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    clientId: text("client_id").notNull(),
    createdAt: timestamp("created_at"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("auth_native_families_user_idx").on(table.userId),
    index("auth_native_families_expiry_idx").on(table.expiresAt),
    check(
      "auth_native_families_window",
      sql`${table.expiresAt} > ${table.createdAt} AND ${table.expiresAt} <= ${table.createdAt} + 2592000000`,
    ),
    check(
      "auth_native_families_revocation",
      sql`${table.revokedAt} IS NULL OR ${table.revokedAt} >= ${table.createdAt}`,
    ),
  ],
);

export const authNativeSessionTokens = sqliteTable(
  "auth_native_session_tokens",
  {
    id: text("id").primaryKey(),
    familyId: text("family_id")
      .notNull()
      .references(() => authNativeSessionFamilies.id, { onDelete: "cascade" }),
    accessHash: text("access_hash").notNull().unique(),
    refreshHash: text("refresh_hash").notNull().unique(),
    createdAt: timestamp("created_at"),
    accessExpiresAt: integer("access_expires_at", { mode: "timestamp_ms" }).notNull(),
    refreshUsedAt: integer("refresh_used_at", { mode: "timestamp_ms" }),
    rotationId: text("rotation_id"),
  },
  (table) => [
    index("auth_native_tokens_family_idx").on(table.familyId),
    check(
      "auth_native_token_digest",
      sql`length(${table.accessHash}) = 64 AND ${table.accessHash} NOT GLOB '*[^0-9a-f]*' AND length(${table.refreshHash}) = 64 AND ${table.refreshHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check(
      "auth_native_token_access_window",
      sql`${table.accessExpiresAt} > ${table.createdAt} AND ${table.accessExpiresAt} <= ${table.createdAt} + 900000`,
    ),
    check(
      "auth_native_token_rotated",
      sql`(${table.refreshUsedAt} IS NULL AND ${table.rotationId} IS NULL) OR (${table.refreshUsedAt} IS NOT NULL AND ${table.rotationId} IS NOT NULL AND ${table.refreshUsedAt} >= ${table.createdAt})`,
    ),
  ],
);

export const authEmailCodes = sqliteTable(
  "auth_email_codes",
  {
    challengeHash: text("challenge_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    issuedTo: text("issued_to").notNull(),
    codeMac: text("code_mac").notNull(),
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("auth_email_codes_user_idx").on(table.userId),
    index("auth_email_codes_expiry_idx").on(table.expiresAt),
    check(
      "auth_email_codes_digests",
      sql`length(${table.challengeHash}) = 64 AND ${table.challengeHash} NOT GLOB '*[^0-9a-f]*' AND length(${table.codeMac}) = 64 AND ${table.codeMac} NOT GLOB '*[^0-9a-f]*'`,
    ),
    check("auth_email_codes_attempt_budget", sql`${table.attempts} BETWEEN 0 AND 5`),
    check(
      "auth_email_codes_window",
      sql`${table.expiresAt} > ${table.createdAt} AND ${table.expiresAt} <= ${table.createdAt} + 600000`,
    ),
    check(
      "auth_email_codes_consumption",
      sql`${table.consumedAt} IS NULL OR (${table.attempts} > 0 AND ${table.consumedAt} >= ${table.createdAt} AND ${table.consumedAt} < ${table.expiresAt})`,
    ),
  ],
);

export const authPasskeyHandles = sqliteTable("auth_passkey_handles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => authIdentities.userId, { onDelete: "restrict" }),
  handle: text("handle").notNull().unique(),
});

export const authPasskeys = sqliteTable(
  "auth_passkeys",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authPasskeyHandles.userId, { onDelete: "restrict" }),
    publicKey: text("public_key").notNull(),
    rpId: text("rp_id").notNull(),
    counter: integer("counter").notNull(),
    createdAt: timestamp("created_at"),
    confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" }),
    enrollmentSessionId: text("enrollment_session_id"),
    enrollmentPasswordRevision: integer("enrollment_password_revision"),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("auth_passkeys_account_idx").on(table.userId, table.rpId),
    check("auth_passkey_counter", sql`${table.counter} BETWEEN 0 AND 4294967295`),
    check(
      "auth_passkey_material",
      sql`length(${table.id}) BETWEEN 1 AND 1400 AND length(${table.publicKey}) BETWEEN 1 AND 512`,
    ),
    check(
      "auth_passkey_enrollment",
      sql`(${table.confirmedAt} IS NULL AND ${table.enrollmentSessionId} IS NOT NULL AND ${table.enrollmentPasswordRevision} IS NOT NULL) OR (${table.confirmedAt} IS NOT NULL AND ${table.enrollmentSessionId} IS NULL AND ${table.enrollmentPasswordRevision} IS NULL)`,
    ),
  ],
);

export const authPasskeyChallenges = sqliteTable(
  "auth_passkey_challenges",
  {
    hash: text("hash").primaryKey(),
    browserHash: text("browser_hash").notNull(),
    purpose: text("purpose", { enum: ["register", "activate", "authenticate"] }).notNull(),
    origin: text("origin").notNull(),
    rpId: text("rp_id").notNull(),
    userId: text("user_id"),
    sessionId: text("session_id"),
    passwordRevision: integer("password_revision"),
    credentialId: text("credential_id"),
    createdAt: timestamp("created_at"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    claimId: text("claim_id"),
  },
  (table) => [
    index("auth_passkey_challenges_expiry_idx").on(table.expiresAt),
    check(
      "auth_passkey_challenge_purpose",
      sql`${table.purpose} IN ('register','activate','authenticate')`,
    ),
    check(
      "auth_passkey_challenge_digest",
      sql`length(${table.hash}) = 64 AND length(${table.browserHash}) = 64`,
    ),
    check(
      "auth_passkey_challenge_expiry",
      sql`${table.expiresAt} > ${table.createdAt} AND ${table.expiresAt} <= ${table.createdAt} + 120000`,
    ),
  ],
);

export const authConnectionIntents = sqliteTable(
  "auth_connection_intents",
  {
    hash: text("hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    sessionId: text("session_id").notNull(),
    passwordRevision: integer("password_revision").notNull(),
    provider: text("provider", { enum: ["discord", "google", "github"] }).notNull(),
    stateHash: text("state_hash"),
    createdAt: timestamp("created_at"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    claimId: text("claim_id"),
  },
  (table) => [
    index("auth_connection_intent_expiry_idx").on(table.expiresAt),
    check(
      "auth_connection_intent_provider",
      sql`${table.provider} IN ('discord','google','github')`,
    ),
    check(
      "auth_connection_intent_window",
      sql`${table.expiresAt} > ${table.createdAt} AND ${table.expiresAt} <= ${table.createdAt} + 300000`,
    ),
    check(
      "auth_connection_intent_hash",
      sql`length(${table.hash}) = 64 AND (${table.stateHash} IS NULL OR length(${table.stateHash}) = 64)`,
    ),
  ],
);

export const authConnectionEvents = sqliteTable(
  "auth_connection_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authIdentities.userId, { onDelete: "restrict" }),
    provider: text("provider", { enum: ["discord", "google", "github"] }).notNull(),
    action: text("action", { enum: ["linked", "unlinked"] }).notNull(),
    createdAt: timestamp("created_at"),
  },
  (table) => [
    index("auth_connection_events_account_idx").on(table.userId, table.createdAt),
    check(
      "auth_connection_event_provider",
      sql`${table.provider} IN ('discord','google','github')`,
    ),
    check("auth_connection_event_action", sql`${table.action} IN ('linked','unlinked')`),
  ],
);
