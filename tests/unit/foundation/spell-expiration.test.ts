import { it, expect } from "vitest";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
import { newBuiltInSheet, CampaignSystem } from "@/shared/schemas/campaign-persistence";
it("expires encounter-only conditions and remaining temporary HP without touching unrelated state", () => {
  const encounterId = "00000000-0000-4000-8000-000000000001";
  const sheet = {
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    details: {
      combat: {
        hitPoints: { current: 7, maximum: 10, temporary: 2 },
        temporarySpellHp: { encounterId, expiresRound: 3 },
      },
      conditions: [
        {
          conditionId: "dazed",
          spellEncounterId: encounterId,
          spellExpiresRound: 3,
          roundsRemaining: 2,
        },
        { conditionId: "other", permanent: true },
      ],
    },
  };
  expect(expireEncounterSpellEffects(sheet, encounterId, 2, false)).toMatchObject({
    details: { conditions: [{ roundsRemaining: 1 }, { conditionId: "other" }] },
  });
  expect(expireEncounterSpellEffects(sheet, encounterId, 3, false)).toMatchObject({
    details: {
      combat: { hitPoints: { current: 7, temporary: 0 } },
      conditions: [{ conditionId: "other", permanent: true }],
    },
  });
  expect(expireEncounterSpellEffects(sheet, encounterId, 1, true)).toMatchObject({
    details: { combat: { hitPoints: { temporary: 0 } }, conditions: [{ conditionId: "other" }] },
  });
  expect(expireEncounterSpellEffects(sheet, "different", 9, true)).toBeNull();
});
