import { campaignDelegations } from "@/worker/lib/authorization/policy";

// Only fixed policy actions can enter this SQL literal;
// user IDs, timestamps and other input are bound. Match the role store's
// precedence: an assistant assignment excludes any custom role.
export function campaignAuthorityClause(
  user: "s.user_id" | "inv.inviter_id",
  action: "invite-members" | "remove-members" | "inventory" | "rewards",
) {
  const bit = 1 << campaignDelegations.indexOf(action);
  return `(
    ${user} = c.owner_id OR
    EXISTS (SELECT 1 FROM campaign_assistant_roles ar JOIN campaign_assistant_grants g
      ON g.campaign_id = ar.campaign_id AND g.user_id = ar.user_id
      WHERE ar.campaign_id = c.id AND ar.user_id = ${user} AND ar.appointed_at <= ?
        AND g.permission = '${action}' AND g.granted_at BETWEEN ar.appointed_at AND ?)
    OR (NOT EXISTS (SELECT 1 FROM campaign_assistant_roles ar WHERE ar.campaign_id = c.id AND ar.user_id = ${user} AND ar.appointed_at <= ?)
      AND EXISTS (SELECT 1 FROM campaign_custom_assignments a JOIN campaign_custom_roles r
        ON r.campaign_id = a.campaign_id AND r.id = a.role_id
        WHERE a.campaign_id = c.id AND a.user_id = ${user} AND (r.permissions & ${bit}) <> 0)))`;
}
