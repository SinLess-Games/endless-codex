import {
  appendBookEntries,
  wizardBookPriceCopper,
  writeWizardBook,
  spellbookPages,
} from "./dnd35-spellbooks";
import {
  schoolSavantSlots,
  schoolSavantFreeChoices,
} from "@/shared/rules-engine/original/school-savant";
import { type z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { type wizardStateSchema, type wizardSchools } from "@/shared/schemas/dnd35-wizard";
import { d20EntitySchema } from "@/shared/d20/entities";
import { classicCastingProfile, validWizardSpecialization } from "./dnd35-casting";
import { classicMinimumExperience } from "./dnd35-progression";
import { spendCraftCopper, type CraftingWallet } from "./dnd35-wallet";
import { classicSkillStatistics } from "./dnd35-skills";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type W = z.infer<typeof wizardStateSchema>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
export const wizardCantrips = [
  ["acid-splash", "conjuration"],
  ["arcane-mark", "universal"],
  ["dancing-lights", "evocation"],
  ["daze", "enchantment"],
  ["detect-magic", "divination"],
  ["detect-poison", "divination"],
  ["disrupt-undead", "necromancy"],
  ["flare", "evocation"],
  ["ghost-sound", "illusion"],
  ["light", "evocation"],
  ["mage-hand", "transmutation"],
  ["mending", "transmutation"],
  ["message", "transmutation"],
  ["open-close", "transmutation"],
  ["prestidigitation", "universal"],
  ["ray-of-frost", "evocation"],
  ["read-magic", "divination"],
  ["resistance", "abjuration"],
  ["touch-of-fatigue", "necromancy"],
] as const;
export function verifiedWizard(s: Classic) {
  const b = s.details?.wizard,
    rows = s.details?.advancement?.classLevels?.filter((c) => c.classId === "wizard") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
export function wizardProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  const slots = [
    ..."31 42 421 432 4321 4332 44321 44332 444321 444332 4444321 4444332 44444321 44444332 444444321 444444332 4444444321 4444444332 4444444433 4444444444".split(
      " ",
    )[level - 1],
  ].map((n, i) => ({ level: i, base: Number(n), bonus: 0, domain: 0 }));
  return {
    level,
    hitDie: 4,
    baseAttack: Math.floor(level / 2),
    fortitude: Math.floor(level / 3),
    reflex: Math.floor(level / 3),
    will: 2 + Math.floor(level / 2),
    slots,
    bonusFeats: [5, 10, 15, 20].filter((n) => n <= level),
  };
}
const minimums: Record<string, number> = {
  "scribe-scroll": 1,
  "brew-potion": 3,
  "craft-wondrous-item": 3,
  "craft-magic-arms-and-armor": 5,
  "craft-wand": 5,
  "craft-rod": 9,
  "craft-staff": 12,
  "forge-ring": 12,
  "craft-construct": 5,
};
const metamagic = [
  "empower-spell",
  "maximize-spell",
  "silent-spell",
  "still-spell",
  "extend-spell",
  "heighten-spell",
  "enlarge-spell",
  "widen-spell",
  "quicken-spell",
];
const key = (id: string) => id.replace(/^srd35-feat-/, "");
const known = (s: Classic, id: string) =>
  s.details?.spellcasting
    ?.find((x) => x.sourceId === "wizard")
    ?.spells?.some((x) => x.spellId === id && x.known);
const intelligence = (s: Classic) =>
  s.abilityScores.int +
  (s.details?.abilities?.inherent?.int ?? 0) -
  (s.details?.abilities?.drain?.int ?? 0);
export type WizardCommand = {
  action: string;
  wizardVariant?: "school-savant";
  specialization?: (typeof wizardSchools)[number];
  prohibitedSchools?: (typeof wizardSchools)[number][];
  bonusLevel?: number;
  featId?: string;
  masteredSpells?: string[];
  bookId?: string;
  copySpellId?: string;
  copySpellRevision?: number;
  gameDay?: number;
  studyHours?: number;
  confirmed?: true;
  language?: string;
};
export function adjustWizard(
  raw: Classic,
  c: WizardCommand,
  definition?: unknown,
  roll?: (sides: number) => number,
  wallet?: CraftingWallet,
  bookContext?: { startingBookId?: string; ownedIds: readonly string[]; newBookId?: string },
) {
  const s = raw,
    d = s.details,
    b = verifiedWizard(s);
  if (!d || (d.wizard && !b)) return null;
  if (c.action === "advance") {
    if (
      d.conditions?.length ||
      d.combat?.concentration ||
      (!b &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length)) ||
      (b && d.advancement?.classLevels?.length !== 1)
    )
      return null;
    const level = (b?.level ?? 0) + 1,
      p = wizardProfile(level),
      old = b ? wizardProfile(b.level) : null;
    const xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0)),
      int = intelligence(s);
    const cast = classicCastingProfile("wizard", level, int);
    if (
      !p ||
      !cast ||
      xp === null ||
      s.experience < xp ||
      int < 10 ||
      (b &&
        (c.specialization !== undefined ||
          c.prohibitedSchools !== undefined ||
          c.wizardVariant !== undefined))
    )
      return null;
    const specialization = b?.specialization ?? c.specialization,
      prohibitedSchools = b?.prohibitedSchools ?? c.prohibitedSchools ?? [];
    const source = d.spellcasting?.find((x) => x.sourceId === "wizard");
    const schoolSource = {
      sourceId: "wizard",
      tradition: "arcane" as const,
      specialization,
      prohibitedSchools,
    };
    const variant = b?.variant ?? c.wizardVariant;
    if (!validWizardSpecialization(schoolSource) || (variant && !specialization)) return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 4 : 3) + Math.floor((s.abilityScores.con - 10) / 2)),
      f = b?.familiar;
    const max = Math.max(
      1,
      Math.floor(
        ((hp?.maximum ?? 0) + gain - (f?.creatureId === "toad" && f.distanceFeet <= 5280 ? 3 : 0)) /
          2,
      ),
    );
    const rank = Math.min(9, Math.ceil(level / 2));
    const w = {
      ...b,
      level,
      variant,
      ...(level === 1 && bookContext?.startingBookId
        ? {
            books: [
              {
                id: bookContext.startingBookId,
                entries: wizardCantrips
                  .filter(
                    (x) => !prohibitedSchools.includes(x[1] as (typeof wizardSchools)[number]),
                  )
                  .map((x) => ({ spellId: x[0], level: 0 })),
              },
            ],
          }
        : {}),
      specialization,
      prohibitedSchools,
      freeSpells: [
        ...(b?.freeSpells ?? []),
        {
          level,
          remaining: schoolSavantFreeChoices(
            level,
            level === 1 ? 3 + Math.max(0, Math.floor((int - 10) / 2)) : 2,
            variant,
          ),
          maximumRank: rank,
        },
      ],
      ...(f
        ? {
            familiar: {
              ...f,
              maximumHp: max,
              currentHp: Math.max(0, f.currentHp + max - f.maximumHp),
            },
          }
        : {}),
    };
    const result = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        wizard: w,
        skillRulesMode: "core-class",
        spellRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "wizard", level, hitDie: 4 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "wizard",
          unspentSkillPoints:
            (d.advancement?.unspentSkillPoints ?? 0) +
            Math.max(1, 2 + Math.floor((int - 10) / 2)) * (level === 1 ? 4 : 1),
        },
        combat: {
          ...d.combat,
          armorClass: d.combat?.armorClass ?? {},
          hitPoints: {
            ...hp,
            maximum: (hp?.maximum ?? 0) + gain,
            current: (hp?.current ?? 0) + gain,
          },
          baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + p.baseAttack - (old?.baseAttack ?? 0),
          savingThrows: Object.fromEntries(
            (["fortitude", "reflex", "will"] as const).map((k) => [
              k,
              {
                ...d.combat?.savingThrows?.[k],
                base: (d.combat?.savingThrows?.[k]?.base ?? 0) + p[k] - (old?.[k] ?? 0),
              },
            ]),
          ),
        },
        proficiencies: {
          ...d.proficiencies,
          weaponIds: ["club", "dagger", "crossbow-heavy", "crossbow-light", "quarterstaff"],
          armorIds: [],
          shieldIds: [],
        },
        feats: [
          ...(d.feats ?? []),
          ...(level === 1 && !d.feats?.some((x) => key(x.featId) === "scribe-scroll")
            ? [{ featId: "scribe-scroll", sourceId: "wizard" }]
            : []),
        ],
        features: [
          ...(d.features ?? []),
          ...(level === 1
            ? ["prepared-casting", "spellbook", "familiar", "scribe-scroll", "specialization"].map(
                (id) => ({
                  featureId: "srd35-wizard-" + id,
                  sourceId: "wizard",
                  category: "class",
                }),
              )
            : []),
          ...(level === 1 && variant
            ? [{ featureId: "ec-school-savant", sourceId: "wizard", category: "class" }]
            : []),
          ...(p.bonusFeats.includes(level)
            ? [{ featureId: "srd35-wizard-bonus-feat", sourceId: "wizard", category: "class" }]
            : []),
        ],
        spellcasting: [
          {
            ...source,
            ...schoolSource,
            castingMode: "prepared",
            ability: "int",
            casterLevel: level,
            slots: cast.slots.map((x) => ({
              ...x,
              ...schoolSavantSlots(level, x.level, x.base, variant, specialization),
              used: source?.slots?.find((y) => y.level === x.level)?.used ?? 0,
              ...(specialization
                ? {
                    specialist: schoolSavantSlots(level, x.level, x.base, variant, specialization)
                      .specialist,
                    specialistUsed:
                      source?.slots?.find((y) => y.level === x.level)?.specialistUsed ?? 0,
                  }
                : {}),
            })),
            spells:
              source?.spells ??
              wizardCantrips
                .filter((x) => !prohibitedSchools.includes(x[1] as (typeof wizardSchools)[number]))
                .map((x) => ({ spellId: x[0], level: 0, known: true })),
          },
        ],
      },
    });
    return result.success ? { sheet: result.data, wallet } : null;
  }
  if (!b) return null;
  let w: W = { ...b },
    details = { ...d },
    paid = wallet;
  if (
    (c.action === "buy-spellbook" || c.action === "register-spellbook") &&
    c.confirmed &&
    bookContext
  ) {
    const bookId =
      c.action === "buy-spellbook" ? bookContext.newBookId : (bookContext.newBookId ?? c.bookId);
    if (
      !bookId ||
      w.books?.some((x) => x.id === bookId) ||
      (c.action === "register-spellbook" && (!c.bookId || !bookContext.ownedIds.includes(c.bookId)))
    )
      return null;
    if (c.action === "buy-spellbook") {
      if (!wallet) return null;
      const cost = spendCraftCopper(wallet, wizardBookPriceCopper);
      if (!cost) return null;
      paid = cost;
    }
    // Legacy enrollment: preserve previously earned spells; allocate them once to actual owned books.
    const pending =
      w.unboundEntries ??
      (!w.books
        ? [
            ...new Map(
              (d.spellcasting?.find((x) => x.sourceId === "wizard")?.spells ?? [])
                .filter((x) => x.known)
                .map((x) => [x.spellId, { spellId: x.spellId, level: x.level }]),
            ).values(),
          ]
        : []);
    let book = { id: bookId, entries: [] as { spellId: string; level: number }[] };
    const remaining = [];
    for (const e of pending) {
      const updated = appendBookEntries(book, [e]);
      if (updated) book = updated;
      else remaining.push(e);
    }
    w = { ...w, books: [...(w.books ?? []), book], unboundEntries: remaining };
  } else if (
    c.action === "lose-spellbook" &&
    c.confirmed &&
    c.bookId &&
    bookContext?.ownedIds.includes(c.bookId) &&
    w.books?.some((b) => b.id === c.bookId)
  ) {
    w = { ...w, books: w.books.filter((b) => b.id !== c.bookId) };
  } else if (
    c.action === "duplicate-spell" &&
    c.confirmed &&
    c.bookId &&
    c.copySpellId &&
    c.studyHours &&
    c.studyHours >= 24 &&
    wallet &&
    bookContext
  ) {
    const spell = w.books
      ?.flatMap((b) => (bookContext.ownedIds.includes(b.id) ? b.entries : []))
      .find((x) => x.spellId === c.copySpellId);
    if (!spell) return null;
    const updated = writeWizardBook(w, [spell], c.bookId, bookContext.ownedIds),
      money = spendCraftCopper(wallet, 5000 * spellbookPages(spell.level));
    if (!updated || !money) return null;
    w = updated;
    paid = money;
  } else if (c.action === "claim-feat" && c.bonusLevel && c.featId) {
    if (
      !wizardProfile(b.level)?.bonusFeats.includes(c.bonusLevel) ||
      b.bonusChoices.some((x) => x.level === c.bonusLevel)
    )
      return null;
    const feat = key(c.featId),
      has = (id: string) => !!d.feats?.some((x) => key(x.featId) === id);
    if (feat === "spell-mastery") {
      const m = c.masteredSpells ?? [];
      if (
        !m.length ||
        m.length !== Math.max(0, Math.floor((intelligence(s) - 10) / 2)) ||
        new Set(m).size !== m.length ||
        m.some((x) => !known(s, x) || b.spellMastery.includes(x))
      )
        return null;
      w = { ...w, spellMastery: [...w.spellMastery, ...m] };
    } else if (
      c.masteredSpells?.length ||
      has(feat) ||
      (!metamagic.includes(feat) && (!minimums[feat] || b.level < minimums[feat])) ||
      (feat === "craft-construct" &&
        (!has("craft-magic-arms-and-armor") || !has("craft-wondrous-item")))
    )
      return null;
    w = {
      ...w,
      bonusChoices: [
        ...w.bonusChoices,
        {
          level: c.bonusLevel,
          featId: feat,
          ...(feat === "spell-mastery" ? { mastered: c.masteredSpells } : {}),
        },
      ],
    };
    details = { ...details, feats: [...(d.feats ?? []), { featId: feat, sourceId: "wizard" }] };
  } else if (
    c.action === "copy-spell" &&
    c.confirmed &&
    c.copySpellId &&
    c.copySpellRevision &&
    c.gameDay &&
    c.studyHours &&
    c.studyHours >= 24 &&
    roll &&
    wallet
  ) {
    const def = d20EntitySchema.safeParse(definition);
    if (
      !def.success ||
      def.data.kind !== "spell" ||
      def.data.id !== c.copySpellId ||
      def.data.revision !== c.copySpellRevision ||
      def.data.metadata.visibility !== "catalog" ||
      def.data.ruleset.system !== pin.system ||
      def.data.ruleset.rulesetVersion !== 1 ||
      def.data.ruleset.sheetVersion !== 1
    )
      return null;
    const rank = def.data.data.spellLists?.find(
      (x) => x.source.kind === "class" && x.source.id === "wizard",
    )?.level;
    if (
      rank === undefined ||
      !def.data.data.traditions?.includes("arcane") ||
      (known(s, c.copySpellId) &&
        (!w.books ||
          w.books.some(
            (b) =>
              bookContext?.ownedIds.includes(b.id) &&
              b.entries.some((e) => e.spellId === c.copySpellId),
          ))) ||
      intelligence(s) < 10 + rank ||
      rank > Math.ceil(b.level / 2) ||
      b.prohibitedSchools.includes(def.data.data.school as (typeof wizardSchools)[number])
    )
      return null;
    const halves =
      s.skillRankHalves.find((x) => x.skillId.replace(/^srd35-skill-/, "") === "spellcraft")
        ?.halves ?? 0;
    if (
      halves < 2 ||
      b.copyFailures.some((x) => x.spellId === c.copySpellId && halves <= x.rankHalves)
    )
      return null;
    const modifiers = Object.fromEntries(
      Object.entries(s.abilityScores).map(([k, v]) => [
        k,
        Math.floor(
          (v +
            (d.abilities?.inherent?.[k as keyof Classic["abilityScores"]] ?? 0) -
            (d.abilities?.drain?.[k as keyof Classic["abilityScores"]] ?? 0) -
            (d.abilities?.damage?.[k as keyof Classic["abilityScores"]] ?? 0) -
            10) /
            2,
        ),
      ]),
    ) as Record<keyof Classic["abilityScores"], number>;
    const mod = classicSkillStatistics(s, modifiers).find(
      (x) => x.key === "skill.spellcraft",
    )?.value;
    if (mod === undefined) return null;
    const modifier = mod + (b.specialization === def.data.data.school ? 2 : 0),
      dc = 15 + rank,
      n = roll(20);
    if (!Number.isInteger(n) || n < 1 || n > 20) return null;
    const money = spendCraftCopper(wallet, 10000 * Math.max(1, rank));
    if (!money) return null;
    const physical = writeWizardBook(
      w,
      [{ spellId: c.copySpellId, level: rank }],
      c.bookId,
      bookContext?.ownedIds,
    );
    if (!physical) return null;
    const success = n + modifier >= dc;
    if (success) {
      w = physical;
      paid = money;
      details = {
        ...details,
        spellcasting: d.spellcasting?.map((x) =>
          x.sourceId === "wizard"
            ? {
                ...x,
                spells: [
                  ...(x.spells ?? []),
                  ...(!known(s, c.copySpellId!)
                    ? [{ spellId: c.copySpellId!, level: rank, known: true }]
                    : []),
                ],
              }
            : x,
        ),
      };
    }
    w = {
      ...w,
      lastCopy: { spellId: c.copySpellId, roll: n, modifier, dc, success, gameDay: c.gameDay },
      copyFailures: [
        ...w.copyFailures.filter((x) => x.spellId !== c.copySpellId),
        ...(!success ? [{ spellId: c.copySpellId, rankHalves: halves }] : []),
      ],
    };
  } else return null;
  const result = characterSheetSchema.safeParse({ ...s, details: { ...details, wizard: w } });
  return result.success ? { sheet: result.data, wallet: paid } : null;
}
export function consumeWizardFreeSpells(s: Classic, entries: readonly { level: number }[]) {
  const w = verifiedWizard(s);
  if (!w) return null;
  const free = w.freeSpells.map((x) => ({ ...x }));
  for (const entry of [...entries].sort((a, b) => b.level - a.level)) {
    if (entry.level < 1) return null;
    const slot = free.find((x) => x.remaining > 0 && x.maximumRank >= entry.level);
    if (!slot) return null;
    slot.remaining--;
  }
  return { ...w, freeSpells: free };
}
const reference = {
  key: "revised-srd-35-core-classes",
  locator: "Classes II: Wizard and Familiars",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
const features = [
  "prepared-casting",
  "spellbook",
  "familiar",
  "scribe-scroll",
  "specialization",
  "bonus-feat",
  "spell-mastery",
];
export const wizardCatalog = [
  ...features.map((id) =>
    d20EntitySchema.parse({
      schemaVersion: 1,
      kind: "feature",
      id: "srd35-wizard-" + id,
      revision: 1,
      ruleset: pin,
      name: id.replace(/-/g, " "),
      metadata: { visibility: "catalog", tags: ["wizard", id, "srd35"], source: reference },
      data: {},
    }),
  ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "wizard",
    revision: 1,
    ruleset: pin,
    name: "Wizard",
    summary:
      "Intelligence-based prepared arcane spellbook caster, specialist schools, bonus feats and familiar.",
    metadata: {
      visibility: "catalog",
      tags: ["wizard", "arcane", "prepared", "spellbook", "srd35"],
      source: reference,
    },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 4,
      keyAbilities: ["int", "con"],
      skillPoints: { perLevel: 2, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = wizardProfile(i + 1)!;
        return {
          level: p.level,
          grants: (i === 0
            ? features.slice(0, 5)
            : p.bonusFeats.includes(p.level)
              ? ["bonus-feat"]
              : []
          ).map((id) => ({ kind: "feature", id: "srd35-wizard-" + id, revision: 1, ruleset: pin })),
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            ...Object.fromEntries(p.slots.map((x) => ["slots-" + x.level, x.base])),
          },
        };
      }),
    },
  }),
];
