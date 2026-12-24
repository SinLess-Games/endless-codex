/** Provider credentials may be ordinary Worker secrets in isolated local tests,
 * or Secrets Store bindings in the authorized hosted development deployment.
 * Missing or unavailable values must fail closed without logging them.
 */
async function readProviderSecret(value: unknown): Promise<string | null> {
  try {
    if (typeof value === "string") return value.trim() ? value : null;
    if (value && typeof value === "object" && "get" in value && typeof value.get === "function") {
      const secret: unknown = await value.get();
      return typeof secret === "string" && secret.trim() ? secret : null;
    }
  } catch {
    // Provider unavailable. Do not disclose the binding or its contents.
  }
  return null;
}

export async function oauthProviderCredentials(vars: Record<string, unknown>, provider: string) {
  const stem = "AUTH_" + provider.toUpperCase();
  const [clientId, clientSecret] = await Promise.all([
    readProviderSecret(vars[stem + "_ID"]),
    readProviderSecret(vars[stem + "_SECRET"]),
  ]);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}
