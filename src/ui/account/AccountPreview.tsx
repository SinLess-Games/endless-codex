import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PanelTabs, PanelTabList, PanelTab, PanelTabContent } from "@/components/ui/panel-tabs";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { featureFlagLabels, type FeatureFlagState } from "@/shared/schemas/feature-flags";
import { Field } from "@/ui/adventure/AdventureLibrary";
import {
  accountPlans,
  accountPreviewEnabled,
  type AccountFeatureKey,
  annualSavingsCents,
  cosmeticCategories,
  profileSections,
  rewardCategories,
  visibleProfileSections,
  type ProfileVisibility,
} from "./account-preview-model";

function FeatureUnavailable({ feature }: { feature: AccountFeatureKey }) {
  return <p role="status">{featureFlagLabels[feature]} is disabled in this preview.</p>;
}

const providers = ["Email and password", "Discord", "Google", "GitHub"] as const;

function UnavailableRows({ labels }: { labels: readonly string[] }) {
  return (
    <dl className="grid gap-2">
      {labels.map((label) => (
        <div key={label} className="flex flex-wrap justify-between gap-2 border-b p-2">
          <dt>{label}</dt>
          <dd className="text-muted-foreground">Unavailable</dd>
        </div>
      ))}
    </dl>
  );
}

function ProfilePreview() {
  const [enabled, setEnabled] = useState(false);
  const [visibility, setVisibility] = useState<ProfileVisibility>({});
  const [spoilers, setSpoilers] = useState(true);
  const visible = visibleProfileSections(enabled, visibility);
  return (
    <div className="grid gap-4">
      <p>Private by default. Changes are temporary and never published or saved to an account.</p>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        Simulate a public profile
      </label>
      <fieldset className="grid gap-1 rounded-md border p-3">
        <legend className="px-1 font-semibold">Public section visibility</legend>
        {profileSections.map((section) => (
          <label className="flex min-h-11 items-center gap-2" key={section}>
            <input
              type="checkbox"
              checked={visibility[section] === true}
              onChange={(e) =>
                setVisibility((previous) => ({ ...previous, [section]: e.target.checked }))
              }
            />
            Show {section.toLowerCase()}
          </label>
        ))}
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={spoilers}
            onChange={(e) => setSpoilers(e.target.checked)}
          />
          Hide campaign spoilers (preference preview)
        </label>
      </fieldset>
      <section aria-label="Public profile simulation" className="grid gap-2 rounded-md border p-3">
        <h3 className="font-semibold">Public profile simulation</h3>
        <p role="status">
          {enabled ? "Example public view only" : "Profile is private in this simulation."}
        </p>
        {enabled && (
          <>
            <p className="font-heading text-lg">Example adventurer</p>
            {visible.length === 0 ? (
              <p>No optional sections selected.</p>
            ) : (
              <ul className="grid gap-2">
                {visible.map((section) => (
                  <li className="rounded border p-2" key={section}>
                    {section} · no connected data
                  </li>
                ))}
              </ul>
            )}
            <p>
              {spoilers ? "Spoiler protection requested" : "Spoiler protection not requested"};
              actual filtering requires server enforcement.
            </p>
          </>
        )}
      </section>
      <p>
        Email, payment data, AI usage, sessions, private transcripts and linked identities are never
        included in the public view.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => {
            setEnabled(false);
            setVisibility({});
            setSpoilers(true);
          }}
        >
          Reset profile preview
        </Button>
        <Button disabled>Publish profile (unavailable)</Button>
      </div>
    </div>
  );
}

function PlansPreview() {
  return (
    <div className="grid gap-4">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {accountPlans.map(({ name, price, description }) => (
          <section className="grid gap-2 rounded-md border p-3" key={name}>
            <h3 className="font-semibold">{name}</h3>
            <p className="text-lg font-semibold">{price} USD</p>
            <p>{description}</p>
            {name === "Annual" && (
              <p>Save ${(annualSavingsCents() / 100).toFixed(2)} per year versus monthly.</p>
            )}
            <p className="text-muted-foreground">Planned, not for sale</p>
            <Button disabled variant="outline">
              Select {name} (unavailable)
            </Button>
          </section>
        ))}
      </div>
      <p>
        Exact entitlements, quotas, taxes and regional prices are pending. No checkout is enabled.
      </p>
      <h3 className="font-semibold">Subscription management</h3>
      <UnavailableRows
        labels={[
          "Current plan",
          "Subscription status",
          "Next renewal",
          "Payment method",
          "Billing history",
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {["Change plan", "Cancel subscription", "Restore purchases", "View invoices"].map(
          (action) => (
            <Button key={action} disabled variant="outline">
              {action}
            </Button>
          ),
        )}
      </div>
    </div>
  );
}

function UsagePreview({ flags }: { flags: readonly FeatureFlagState[] }) {
  return (
    <div className="grid gap-4">
      <h3 className="font-semibold">AI allowances</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        {["Daily", "Monthly"].map((period) => (
          <section key={period} className="grid gap-2 rounded-md border p-3">
            <h4 className="font-semibold">{period} AI allowance</h4>
            <UnavailableRows labels={["Used", "Remaining", "Next reset"]} />
            <p>No verified allowance or usage data.</p>
          </section>
        ))}
      </div>
      <h3 className="font-semibold">AI usage</h3>
      <UnavailableRows labels={["Usage and cost", "Usage by service"]} />
      {accountPreviewEnabled(flags, "aiCredits") ? (
        <>
          <h3 className="font-semibold">AI credits</h3>
          <UnavailableRows labels={["Purchased AI credits", "Credit transaction history"]} />
          <p>
            Purchased AI credits are planned not to expire and to remain available after
            subscription changes. No automatic overages or purchases.
          </p>
          <Button disabled variant="outline">
            Purchase AI credits (unavailable)
          </Button>
        </>
      ) : (
        <FeatureUnavailable feature="aiCredits" />
      )}
      {accountPreviewEnabled(flags, "cosmetics") ? (
        <>
          <h3 className="font-semibold">Cosmetic currency</h3>
          <UnavailableRows
            labels={["Earned balance", "Purchased balance", "Cosmetic transaction history"]}
          />
          <p>
            Cosmetic currency is separate from AI credits and game currency. No conversion or
            balance is inferred.
          </p>
          <Button disabled variant="outline">
            Purchase cosmetic currency (unavailable)
          </Button>
        </>
      ) : (
        <FeatureUnavailable feature="cosmetics" />
      )}
    </div>
  );
}

function RewardsPreview({ cosmeticsEnabled }: { cosmeticsEnabled: boolean }) {
  const [category, setCategory] = useState<(typeof rewardCategories)[number]>("Achievements");
  return (
    <div className="grid gap-3">
      <p>
        Account rewards are independent of character progression and provide no gameplay advantage.
      </p>
      <Field label="Reward category">
        <select
          className="shell-select"
          value={category}
          onChange={(e) => {
            const next = rewardCategories.find((item) => item === e.target.value);
            if (next) setCategory(next);
          }}
        >
          {rewardCategories.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </Field>
      <section aria-label="Reward collection" className="grid gap-2 rounded-md border p-3">
        <h3 className="font-semibold">{category}</h3>
        <p>No connected reward data. Earned, locked and owned status cannot be determined.</p>
        {category === "Account progression" && (
          <UnavailableRows labels={["Account level", "Experience", "Next milestone"]} />
        )}
        {category === "Titles and badges" && (
          <p>Achievement-exclusive titles and badges are not purchasable.</p>
        )}
        {category === "Cosmetics" && !cosmeticsEnabled && (
          <FeatureUnavailable feature="cosmetics" />
        )}
        {category === "Cosmetics" && cosmeticsEnabled && (
          <>
            <ul className="grid gap-2 sm:grid-cols-2">
              {cosmeticCategories.map((item) => (
                <li key={item} className="rounded border p-2">
                  {item} · catalog unavailable
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button disabled variant="outline">
                Equip cosmetic
              </Button>
              <Button disabled variant="outline">
                Buy cosmetic directly
              </Button>
              <Button disabled variant="outline">
                Redeem cosmetic currency
              </Button>
            </div>
          </>
        )}
        {category === "Seasonal rewards" && (
          <p>
            Free seasonal events for every tier. No paid battle pass or competitive leaderboard.
            Event schedule unavailable.
          </p>
        )}
      </section>
    </div>
  );
}

function SecurityPreview() {
  return (
    <div className="grid gap-3">
      <p>Security operations require verified identity. No credentials are requested.</p>
      <UnavailableRows
        labels={[
          "Email verification",
          "Multi-factor authentication",
          "Recovery methods",
          "Active sessions",
          "Registered devices",
          "Linked providers",
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {[
          "Verify email",
          "Change password",
          "Set up MFA",
          "Manage recovery",
          "Link provider",
          "Unlink provider",
          "Revoke session",
          "Sign out all devices",
          "Export account data",
          "Delete account",
        ].map((action) => (
          <Button disabled key={action} variant="outline">
            {action}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function AccountSections({ flags = [] }: { flags?: readonly FeatureFlagState[] }) {
  return (
    <section className="shell-panel grid min-w-0 gap-3" aria-label="Account and subscription">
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
            {providers.map((provider) => (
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
          {accountPreviewEnabled(flags, "billing") ? (
            <PlansPreview />
          ) : (
            <FeatureUnavailable feature="billing" />
          )}
        </PanelTabContent>
        <PanelTabContent value="usage">
          <UsagePreview flags={flags} />
        </PanelTabContent>
        <PanelTabContent value="profile">
          {accountPreviewEnabled(flags, "publicProfiles") ? (
            <ProfilePreview />
          ) : (
            <FeatureUnavailable feature="publicProfiles" />
          )}
        </PanelTabContent>
        <PanelTabContent value="rewards">
          <RewardsPreview cosmeticsEnabled={accountPreviewEnabled(flags, "cosmetics")} />
        </PanelTabContent>
        <PanelTabContent value="security">
          <SecurityPreview />
        </PanelTabContent>
      </PanelTabs>
    </section>
  );
}

export function AccountPreview({ flags = [] }: { flags?: readonly FeatureFlagState[] }) {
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
        <section
          className="grid gap-2 rounded-md border p-3"
          aria-label="Authentication requirements"
        >
          <h2 className="font-semibold">
            {mode === "register" ? "Register" : mode === "recover" ? "Recover account" : "Sign in"}
          </h2>
          {mode === "register" && !accountPreviewEnabled(flags, "registration") ? (
            <FeatureUnavailable feature="registration" />
          ) : mode === "register" ? (
            <>
              <p>Registration, age eligibility and agreement acceptance are not available.</p>
              <p>
                Planned requirements: minimum age 16 (or higher where legally required), verified
                email and acceptance of applicable terms.
              </p>
            </>
          ) : mode === "recover" ? (
            <p>
              Recovery requires the future verified identity service. No recovery messages are sent.
            </p>
          ) : (
            <p>Authentication is unavailable.</p>
          )}
          <Button disabled>Continue (unavailable)</Button>
        </section>
        <AccountSections flags={flags} />
      </main>
    </DesignSurface>
  );
}
