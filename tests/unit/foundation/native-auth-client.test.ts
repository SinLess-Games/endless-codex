import { describe, expect, it } from "vitest";
import {
  nativeAndroidReceiver,
  nativeAuthIssuer,
  registeredNativeClient,
} from "@/shared/auth/native-client-registry";
import { createNativeSignIn } from "@/ui/lib/native-sign-in";
import { s256PkceChallenge } from "@/worker/lib/auth/pkce";

const parse = (raw: string) => new URL(raw);
const desktop = "http://127.0.0.1:49152/auth/native/desktop/callback";
function callback(receiver: string, authorizeUrl: string, issuer = nativeAuthIssuer) {
  const state = new URL(authorizeUrl).searchParams.get("state")!;
  return receiver + "?" + new URLSearchParams({ state, code: "a".repeat(64), iss: issuer });
}

describe("native app sign-in handoff", () => {
  it("uses an exact Android App Link or a desktop loopback receiver", () => {
    expect(registeredNativeClient("android", nativeAndroidReceiver, parse)).toBe(
      "endless-codex-android",
    );
    expect(registeredNativeClient("desktop", desktop, parse)).toBe("endless-codex-desktop");
    expect(registeredNativeClient("android", desktop, parse)).toBeNull();
    expect(registeredNativeClient("desktop", nativeAndroidReceiver, parse)).toBeNull();
    expect(registeredNativeClient("desktop", desktop.replace("127.0.0.1", "localhost"))).toBeNull();
    expect(registeredNativeClient("android", nativeAndroidReceiver + "?", parse)).toBeNull();
  });

  it.each([
    ["android", nativeAndroidReceiver],
    ["desktop", desktop],
  ] as const)(
    "binds the %s handoff to S256, the correct issuer and one attempt",
    async (platform, receiver) => {
      const flow = createNativeSignIn();
      const authorize = (await flow.begin(platform, receiver))!;
      const url = new URL(authorize);
      expect(url.origin).toBe(nativeAuthIssuer);
      expect(url.searchParams.get("code_challenge_method")).toBe("S256");
      expect(url.searchParams.has("code_verifier")).toBe(false);
      expect(flow.accept(callback(receiver, authorize, "https://other.example"))).toBeNull();
      const link = callback(receiver, authorize);
      const result = flow.accept(link)!;
      expect(await s256PkceChallenge(result.verifier)).toBe(url.searchParams.get("code_challenge"));
      expect(flow.accept(link)).toBeNull();
    },
  );

  it("only allows the localhost issuer in the explicitly enabled desktop preview", async () => {
    const local = "http://localhost:5173";
    const release = createNativeSignIn();
    const normal = await release.begin("desktop", desktop);
    if (!normal) throw new Error("Expected production authorization");
    expect(release.accept(callback(desktop, normal, local))).toBeNull();

    const preview = createNativeSignIn(Date.now, true);
    expect(await preview.begin("android", nativeAndroidReceiver)).toBeNull();
    const request = await preview.begin("desktop", desktop);
    if (!request) throw new Error("Expected local authorization");
    expect(new URL(request).pathname).toBe("/api/v1/auth/native/authorize");
    expect(preview.accept(callback(desktop, request))).toBeNull();
    const accepted = preview.accept(callback(desktop, request, local));
    expect(accepted?.clientId).toBe("endless-codex-desktop");
    expect(preview.accept(callback(desktop, request, local))).toBeNull();
  });

  it("drops expired and cancelled attempts, including one still generating PKCE", async () => {
    let now = 0;
    const flow = createNativeSignIn(() => now);
    const starting = flow.begin("desktop", desktop);
    flow.cancel();
    expect(await starting).toBeNull();
    const authorize = (await flow.begin("desktop", desktop))!;
    now = 300_000;
    expect(flow.accept(callback(desktop, authorize))).toBeNull();
  });
});
