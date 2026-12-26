import { activeSeventhEighth } from "./dnd35-feat-seventh-eighth";
import { automaticMetamagicRank } from "./dnd35-feat-next-ten";
import type { CampaignSystem, CharacterSheet } from "@/shared/schemas/campaign-persistence";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const deltas: Readonly<Record<string, number>> = {
  "empower-spell": 2,
  "maximize-spell": 3,
  "silent-spell": 1,
  "still-spell": 1,
  "extend-spell": 1,
  "heighten-spell": 0,
  "enlarge-spell": 1,
  "widen-spell": 3,
  "quicken-spell": 4,
  "disguise-spell": 1,
};
const core = (id: string) => (id.startsWith("srd35-feat-") ? id.slice(11) : id);
export function classicMetamagic(
  sheet: Classic,
  baseLevel: number,
  slotLevel: number,
  ids: readonly string[],
) {
  const names = ids.map(core);
  const owned = new Set(sheet.details?.feats?.map((f) => core(f.featId)));
  if (
    !Number.isInteger(baseLevel) ||
    !Number.isInteger(slotLevel) ||
    baseLevel < 0 ||
    slotLevel > 9 ||
    slotLevel < baseLevel ||
    new Set(names).size !== names.length ||
    names.some((n) => !Object.prototype.hasOwnProperty.call(deltas, n) || !owned.has(n)) ||
    (names.includes("disguise-spell") && !activeSeventhEighth(sheet, "disguise-spell"))
  )
    return null;
  const automatic = names.filter((id) => automaticMetamagicRank(sheet, id) >= baseLevel);
  const total = names.reduce((n, id) => n + (automatic.includes(id) ? 0 : deltas[id]), 0);
  const heightened = names.includes("heighten-spell") ? slotLevel - total : baseLevel;
  if (
    baseLevel + total > slotLevel ||
    (names.includes("heighten-spell") && heightened <= baseLevel)
  )
    return null;
  return {
    slotLevel,
    automatic,
    effectiveLevel: heightened,
    empower: names.includes("empower-spell"),
    maximize: names.includes("maximize-spell"),
    silent: names.includes("silent-spell"),
    still: names.includes("still-spell"),
    extend: names.includes("extend-spell"),
    enlarge: names.includes("enlarge-spell"),
    widen: names.includes("widen-spell"),
    quicken: names.includes("quicken-spell"),
    disguise: names.includes("disguise-spell"),
  };
}
