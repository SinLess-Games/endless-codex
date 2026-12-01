import { describe, expect, it } from "vitest";
import {
  accountPlans,
  annualSavingsCents,
  visibleProfileSections,
} from "@/ui/account/account-preview-model";

describe("account interface preview", () => {
  it("uses approved base prices and computes annual savings in integer cents", () => {
    expect(accountPlans.map((plan) => plan.price)).toEqual(["$0", "$9.99/mo", "$99.99/yr"]);
    expect(annualSavingsCents()).toBe(1989);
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
