import {
  nativeAuthIssuer,
  nativeDevAndroidIssuer,
  registeredNativeClient,
} from "@/shared/auth/native-client-registry";
import type { createAuthNativeGrantStore } from "@/worker/database/auth-native-grants";
import { s256PkceChallengePattern } from "./pkce";

const statePattern = /^[0-9a-f]{64}$/;
const parse = (raw: string) => new URL(raw);

function nativeBinding(clientId: string, redirectUri: string, hostedDevelopment = false) {
  if (redirectUri.length > 512) return null;
  const platform =
    clientId === "endless-codex-android"
      ? "android"
      : clientId === "endless-codex-desktop"
        ? "desktop"
        : null;
  if (
    !platform ||
    registeredNativeClient(platform, redirectUri, parse, hostedDevelopment) !== clientId
  )
    return null;
  return { clientId, redirectUri };
}

export function nativeAuthorizeRequest(query: URLSearchParams, hostedDevelopment = false) {
  const keys = [
    "client_id",
    "redirect_uri",
    "response_type",
    "state",
    "code_challenge",
    "code_challenge_method",
  ] as const;
  if (query.size !== keys.length || keys.some((key) => query.getAll(key).length !== 1)) return null;
  const state = query.get("state") ?? "";
  const challenge = query.get("code_challenge") ?? "";
  const binding = nativeBinding(
    query.get("client_id") ?? "",
    query.get("redirect_uri") ?? "",
    hostedDevelopment,
  );
  if (
    !binding ||
    query.get("response_type") !== "code" ||
    query.get("code_challenge_method") !== "S256" ||
    !statePattern.test(state) ||
    !s256PkceChallengePattern.test(challenge)
  )
    return null;
  return { binding, state, challenge };
}

/** Not a public route. Its caller must provide an explicit authoritative policy
 * for an active, same-origin browser confirmation (including staff MFA). */
export function createNativeAuthorization(
  grants: ReturnType<typeof createAuthNativeGrantStore>,
  canAuthorize: (webToken: string, now: Date) => Promise<boolean>,
  issuer: string = nativeAuthIssuer,
) {
  return {
    async authorizeConfirmedBrowser(query: URLSearchParams, webToken: string, now: Date) {
      const request = nativeAuthorizeRequest(query, issuer === nativeDevAndroidIssuer);
      if (!request || !(await canAuthorize(webToken, now))) return null;
      const grant = await grants.issue(webToken, request.binding, request.challenge, now);
      if (!grant) return null;
      const receiver = new URL(request.binding.redirectUri);
      receiver.search = new URLSearchParams({
        code: grant.code,
        state: request.state,
        iss: issuer,
      }).toString();
      return receiver.href;
    },
    async redeem(
      input: { clientId: string; redirectUri: string; code: string; verifier: string },
      now: Date,
    ) {
      const binding = nativeBinding(
        input.clientId,
        input.redirectUri,
        issuer === nativeDevAndroidIssuer,
      );
      return binding ? grants.redeem(input.code, binding, input.verifier, now) : null;
    },
  };
}
