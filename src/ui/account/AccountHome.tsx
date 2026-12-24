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

export function AccountHome({ signedIn }: { signedIn: boolean | null }) {
  return (
    <CelestialFrame className="mx-auto grid w-full max-w-3xl gap-5">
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
