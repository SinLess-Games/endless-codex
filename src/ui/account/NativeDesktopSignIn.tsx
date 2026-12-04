import { NativePreferences } from "./NativePreferences";
import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { createNativeSignIn } from "@/ui/lib/native-sign-in";

const sessionShape = z.object({
  accessToken: z.string().regex(/^[a-f0-9]{64}$/),
  accessExpiresAt: z.iso.datetime(),
});

export function NativeDesktopSignIn({ hosted = false }: { hosted?: boolean }) {
  const controller = useRef<ReturnType<typeof createNativeSignIn>>(null);
  const [session, setSession] = useState<z.infer<typeof sessionShape> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function begin() {
    if (busy) return;
    setBusy(true);
    setSession(null);
    const attempt = createNativeSignIn(Date.now, hosted ? "desktop-dev" : true);
    controller.current = attempt;
    try {
      // Don't open a browser until the local Worker confirms this preview is enabled.
      const api = (hosted ? "https://dev.endless-codex.com" : "") + "/api/v1/auth/native";
      const available = await fetch(api + (hosted ? "/capabilities" : "/authorize"), {
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
      });
      if (available.status !== (hosted ? 200 : 400)) {
        setMessage("The local desktop sign-in preview is not enabled.");
        return;
      }
      const uri = await invoke<string>("desktop_sign_in_listener");
      const authorizationUrl = await attempt.begin("desktop", uri);
      if (!authorizationUrl) throw new Error("Invalid receiver");
      setMessage("Finish sign-in in your browser, then return here.");
      const callback = await invoke<string>("desktop_sign_in_browser", { authorizationUrl });
      const exchange = attempt.accept(callback);
      if (!exchange) throw new Error("Invalid callback");
      const response = await fetch(api + "/exchange", {
        method: "POST",
        credentials: "omit",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(exchange),
      });
      if (!response.ok) throw new Error("Exchange declined");
      setSession(sessionShape.parse(await response.json()));
      setMessage("Signed in to this local desktop session.");
    } catch {
      setMessage("Desktop sign-in didn’t complete. Check your browser or start again.");
    } finally {
      attempt.cancel();
      controller.current = null;
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-2">
      <Button type="button" disabled={busy} onClick={() => void begin()}>
        Sign in with your browser
      </Button>
      {message && <p role="status">{message}</p>}
      {session && (
        <NativePreferences clientId="endless-codex-desktop" session={session} hosted={hosted} />
      )}
    </div>
  );
}
