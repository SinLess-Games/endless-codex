export const authEmailPreviewRoutes = {
  "/account/register-preview": "Create a local test account",
  "/account/resend-verification": "Resend verification email",
  "/account/verify-email": "Verify your email",
  "/account/reset-password": "Reset your password",
  "/account/recovery-preview": "Request a password reset",
} as const;

export function isAuthEmailPreviewPath(path: string): path is keyof typeof authEmailPreviewRoutes {
  return Object.hasOwn(authEmailPreviewRoutes, path);
}
