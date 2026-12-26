import { describe, it, expect } from "vitest";
import { campaignCheckEngine, createCheckEngine } from "@/shared/rules-engine/action-engine";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import { secureD20 } from "@/worker/database/campaign-action-checks";
const ability = "ability.str.modifier";
const evaluation = (system: CampaignSystem) =>
  campaignRulesEngine.evaluate(
    { system, rulesetVersion: 1, sheetVersion: 1 },
    newBuiltInSheet(system),
  )!;
describe("versioned gameplay check engine", () => {
  it("uses the exact pinned edition and handles normal checks without natural auto-success", () => {
    const classic = evaluation(CampaignSystem.Dnd35);
    expect(campaignCheckEngine.resolve(classic, ability, 21, 20)).toMatchObject({
      outcome: "failure",
      total: 20,
    });
    expect(campaignCheckEngine.resolve(classic, ability, 1, 1)).toMatchObject({
      outcome: "success",
    });
    const saves = {
      ...classic,
      statistics: [{ key: "save.fortitude", value: 0, components: [{ key: "base", value: 0 }] }],
    };
    expect(campaignCheckEngine.resolve(saves, "save.fortitude", 100, 20)?.outcome).toBe("success");
    expect(campaignCheckEngine.resolve(saves, "save.fortitude", 0, 1)?.outcome).toBe("failure");
    expect(
      campaignCheckEngine.resolve(
        { ...classic, ruleset: { ...classic.ruleset, rulesetVersion: 2 } },
        ability,
        10,
        10,
      ),
    ).toBeNull();
    expect(campaignCheckEngine.resolve(classic, "skill.missing", 10, 10)).toBeNull();
    for (const [stat, dc, roll] of [
      ["wrong", 10, 10],
      [ability, -1, 10],
      [ability, 1001, 10],
      [ability, 10.5, 10],
      [ability, 10, 0],
      [ability, 10, 21],
      [ability, 10, 1.5],
    ] as const)
      expect(campaignCheckEngine.resolve(classic, stat, dc, roll)).toBeNull();
  });
  it("uses Pathfinder degrees and natural-roll adjustment only for supported statistics", () => {
    const pf = evaluation(CampaignSystem.Pathfinder2eRemaster);
    for (const [dc, roll, outcome] of [
      [10, 20, "critical-success"],
      [25, 20, "success"],
      [40, 20, "failure"],
      [10, 10, "success"],
      [10, 5, "failure"],
      [21, 10, "critical-failure"],
      [1, 1, "failure"],
    ] as const)
      expect(campaignCheckEngine.resolve(pf, ability, dc, roll)?.outcome).toBe(outcome);
    expect(
      campaignCheckEngine.resolve(
        { ...pf, statistics: [{ key: "skill.example", value: 1, components: [] }] },
        "skill.example",
        10,
        5,
      ),
    ).toBeNull();
    const sim = { ...pf, ruleset: { ...pf.ruleset, system: "synthetic" } };
    expect(
      createCheckEngine([{ pin: sim.ruleset, resolve: () => "success" }]).resolve(
        sim,
        ability,
        10,
        10,
      )?.outcome,
    ).toBe("success");
  });
  it("generates valid server dice without accepting a client roll", () => {
    for (let i = 0; i < 200; i++) expect(secureD20()).toBeGreaterThanOrEqual(1);
    for (let i = 0; i < 200; i++) expect(secureD20()).toBeLessThanOrEqual(20);
  });
});
