import { NativePreferences } from "./NativePreferences";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  nativeAndroidReceiver,
  nativeAuthIssuer,
  nativeDevAndroidIssuer,
  nativeDevAndroidReceiver,
} from "@/shared/auth/native-client-registry";
import { createNativeSignIn } from "@/ui/lib/native-sign-in";

const emulator = import.meta.env.VITE_ANDROID_EMULATOR_AUTH === "true";
const devHosted = import.meta.env.VITE_ANDROID_DEV_HOSTED === "true";
const issuer = emulator
  ? "http://localhost:4173"
  : devHosted
    ? nativeDevAndroidIssuer
    : nativeAuthIssuer;
const api = issuer + "/api/v1/auth/native";
const receiver = devHosted ? nativeDevAndroidReceiver : nativeAndroidReceiver;
const capability = z.strictObject({ android: z.literal(true) });
const token = z.object({
  accessToken: z.string().regex(/^[0-9a-f]{64}$/),
  accessExpiresAt: z.iso.datetime(),
});

export function NativeAndroidSignIn() {
  const attempt = useRef<ReturnType<typeof createNativeSignIn> | null>(null);
  const [signedIn, setSignedIn] = useState<z.infer<typeof token> | null>(null);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const off = listen<string>("android-sign-in-return", ({ payload }) => {
      const proof = attempt.current?.accept(payload);
      if (!proof || controller.signal.aborted) return;
      attempt.current = null;
      void fetch(api + "/exchange", {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(proof),
      })
        .then(async (response) => {
          if (!response.ok) throw new Error("Sign-in declined");
          const session = token.parse(await response.json());
          if (controller.signal.aborted) return;
          setSignedIn(session);
          setMessage("Signed in to this Android session.");
        })
        .catch(() => {
          if (!controller.signal.aborted) setMessage("Sign-in couldn’t finish. Start again.");
        });
    });
    void off
      .then(() =>
        fetch(api + "/capabilities", {
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
        }),
      )
      .then(async (response) => {
        if (
          response.ok &&
          capability.safeParse(await response.json()).success &&
          !controller.signal.aborted
        )
          setReady(true);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      attempt.current?.cancel();
      void off.then((remove) => remove()).catch(() => undefined);
    };
  }, []);

  async function begin() {
    attempt.current?.cancel();
    setSignedIn(null);
    const pending = createNativeSignIn(
      Date.now,
      emulator ? "android-emulator" : devHosted ? "android-dev" : false,
    );
    attempt.current = pending;
    const authorizationUrl = await pending.begin("android", receiver);
    if (!authorizationUrl || attempt.current !== pending) return;
    setMessage("Finish sign-in in your browser, then return here.");
    try {
      await invoke("android_sign_in_browser", { authorizationUrl });
    } catch {
      if (attempt.current === pending) {
        pending.cancel();
        attempt.current = null;
        setMessage("Couldn’t open Android sign-in. Try again.");
      }
    }
  }

  if (!ready && !devHosted) return null;
  if (!ready) return <p role="status">Hosted Android sign-in isn’t reachable.</p>;
  return (
    <div className="grid gap-2">
      <Button type="button" onClick={() => void begin()}>
        Sign in with your browser
      </Button>
      {message && <p role="status">{message}</p>}
      {(emulator || devHosted) && signedIn && (
        <NativePreferences clientId="endless-codex-android" session={signedIn} hosted={devHosted} />
      )}
    </div>
  );
}
