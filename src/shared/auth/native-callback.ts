const receiverLimit = 512;
const codePattern = /^[0-9a-f]{64}$/;

export type NativeUrlParser = (raw: string) => {
  href: string;
  protocol: string;
  hostname: string;
  pathname: string;
  port: string;
  username: string;
  password: string;
  origin: string;
  searchParams: { get(key: string): string | null; forEach(callback: () => void): void };
};

export function isNativeRedirectUri(redirectUri: string, parseUrl: NativeUrlParser) {
  if (redirectUri.length > receiverLimit || redirectUri.includes("?") || redirectUri.includes("#"))
    return false;
  try {
    const url = parseUrl(redirectUri);
    const loopback = ["127.0.0.1", "[::1]"].includes(url.hostname);
    return (
      url.href === redirectUri &&
      !url.username &&
      !url.password &&
      url.pathname !== "/" &&
      ((url.protocol === "https:" && !loopback && url.hostname !== "localhost") ||
        (url.protocol === "http:" && loopback && !!url.port))
    );
  } catch {
    return false;
  }
}

export type PendingNativeCallback = {
  redirectUri: string;
  state: string;
  issuer: string;
  localDesktopPreview?: boolean;
  androidEmulatorPreview?: boolean;
};

/**
 * Validate the exact receiver bound to this pending request, one opaque code,
 * state and issuer. A caller must consume the pending state once on success
 * and exchange the code with its original local PKCE verifier.
 */
export function parseNativeAuthCallback(
  callback: string,
  expected: PendingNativeCallback,
  parseUrl: NativeUrlParser,
) {
  if (
    typeof callback !== "string" ||
    callback.length > 2048 ||
    callback.includes("#") ||
    !isNativeRedirectUri(expected.redirectUri, parseUrl) ||
    !codePattern.test(expected.state) ||
    !callback.startsWith(expected.redirectUri + "?")
  )
    return null;
  try {
    const issuer = parseUrl(expected.issuer);
    const preview =
      expected.localDesktopPreview === true &&
      expected.issuer === "http://localhost:5173" &&
      parseUrl(expected.redirectUri).hostname === "127.0.0.1";
    const emulator =
      expected.androidEmulatorPreview === true &&
      expected.issuer === "http://localhost:4173" &&
      expected.redirectUri === "https://endless-codex.com/auth/native/android/callback";
    if (
      (!preview && !emulator && issuer.protocol !== "https:") ||
      issuer.origin !== expected.issuer
    )
      return null;
    const parsed = parseUrl(callback);
    if (parsed.href !== callback) return null;
    const fields = parsed.searchParams;
    let count = 0;
    fields.forEach(() => {
      count++;
    });
    if (count !== 3) return null;
    const [state, code, actualIssuer] = [
      fields.get("state"),
      fields.get("code"),
      fields.get("iss"),
    ];
    if (
      actualIssuer !== expected.issuer ||
      !code ||
      !codePattern.test(code) ||
      !state ||
      !codePattern.test(state)
    )
      return null;

    let difference = 0;
    for (let i = 0; i < 64; i++) difference |= state.charCodeAt(i) ^ expected.state.charCodeAt(i);
    return difference === 0 ? { code } : null;
  } catch {
    return null;
  }
}
