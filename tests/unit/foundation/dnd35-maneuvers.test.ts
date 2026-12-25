import { expect, it, vi } from "vitest";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import { resolveClassicTrip } from "@/shared/rules-engine/dnd35-maneuvers";
const base = newBuiltInSheet(CampaignSystem.Dnd35);
const a = {
  ...base,
  abilityScores: { ...base.abilityScores, str: 16, int: 14 },
  details: {
    feats: [{ featId: "improved-trip" }],
    combat: { hitPoints: { current: 10, maximum: 10 }, baseAttackBonus: 3 },
  },
};
const t = {
  ...base,
  details: { combat: { hitPoints: { current: 10, maximum: 10 }, armorClass: {} } },
};
it("resolves a reviewed fantasy trip check and persists prone only on success", () => {
  expect(
    resolveClassicTrip(
      a,
      t,
      vi.fn().mockReturnValueOnce(10).mockReturnValueOnce(10).mockReturnValueOnce(5),
    ),
  ).toMatchObject({
    success: true,
    targetSheet: { details: { conditions: [{ conditionId: "prone" }] } },
  });
  expect(resolveClassicTrip(a, t, () => 1)).toMatchObject({
    hit: false,
    success: false,
    counterRequired: false,
  });
  expect(
    resolveClassicTrip(
      a,
      t,
      vi.fn().mockReturnValueOnce(20).mockReturnValueOnce(1).mockReturnValueOnce(20),
    ),
  ).toMatchObject({ hit: true, success: false, counterRequired: true });
  expect(resolveClassicTrip(base, t, () => 10)).toBeNull();
  expect(
    resolveClassicTrip(
      a,
      { ...t, details: { ...t.details, identity: { size: "huge" } } },
      () => 10,
    ),
  ).toBeNull();
});
