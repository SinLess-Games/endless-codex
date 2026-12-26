import type { NativeUrlParser } from "./native-callback";

export const nativeAuthIssuer = "https://endless-codex.com";
export const nativeAndroidReceiver = nativeAuthIssuer + "/auth/native/android/callback";
export const nativeDevAndroidIssuer = "https://dev.endless-codex.com";
export const nativeDevAndroidReceiver = nativeDevAndroidIssuer + "/auth/native/android/callback";
const desktopReceiverPath = "/auth/native/desktop/callback";

export type NativePlatform = "android" | "desktop";

export function registeredNativeClient(
  platform: NativePlatform,
  redirectUri: string,
  parseUrl: NativeUrlParser,
  hostedDevelopment = false,
) {
  try {
    const url = parseUrl(redirectUri);
    if (url.href !== redirectUri || /[?#]/.test(redirectUri) || url.username || url.password)
      return null;
    if (
      platform === "android" &&
      redirectUri === (hostedDevelopment ? nativeDevAndroidReceiver : nativeAndroidReceiver)
    )
      return "endless-codex-android";
    if (
      platform === "desktop" &&
      url.protocol === "http:" &&
      url.hostname === "127.0.0.1" &&
      Number(url.port) >= 1024 &&
      url.pathname === desktopReceiverPath
    )
      return "endless-codex-desktop";
  } catch {
    // Unknown or malformed callback destinations are not registered.
  }
  return null;
}
