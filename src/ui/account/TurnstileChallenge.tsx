import { hostedTurnstile } from "./turnstile-host";
import { useEffect, useRef, useState } from "react";

type Widget = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme: "auto";
      size: "flexible";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  remove: (id: string) => void;
};
const widget = () => (window as Window & { turnstile?: Widget }).turnstile;

let loader: Promise<Widget> | undefined;
function loadWidget() {
  const existing = widget();
  if (existing) return Promise.resolve(existing);
  if (!loader)
    loader = new Promise<Widget>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.onload = () => {
        const api = widget();
        if (api) resolve(api);
        else reject(new Error("Bot verification unavailable"));
      };
      script.onerror = () => {
        script.remove();
        loader = undefined;
        reject(new Error("Bot verification unavailable"));
      };
      document.head.appendChild(script);
    });
  return loader;
}
export function TurnstileChallenge({
  action,
  onToken,
  attempt,
}: {
  action: "signup" | "password-signin" | "password-recovery";
  onToken: (value: string | null) => void;
  attempt: number;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!hostedTurnstile()) return;
    let cancelled = false;
    let id: string | undefined;
    void loadWidget()
      .then((api) => {
        if (cancelled || !holder.current) return;
        onToken(null);
        setFailed(false);
        id = api.render(holder.current, {
          sitekey: "0x4AAAAAAG_oS8l_2TIRmQTy",
          action,
          theme: "auto",
          size: "flexible",
          callback: (token) => {
            if (!cancelled) onToken(token);
          },
          "expired-callback": () => {
            if (!cancelled) onToken(null);
          },
          "error-callback": () => {
            if (!cancelled) {
              onToken(null);
              setFailed(true);
            }
          },
        });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (id) widget()?.remove(id);
    };
  }, [action, onToken, attempt, retry]);
  if (!hostedTurnstile()) return null;
  return (
    <div className="grid gap-2 w-full overflow-visible">
      <div ref={holder} aria-label="Cloudflare bot verification" />
      {failed && (
        <div role="status">
          Bot verification is unavailable.{" "}
          <button type="button" onClick={() => setRetry((v) => v + 1)}>
            Retry verification
          </button>
        </div>
      )}
    </div>
  );
}
