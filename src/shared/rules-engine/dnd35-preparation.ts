import { accessibleWizardSpell, writeWizardBook } from "./dnd35-spellbooks";
import { schoolSavantSlots } from "@/shared/rules-engine/original/school-savant";
import { verifiedWizard, consumeWizardFreeSpells } from "./dnd35-wizard";
import { learnSorcererSpells } from "./dnd35-sorcerer";
import { activePaladin } from "./dnd35-paladin";
import { druidMagicAllowed } from "./dnd35-druid";
import { clericSpellAllowed } from "./dnd35-cleric";
import { learnBardSpells } from "./dnd35-bard";
import {
  artificerSpellRank,
  artificerSource,
  verifiedArtificer,
} from "@/shared/rules-engine/original/artificer-runtime";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { classicCastingProfile, validWizardSpecialization } from "./dnd35-casting";
import { classicMetamagic } from "./dnd35-metamagic";
import { z } from "zod";

export const preparationRequestSchema = z.strictObject({
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  sourceId: z.string().min(1).max(128),
  day: z.number().int().min(1).max(99999999),
  restOrPrayerConfirmed: z.literal(true),
  authorizeOnly: z.literal(true).optional(),
  withoutSpellbook: z.literal(true).optional(),
  bookId: z.string().min(1).max(128).optional(),
  learnOnly: z.literal(true).optional(),
  replaceSpellId: z.string().min(1).max(128).optional(),
  preparations: z
    .array(
      z.strictObject({
        spellId: z.string().min(1).max(128),
        level: z.number().int().min(0).max(9),
        slotLevel: z.number().int().min(0).max(9),
        count: z.number().int().min(1).max(100),
        metamagicFeatIds: z.array(z.string()).max(6).optional(),
        domainId: z.string().min(1).max(128).optional(),
        specialistSlot: z.literal(true).optional(),
      }),
    )
    .max(128),
});
export type PreparationRequest = z.infer<typeof preparationRequestSchema>;
// The DM confirms a new in-world day and the qualifying rest/study/prayer.
// Only a new day may reset expended slots; repeat calls for that day fail.
export function prepareClassicSpells(
  raw: unknown,
  request: unknown,
  definitions: readonly unknown[],
  ownedBookIds?: readonly string[],
) {
  const parsed = characterSheetSchema.safeParse(raw),
    cmd = preparationRequestSchema.safeParse(request);
  if (
    !parsed.success ||
    parsed.data.system !== CampaignSystem.Dnd35 ||
    !cmd.success ||
    cmd.data.replaceSpellId
  )
    return null;
  const sheet = parsed.data,
    d = cmd.data,
    details = sheet.details;
  if (
    details?.spellRulesMode !== "core-class" ||
    details.conditions?.length ||
    details.combat?.concentration
  )
    return null;
  const sources = details.spellcasting?.filter((s) => s.sourceId === d.sourceId) ?? [];
  const classes = details.advancement?.classLevels?.filter((c) => c.classId === d.sourceId) ?? [];
  if (d.sourceId === "druid" && !druidMagicAllowed(sheet, [])) return null;
  if (d.sourceId === "paladin" && details.paladin && !activePaladin(sheet)) return null;
  if (d.sourceId === "cleric" && details.cleric?.exCleric) return null;
  if (sources.length !== 1 || classes.length !== 1) return null;
  const source = sources[0],
    wizard = verifiedWizard(sheet);
  if (
    d.withoutSpellbook &&
    (!wizard ||
      d.sourceId !== "wizard" ||
      d.preparations.some(
        (x) => x.spellId !== "read-magic" && !wizard.spellMastery.includes(x.spellId),
      ))
  )
    return null;
  if (
    !source.ability ||
    (source.lastPreparationDay ?? 0) >= d.day ||
    !validWizardSpecialization(source)
  )
    return null;
  const score = Math.max(
    0,
    sheet.abilityScores[source.ability] +
      (details.abilities?.inherent?.[source.ability] ?? 0) -
      (details.abilities?.drain?.[source.ability] ?? 0),
  );
  const profile = classicCastingProfile(d.sourceId, classes[0].level, score);
  if (
    !profile ||
    !profile.casterLevel ||
    profile.ability !== source.ability ||
    (d.sourceId === artificerSource && verifiedArtificer(sheet)?.discipline === "alchemy"
      ? "other"
      : profile.tradition) !== source.tradition ||
    profile.mode !== source.castingMode
  )
    return null;
  if (source.castingMode === "spontaneous" && d.preparations.length) return null;
  const slots = profile.slots.map((s) => ({
    ...s,
    ...schoolSavantSlots(classes[0].level, s.level, s.base, wizard?.variant, source.specialization),
    bonus:
      s.bonus +
      (d.sourceId === artificerSource &&
      details.artificer?.discipline === "alchemy" &&
      details.artificer.specialty === "alchemist" &&
      (s.level === 1 || (s.level === 3 && details.artificer.level >= 8))
        ? 1
        : 0),
    used: 0,
    domainUsed: 0,
    ...(source.specialization
      ? {
          specialist: schoolSavantSlots(
            classes[0].level,
            s.level,
            s.base,
            wizard?.variant,
            source.specialization,
          ).specialist,
          specialistUsed: 0,
        }
      : {}),
  }));
  const allocated = new Map<number, number>(),
    domainAllocated = new Set<number>(),
    specialistAllocated = new Map<number, number>(),
    keys = new Set<string>();
  const prepared: NonNullable<typeof source.spells> = [];
  for (const entry of d.preparations) {
    const matching = definitions
      .map((x) => d20EntitySchema.safeParse(x))
      .filter((x) => x.success && x.data.kind === "spell" && x.data.id === entry.spellId);
    if (matching.length !== 1 || !matching[0].success || matching[0].data.kind !== "spell")
      return null;
    const def = matching[0].data;
    const meta = classicMetamagic(
      sheet,
      entry.level,
      entry.slotLevel,
      entry.metamagicFeatIds ?? [],
    );
    const slot = slots.find((s) => s.level === entry.slotLevel);
    const key =
      entry.spellId +
      "@" +
      entry.level +
      "@" +
      entry.slotLevel +
      (entry.specialistSlot ? "@specialist" : "");
    if (
      (d.sourceId === "druid" && !druidMagicAllowed(sheet, def.data.descriptors ?? [])) ||
      (d.sourceId === "cleric" && !clericSpellAllowed(sheet, def.data.descriptors ?? [])) ||
      !meta ||
      (meta.quicken && (def.data.casting?.action ?? "standard") !== "standard") ||
      !slot ||
      keys.has(key) ||
      score < 10 + meta.effectiveLevel ||
      def.metadata.visibility !== "catalog" ||
      def.ruleset.system !== sheet.system ||
      def.ruleset.rulesetVersion !== 1 ||
      def.ruleset.sheetVersion !== 1 ||
      (d.sourceId !== artificerSource && !def.data.traditions?.includes(source.tradition)) ||
      source.prohibitedSchools?.includes(def.data.school ?? "") ||
      (d.sourceId === artificerSource
        ? !!entry.domainId || artificerSpellRank(def) !== entry.level
        : !def.data.spellLists?.some(
            (x) =>
              x.level === entry.level &&
              x.source.kind === (entry.domainId ? "domain" : "class") &&
              x.source.id === (entry.domainId ?? d.sourceId),
          ))
    )
      return null;
    if (entry.specialistSlot) {
      if (
        entry.domainId ||
        !source.specialization ||
        def.data.school !== source.specialization ||
        (specialistAllocated.get(entry.slotLevel) ?? 0) + entry.count > (slot.specialist ?? 0)
      )
        return null;
      specialistAllocated.set(
        entry.slotLevel,
        (specialistAllocated.get(entry.slotLevel) ?? 0) + entry.count,
      );
    } else if (entry.domainId) {
      if (
        d.sourceId !== "cleric" ||
        !source.domains?.includes(entry.domainId) ||
        slot.domain !== 1 ||
        entry.count !== 1 ||
        entry.slotLevel !== entry.level ||
        entry.metamagicFeatIds?.length ||
        domainAllocated.has(entry.slotLevel)
      )
        return null;
      domainAllocated.add(entry.slotLevel);
    } else {
      const used = (allocated.get(entry.slotLevel) ?? 0) + entry.count;
      if (used > slot.base + slot.bonus) return null;
      allocated.set(entry.slotLevel, used);
    }
    if (
      wizard &&
      d.sourceId === "wizard" &&
      !accessibleWizardSpell(wizard, entry.spellId, entry.level, ownedBookIds, !!d.withoutSpellbook)
    )
      return null;
    // Arcane spellbooks use the saved known-spell list; divine preparation
    // is class-list based. Read Magic is the standard wizard exception.
    if (
      (d.sourceId === "wizard" || d.sourceId === artificerSource) &&
      (d.sourceId !== "wizard" || entry.spellId !== "read-magic") &&
      !source.spells?.some((s) => s.spellId === entry.spellId && s.level === entry.level && s.known)
    )
      return null;
    keys.add(key);
    prepared.push({
      spellId: entry.spellId,
      level: entry.level,
      slotLevel: entry.slotLevel,
      prepared: entry.count,
      expended: 0,
      ...(entry.metamagicFeatIds?.length ? { metamagicFeatIds: entry.metamagicFeatIds } : {}),
      ...(entry.domainId ? { domainId: entry.domainId } : {}),
      ...(entry.specialistSlot ? { specialistSlot: true } : {}),
      ...(d.sourceId === "wizard" || d.sourceId === artificerSource ? { known: true } : {}),
    });
  }
  const known = (source.spells ?? [])
    .filter((s) => s.known && !prepared.some((p) => p.spellId === s.spellId && p.level === s.level))
    .map((s) => ({ spellId: s.spellId, level: s.level, known: true }));
  const spells = source.castingMode === "spontaneous" ? known : [...prepared, ...known];
  const updated = characterSheetSchema.safeParse({
    ...sheet,
    details: {
      ...details,
      ...(d.sourceId === artificerSource && details.artificer
        ? {
            artificer: {
              ...details.artificer,
              workshopDay: Math.max(details.artificer.workshopDay ?? 0, d.day),
              sockets: (details.artificer.sockets ?? []).filter((s) => s.expiresDay > d.day),
            },
          }
        : {}),
      spellcasting: details.spellcasting?.map((s) =>
        s === source
          ? { ...s, casterLevel: profile.casterLevel, slots, spells, lastPreparationDay: d.day }
          : s,
      ),
    },
  });
  return updated.success ? updated.data : null;
}

// DM-confirmed learning after acquiring/studying a source and accounting for
// transcription time/cost. The engine verifies identity, school and usable rank.
export function learnWizardSpells(
  raw: unknown,
  request: unknown,
  definitions: readonly unknown[],
  ownedBookIds?: readonly string[],
) {
  const bard = preparationRequestSchema.safeParse(request);
  if (
    bard.success &&
    bard.data.learnOnly &&
    !bard.data.authorizeOnly &&
    bard.data.sourceId === "sorcerer"
  )
    return learnSorcererSpells(raw, bard.data, definitions);
  if (
    bard.success &&
    bard.data.learnOnly &&
    !bard.data.authorizeOnly &&
    bard.data.sourceId === "bard"
  )
    return learnBardSpells(raw, bard.data, definitions);
  const parsed = characterSheetSchema.safeParse(raw),
    cmd = preparationRequestSchema.safeParse(request);
  if (
    !parsed.success ||
    parsed.data.system !== CampaignSystem.Dnd35 ||
    !cmd.success ||
    !cmd.data.learnOnly ||
    cmd.data.authorizeOnly ||
    !["wizard", artificerSource].includes(cmd.data.sourceId)
  )
    return null;
  const sheet = parsed.data,
    details = sheet.details;
  if (details?.spellRulesMode !== "core-class") return null;
  const sourceId = cmd.data.sourceId,
    original = sourceId === artificerSource;
  if (original && !verifiedArtificer(sheet)) return null;
  const sources = details.spellcasting?.filter((s) => s.sourceId === sourceId) ?? [];
  if (sources.length !== 1 || !validWizardSpecialization(sources[0])) return null;
  const source = sources[0],
    level = details.advancement?.classLevels?.filter((c) => c.classId === sourceId) ?? [];
  if (
    level.length !== 1 ||
    source.ability !== "int" ||
    source.tradition !==
      (original && details.artificer?.discipline === "alchemy" ? "other" : "arcane") ||
    source.castingMode !== "prepared"
  )
    return null;
  const profile = classicCastingProfile(sourceId, level[0].level, sheet.abilityScores.int);
  if (!profile || !cmd.data.preparations.length) return null;
  const spells = [...(source.spells ?? [])];
  for (const entry of cmd.data.preparations) {
    const found = definitions
      .map((x) => d20EntitySchema.safeParse(x))
      .filter((x) => x.success && x.data.kind === "spell" && x.data.id === entry.spellId);
    if (found.length !== 1 || !found[0].success || found[0].data.kind !== "spell") return null;
    const def = found[0].data;
    if (
      entry.count !== 1 ||
      entry.slotLevel !== entry.level ||
      entry.metamagicFeatIds?.length ||
      entry.domainId ||
      entry.specialistSlot ||
      (!original && !profile.slots.some((s) => s.level === entry.level)) ||
      def.metadata.visibility !== "catalog" ||
      def.ruleset.system !== sheet.system ||
      def.ruleset.rulesetVersion !== 1 ||
      def.ruleset.sheetVersion !== 1 ||
      source.prohibitedSchools?.includes(def.data.school ?? "") ||
      (original
        ? artificerSpellRank(def) !== entry.level
        : !def.data.spellLists?.some(
            (x) => x.source.kind === "class" && x.source.id === "wizard" && x.level === entry.level,
          )) ||
      spells.some((s) => s.spellId === entry.spellId && s.level === entry.level)
    )
      return null;
    spells.push({ spellId: entry.spellId, level: entry.level, known: true });
  }
  const allotment =
    sourceId === "wizard" && details.wizard
      ? consumeWizardFreeSpells(sheet, cmd.data.preparations)
      : undefined;
  const wizard = allotment
    ? writeWizardBook(
        allotment,
        cmd.data.preparations.map((x) => ({ spellId: x.spellId, level: x.level })),
        cmd.data.bookId,
        ownedBookIds,
      )
    : undefined;
  if (sourceId === "wizard" && details.wizard && !wizard) return null;
  const next = characterSheetSchema.safeParse({
    ...sheet,
    details: {
      ...details,
      ...(wizard ? { wizard } : {}),
      spellcasting: details.spellcasting?.map((s) => (s === source ? { ...s, spells } : s)),
    },
  });
  return next.success ? next.data : null;
}
