// Only trusted SQL aliases from application code may be used here.
type WebAlias = "s" | "w";

/** Browser sessions must keep meeting the current enrollment requirement.
 * Staff additionally need proof from a factor and a sign-in after their grant. */
export function webSessionMfaScope(alias: WebAlias) {
  const matchingFactor = `f.factor_id = ${alias}.mfa_verified_factor_id AND f.confirmed_at <= ${alias}.created_at`;
  return `
    NOT EXISTS (
      SELECT 1 FROM auth_totp_factors f
      WHERE f.user_id = ${alias}.user_id AND f.confirmed_at IS NOT NULL
        AND NOT coalesce((${matchingFactor}), 0)
    )
    AND NOT EXISTS (
      SELECT 1 FROM staff_role_assignments a
      WHERE a.user_id = ${alias}.user_id AND a.revoked_at IS NULL
        AND (a.granted_at >= ${alias}.created_at OR NOT EXISTS (
          SELECT 1 FROM auth_totp_factors f WHERE f.user_id = ${alias}.user_id AND ${matchingFactor}
        ))
    )
  `;
}

// The native family currently stores no role-specific MFA evidence. Until
// platform handoffs are verified, don't mint or authorize native staff sessions.
// Don't let a pre-promotion family become usable again after role revocation.
export const nonStaffNativeFamily =
  " AND NOT EXISTS (SELECT 1 FROM staff_role_assignments a WHERE a.user_id = f.user_id AND (a.revoked_at IS NULL OR a.granted_at >= f.created_at))";
export const nativeSourceIsNonStaff =
  " AND NOT EXISTS (SELECT 1 FROM staff_role_assignments a WHERE a.user_id = s.user_id AND (a.revoked_at IS NULL OR a.granted_at >= s.created_at))";
