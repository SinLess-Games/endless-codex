export const accountPlans = [
  { name: "Free", price: "$0", description: "Permanent free tier" },
  { name: "Monthly", price: "$9.99/mo", description: "Monthly subscription" },
  { name: "Annual", price: "$99.99/yr", description: "Annual subscription" },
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
