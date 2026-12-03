// ADR-004: inputs are resolved by the server from fresh session and resource
// records. Never construct these inputs from roles or grants in a client request.
export const globalRoles = [
  "owner",
  "administrator",
  "developer",
  "finance",
  "moderator",
  "support",
  "player",
] as const;

export const campaignDelegations = [
  "combat",
  "story",
  "npcs",
  "world",
  "inventory",
  "rewards",
  "quests",
  "invite-members",
  "remove-members",
] as const;

type GlobalRole = (typeof globalRoles)[number];
type Delegation = (typeof campaignDelegations)[number];
type CampaignAction =
  Delegation | "view-campaign" | "appoint-assistant" | "delegate-permission" | "transfer-ownership";

type StaffAction =
  | "view-operational-monitoring"
  | "review-billing-dispute"
  | "review-content-report"
  | "review-support-ticket";

type Principal = { userId: string; mfaVerified: boolean };
type GlobalAssignment = { userId: string; role: string; active: boolean };
type Membership = {
  campaignId: string;
  userId: string;
  active: boolean;
  role: "dungeon-master" | "assistant-dungeon-master" | "player" | "custom";
  grants: readonly string[];
};

const staffRolesByAction: Readonly<Record<StaffAction, readonly GlobalRole[]>> = {
  "view-operational-monitoring": ["owner", "developer"],
  "review-billing-dispute": ["owner", "finance"],
  "review-content-report": ["moderator"],
  "review-support-ticket": ["support"],
};

export function allowsStaffAction(
  principal: Principal | null,
  assignment: GlobalAssignment | null,
  action: string,
): boolean {
  if (
    !principal?.userId ||
    principal.mfaVerified !== true ||
    !assignment ||
    assignment.active !== true ||
    assignment.userId !== principal.userId ||
    !Object.hasOwn(staffRolesByAction, action)
  )
    return false;
  return staffRolesByAction[action as StaffAction].some((role) => role === assignment.role);
}

export function allowsCampaignAction(
  principal: Principal | null,
  campaign: { id: string; ownerId: string },
  membership: Membership | null,
  action: CampaignAction | string,
  targetUserId?: string,
): boolean {
  if (
    !principal?.userId ||
    !campaign.id ||
    !campaign.ownerId ||
    !membership ||
    membership.active !== true ||
    membership.userId !== principal.userId ||
    membership.campaignId !== campaign.id
  )
    return false;
  const owner = campaign.ownerId === principal.userId;
  if (
    !["dungeon-master", "assistant-dungeon-master", "player", "custom"].includes(membership.role) ||
    owner !== (membership.role === "dungeon-master")
  )
    return false;
  if (action === "view-campaign") return true;
  // Ownership transfer is intentionally unavailable until the secure,
  // concurrent transfer transaction and audit record are implemented.
  if (action === "transfer-ownership") return false;
  if (action === "appoint-assistant" || action === "delegate-permission")
    return owner && !!targetUserId && targetUserId !== principal.userId;
  if (!campaignDelegations.some((permission) => permission === action)) return false;
  if (
    (action === "remove-members" || action === "invite-members") &&
    (!targetUserId || targetUserId === campaign.ownerId || targetUserId === principal.userId)
  )
    return false;
  if (owner) return true;
  return (
    (membership.role === "assistant-dungeon-master" || membership.role === "custom") &&
    membership.grants.includes(action)
  );
}
