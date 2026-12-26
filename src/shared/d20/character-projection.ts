import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema, type D20Entity } from "./entities";
import type { RulesetPin } from "@/shared/rules-engine/engine";

// Preserve the existing authoritative v1 sheet without pretending that bare
// legacy IDs are already resolved to reviewed, revisioned catalog references.
export function projectD20Character(input: {
  id: string;
  name: string;
  revision: number;
  ruleset: RulesetPin;
  sheet: unknown;
}): Extract<D20Entity, { kind: "character-sheet" }> | null {
  const parsed = characterSheetSchema.safeParse(input.sheet);
  if (
    !parsed.success ||
    parsed.data.system !== input.ruleset.system ||
    parsed.data.sheetVersion !== input.ruleset.sheetVersion ||
    input.ruleset.rulesetVersion !== 1
  )
    return null;
  const sheet = parsed.data;
  const classic = sheet.system === CampaignSystem.Dnd35;
  const result = d20EntitySchema.safeParse({
    schemaVersion: 1,
    kind: "character-sheet",
    id: input.id,
    name: input.name,
    revision: input.revision,
    ruleset: input.ruleset,
    metadata: {
      visibility: "private",
      tags: [],
      source: {
        key: "private-character",
        locator: "Authoritative campaign sheet",
        license: "original",
        attributionKey: "private-character",
      },
    },
    data: {
      experience: sheet.experience,
      abilities: Object.fromEntries(
        Object.entries(classic ? sheet.abilityScores : sheet.abilityModifiers).map(
          ([key, value]) => [key, classic ? { score: value } : { modifier: value }],
        ),
      ),
      skills: classic
        ? sheet.skillRankHalves.map((s) => ({ skillId: s.skillId, rankHalves: s.halves }))
        : sheet.proficiencies.map((s) => ({ skillId: s.skillId, proficiency: s.rank })),
      recordedSheet: sheet,
    },
  });
  return result.success && result.data.kind === "character-sheet" ? result.data : null;
}
