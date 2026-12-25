import { describe, it, expect, vi } from "vitest";
import {
  campaignInitiativeEngine,
  classicInitiative,
  createInitiativeEngine,
} from "@/shared/rules-engine/initiative-engine";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
const base = newBuiltInSheet(CampaignSystem.Dnd35);
const candidate = (characterId: string, dex = 10) => ({
  characterId,
  sheetRevision: 1,
  sheet: {
    ...base,
    details: {
      combat: {
        hitPoints: { current: 10, maximum: 10 },
        initiative: { ability: Math.floor((dex - 10) / 2) },
      },
    },
  },
});
const pin = classicInitiative.pin;
describe("edition-pinned initiative", () => {
  it("sorts by total then initiative modifier, retains original rolls", () => {
    const result = campaignInitiativeEngine.order(
      pin,
      [candidate("a"), candidate("b", 14)],
      vi.fn().mockReturnValueOnce(12).mockReturnValueOnce(10),
    );
    expect(result?.map((x) => [x.characterId, x.roll, x.total])).toEqual([
      ["b", 10, 12],
      ["a", 12, 12],
    ]);
  });
  it("rerolls tied groups without changing their recorded initiative", () => {
    const result = campaignInitiativeEngine.order(
      pin,
      [candidate("a"), candidate("b")],
      vi
        .fn()
        .mockReturnValueOnce(10)
        .mockReturnValueOnce(10)
        .mockReturnValueOnce(3)
        .mockReturnValueOnce(18),
    );
    expect(result?.map((x) => x.characterId)).toEqual(["b", "a"]);
    expect(result?.map((x) => x.total)).toEqual([10, 10]);
    expect(
      campaignInitiativeEngine.order(pin, [candidate("a"), candidate("b")], () => 10),
    ).toBeNull();
  });
  it("rejects unsupported versions, duplicate participants, invalid sheets and dice", () => {
    const rows = [candidate("a"), candidate("b")];
    expect(
      campaignInitiativeEngine.order({ ...pin, rulesetVersion: 2 }, rows, () => 10),
    ).toBeNull();
    expect(campaignInitiativeEngine.order(pin, [rows[0], rows[0]], () => 10)).toBeNull();
    expect(campaignInitiativeEngine.order(pin, [rows[0]], () => 10)).toBeNull();
    expect(
      campaignInitiativeEngine.order(pin, [rows[0], { ...rows[1], sheet: null }], () => 10),
    ).toBeNull();
    expect(campaignInitiativeEngine.order(pin, rows, () => 21)).toBeNull();
    expect(
      createInitiativeEngine([{ pin, order: () => [] }]).order(pin, rows, () => 10),
    ).toBeNull();
  });
});
