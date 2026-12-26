import { parseNativeAuthCallback } from "@/shared/auth/native-callback";

import {
  nativeAuthIssuer,
  nativeDevAndroidIssuer,
  registeredNativeClient,
  type NativePlatform,
} from "@/shared/auth/native-client-registry";

const randomHex = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** In-memory, single-attempt controller for the trusted native host. The PKCE
 * verifier is never part of the URL. Restart/cancel requires a new attempt. */
export function createNativeSignIn(
  clock: () => number = Date.now,
  localDesktopPreview: boolean | "android-emulator" | "android-dev" | "desktop-dev" = false,
) {
  const androidEmulatorPreview = localDesktopPreview === "android-emulator";
  const hostedDevelopment =
    localDesktopPreview === "android-dev" || localDesktopPreview === "desktop-dev";
  const issuer = androidEmulatorPreview
    ? "http://localhost:4173"
    : hostedDevelopment
      ? nativeDevAndroidIssuer
      : localDesktopPreview === true
        ? "http://localhost:5173"
        : nativeAuthIssuer;
  let generation = 0;
  let pending: {
    clientId: string;
    redirectUri: string;
    state: string;
    verifier: string;
    expiresAt: number;
  } | null = null;

  return {
    cancel() {
      generation++;
      pending = null;
    },
    async begin(platform: NativePlatform, redirectUri: string) {
      if (
        ((androidEmulatorPreview || localDesktopPreview === "android-dev") &&
          platform !== "android") ||
        ((localDesktopPreview === true || localDesktopPreview === "desktop-dev") &&
          platform !== "desktop")
      )
        return null;
      const clientId = registeredNativeClient(
        platform,
        redirectUri,
        (raw) => new URL(raw),
        hostedDevelopment,
      );
      if (!clientId) return null;
      const attempt = ++generation;
      pending = null;
      const state = randomHex();
      const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = base64url(
        new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
      );
      if (attempt !== generation) return null;
      pending = { clientId, redirectUri, state, verifier, expiresAt: clock() + 5 * 60_000 };
      const url = new URL(
        localDesktopPreview ? "/api/v1/auth/native/authorize" : "/auth/native/authorize",
        issuer,
      );
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
      }).toString();
      return url.href;
    },
    accept(callback: string) {
      if (!pending) return null;
      if (clock() >= pending.expiresAt) {
        pending = null;
        return null;
      }
      const result = parseNativeAuthCallback(
        callback,
        {
          ...pending,
          issuer,
          localDesktopPreview: localDesktopPreview === true,
          androidEmulatorPreview,
        },
        (raw) => new URL(raw),
      );
      if (!result) return null;
      const { clientId, redirectUri, verifier } = pending;
      pending = null;
      return { clientId, redirectUri, code: result.code, verifier };
    },
  };
}
