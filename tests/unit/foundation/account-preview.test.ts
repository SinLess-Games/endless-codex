import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PricingCards } from "@/ui/public/PublicHighlights";
import { lifetimePremiumPreview } from "@/shared/constants/lifetime-premium-preview";
import { describe, expect, it } from "vitest";
import {
  accountPlans,
  accountFeatureKeys,
  accountPreviewEnabled,
  annualSavingsCents,
  visibleProfileSections,
} from "@/ui/account/account-preview-model";

describe("account interface preview", () => {
  it("fails closed and evaluates each account release flag independently", () => {
    for (const key of accountFeatureKeys) {
      expect(accountPreviewEnabled([], key)).toBe(false);
      expect(accountPreviewEnabled([{ key, enabled: false, revision: 1 }], key)).toBe(false);
      const flags = [{ key, enabled: true, revision: 1 }];
      for (const other of accountFeatureKeys) {
        expect(accountPreviewEnabled(flags, other)).toBe(other === key);
      }
    }
  });

  it("uses approved base prices and computes annual savings in integer cents", () => {
    expect(accountPlans.map((plan) => plan.price)).toEqual([
      "$0",
      "$9.99/mo",
      "$99.99/yr",
      "$399.99",
    ]);
    expect(annualSavingsCents()).toBe(1989);
    expect(lifetimePremiumPreview).toMatchObject({ priceUsdCents: 39999, term: "one time" });
    expect(accountPlans[3].description).toContain("No daily Premium credit grants");
  });

  it("renders Lifetime Premium as a one-time plan without enabling purchase", () => {
    const html = renderToStaticMarkup(createElement(PricingCards, { native: false }));
    expect(html).toContain("Lifetime Premium");
    expect(html).toContain("$399.99");
    expect(html).toContain("USD one time");
    expect(html).toContain("No daily Premium credit grants");
    expect(html.match(/Not available for purchase/g)).toHaveLength(4);
  });

  it("keeps public sections private by default and when disabled", () => {
    expect(visibleProfileSections(true, {})).toEqual([]);
    expect(visibleProfileSections(false, { Achievements: true, Links: true })).toEqual([]);
  });

  it("only projects explicitly opted-in allowed sections, not private account fields", () => {
    const selections = {
      Achievements: true,
      Links: false,
      "Character showcase": true,
      email: true,
      payment: true,
    };
    expect(visibleProfileSections(true, selections)).toEqual([
      "Achievements",
      "Character showcase",
    ]);
  });
});
