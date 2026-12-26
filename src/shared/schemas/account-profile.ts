import { z } from "zod";
import { defaultThemeAccessibility, themeAccessibilitySchema } from "./personal-theme";

const readingShape = {
  readingWidth: z.enum(["standard", "narrow", "wide"]),
  readingSpacing: z.enum(["standard", "relaxed"]),
  readingFont: z.enum(["theme", "system", "serif", "mono"]),
  readingDirection: z.enum(["auto", "ltr", "rtl"]),
  displayLanguage: z.enum(["en", "es"]),
  regionalFormat: z.enum(["en-US", "en-GB", "es-ES", "es-MX"]),
  themePreset: z.enum(["device", "celestial-dark", "celestial-light", "abyss-oled", "royal-gold"]),
  preferCaptions: z.boolean(),
};

// Only device-independent settings belong here. No profile data, device
// capabilities, free-form instructions, or credentials travel in this payload.
export const accountPreferencesSchema = z.strictObject({
  ...themeAccessibilitySchema.shape,
  ...readingShape,
});
export const accountPreferencePatchSchema = accountPreferencesSchema
  .partial()
  .refine((patch) => Object.values(patch).some((value) => value !== undefined));
export type AccountPreferences = z.infer<typeof accountPreferencesSchema>;

export const defaultAccountPreferences: Readonly<AccountPreferences> = Object.freeze({
  ...defaultThemeAccessibility,
  readingWidth: "standard",
  readingSpacing: "standard",
  readingFont: "theme",
  readingDirection: "auto",
  displayLanguage: "en",
  regionalFormat: "en-US",
  themePreset: "device",
  preferCaptions: true,
});

// The strict PATCH schema remains optional per key with no defaults. A
// separate response decoder is compatible with older development builds that
// do not send the newer presentation fields.
export const accountPreferencesResponseSchema = accountPreferencesSchema
  .partial()
  .transform((value): AccountPreferences => ({ ...defaultAccountPreferences, ...value }));

export function decodeStoredAccountPreferences(raw: string | null): AccountPreferences {
  return accountPreferencesResponseSchema.parse(JSON.parse(raw ?? "{}"));
}

// The persistence layer must apply this patch to the latest stored values
// atomically. Callers cannot supply a clock or overwrite untouched fields.
export function applyAccountPreferencePatch(
  current: AccountPreferences,
  rawPatch: unknown,
): AccountPreferences {
  const changedFields = Object.fromEntries(
    Object.entries(accountPreferencePatchSchema.parse(rawPatch)).filter(
      ([, value]) => value !== undefined,
    ),
  );
  return accountPreferencesSchema.parse({ ...current, ...changedFields });
}

const reservedUsernames = new Set([
  "admin",
  "administrator",
  "api",
  "app",
  "endless_codex",
  "endlesscodex",
  "moderator",
  "owner",
  "root",
  "staff",
  "support",
  "system",
  "test",
  "www",
]);
export const accountUsernameSchema = z
  .string()
  .max(64)
  .trim()
  .transform((value) => value.toLowerCase())
  .pipe(z.string().regex(/^[a-z][a-z0-9_]{2,23}$/))
  .refine((value) => !reservedUsernames.has(value), "This username is reserved");

const profileFieldValues = z.strictObject({
  displayName: z.string().trim().min(1).max(60),
  biography: z.string().trim().max(500),
  pronouns: z.string().trim().max(40),
});
export const profileFieldsSchema = profileFieldValues.partial();
export const profileVisibilitySchema = z.strictObject({
  displayName: z.enum(["private", "public"]).default("private"),
  biography: z.enum(["private", "public"]).default("private"),
  pronouns: z.enum(["private", "public"]).default("private"),
  picture: z.enum(["private", "public"]).default("private"),
  frame: z.enum(["private", "public"]).default("private"),
  banner: z.enum(["private", "public"]).default("private"),
});
export type ProfileFields = z.infer<typeof profileFieldsSchema>;
export type ProfileVisibility = z.infer<typeof profileVisibilitySchema>;

// These access inputs must be verified server-side. There are deliberately
// no email, staff, billing, or campaign fields in this public projection.
export function projectPublicProfile(
  fields: ProfileFields,
  visibility: ProfileVisibility,
  access: { publicProfilesEnabled: boolean; profileIsPublic: boolean; blocked: boolean },
): ProfileFields | null {
  if (!access.publicProfilesEnabled || !access.profileIsPublic || access.blocked) return null;
  const result: ProfileFields = {};
  for (const field of profileFieldsSchema.keyof().options) {
    const value = fields[field];
    if (visibility[field] === "public" && value !== undefined) result[field] = value;
  }
  return result;
}
