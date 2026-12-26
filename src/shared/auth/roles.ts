export const globalRoles = [
  "owner",
  "administrator",
  "developer",
  "finance",
  "moderator",
  "support",
  "player",
] as const;

// Persisted bit positions. Do not reorder or reuse existing values.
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

export const globalRoleLabels: Record<(typeof globalRoles)[number], string> = {
  owner: "Owner",
  administrator: "Administrator",
  developer: "Developer",
  finance: "Finance",
  moderator: "Moderator",
  support: "Support",
  player: "Player",
};
