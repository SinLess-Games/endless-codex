// Original Endless Codex design draft. No Eberron class tables, text, or lore.
// These are pure draft calculations, not authorized character mutations.
import { d20EntitySchema, type D20Entity } from "@/shared/d20/entities";
import { CampaignSystem } from "@/shared/schemas/campaign-persistence";
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const id = "ec-artificer";
const ref = (kind: "feature" | "subclass" | "class", id: string) => ({
  kind,
  id,
  ruleset: pin,
  revision: kind === "feature" && id === "ec-artificer-salvage" ? 2 : 1,
});
const source = {
  key: "endless-codex-original-artificer-v1",
  locator: "docs/original-artificer.md",
  license: "original",
  attributionKey: "endless-codex-original",
};
const metadata = (tags: string[]) => ({ visibility: "catalog", source, tags });
export const artificerSpecialties = ["runesmith", "construct-engineer", "alchemist"] as const;
export const artificerDisciplines = ["arcane", "alchemy"] as const;
const featureNames = {
  "workshop-license": "Workshop Studies",
  "resonance-ledger": "Resonance Ledger",
  "item-analysis": "Resonant Appraisal",
  salvage: "Essence Reclamation",
  "field-repair": "Field Restoration",
  socketing: "Runic Sockets",
  attunement: "Precision Calibration",
  "workshop-expansion": "Modular Workshop",
  "construct-link": "Construct Link",
  masterwork: "Signature Masterwork",
  "parallel-craft": "Parallel Projects",
  "relic-restoration": "Relic Restoration",
  "arcane-discipline": "Arcane Study",
  "alchemy-discipline": "Alchemical Study",
  runesmith: "Runesmith",
  "construct-engineer": "Construct Engineer",
  alchemist: "Alchemist",
} as const;
type Feature = keyof typeof featureNames;
const feature = (key: Feature) => ref("feature", id + "-" + key);
const features: Record<number, Feature[]> = {
  1: ["workshop-license", "resonance-ledger", "item-analysis", "salvage"],
  2: ["field-repair"],
  4: ["socketing"],
  6: ["attunement"],
  9: ["workshop-expansion"],
  12: ["construct-link"],
  15: ["masterwork"],
  18: ["parallel-craft"],
  20: ["relic-restoration"],
};
export function artificerDraftProfile(level: number) {
  if (!Number.isSafeInteger(level) || level < 1 || level > 20) return null;
  const unlocks = [1, 3, 5, 7, 9, 12, 14, 17, 20];
  const maxRank = unlocks.filter((n) => level >= n).length;
  const spellSlots = Array.from({ length: maxRank + 1 }, (_, rank) => ({
    rank,
    slots:
      rank === 0
        ? Math.min(4, 2 + Math.floor(level / 5))
        : Math.min(4, 1 + Math.floor((level - unlocks[rank - 1]) / 3)),
  }));
  return {
    level,
    hitDie: 8,
    baseAttack: Math.floor((level * 3) / 4),
    fortitude: 2 + Math.floor(level / 2),
    reflex: Math.floor(level / 3),
    will: 2 + Math.floor(level / 2),
    maxRank,
    spellSlots,
    // Non-resetting dedicated reserve: not character XP, no real currency.
    reserveAward: 50 * level,
    reserveMaximum: 250 * level,
    features: features[level] ?? [],
    specialtyChoice: level === 1 || level === 8 || level === 14 || level === 20,
    workshopFeatChoice: level % 2 === 0,
    workshopFeatSlots: Math.floor(level / 2),
  };
}
// Lowest published eligible rank is NOT automatically chosen: the GM verifies
// learning access and the highest eligible arcane/divine rank is used
// for cross-list spells to prevent access through a cheaper list.
// No homebrew, powers, divine-only class features or unlicensed entries.
export function artificerDraftSpellRank(
  ranks: readonly { tradition: "arcane" | "divine"; rank: number }[],
) {
  if (
    !ranks.length ||
    ranks.some(
      (x) =>
        !["arcane", "divine"].includes(x.tradition) ||
        !Number.isSafeInteger(x.rank) ||
        x.rank < 0 ||
        x.rank > 9,
    )
  )
    return null;
  return Math.max(...ranks.map((x) => x.rank));
}
export function artificerDraftReserve(level: number, current: number, change: number) {
  const p = artificerDraftProfile(level);
  if (
    !p ||
    !Number.isSafeInteger(current) ||
    current < 0 ||
    current > p.reserveMaximum ||
    !Number.isSafeInteger(change) ||
    current + change < 0
  )
    return null;
  return Math.min(p.reserveMaximum, current + change);
}
export function artificerDraftSalvage(
  level: number,
  current: number,
  verifiedCraftXp: number,
  remainingCharges: number,
  maximumCharges: number,
) {
  if (
    !Number.isSafeInteger(verifiedCraftXp) ||
    verifiedCraftXp < 0 ||
    !Number.isSafeInteger(remainingCharges) ||
    !Number.isSafeInteger(maximumCharges) ||
    maximumCharges < 1 ||
    remainingCharges < 0 ||
    remainingCharges > maximumCharges
  )
    return null;
  // Original 75% recovery policy, scaled by remaining uses, rounded down.
  const recovered = Math.floor((verifiedCraftXp * 3 * remainingCharges) / (4 * maximumCharges));
  if (!Number.isSafeInteger(recovered) || recovered <= 0) return null;
  const reserve = artificerDraftReserve(level, current, recovered);
  return reserve === null || reserve === current ? null : { recovered: reserve - current, reserve };
}
const summaries: Record<Feature, string> = {
  "workshop-license":
    "Use reviewed crafting recipes at an eligible workshop; prerequisite feats and materials still apply.",
  "resonance-ledger":
    "Separate crafting XP reserve with a capacity of 250 per class level and 50 per level gained.",
  "item-analysis": "A successful game Spellcraft check identifies eligible item properties.",
  salvage:
    "Permanently reclaim 75% of verified crafting XP from an owned magical item, prorated by remaining charges and capped by the crafting reserve.",
  "field-repair": "Spend a prepared slot once per game day to restore an eligible magical object.",
  socketing: "Maintain reversible temporary rune enhancements on owned equipment.",
  attunement: "Once per project, spend a prepared slot for one crafting-check reroll.",
  "workshop-expansion": "Portable kit supports recipes that do not require fixed facilities.",
  "construct-link":
    "Create a single eligible construct companion with reviewed crafting requirements.",
  masterwork: "Choose a recipe family for a bounded reduction in crafting time.",
  "parallel-craft": "Manage two projects concurrently without duplicating in-game work hours.",
  "relic-restoration": "Restore eligible non-artifact items without replenishing spent charges.",
  "arcane-discipline":
    "Intelligence-based prepared arcane spells learned from qualified arcane or divine sources.",
  "alchemy-discipline":
    "Intelligence-based formula journal and prepared extracts, with reviewed effect and reagent requirements.",
  runesmith: "Specialize in reversible rune effects and equipment enhancements.",
  "construct-engineer": "Specialize in companion repairs and modular upgrades.",
  alchemist: "Specialize in extract preparation and potion-making.",
};
const featureEntities = Object.entries(featureNames).map(([key, name]) =>
  d20EntitySchema.parse({
    schemaVersion: 1,
    id: id + "-" + key,
    revision: key === "salvage" ? 2 : 1,
    ruleset: pin,
    kind: "feature",
    name,
    summary: summaries[key as Feature],
    metadata: metadata(["artificer", "original", "draft"]),
    data: {},
  }),
);
const classMilestones = Array.from({ length: 20 }, (_, i) => i + 1).map((level) => {
  const p = artificerDraftProfile(level);
  if (!p) throw Error("Invalid class level");
  return {
    level,
    grants: p.features.map(feature),
    statistics: {
      "base-attack": p.baseAttack,
      fortitude: p.fortitude,
      reflex: p.reflex,
      will: p.will,
      "craft-xp-award": p.reserveAward,
    },
    resources: [{ id: "craft-xp", maximum: p.reserveMaximum, reset: "never" }],
    spellSlots: p.spellSlots,
    choices: [
      ...(level === 1
        ? [
            {
              id: "discipline",
              category: "discipline",
              count: 1,
              options: [feature("arcane-discipline"), feature("alchemy-discipline")],
            },
          ]
        : []),
      ...(p.specialtyChoice
        ? [
            {
              id: "specialty-" + level,
              category: "workshop-specialty",
              count: 1,
              ...(level === 1
                ? { options: artificerSpecialties.map(feature) }
                : { selector: "ec-artificer-specialty" }),
            },
          ]
        : []),
      ...(p.workshopFeatChoice
        ? [
            {
              id: "workshop-feat-" + level,
              category: "crafting-feat",
              count: 1,
              selector: "ec-artificer-workshop-feat",
            },
          ]
        : []),
    ],
  };
});
export const artificerDraftEntity = d20EntitySchema.parse({
  schemaVersion: 1,
  id,
  revision: 3,
  ruleset: pin,
  kind: "class",
  name: "Artificer",
  summary:
    "Intelligence-based magical engineer, with arcane spellbook or alchemical discipline, item reclamation, specialized crafting and a crafting bonus feat every even level.",
  metadata: metadata([
    "artificer",
    "original",
    "draft",
    "arcane",
    "alchemy",
    "crafting",
    "constructs",
  ]),
  data: {
    category: "base",
    adjudication: "reference",
    maximumClassLevel: 20,
    hitDie: 8,
    keyAbilities: ["int"],
    skillPoints: { perLevel: 4, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
    casting: [
      {
        tradition: "arcane",
        ability: "int",
        mode: "prepared",
        maximumRank: 9,
        progressionKey: "ec-artificer-slow-nine",
      },
      {
        tradition: "alchemy",
        ability: "int",
        mode: "prepared",
        maximumRank: 9,
        progressionKey: "ec-artificer-elixir",
      },
    ],
    statisticProgressions: {
      "base-attack": "ec-artificer-bab",
      fortitude: "ec-artificer-good-save",
      reflex: "ec-artificer-poor-save",
      will: "ec-artificer-good-save",
    },
    progression: classMilestones,
  },
  extension: {
    status: "design-draft",
    rulesetPolicy: "original-opt-in",
    specialties: [...artificerSpecialties],
    disciplines: [...artificerDisciplines],
  },
});
const thriftyFeat = d20EntitySchema.parse({
  schemaVersion: 1,
  kind: "feat",
  id: "ec-thrifty-enchantment",
  revision: 1,
  ruleset: pin,
  name: "Thrifty Enchantment",
  summary:
    "Original crafting feat. When using a reviewed magic item recipe, reduce the base magical supplies cost by five percent, rounded down to copper. Does not reduce XP, independent base items, or costly spell components.",
  metadata: metadata(["artificer", "original", "draft", "crafting-feat"]),
  data: {
    categories: ["item-creation"],
    requirements: [{ kind: "special", requirement: "ec-artificer-level-6-and-item-creation-feat" }],
  },
});
export const artificerDraftCatalog: readonly D20Entity[] = [
  artificerDraftEntity,
  ...featureEntities,
  thriftyFeat,
];
