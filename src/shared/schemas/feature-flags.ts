import { z } from "zod";

export const featureFlagKeys = [
  "registration",
  "campaigns",
  "characters",
  "aiGameMaster",
  "multiplayer",
  "billing",
  "aiCredits",
  "cosmetics",
  "publicProfiles",
  "themeEditor",
  "scriptedDemo",
  "playerShell",
  "docking",
  "dashboard",
  "onboarding",
  "contextualHints",
  "gameplay",
  "inventory",
  "combat",
  "dice",
  "dice3d",
  "history",
  "audio",
  "narration",
  "voiceInput",
  "media",
  "aiTransparency",
  "advancedSettings",
  "notifications",
  "celebrations",
  "adminConsole",
  "adminUsers",
  "adminBilling",
  "adminAi",
  "adminCredits",
  "adminSystems",
  "adminModeration",
  "adminSupport",
  "adminFeedback",
  "adminAnnouncements",
  "adminMonitoring",
  "adminConfiguration",
  "supportTickets",
  "bugReports",
  "featureRequests",
  "supportDiagnostics",
  "aiSupport",
  "humanEscalation",
  "demoCharacters",
  "demoInventory",
  "demoDice",
  "demoEncounter",
  "demoAppearance",
  "demoLayouts",
  "nativeStartupAnimation",
  "mobileBottomSheets",
  "mobileFocusedPanels",
] as const;

export const featureFlagKeySchema = z.enum(featureFlagKeys);
export type FeatureFlagKey = z.infer<typeof featureFlagKeySchema>;

export const featureFlagLabels: Readonly<Record<FeatureFlagKey, string>> = {
  registration: "Account registration",
  campaigns: "Campaign creation",
  characters: "Character creation",
  aiGameMaster: "AI Game Master",
  multiplayer: "Multiplayer",
  billing: "Subscriptions and billing",
  aiCredits: "Purchased AI credits",
  cosmetics: "Cosmetics",
  publicProfiles: "Public profiles",
  themeEditor: "Personal theme editor",
  scriptedDemo: "Scripted demo",
  playerShell: "Player application shell",
  docking: "Dockable workspaces",
  dashboard: "Player dashboard",
  onboarding: "Player onboarding",
  contextualHints: "Dashboard contextual hints",
  gameplay: "Narrative gameplay",
  inventory: "Inventory",
  combat: "Combat",
  dice: "Dice rolling",
  dice3d: "3D dice presentation",
  history: "Campaign history and journals",
  audio: "Game audio",
  narration: "Voice narration",
  voiceInput: "Voice input",
  media: "Generated media",
  aiTransparency: "AI transparency",
  advancedSettings: "Advanced player preferences",
  notifications: "Player notifications",
  celebrations: "Milestone celebrations",
  adminConsole: "Administration console",
  adminUsers: "Admin user management",
  adminBilling: "Admin billing",
  adminAi: "Admin AI operations",
  adminCredits: "Admin credits and cosmetics",
  adminSystems: "Admin licensed content",
  adminModeration: "Admin moderation",
  adminSupport: "Admin support",
  adminFeedback: "Admin feedback",
  adminAnnouncements: "Admin announcements",
  adminMonitoring: "Admin monitoring",
  adminConfiguration: "Admin configuration",
  supportTickets: "Support tickets",
  bugReports: "Bug reports",
  featureRequests: "Feature requests",
  supportDiagnostics: "Support diagnostic attachments",
  aiSupport: "AI support assistant",
  humanEscalation: "Human support escalation",
  demoCharacters: "Demo preset characters",
  demoInventory: "Demo inventory",
  demoDice: "Demo dice",
  demoEncounter: "Demo encounter",
  demoAppearance: "Demo appearance",
  demoLayouts: "Demo layouts",
  nativeStartupAnimation: "Native startup animation",
  mobileBottomSheets: "Mobile bottom sheets",
  mobileFocusedPanels: "Mobile focused panels",
};

export const featureFlagChangeSchema = z.strictObject({
  key: featureFlagKeySchema,
  enabled: z.boolean(),
  expectedRevision: z.number().int().min(0).max(2147483646),
  reason: z.string().trim().min(1).max(500),
});
export type FeatureFlagChange = z.infer<typeof featureFlagChangeSchema>;

export interface FeatureFlagState {
  key: FeatureFlagKey;
  enabled: boolean;
  revision: number;
}

export function defaultFeatureFlag(key: FeatureFlagKey): FeatureFlagState {
  return { key, enabled: false, revision: 0 };
}

// A release switch can only restrict an independently implemented and authorized
// capability; enabling a switch cannot grant permission or make code available.
export function isFeatureEnabled(
  state: FeatureFlagState | null,
  capabilityAvailable: boolean,
): boolean {
  return capabilityAvailable === true && state?.enabled === true;
}
