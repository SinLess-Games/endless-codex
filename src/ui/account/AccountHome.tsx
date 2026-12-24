import { useEffect, useState } from "react";
import { SecurityHistory } from "./SecurityHistory";
import { SignOutButton } from "./SignOutButton";
import { Button } from "@/components/ui/button";
import { CelestialFrame, CelestialDivider } from "@/components/ui/celestial-ornament";
import { KeyRound, ShieldCheck, Smartphone, Link2 } from "lucide-react";
import { SignInDialog } from "./SignInDialog";

const destinations = [
  {
    href: "/account/connections-preview",
    label: "Connected accounts",
    detail: "Connect Google or Discord to your existing Endless Codex account.",
    icon: Link2,
  },
  {
    href: "/account/sessions-preview",
    label: "Sessions and sign-out",
    detail: "Review active sessions and sign out from devices.",
    icon: Smartphone,
  },
  {
    href: "/account/authenticator-preview",
    label: "Authenticator",
    detail: "Set up an additional security factor and recovery codes.",
    icon: ShieldCheck,
  },
  {
    href: "/account/passkey-preview",
    label: "Passkeys",
    detail: "Manage your registered passkey credentials.",
    icon: KeyRound,
  },
] as const;

export function AccountHome({
  signedIn,
  profileEnabled = false,
}: {
  signedIn: boolean | null;
  profileEnabled?: boolean;
}) {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let pending: AbortController | undefined;
    const allowed = [
      "owner",
      "administrator",
      "developer",
      "finance",
      "moderator",
      "support",
      "player",
    ];
    function refresh() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void fetch("/api/v1/auth/account-navigation", {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (r) => (r.ok ? await r.json() : null))
        .then((data: unknown) => {
          if (!controller.signal.aborted)
            setRole(
              data !== null &&
                typeof data === "object" &&
                "signedIn" in data &&
                data.signedIn === true &&
                "accountRole" in data &&
                typeof data.accountRole === "string" &&
                allowed.includes(data.accountRole)
                ? data.accountRole
                : null,
            );
        })
        .catch(() => {
          if (!controller.signal.aborted) setRole(null);
        });
    }
    refresh();
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      pending?.abort();
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  }, [signedIn]);
  return (
    <CelestialFrame className="account-archive-panel mx-auto grid w-full max-w-3xl gap-5">
      <p className="site-eyebrow">Endless Codex account</p>
      <h1 className="font-heading text-3xl font-semibold">My account</h1>
      <CelestialDivider />
      {signedIn === null ? (
        <p role="status">Checking your account session…</p>
      ) : !signedIn ? (
        <>
          <p>Sign in to manage your account securely.</p>
          <div>
            <SignInDialog />
          </div>
        </>
      ) : (
        <>
          <p>Manage your account security and the devices you have signed in on.</p>
          <div>
            <SignOutButton />
          </div>
          <section className="rounded-xl border bg-card p-4">
            <h2 className="font-heading text-lg">Account role</h2>
            <p role="status">
              {role ? role.charAt(0).toUpperCase() + role.slice(1) : "Checking current role…"}
            </p>
            {role === "owner" && (
              <p className="text-muted-foreground">
                Platform Owner. Sensitive actions still require recent MFA.
              </p>
            )}
          </section>
          {role === "owner" && (
            <Button asChild variant="outline">
              <a href="/admin">Manage user roles</a>
            </Button>
          )}
          {profileEnabled && (
            <Button asChild variant="outline">
              <a href="/account/profile-preview">Edit profile and preferences</a>
            </Button>
          )}
          <SecurityHistory />
          <div className="grid gap-3">
            {destinations.map(({ href, label, detail, icon: Icon }) => (
              <div key={href} className="grid gap-2 rounded-xl border bg-card p-4">
                <h2 className="font-heading text-lg flex items-center gap-2">
                  <Icon aria-hidden="true" /> {label}
                </h2>
                <p className="text-muted-foreground">{detail}</p>
                <div>
                  <Button asChild variant="outline">
                    <a href={href}>Open {label}</a>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </CelestialFrame>
  );
}
