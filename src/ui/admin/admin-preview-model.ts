import { z } from "zod";
import {
  defaultFeatureFlag,
  featureFlagKeys,
  featureFlagChangeSchema,
  isFeatureEnabled,
  type FeatureFlagKey,
  type FeatureFlagState,
} from "@/shared/schemas/feature-flags";

export const adminSectionFlags = {
  users: "adminUsers",
  billing: "adminBilling",
  ai: "adminAi",
  credits: "adminCredits",
  systems: "adminSystems",
  moderation: "adminModeration",
  support: "adminSupport",
  feedback: "adminFeedback",
  announcements: "adminAnnouncements",
  health: "adminMonitoring",
  configuration: "adminConfiguration",
} as const satisfies Record<string, FeatureFlagKey>;

export type OptionalAdminSection = keyof typeof adminSectionFlags;
export const adminReleaseKeys = ["adminConsole", ...Object.values(adminSectionFlags)] as const;

export function adminSectionEnabled(section: string, flags: readonly FeatureFlagState[]): boolean {
  if (section === "overview" || section === "flags" || section === "audit") return true;
  if (!Object.hasOwn(adminSectionFlags, section)) return false;
  const key = adminSectionFlags[section as OptionalAdminSection];
  return isFeatureEnabled(flags.find((flag) => flag.key === key) ?? null, true);
}

export type PreviewAudit = {
  key: FeatureFlagKey;
  enabled: boolean;
  revision: number;
  reason: string;
  at: number;
};
export type AdminFlagPreviewState = {
  flags: FeatureFlagState[];
  audit: PreviewAudit[];
};
export function initialAdminFlags(seed: readonly FeatureFlagState[] = []): AdminFlagPreviewState {
  return {
    flags: featureFlagKeys.map(
      (key) => seed.find((flag) => flag.key === key) ?? defaultFeatureFlag(key),
    ),
    audit: [],
  };
}

/** Local simulation only; never used as an authorization or persistence adapter. */
export function applyPreviewFlagChange(state: AdminFlagPreviewState, input: unknown, at: number) {
  const parsed = featureFlagChangeSchema.safeParse(input);
  if (!parsed.success || state.audit.length >= 100) return null;
  const change = parsed.data;
  const flag = state.flags.find((item) => item.key === change.key);
  if (!flag || flag.revision !== change.expectedRevision || flag.enabled === change.enabled)
    return null;
  const next = { ...flag, enabled: change.enabled, revision: flag.revision + 1 };
  return {
    flags: state.flags.map((item) => (item.key === next.key ? next : item)),
    audit: [...state.audit, { ...next, reason: change.reason, at }],
  } satisfies AdminFlagPreviewState;
}

// These are static integration requirements, not user records or operational metrics.
export const adminRowSchema = z.strictObject({
  id: z.string().min(1).max(80),
  capability: z.string().min(1).max(100),
  requirement: z.string().min(1).max(240),
  status: z.enum(["Not connected", "Review required"]),
});
export const adminRowsSchema = z.array(adminRowSchema).max(40);
export type AdminRow = z.infer<typeof adminRowSchema>;
const requirements: Record<OptionalAdminSection, readonly string[]> = {
  users: [
    "Account search",
    "Identity and linked providers",
    "Session review",
    "Suspension and restoration",
    "Role assignment",
  ],
  billing: ["Subscriptions", "Transactions", "Refund review", "Reconciliation", "Payment disputes"],
  ai: ["Provider health", "Routing policy", "Token usage", "Cost breakdown", "Model availability"],
  credits: [
    "Purchased credit ledger",
    "Credit grants",
    "Cosmetic entitlements",
    "Transaction review",
  ],
  systems: ["Ruleset catalog", "Source provenance", "License approval", "Content versioning"],
  moderation: ["Report queue", "Case history", "Appeal review", "Enforcement actions"],
  support: ["Ticket queue", "Assigned cases", "Escalation", "Resolution history"],
  feedback: ["Feature requests", "Issue synchronization", "Triage", "Status updates"],
  announcements: ["Drafts", "Publishing approval", "Scheduling", "Publication history"],
  health: [
    "Worker health",
    "Database readiness",
    "Queue delivery",
    "Grafana metrics",
    "Cache diagnostics",
  ],
  configuration: [
    "Environment configuration",
    "Integration status",
    "Change review",
    "Secret reference policy",
  ],
};
export function adminRequirements(section: OptionalAdminSection): AdminRow[] {
  return requirements[section].map((capability, i) => ({
    id: section + "-" + (i + 1),
    capability,
    requirement:
      i === 0
        ? "Authorized read service and validated response"
        : "Server capability and reviewed domain contract",
    status: i === 0 ? "Not connected" : "Review required",
  }));
}
