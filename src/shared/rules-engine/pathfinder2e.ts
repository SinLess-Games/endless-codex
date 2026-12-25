import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { statistic, type RulesetPlugin } from "./engine";

export const pathfinder2eRules: RulesetPlugin = {
  pin: { system: CampaignSystem.Pathfinder2eRemaster, rulesetVersion: 1, sheetVersion: 1 },
  evaluate(raw) {
    const parsed = characterSheetSchema.safeParse(raw);
    if (!parsed.success || parsed.data.system !== CampaignSystem.Pathfinder2eRemaster) return null;
    const sheet = parsed.data;
    return {
      statistics: Object.entries(sheet.abilityModifiers).map(([key, modifier]) =>
        statistic("ability." + key + ".modifier", { modifier }),
      ),
      limitations: [
        "Only recorded ability modifiers are supported by this adapter. Pathfinder calculation rules remain pending.",
      ],
    };
  },
};
