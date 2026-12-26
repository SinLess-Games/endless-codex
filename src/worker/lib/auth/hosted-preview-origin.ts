import { DEVELOPMENT_ORIGIN } from "@/shared/constants/application";
import type { AppEnvironment } from "@/worker/config/environment";
import { verifyDevAccessAssertion } from "./access-assertion";
import { readLoopbackAuthOrigin } from "./preview-origin";

/** Hosted previews are opt-in, development-only, and require a signed Access
 * assertion for the pinned development application. Local tests stay local.
 * This gate never grants an Endless Codex account or application session.
 */
export async function readAuthPreviewOrigin(
  request: Request,
  configured: unknown,
  environment: AppEnvironment,
  hostedEnabled: unknown,
  verify = verifyDevAccessAssertion,
): Promise<string | null> {
  if (environment !== "development" && environment !== "test") return null;
  const target = new URL(request.url);
  const local = readLoopbackAuthOrigin(configured);
  if (local && target.origin === local) return local;
  if (
    environment !== "development" ||
    hostedEnabled !== "true" ||
    configured !== DEVELOPMENT_ORIGIN ||
    target.origin !== DEVELOPMENT_ORIGIN
  )
    return null;
  const assertion = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!assertion) return null;
  return (await verify(assertion, Math.floor(Date.now() / 1000))) ? DEVELOPMENT_ORIGIN : null;
}
