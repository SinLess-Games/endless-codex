import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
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

// ADR-004: no staff role is seeded by the migration. Multiple concurrent
// staff roles and assignment UI remain disabled pending a composition policy.
export const staffRoleAssignments = sqliteTable(
  "staff_role_assignments",
  {
    userId: text("user_id")
      .primaryKey()
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    role: text("role").notNull(),
    grantedAt: timestamp("granted_at"),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    uniqueIndex("staff_role_single_active_owner_idx")
      .on(t.role)
      .where(sql`${t.role} = 'owner' AND ${t.revokedAt} IS NULL`),
    check(
      "staff_role_known",
      sql`${t.role} IN ('owner','administrator','developer','finance','moderator','support')`,
    ),
    check(
      "staff_role_revocation_order",
      sql`${t.revokedAt} IS NULL OR ${t.revokedAt} >= ${t.grantedAt}`,
    ),
  ],
);

export const campaignAssistantRoles = sqliteTable(
  "campaign_assistant_roles",
  {
    campaignId: text("campaign_id").notNull(),
    userId: text("user_id").notNull(),
    appointedAt: timestamp("appointed_at"),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.userId] }),
    foreignKey({
      columns: [t.campaignId, t.userId],
      foreignColumns: [campaignMembers.campaignId, campaignMembers.userId],
    }).onDelete("cascade"),
  ],
);

export const campaignAssistantGrants = sqliteTable(
  "campaign_assistant_grants",
  {
    campaignId: text("campaign_id").notNull(),
    userId: text("user_id").notNull(),
    permission: text("permission").notNull(),
    grantedAt: timestamp("granted_at"),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.userId, t.permission] }),
    foreignKey({
      columns: [t.campaignId, t.userId],
      foreignColumns: [campaignAssistantRoles.campaignId, campaignAssistantRoles.userId],
    }).onDelete("cascade"),
    check(
      "campaign_assistant_permission_known",
      sql`${t.permission} IN ('combat','story','npcs','world','inventory','rewards','quests','invite-members','remove-members')`,
    ),
  ],
);

export const campaignCustomRoles = sqliteTable(
  "campaign_custom_roles",
  {
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    id: text("id").notNull(),
    name: text("name").notNull(),
    permissions: integer("permissions").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.id] }),
    check(
      "campaign_custom_permissions_known",
      sql`typeof(${t.permissions}) = 'integer' AND ${t.permissions} BETWEEN 0 AND 511`,
    ),
  ],
);

export const campaignCustomAssignments = sqliteTable(
  "campaign_custom_assignments",
  {
    campaignId: text("campaign_id").notNull(),
    userId: text("user_id").notNull(),
    roleId: text("role_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.userId] }),
    foreignKey({
      columns: [t.campaignId, t.userId],
      foreignColumns: [campaignMembers.campaignId, campaignMembers.userId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.campaignId, t.roleId],
      foreignColumns: [campaignCustomRoles.campaignId, campaignCustomRoles.id],
    }).onDelete("cascade"),
  ],
);

export const campaignAuthorizationAudit = sqliteTable(
  "campaign_authorization_audit",
  {
    id: text("id").primaryKey().notNull(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    actorId: text("actor_id").notNull(),
    subjectId: text("subject_id"),
    kind: text("kind").notNull(),
    detail: text("detail"),
    recordedAt: timestamp("recorded_at"),
  },
  (t) => [
    index("campaign_authorization_audit_scope_idx").on(t.campaignId, t.recordedAt),
    index("campaign_authorization_audit_subject_idx").on(t.campaignId, t.subjectId, t.recordedAt),
    check(
      "campaign_authorization_audit_kind",
      sql`${t.kind} IN ('set-assistant','remove-assistant','save-role','delete-role','set-custom','remove-custom','offer-transfer','cancel-transfer','accept-transfer')`,
    ),
  ],
);

export const campaignOwnershipOffers = sqliteTable(
  "campaign_ownership_offers",
  {
    campaignId: text("campaign_id")
      .primaryKey()
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    id: text("id").notNull().unique(),
    fromUserId: text("from_user_id").notNull(),
    targetUserId: text("target_user_id").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.campaignId, t.fromUserId],
      foreignColumns: [campaignMembers.campaignId, campaignMembers.userId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.campaignId, t.targetUserId],
      foreignColumns: [campaignMembers.campaignId, campaignMembers.userId],
    }).onDelete("cascade"),
    check("campaign_transfer_distinct_members", sql`${t.fromUserId} <> ${t.targetUserId}`),
  ],
);

export const staffAuthorizationAudit = sqliteTable(
  "staff_authorization_audit",
  {
    id: text("id").primaryKey().notNull(),
    actorId: text("actor_id").notNull(),
    subjectId: text("subject_id").notNull(),
    previousRole: text("previous_role"),
    nextRole: text("next_role"),
    recordedAt: timestamp("recorded_at"),
  },
  (t) => [
    index("staff_authorization_audit_recorded_idx").on(t.recordedAt),
    check("staff_authz_no_self_change", sql`${t.actorId} <> ${t.subjectId}`),
    check("staff_authz_actual_change", sql`${t.previousRole} IS NOT ${t.nextRole}`),
    check(
      "staff_authz_no_owner_change",
      sql`coalesce(${t.previousRole}, '') <> 'owner' AND coalesce(${t.nextRole}, '') <> 'owner'`,
    ),
  ],
);

export const campaignInvitations = sqliteTable(
  "campaign_invitations",
  {
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    targetId: text("target_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    inviterId: text("inviter_id").notNull(),
    id: text("id").notNull().unique(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.targetId] }),
    foreignKey({
      columns: [t.campaignId, t.inviterId],
      foreignColumns: [campaignMembers.campaignId, campaignMembers.userId],
    }).onDelete("cascade"),
    check("campaign_invitation_distinct_members", sql`${t.inviterId} <> ${t.targetId}`),
  ],
);

export const campaignMembershipEvents = sqliteTable(
  "campaign_membership_events",
  {
    id: text("id").primaryKey().notNull(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    actorId: text("actor_id").notNull(),
    subjectId: text("subject_id").notNull(),
    kind: text("kind").notNull(),
    recordedAt: timestamp("recorded_at"),
  },
  (t) => [
    index("campaign_membership_events_inbox_idx").on(t.subjectId, t.recordedAt),
    check(
      "campaign_membership_event_kind",
      sql`${t.kind} IN ('invite','accept-invite','remove-member','open-dispute','resolve-dispute')`,
    ),
  ],
);

export const campaignDisputes = sqliteTable(
  "campaign_disputes",
  {
    id: text("id").primaryKey().notNull(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    reporterId: text("reporter_id").notNull(),
    summary: text("summary").notNull(),
    resolution: text("resolution"),
    resolvedBy: text("resolved_by"),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
    openedAt: timestamp("opened_at"),
  },
  (t) => [
    index("campaign_disputes_scope_idx").on(t.campaignId, t.openedAt),
    check(
      "campaign_dispute_resolution_state",
      sql`(${t.resolution} IS NULL AND ${t.resolvedBy} IS NULL AND ${t.resolvedAt} IS NULL) OR (${t.resolution} IS NOT NULL AND ${t.resolvedBy} IS NOT NULL AND ${t.resolvedAt} >= ${t.openedAt})`,
    ),
  ],
);

// Phase 4.5: only authenticated self-service preview reads or writes this row.
export const accountProfileSettings = sqliteTable(
  "account_profile_settings",
  {
    userId: text("user_id")
      .primaryKey()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    profile: text("profile").notNull().default("{}"),
    visibility: text("visibility").notNull().default("{}"),
    preferences: text("preferences").notNull().default("{}"),
    username: text("username"),
    publicProfile: integer("public_profile", { mode: "boolean" }).default(false),
  },
  (table) => [uniqueIndex("account_profile_username_unique").on(sql`lower(${table.username})`)],
);

// Sandbox credits and receipts are never used for production billing.
export const profileCosmeticPreviewCredits = sqliteTable(
  "profile_cosmetic_preview_credits",
  {
    userId: text("user_id")
      .primaryKey()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    balance: integer("balance").notNull(),
  },
  (table) => [check("profile_cosmetic_preview_nonnegative", sql`${table.balance} >= 0`)],
);
export const profileCosmeticPreviewPurchases = sqliteTable(
  "profile_cosmetic_preview_purchases",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cosmeticId: text("cosmetic_id").notNull(),
    operationId: text("operation_id").notNull(),
    cost: integer("cost").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.cosmeticId] }),
    uniqueIndex("profile_cosmetic_preview_operation_unique").on(table.operationId),
    check("profile_cosmetic_preview_cost_positive", sql`${table.cost} > 0`),
  ],
);

// Directional blocking is private; viewing checks rows in both directions.
export const profileBlocks = sqliteTable(
  "profile_blocks",
  {
    blockerId: text("blocker_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    blockId: text("block_id").notNull(),
    savedUsername: text("saved_username").notNull(),
    createdAt: timestamp("created_at"),
  },
  (table) => [
    primaryKey({ columns: [table.blockerId, table.blockedId] }),
    uniqueIndex("profile_blocks_id_idx").on(table.blockId),
    index("profile_blocks_target_idx").on(table.blockedId),
    check("profile_blocks_no_self", sql`${table.blockerId} <> ${table.blockedId}`),
  ],
);

// Active requests lock an account, but never erase data on their own.
export const accountDeletionRequests = sqliteTable(
  "account_deletion_requests",
  {
    id: text("id").primaryKey().notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recoveryHash: text("recovery_hash").notNull(),
    requestedAt: integer("requested_at").notNull(),
    recoverUntil: integer("recover_until").notNull(),
    cancelledAt: integer("cancelled_at"),
  },
  (table) => [
    uniqueIndex("account_deletion_pending_user_idx")
      .on(table.userId)
      .where(sql`${table.cancelledAt} IS NULL`),
    uniqueIndex("account_deletion_recovery_hash_idx").on(table.recoveryHash),
    check(
      "account_deletion_window",
      sql`${table.recoverUntil} = ${table.requestedAt} + 2592000000`,
    ),
    check(
      "account_deletion_cancel_time",
      sql`${table.cancelledAt} IS NULL OR (${table.cancelledAt} >= ${table.requestedAt} AND ${table.cancelledAt} < ${table.recoverUntil})`,
    ),
    check(
      "account_deletion_recovery_digest",
      sql`length(${table.recoveryHash})=64 AND ${table.recoveryHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
  ],
);

// Durable outbox for account-owned objects. No email, user id or recovery code.
export const accountDeletionMediaJobs = sqliteTable("account_deletion_media_jobs", {
  id: text("id").primaryKey().notNull(),
  profileDigest: text("profile_digest").notNull(),
  exportDigest: text("export_digest").notNull(),
  createdAt: integer("created_at").notNull(),
});

// One current export request per account. Job rows contain no exported data.
export const accountExportJobs = sqliteTable(
  "account_export_jobs",
  {
    userId: text("user_id")
      .primaryKey()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    state: text("state", { enum: ["queued", "running", "ready", "failed"] }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    availableAt: integer("available_at").notNull(),
    lease: text("lease"),
    objectId: text("object_id"),
    expiresAt: integer("expires_at"),
    failure: text("failure", { enum: ["too-large", "retry"] }),
  },
  (table) => [index("account_export_jobs_schedule_idx").on(table.state, table.availableAt)],
);

// Legacy campaigns do not get a guessed system. New campaigns receive this
// immutable pin atomically at creation.
export const campaignRulesets = sqliteTable(
  "campaign_rulesets",
  {
    campaignId: text("campaign_id")
      .primaryKey()
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    system: text("system", { enum: ["dnd-3.5", "pathfinder-2e-remaster"] }).notNull(),
    rulesetVersion: integer("ruleset_version").notNull(),
    sheetVersion: integer("sheet_version").notNull(),
  },
  (table) => [
    check("campaign_system_known", sql`${table.system} IN ('dnd-3.5', 'pathfinder-2e-remaster')`),
    check(
      "campaign_versions_positive",
      sql`${table.rulesetVersion} > 0 AND ${table.sheetVersion} > 0`,
    ),
  ],
);

export const characterSheets = sqliteTable(
  "character_sheets",
  {
    characterId: text("character_id")
      .primaryKey()
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    sheet: text("sheet").notNull(),
    revision: integer("revision").notNull().default(1),
    savedAt: integer("saved_at").notNull(),
  },
  (table) => [
    check(
      "character_sheet_json",
      sql`length(${table.sheet}) <= 24000 AND json_valid(${table.sheet}) AND json_type(${table.sheet}) = 'object'`,
    ),
    check("character_sheet_revision", sql`${table.revision} BETWEEN 1 AND 2147483647`),
  ],
);

// World setup is private to the campaign. Its description is player-facing;
// hidden DM state must use a separate authorized store.
export const campaignWorlds = sqliteTable(
  "campaign_worlds",
  {
    campaignId: text("campaign_id")
      .primaryKey()
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    premise: text("premise").notNull(),
    startingLocation: text("starting_location").notNull(),
    revision: integer("revision").notNull().default(1),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("campaign_world_name_length", sql`length(trim(${table.name})) BETWEEN 1 AND 100`),
    check(
      "campaign_world_text_bounds",
      sql`length(${table.premise}) <= 2000 AND length(${table.startingLocation}) <= 160`,
    ),
    check("campaign_world_revision", sql`${table.revision} BETWEEN 1 AND 2147483647`),
  ],
);

// A journaled gameplay event is immutable to product routes. Actor and
// character identifiers are not foreign keys: governance can anonymize old
// events without keeping a deleted identity or resurrecting a character.
export const campaignGameplayEvents = sqliteTable(
  "campaign_gameplay_events",
  {
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    operationId: text("operation_id").notNull(),
    sequence: integer("sequence").notNull(),
    kind: text("kind", { enum: ["grant-experience", "grant-item", "grant-currency"] }).notNull(),
    actorId: text("actor_id").notNull(),
    characterId: text("character_id").notNull(),
    amount: integer("amount").notNull(),
    resultingExperience: integer("resulting_experience"),
    resultingSheetRevision: integer("resulting_sheet_revision"),
    itemId: text("item_id"),
    denomination: text("denomination", { enum: ["cp", "sp", "gp", "pp"] }),
    resultingBalance: integer("resulting_balance"),
    recordedAt: integer("recorded_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.campaignId, table.operationId] }),
    uniqueIndex("campaign_gameplay_sequence_idx").on(table.campaignId, table.sequence),
    check("campaign_gameplay_sequence_bound", sql`${table.sequence} >= 1`),
    check(
      "campaign_gameplay_reward_shape",
      sql`(
      ${table.kind}='grant-experience' AND ${table.amount} BETWEEN 1 AND 99999999
      AND ${table.resultingExperience} IS NOT NULL AND ${table.resultingExperience} BETWEEN ${table.amount} AND 99999999
      AND ${table.resultingSheetRevision} IS NOT NULL AND ${table.resultingSheetRevision} BETWEEN 2 AND 2147483647
      AND ${table.itemId} IS NULL AND ${table.denomination} IS NULL AND ${table.resultingBalance} IS NULL
    ) OR (
      ${table.kind}='grant-item' AND ${table.amount} BETWEEN 1 AND 10000
      AND ${table.resultingExperience} IS NULL AND ${table.resultingSheetRevision} IS NULL
      AND ${table.itemId} IS NOT NULL AND ${table.denomination} IS NULL
      AND ${table.resultingBalance} IS NOT NULL AND ${table.resultingBalance} BETWEEN ${table.amount} AND 999999
    ) OR (
      ${table.kind}='grant-currency' AND ${table.amount} BETWEEN 1 AND 1000000
      AND ${table.resultingExperience} IS NULL AND ${table.resultingSheetRevision} IS NULL
      AND ${table.itemId} IS NULL AND ${table.denomination} IS NOT NULL AND ${table.denomination} IN ('cp','sp','gp','pp')
      AND ${table.resultingBalance} IS NOT NULL AND ${table.resultingBalance} BETWEEN ${table.amount} AND 999999999
    )`,
    ),
  ],
);

// A published item mapping is resolved by the immutable campaign pin.
export const rulesetCatalogItems = sqliteTable(
  "ruleset_catalog_items",
  {
    system: text("system", { enum: ["dnd-3.5", "pathfinder-2e-remaster"] }).notNull(),
    rulesetVersion: integer("ruleset_version").notNull(),
    itemId: text("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "restrict" }),
  },
  (t) => [
    primaryKey({ columns: [t.system, t.rulesetVersion, t.itemId] }),
    check("catalog_item_system", sql`${t.system} IN ('dnd-3.5','pathfinder-2e-remaster')`),
    check("catalog_item_version", sql`${t.rulesetVersion}>0`),
  ],
);

// Track denominations separately rather than silently exchanging coins.
export const characterCoinBalances = sqliteTable(
  "character_coin_balances",
  {
    characterId: text("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    denomination: text("denomination", { enum: ["cp", "sp", "gp", "pp"] }).notNull(),
    balance: integer("balance").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.characterId, t.denomination] }),
    check("character_coin_type", sql`${t.denomination} IN ('cp','sp','gp','pp')`),
    check("character_coin_balance", sql`${t.balance} BETWEEN 0 AND 999999999`),
  ],
);

// Four rotating campaign saves plus one dedicated safety checkpoint.
export const campaignCheckpoints = sqliteTable(
  "campaign_checkpoints",
  {
    id: text("id").primaryKey().notNull(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind", { enum: ["manual", "automatic", "safety"] }).notNull(),
    pinned: integer("pinned", { mode: "boolean" }).notNull().default(false),
    snapshot: text("snapshot").notNull(),
    eventSequence: integer("event_sequence").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("campaign_checkpoints_order_idx").on(t.campaignId, t.createdAt, t.id),
    uniqueIndex("campaign_checkpoints_safety_idx")
      .on(t.campaignId)
      .where(sql`${t.kind}='safety'`),
    check("checkpoint_kind", sql`${t.kind} IN ('manual','automatic','safety')`),
    check("checkpoint_pin", sql`${t.pinned} IN (0,1) AND (${t.kind}<>'safety' OR ${t.pinned}=0)`),
    check("checkpoint_name", sql`length(trim(${t.name})) BETWEEN 1 AND 100`),
    check(
      "checkpoint_snapshot_size",
      sql`length(CAST(${t.snapshot} AS BLOB))<=900000 AND json_valid(${t.snapshot}) AND json_type(${t.snapshot})='object'`,
    ),
    check("checkpoint_sequence", sql`${t.eventSequence}>=0`),
  ],
);

export const campaignProgress = sqliteTable(
  "campaign_progress",
  {
    campaignId: text("campaign_id")
      .primaryKey()
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    document: text("document").notNull(),
  },
  (t) => [
    check("campaign_progress_revision", sql`${t.revision}>0`),
    check(
      "campaign_progress_document",
      sql`length(CAST(${t.document} AS BLOB))<=60000 AND json_valid(${t.document})
      AND json_type(${t.document},'$.quests')='array' AND json_array_length(${t.document},'$.quests')<=50
      AND json_type(${t.document},'$.encounters')='array' AND json_array_length(${t.document},'$.encounters')<=50`,
    ),
  ],
);

// Campaign play sessions are distinct from browser authentication sessions.
export const campaignPlaySessions = sqliteTable(
  "campaign_play_sessions",
  {
    id: text("id").notNull(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    startedAt: integer("started_at").notNull(),
    endedAt: integer("ended_at"),
    // Keep the receipt even after normal checkpoint rotation.
    checkpointId: text("checkpoint_id"),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.id] }),
    uniqueIndex("campaign_play_session_open_idx")
      .on(t.campaignId)
      .where(sql`${t.endedAt} IS NULL`),
    check(
      "campaign_play_session_receipt",
      sql`(${t.endedAt} IS NULL AND ${t.checkpointId} IS NULL)
      OR (${t.endedAt} IS NOT NULL AND ${t.endedAt}>=${t.startedAt} AND ${t.checkpointId} IS NOT NULL)`,
    ),
  ],
);

export const campaignRestoreDelegates = sqliteTable(
  "campaign_restore_delegates",
  {
    campaignId: text("campaign_id").primaryKey().notNull(),
    userId: text("user_id").notNull(),
    appointmentId: text("appointment_id").notNull().unique(),
  },
  (t) => [
    foreignKey({
      columns: [t.campaignId, t.userId],
      foreignColumns: [campaignMembers.campaignId, campaignMembers.userId],
    }).onDelete("cascade"),
  ],
);

export const campaignRestoreRequests = sqliteTable(
  "campaign_restore_requests",
  {
    id: text("id").primaryKey().notNull(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    checkpointId: text("checkpoint_id").notNull(),
    appointmentId: text("appointment_id").notNull(),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requestedAt: integer("requested_at").notNull(),
    approvedBy: text("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: integer("approved_at"),
    fingerprint: text("fingerprint"),
  },
  (t) => [
    index("campaign_restore_requests_order_idx").on(t.campaignId, t.requestedAt, t.id),
    check("campaign_restore_distinct_actors", sql`${t.requestedBy}<>${t.approvedBy}`),
    check(
      "campaign_restore_approval_evidence",
      sql`(${t.approvedAt} IS NULL AND ${t.approvedBy} IS NULL AND ${t.fingerprint} IS NULL) OR
        (${t.approvedAt}>=${t.requestedAt} AND ${t.fingerprint} IS NOT NULL AND length(${t.fingerprint})=64)`,
    ),
  ],
);

export const campaignRestoreRuns = sqliteTable(
  "campaign_restore_runs",
  {
    requestId: text("request_id").primaryKey().notNull(),
    campaignId: text("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    checkpointId: text("checkpoint_id").notNull(),
    safetyId: text("safety_id").notNull(),
    parentSequence: integer("parent_sequence").notNull(),
    targetEventSequence: integer("target_event_sequence").notNull(),
    previousEventSequence: integer("previous_event_sequence").notNull(),
    restoredAt: integer("restored_at").notNull(),
    // Only populated inside the statement that applies the restore.
    beforeSnapshot: text("before_snapshot"),
  },
  (t) => [
    uniqueIndex("campaign_restore_run_sequence_idx").on(t.campaignId, t.sequence),
    check(
      "campaign_restore_run_lineage",
      sql`${t.sequence}>${t.parentSequence} AND ${t.parentSequence}>=0
      AND ${t.previousEventSequence}>=${t.targetEventSequence} AND ${t.targetEventSequence}>=0`,
    ),
  ],
);

export const campaignLifecycleRevisions = sqliteTable(
  "campaign_lifecycle_revisions",
  {
    campaignId: text("campaign_id")
      .primaryKey()
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
  },
  (t) => [check("campaign_lifecycle_revision_positive", sql`${t.revision}>0`)],
);

export const gameplayDeletionTombstones = sqliteTable(
  "gameplay_deletion_tombstones",
  {
    kind: text("kind", { enum: ["campaign", "character"] }).notNull(),
    entityId: text("entity_id").notNull(),
    campaignId: text("campaign_id").notNull(),
    recordedAt: integer("recorded_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.entityId] }),
    index("gameplay_deletion_campaign_idx").on(t.campaignId, t.kind),
    check(
      "gameplay_deletion_tombstone_scope",
      sql`${t.kind} IN ('campaign','character') AND
      (${t.kind}<>'campaign' OR ${t.entityId}=${t.campaignId}) AND ${t.recordedAt}>0`,
    ),
  ],
);

export const rulesetCatalogItemSources = sqliteTable(
  "ruleset_catalog_item_sources",
  {
    system: text("system").notNull(),
    rulesetVersion: integer("ruleset_version").notNull(),
    itemId: text("item_id").notNull(),
    sourceKey: text("source_key").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.system, t.rulesetVersion, t.itemId] }),
    foreignKey({
      columns: [t.system, t.rulesetVersion, t.itemId],
      foreignColumns: [
        rulesetCatalogItems.system,
        rulesetCatalogItems.rulesetVersion,
        rulesetCatalogItems.itemId,
      ],
    }).onDelete("cascade"),
  ],
);
