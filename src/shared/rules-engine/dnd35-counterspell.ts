import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "./index";
import { d20EntitySchema } from "@/shared/d20/entities";
import { validateClassicCasting } from "./dnd35-casting";
type Input = {
  counter: unknown;
  incoming: unknown;
  counterDefinition: unknown;
  sourceId: string;
  level: number;
  incomingLevel: number;
  incomingCasterLevel: number;
  incomingDisguised?: boolean;
  encounterId: string;
  encounterVersion: number;
  round: number;
  casterId: string;
};
export function resolveClassicCounterspell(input: Input, roll: (sides: number) => number) {
  const p = characterSheetSchema.safeParse(input.counter),
    a = d20EntitySchema.safeParse(input.incoming),
    b = d20EntitySchema.safeParse(input.counterDefinition);
  if (
    !p.success ||
    p.data.system !== CampaignSystem.Dnd35 ||
    !a.success ||
    !b.success ||
    a.data.kind !== "spell" ||
    b.data.kind !== "spell"
  )
    return null;
  const sheet = p.data,
    details = sheet.details,
    ready = details?.combat?.readiedCounterspell;
  if (
    !ready ||
    ready.encounterId !== input.encounterId ||
    ready.targetId !== input.casterId ||
    ready.readiedVersion >= input.encounterVersion ||
    ready.round + 1 < input.round ||
    ready.round > input.round ||
    !details ||
    details.conditions?.length ||
    (details.combat?.hitPoints?.current ?? 0) <= 0 ||
    details.combat?.concentration
  )
    return null;
  const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
  if (
    [a.data, b.data].some(
      (d) =>
        JSON.stringify(d.ruleset) !== JSON.stringify(pin) || d.metadata.visibility !== "catalog",
    )
  )
    return null;
  const dispel = b.data.id === "dispel-magic";
  if (!dispel && a.data.id !== b.data.id) return null;
  if (!dispel && input.incomingDisguised)
    return {
      sheet: characterSheetSchema.parse({
        ...sheet,
        details: { ...details, combat: { ...details.combat, readiedCounterspell: undefined } },
      }),
      spent: false,
      success: false,
    };
  const sources = details.spellcasting?.filter((s) => s.sourceId === input.sourceId) ?? [];
  if (sources.length !== 1) return null;
  const s = sources[0];
  if (
    !s.ability ||
    !s.casterLevel ||
    !s.castingMode ||
    !validateClassicCasting(sheet, s, input.level) ||
    !b.data.data.traditions?.includes(s.tradition) ||
    s.prohibitedSchools?.includes(b.data.data.school ?? "") ||
    !b.data.data.spellLists?.some(
      (l) => l.source.kind === "class" && l.source.id === s.sourceId && l.level === input.level,
    ) ||
    b.data.data.components?.some((c) => !["verbal", "somatic"].includes(c)) ||
    b.data.data.componentRequirements?.some((c) => !["verbal", "somatic"].includes(c.kind)) ||
    (s.tradition === "arcane" && s.arcaneSpellFailurePercent)
  )
    return null;
  const stats = campaignRulesEngine.evaluate(pin, sheet)?.statistics;
  const score = stats?.find((x) => x.key === "ability." + s.ability + ".effective")?.value;
  if (score === undefined || score < 10 + input.level) return null;
  const slots = s.slots?.filter((x) => x.level === input.level) ?? [],
    spells =
      s.spells?.filter(
        (x) =>
          x.spellId === b.data.id &&
          x.level === input.level &&
          (x.slotLevel ?? x.level) === input.level,
      ) ?? [];
  if (slots.length !== 1 || spells.length !== 1) return null;
  const slot = slots[0],
    spell = spells[0];
  if (
    spell.domainId ||
    spell.specialistSlot ||
    spell.metamagicFeatIds?.length ||
    (slot.used ?? 0) >= (slot.base ?? 0) + (slot.bonus ?? 0) ||
    (s.castingMode === "prepared" ? (spell.expended ?? 0) >= (spell.prepared ?? 0) : !spell.known)
  )
    return null;
  const checked = () => {
    const n = roll(20);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("invalid die");
    return n;
  };
  let identification: { roll: number; dc: number; modifier: number; success: boolean } | undefined;
  if (!dispel) {
    const modifier = stats?.find((x) => x.key === "skill.spellcraft")?.value;
    if (
      modifier === undefined ||
      !(sheet.skillRankHalves.find((x) => x.skillId === "spellcraft")?.halves ?? 0)
    )
      return null;
    const n = checked(),
      dc = 15 + input.incomingLevel;
    identification = { roll: n, dc, modifier, success: n + modifier >= dc };
  }
  let check: { roll: number; dc: number; modifier: number; success: boolean } | undefined;
  if (dispel) {
    const n = checked(),
      dc = 11 + input.incomingCasterLevel,
      modifier = Math.min(s.casterLevel, 10);
    check = { roll: n, dc, modifier, success: n + modifier >= dc };
  }
  const spent = dispel || identification?.success === true;
  const success = dispel ? check?.success === true : identification?.success === true;
  const updated = characterSheetSchema.parse({
    ...sheet,
    details: {
      ...details,
      combat: { ...details.combat, readiedCounterspell: undefined },
      spellcasting: details.spellcasting?.map((x) =>
        x === s && spent
          ? {
              ...s,
              slots: s.slots?.map((v) => (v === slot ? { ...v, used: (v.used ?? 0) + 1 } : v)),
              spells: s.spells?.map((v) =>
                v === spell && s.castingMode === "prepared"
                  ? { ...v, expended: (v.expended ?? 0) + 1 }
                  : v,
              ),
            }
          : x,
      ),
    },
  });
  return {
    sheet: updated,
    success,
    spent,
    ...(identification ? { identification } : {}),
    ...(check ? { check } : {}),
  };
}
