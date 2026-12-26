// Original Endless Codex variant built on the licensed core wizard chassis.
// Extra school-only preparation grows at levels 1, 8, and 15; an ordinary
// slot is diverted only at spell ranks the savant has already mastered.
import { CampaignSystem } from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
export function schoolSavantSlots(
  level: number,
  rank: number,
  base: number,
  variant?: "school-savant",
  specialization?: string,
) {
  if (!specialization) return { base, specialist: 0 };
  if (variant !== "school-savant") return { base, specialist: 1 };
  const unlocked = rank === 0 || level >= 2 * rank + 2;
  return {
    base: Math.max(0, base - (rank > 0 && unlocked ? 1 : 0)),
    specialist:
      rank === 0 ? 1 : 2 + Number(level >= 8 && unlocked) + Number(level >= 15 && unlocked),
  };
}
export function schoolSavantFreeChoices(
  level: number,
  ordinary: number,
  variant?: "school-savant",
) {
  return variant === "school-savant" && level > 1 ? 1 : ordinary;
}
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const source = {
  key: "endless-codex-school-savant-v1",
  locator: "docs/original-school-savant.md",
  license: "original",
  attributionKey: "endless-codex-original",
};
export const schoolSavantCatalog = [
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "feature",
    id: "ec-school-savant",
    revision: 1,
    ruleset: pin,
    name: "School Savant",
    summary:
      "A first-level wizard commitment to one school. Extra school-only preparation grows with training at levels 8 and 15. Mastered spell ranks divert an ordinary slot to specialist training; after first level gain one free spellbook selection instead of two.",
    metadata: {
      visibility: "catalog",
      source,
      tags: ["wizard", "school-savant", "specialization", "original", "endless-codex"],
    },
    data: {},
  }),
];
