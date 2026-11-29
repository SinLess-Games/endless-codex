import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PanelTabs, PanelTabList, PanelTab, PanelTabContent } from "@/components/ui/panel-tabs";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { Field } from "@/ui/adventure/AdventureLibrary";

export function AccountSections() {
  const [visibility, setVisibility] = useState<Record<string, boolean>>({});
  return (
    <section className="shell-panel grid gap-3" aria-label="Account and subscription">
      <h2 className="shell-section-title">Account and subscription</h2>
      <p>Interface preview only. No identity, billing, profile or wallet service is connected.</p>
      <PanelTabs defaultValue="identity">
        <PanelTabList aria-label="Account sections">
          {["identity", "plans", "usage", "profile", "rewards", "security"].map((t) => (
            <PanelTab key={t} value={t}>
              {t}
            </PanelTab>
          ))}
        </PanelTabList>
        <PanelTabContent value="identity">
          <div className="grid gap-2">
            <p>Planned sign-in methods</p>
            {["Email and password", "Discord", "Google", "GitHub"].map((provider) => (
              <Button disabled variant="outline" key={provider}>
                {provider} · unavailable
              </Button>
            ))}
            <p>
              No credentials are requested. Sign-in, verification and account linking require Phase
              6.
            </p>
          </div>
        </PanelTabContent>
        <PanelTabContent value="plans">
          <div className="grid gap-2 sm:grid-cols-3">
            {[
              ["Free", "$0"],
              ["Monthly", "$9.99/mo"],
              ["Annual", "$99.99/yr"],
            ].map(([name, price]) => (
              <div className="rounded-md border p-3" key={name}>
                <h3 className="font-semibold">{name}</h3>
                <p>{price} USD</p>
                <p>Planned, not for sale</p>
              </div>
            ))}
          </div>
          <p>Exact entitlements and regional prices are pending. No checkout is enabled.</p>
        </PanelTabContent>
        <PanelTabContent value="usage">
          <dl className="grid gap-2">
            {[
              "Daily AI allowance",
              "Monthly AI allowance",
              "Next reset",
              "Purchased AI credits",
              "Cosmetic currency",
              "Usage and cost",
            ].map((t) => (
              <div key={t} className="flex flex-wrap justify-between gap-2 border-b p-2">
                <dt>{t}</dt>
                <dd>Unavailable</dd>
              </div>
            ))}
          </dl>
          <p>
            Purchased AI credits are planned not to expire. No balance or entitlement is inferred.
          </p>
        </PanelTabContent>
        <PanelTabContent value="profile">
          <p>
            Private by default. These local visibility selections are a preview, not a published
            profile.
          </p>
          {[
            "Achievements",
            "Titles",
            "Account level",
            "Campaign showcase",
            "Character showcase",
          ].map((t) => (
            <label className="flex min-h-11 items-center gap-2" key={t}>
              <input
                type="checkbox"
                checked={!!visibility[t]}
                onChange={(e) => setVisibility({ ...visibility, [t]: e.target.checked })}
              />{" "}
              Show {t.toLowerCase()}
            </label>
          ))}
          <Button disabled>Publish profile (unavailable)</Button>
        </PanelTabContent>
        <PanelTabContent value="rewards">
          <p>
            Account levels, achievements, titles, badges, cosmetics and free seasonal rewards are
            planned separately from character progression. No earned or owned rewards are available.
          </p>
        </PanelTabContent>
        <PanelTabContent value="security">
          <p>
            MFA, recovery, linked providers, sessions and devices, data access and deletion require
            verified identity. No security settings can be changed in this preview.
          </p>
        </PanelTabContent>
      </PanelTabs>
    </section>
  );
}
export function AccountPreview() {
  const [mode, setMode] = useState("signin");
  return (
    <DesignSurface surface="refined" className="min-h-screen p-4 sm:p-8">
      <main className="mx-auto grid max-w-5xl gap-4">
        <h1 className="font-heading text-3xl">Account interface preview</h1>
        <Field label="Authentication view">
          <select className="shell-select" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="signin">Sign in</option>
            <option value="register">Register</option>
            <option value="recover">Recover account</option>
          </select>
        </Field>
        <p>
          {mode === "register"
            ? "Registration, age eligibility and agreement acceptance are not available."
            : mode === "recover"
              ? "Recovery requires the future verified identity service."
              : "Authentication is unavailable."}
        </p>
        <AccountSections />
      </main>
    </DesignSurface>
  );
}
