// Display-only product decision. This is not an offer ID or a grant of access.
export const lifetimePremiumPreview = {
  name: "Lifetime Premium",
  priceUsdCents: 39_999,
  term: "one time",
  description:
    "One payment for Lifetime Premium features and a one-time AI credit grant. No daily Premium credit grants; additional AI credits may be purchased separately once billing is available.",
} as const;

export const lifetimePremiumPrice = "$" + (lifetimePremiumPreview.priceUsdCents / 100).toFixed(2);
