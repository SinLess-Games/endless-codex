import {
  lifetimePremiumPreview,
  lifetimePremiumPrice,
} from "@/shared/constants/lifetime-premium-preview";
import { Circle } from "lucide-react";
import { CelestialFrame } from "@/components/ui/celestial-ornament";
import { Button } from "@/components/ui/button";
import { publicHref, type PublicRoute } from "./routes";

import { highlights } from "./public-content";

export function PublicHighlights({ route }: { route: PublicRoute | null }) {
  if (!route || !Object.hasOwn(highlights, route)) return null;
  const items = highlights[route as keyof typeof highlights];
  return (
    <div className="site-highlight-grid" aria-label="Development highlights">
      {items.map(({ icon: Icon, title, text }) => (
        <CelestialFrame className="site-highlight" key={title}>
          <Icon aria-hidden="true" className="size-8 text-ornament" />
          <h2 className="font-heading text-2xl font-semibold">{title}</h2>
          <p className="text-muted-foreground leading-relaxed">{text}</p>
        </CelestialFrame>
      ))}
    </div>
  );
}

const plans = [
  {
    name: "Free",
    price: "$0",
    term: "per month",
    description: "Permanent free tier with defined AI usage allowances.",
  },
  {
    name: "Monthly",
    price: "$9.99",
    term: "per month",
    description: "Planned monthly base subscription.",
  },
  {
    name: "Annual",
    price: "$99.99",
    term: "per year",
    description: "Save $19.89 versus twelve monthly payments at the planned base price.",
  },
  {
    name: lifetimePremiumPreview.name,
    price: lifetimePremiumPrice,
    term: lifetimePremiumPreview.term,
    description: lifetimePremiumPreview.description,
  },
] as const;

export function PricingCards({ native }: { native: boolean }) {
  return (
    <div className="site-pricing">
      <div className="site-highlight-grid" aria-label="Planned subscription plans">
        {plans.map((plan) => (
          <CelestialFrame key={plan.name} className="site-highlight site-price-card">
            <p className="site-eyebrow">Planned plan</p>
            <h2 className="font-heading text-2xl font-semibold">{plan.name}</h2>
            <p className="site-price">
              {plan.price}
              <span>
                {" "}
                USD {plan.term === "one time" ? "one time" : "/ " + plan.term.replace("per ", "")}
              </span>
            </p>
            <p className="text-muted-foreground leading-relaxed">{plan.description}</p>
            <p className="site-plan-status">
              <Circle aria-hidden="true" className="size-4" /> Not available for purchase
            </p>
          </CelestialFrame>
        ))}
      </div>
      <CelestialFrame className="site-detail-card">
        <h2 className="font-heading text-xl font-semibold">Additional AI credits</h2>
        <p className="mt-3 text-muted-foreground">
          Optional purchased AI credits are planned not to expire. Pack pricing, usage allowances,
          taxes, regional pricing and exact entitlements remain undecided.
        </p>
        <Button asChild variant="outline" className="mt-4">
          <a href={publicHref("/terms-of-use", native)}>Terms of Use</a>
        </Button>
      </CelestialFrame>
    </div>
  );
}
