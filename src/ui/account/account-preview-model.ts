import {
  lifetimePremiumPreview,
  lifetimePremiumPrice,
} from "@/shared/constants/lifetime-premium-preview";
import { isFeatureEnabled, type FeatureFlagState } from "@/shared/schemas/feature-flags";

export const accountFeatureKeys = [
  "registration",
  "billing",
  "aiCredits",
  "cosmetics",
  "publicProfiles",
] as const;
export type AccountFeatureKey = (typeof accountFeatureKeys)[number];

// Development-only capability: controls whether the corresponding interface
// simulation may render, not whether a real service operation is authorized.
export function accountPreviewEnabled(
  flags: readonly FeatureFlagState[],
  key: AccountFeatureKey,
): boolean {
  return isFeatureEnabled(flags.find((flag) => flag.key === key) ?? null, true);
}

export const accountPlans = [
  { name: "Free", price: "$0", description: "Permanent free tier" },
  { name: "Monthly", price: "$9.99/mo", description: "Monthly subscription" },
  { name: "Annual", price: "$99.99/yr", description: "Annual subscription" },
  {
    name: lifetimePremiumPreview.name,
    price: lifetimePremiumPrice,
    description: lifetimePremiumPreview.description,
  },
] as const;

export const profileSections = [
  "Achievements",
  "Titles",
  "Account level",
  "Statistics",
  "Campaign showcase",
  "Character showcase",
  "Links",
  "Status",
] as const;
export type ProfileSection = (typeof profileSections)[number];
export type ProfileVisibility = Partial<Record<ProfileSection, boolean>>;

export function visibleProfileSections(
  enabled: boolean,
  visibility: ProfileVisibility,
): ProfileSection[] {
  return enabled ? profileSections.filter((section) => visibility[section] === true) : [];
}

export function annualSavingsCents(): number {
  return 999 * 12 - 9999;
}

export const rewardCategories = [
  "Achievements",
  "Titles and badges",
  "Account progression",
  "Cosmetics",
  "Seasonal rewards",
] as const;

export const cosmeticCategories = [
  "Profile frames and banners",
  "Dice skins and animations",
  "Magic effects",
  "Interface ornaments",
  "Portrait frames",
] as const;
