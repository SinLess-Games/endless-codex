import { schoolSavantSlots } from "@/shared/rules-engine/original/school-savant";
import { verifiedWizard } from "./dnd35-wizard";
import { verifiedSorcerer, sorcererProfile } from "./dnd35-sorcerer";
import { activePaladin } from "./dnd35-paladin";
import { artificerDraftProfile } from "@/shared/rules-engine/original/artificer-design";
import {
  verifiedArtificer,
  artificerSource,
} from "@/shared/rules-engine/original/artificer-runtime";
import type { CampaignSystem, CharacterSheet } from "@/shared/schemas/campaign-persistence";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Source = NonNullable<NonNullable<Classic["details"]>["spellcasting"]>[number];
type Ability = keyof Classic["abilityScores"];
type Profile = {
  tradition: "arcane" | "divine";
  ability: Ability;
  mode: "prepared" | "spontaneous";
  table: readonly string[];
  half?: boolean;
};
// Reviewed OGL class tables (ordinary daily slots only), represented as compact
// numeric rows. A missing rank is unavailable; 0 means bonus-only.
const wizard = [
  "31",
  "42",
  "421",
  "432",
  "4321",
  "4332",
  "44321",
  "44332",
  "444321",
  "444332",
  "4444321",
  "4444332",
  "44444321",
  "44444332",
  "444444321",
  "444444332",
  "4444444321",
  "4444444332",
  "4444444433",
  "4444444444",
];
const divine = [
  "31",
  "42",
  "421",
  "532",
  "5321",
  "5332",
  "64321",
  "64332",
  "644321",
  "644332",
  "6544321",
  "6544332",
  "65544321",
  "65544332",
  "655544321",
  "655544332",
  "6555544321",
  "6555544332",
  "6555554433",
  "6555554444",
];
const sorcerer = [
  "53",
  "64",
  "65",
  "663",
  "664",
  "6653",
  "6664",
  "66653",
  "66664",
  "666653",
  "666664",
  "6666653",
  "6666664",
  "66666653",
  "66666664",
  "666666653",
  "666666664",
  "6666666653",
  "6666666664",
  "6666666666",
];
const bard = [
  "2",
  "30",
  "31",
  "320",
  "331",
  "332",
  "3320",
  "3331",
  "3332",
  "33320",
  "33331",
  "33332",
  "333320",
  "433331",
  "443332",
  "4443320",
  "4444331",
  "4444432",
  "4444443",
  "4444444",
];
const halfCaster = [
  "",
  "",
  "",
  "0",
  "0",
  "1",
  "1",
  "10",
  "10",
  "11",
  "110",
  "111",
  "111",
  "2110",
  "2111",
  "2211",
  "2221",
  "3221",
  "3332",
  "3333",
].map((row) => "-" + row);
const profiles: Readonly<Record<string, Profile>> = {
  wizard: { tradition: "arcane", ability: "int", mode: "prepared", table: wizard },
  sorcerer: { tradition: "arcane", ability: "cha", mode: "spontaneous", table: sorcerer },
  bard: { tradition: "arcane", ability: "cha", mode: "spontaneous", table: bard },
  cleric: { tradition: "divine", ability: "wis", mode: "prepared", table: divine },
  druid: { tradition: "divine", ability: "wis", mode: "prepared", table: divine },
  paladin: { tradition: "divine", ability: "wis", mode: "prepared", table: halfCaster, half: true },
  ranger: { tradition: "divine", ability: "wis", mode: "prepared", table: halfCaster, half: true },
};
export function classicCastingProfile(classId: string, level: number, abilityScore: number) {
  const original = classId === artificerSource ? artificerDraftProfile(level) : null;
  const p = original
    ? {
        tradition: "arcane" as const,
        ability: "int" as const,
        mode: "prepared" as const,
        table: Array.from(
          { length: 20 },
          (_, i) =>
            artificerDraftProfile(i + 1)
              ?.spellSlots.map((x) => x.slots)
              .join("") ?? "",
        ),
        half: false,
      }
    : Object.prototype.hasOwnProperty.call(profiles, classId)
      ? profiles[classId]
      : undefined;
  if (
    !p ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > 20 ||
    !Number.isSafeInteger(abilityScore) ||
    abilityScore < 0 ||
    abilityScore > 200000
  )
    return null;
  const mod = Math.floor((abilityScore - 10) / 2);
  const slots = [...p.table[level - 1]].flatMap((digit, spellLevel) => {
    if (digit === "-") return [];
    const base = Number(digit);
    const bonus = spellLevel > 0 && mod >= spellLevel ? 1 + Math.floor((mod - spellLevel) / 4) : 0;
    return [
      { level: spellLevel, base, bonus, domain: classId === "cleric" && spellLevel > 0 ? 1 : 0 },
    ];
  });
  return {
    tradition: p.tradition,
    ability: p.ability,
    mode: p.mode,
    casterLevel: p.half ? (level < 4 ? 0 : Math.floor(level / 2)) : level,
    slots,
  };
}
const schools = [
  "abjuration",
  "conjuration",
  "divination",
  "enchantment",
  "evocation",
  "illusion",
  "necromancy",
  "transmutation",
];
export function validWizardSpecialization(source: Source) {
  const banned = source.prohibitedSchools ?? [];
  if (!source.specialization) return banned.length === 0;
  return (
    source.sourceId === "wizard" &&
    source.tradition === "arcane" &&
    schools.includes(source.specialization) &&
    banned.length === (source.specialization === "divination" ? 1 : 2) &&
    new Set(banned).size === banned.length &&
    banned.every((s) => schools.includes(s) && s !== "divination" && s !== source.specialization)
  );
}
// Opt-in preserves imported or hand-adjudicated sheets. Strict core class
// mode cannot claim a wrong ability/tradition, invented slots or caster level.
export function validateClassicCasting(
  sheet: Classic,
  source: Source,
  spellLevel: number,
): boolean {
  const original = source.sourceId === artificerSource;
  if (source.sourceId === "wizard" && sheet.details?.wizard) {
    const w = verifiedWizard(sheet);
    if (
      !w ||
      w.specialization !== source.specialization ||
      JSON.stringify(w.prohibitedSchools) !== JSON.stringify(source.prohibitedSchools ?? [])
    )
      return false;
  }
  if (source.sourceId === "sorcerer" && sheet.details?.sorcerer) {
    const b = verifiedSorcerer(sheet),
      p = b && sorcererProfile(b.level),
      known = source.spells?.filter((x) => x.known) ?? [];
    if (
      !p ||
      known.some(
        (x) => known.filter((y) => y.level === x.level).length > (p.known[x.level] ?? 0),
      ) ||
      new Set(known.map((x) => x.spellId)).size !== known.length
    )
      return false;
  }
  if (original && (!verifiedArtificer(sheet) || sheet.details?.spellRulesMode !== "core-class"))
    return false;
  if (source.sourceId === "paladin" && sheet.details?.paladin && !activePaladin(sheet))
    return false;
  if (sheet.details?.spellRulesMode !== "core-class") return true;
  const cls =
    sheet.details.advancement?.classLevels?.filter((c) => c.classId === source.sourceId) ?? [];
  if (cls.length !== 1 || !source.ability) return false;
  const permanent = Math.max(
    0,
    sheet.abilityScores[source.ability] +
      (sheet.details.abilities?.inherent?.[source.ability] ?? 0) -
      (sheet.details.abilities?.drain?.[source.ability] ?? 0),
  );
  const p = classicCastingProfile(source.sourceId, cls[0].level, permanent);
  if (
    !p ||
    !validWizardSpecialization(source) ||
    source.tradition !==
      (original && sheet.details.artificer?.discipline === "alchemy" ? "other" : p.tradition) ||
    source.castingMode !== p.mode ||
    source.ability !== p.ability ||
    source.casterLevel !== p.casterLevel ||
    !p.casterLevel
  )
    return false;
  const allowed = p.slots.find((s) => s.level === spellLevel);
  const slot = source.slots?.find((s) => s.level === spellLevel);
  const schoolSlots =
    allowed &&
    schoolSavantSlots(
      cls[0].level,
      spellLevel,
      allowed.base,
      source.sourceId === "wizard" ? verifiedWizard(sheet)?.variant : undefined,
      source.specialization,
    );
  return (
    !!allowed &&
    !!slot &&
    !!schoolSlots &&
    (slot.base ?? 0) <= schoolSlots.base &&
    (slot.bonus ?? 0) <=
      allowed.bonus +
        (original &&
        sheet.details.artificer?.discipline === "alchemy" &&
        sheet.details.artificer.specialty === "alchemist" &&
        (spellLevel === 1 || (spellLevel === 3 && sheet.details.artificer.level >= 8))
          ? 1
          : 0) &&
    (slot.domain ?? 0) <= allowed.domain &&
    (slot.specialist ?? 0) <= schoolSlots.specialist
  );
}
