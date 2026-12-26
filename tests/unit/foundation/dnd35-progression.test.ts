import { expect, it } from "vitest";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import {
  campaignProgressionEngine,
  classicMinimumExperience,
  classicProgressionPin,
  classicRecordedLevel,
  classicCanSpendExperience,
} from "@/shared/rules-engine/dnd35-progression";
import { createProgressionEngine } from "@/shared/rules-engine/progression-engine";
import { campaignRulesEngine } from "@/shared/rules-engine";
const p = classicProgressionPin;
it("matches level 1–20 core thresholds and extends through 200 with exact boundaries", () => {
  const t = campaignProgressionEngine.table(p);
  expect(t).toHaveLength(200);
  expect(t?.slice(0, 20).map((x) => x.minimumExperience)).toEqual([
    0, 1000, 3000, 6000, 10000, 15000, 21000, 28000, 36000, 45000, 55000, 66000, 78000, 91000,
    105000, 120000, 136000, 153000, 171000, 190000,
  ]);
  expect(t?.at(-1)).toEqual({ level: 200, minimumExperience: 19900000, nextLevelCost: null });
  for (const x of t ?? []) {
    expect(campaignProgressionEngine.evaluate(p, x.minimumExperience)?.level).toBe(x.level);
    if (x.level > 1)
      expect(campaignProgressionEngine.evaluate(p, x.minimumExperience - 1)?.level).toBe(
        x.level - 1,
      );
  }
  expect(campaignProgressionEngine.evaluate(p, 19900001)).toMatchObject({
    level: 200,
    atCap: true,
    nextExperience: null,
    experienceToNext: null,
  });
  for (const v of [-1, 0, 201, 1.5, Infinity]) expect(classicMinimumExperience(v)).toBeNull();
  for (const v of [-1, 1.1, Infinity]) expect(campaignProgressionEngine.evaluate(p, v)).toBeNull();
  expect(campaignProgressionEngine.table({ ...p, rulesetVersion: 2 })).toBeNull();
  expect(
    campaignProgressionEngine.evaluate({ ...p, system: "pathfinder-2e-remaster" }, 3000),
  ).toBeNull();
});
it("does not silently level a sheet and includes racial hit dice and adjustment in XP spending", () => {
  const raw = newBuiltInSheet(CampaignSystem.Dnd35);
  if (raw.system !== CampaignSystem.Dnd35) throw Error("fixture");
  const sheet = {
    ...raw,
    experience: 6500,
    details: {
      advancement: {
        classLevels: [{ classId: "fighter", level: 2 }],
        racialHitDice: 1,
        levelAdjustment: 1,
      },
    },
  };
  expect(classicRecordedLevel(sheet)).toEqual({
    characterLevel: 3,
    effectiveLevel: 4,
    minimumExperience: 6000,
  });
  expect(classicCanSpendExperience(sheet, 500)).toBe(true);
  expect(classicCanSpendExperience(sheet, 501)).toBe(false);
  expect(classicCanSpendExperience(sheet, -1)).toBe(false);
  expect(classicRecordedLevel(raw)).toBeNull();
  expect(classicCanSpendExperience(raw, 1)).toBe(false);
  const evaluation = campaignRulesEngine.evaluate(p, sheet);
  expect(evaluation?.statistics.find((s) => s.key === "advancement.eligibleLevel")?.value).toBe(4);
  expect(evaluation?.statistics.find((s) => s.key === "advancement.experienceToNext")?.value).toBe(
    3500,
  );
  expect(sheet.details.advancement.classLevels[0].level).toBe(2);
  expect(
    classicRecordedLevel({
      ...sheet,
      details: { advancement: { classLevels: [{ classId: "fighter", level: 201 }] } },
    }),
  ).toBeNull();
});
it("supports independent progression plugins and rejects invalid tables", () => {
  const plugin = {
    pin: { ...p, system: "fictional" },
    maxLevel: 3,
    minimumExperience: (l: number) => (l - 1) * 50,
  };
  const engine = createProgressionEngine([plugin]);
  expect(engine.evaluate(plugin.pin, 75)).toMatchObject({ level: 2, experienceToNext: 25 });
  expect(() => createProgressionEngine([plugin, plugin])).toThrow("Invalid progression plugin");
  expect(() => createProgressionEngine([{ ...plugin, minimumExperience: () => 0 }])).toThrow(
    "Invalid progression threshold",
  );
  expect(() => createProgressionEngine([{ ...plugin, maxLevel: 0 }])).toThrow(
    "Invalid progression plugin",
  );
  expect(() => createProgressionEngine([{ ...plugin, minimumExperience: () => null }])).toThrow(
    "Invalid progression threshold",
  );
});
