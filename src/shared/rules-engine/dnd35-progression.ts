import { CampaignSystem, type CharacterSheet } from "@/shared/schemas/campaign-persistence";
import { createProgressionEngine, type ProgressionPlugin } from "./progression-engine";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
export const classicProgressionPin = {
  system: CampaignSystem.Dnd35,
  rulesetVersion: 1,
  sheetVersion: 1,
};
export const classicMaxLevel = 200;
// Original triangular arithmetic: standard level 1–20 thresholds, extended
// through 200 by owner-approved campaign policy. Epic class features are not
// implied by extending an XP threshold.
export function classicMinimumExperience(level: number) {
  return Number.isSafeInteger(level) && level >= 1 && level <= classicMaxLevel
    ? 500 * level * (level - 1)
    : null;
}
export const classicProgression: ProgressionPlugin = {
  pin: classicProgressionPin,
  maxLevel: classicMaxLevel,
  minimumExperience: classicMinimumExperience,
};
export const campaignProgressionEngine = createProgressionEngine([classicProgression]);
export function classicRecordedLevel(sheet: Classic) {
  const a = sheet.details?.advancement;
  if (!a?.classLevels?.length && !a?.racialHitDice) return null;
  const characterLevel =
    (a.classLevels ?? []).reduce((sum, c) => sum + c.level, 0) +
    (a.racialHitDice ?? 0) -
    (sheet.details?.combat?.permanentLevelLoss ?? 0);
  const effectiveLevel = characterLevel + (a.levelAdjustment ?? 0);
  if (
    !Number.isSafeInteger(effectiveLevel) ||
    effectiveLevel < 1 ||
    effectiveLevel > classicMaxLevel
  )
    return null;
  return {
    characterLevel,
    effectiveLevel,
    minimumExperience: classicMinimumExperience(effectiveLevel),
  };
}
export function classicCanSpendExperience(sheet: Classic, cost: number) {
  if (!Number.isSafeInteger(cost) || cost < 0 || sheet.experience < cost) return false;
  const a = sheet.details?.advancement,
    recorded = classicRecordedLevel(sheet);
  if ((a?.classLevels?.length || a?.racialHitDice) && !recorded) return false;
  return sheet.experience - cost >= (recorded?.minimumExperience ?? 0);
}
