import { z } from "zod";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { validateClassicCasting } from "./dnd35-casting";
export const planarAllySchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  casterId: z.string().min(1).max(128),
  casterRevision: z.number().int().positive(),
  spellId: z.enum(["planar-ally-lesser", "planar-ally", "planar-ally-greater"]),
  spellRevision: z.number().int().positive(),
  creatureId: z.string().min(1).max(128),
  creatureRevision: z.number().int().positive(),
  quantity: z.number().int().min(1).max(3),
  task: z.string().trim().min(1).max(240),
  term: z.enum(["minutes", "hours", "days"]),
  hazard: z.enum(["normal", "safe"]),
  focusId: z.string().min(1).max(128),
  bargainConfirmed: z.literal(true),
  castingTimeConfirmed: z.literal(true),
});
export function negotiatePlanarAlly(
  raw: unknown,
  spell: unknown,
  creature: unknown,
  request: unknown,
  gold: number,
) {
  const a = characterSheetSchema.safeParse(raw),
    b = d20EntitySchema.safeParse(spell),
    c = d20EntitySchema.safeParse(creature),
    q = planarAllySchema.safeParse(request);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !b.success ||
    b.data.kind !== "spell" ||
    !c.success ||
    c.data.kind !== "creature" ||
    !q.success
  )
    return null;
  const d = q.data,
    sheet = a.data,
    definition = b.data,
    being = c.data;
  const rank = d.spellId === "planar-ally-lesser" ? 4 : d.spellId === "planar-ally" ? 6 : 8,
    cap = rank === 4 ? 6 : rank === 6 ? 12 : 18,
    xp = rank === 4 ? 100 : rank === 6 ? 250 : 500;
  const hd = being.data.level;
  const level =
    (sheet.details?.advancement?.classLevels ?? []).reduce((n, c) => n + c.level, 0) +
    (sheet.details?.advancement?.racialHitDice ?? 0);
  if (level > 0 && sheet.experience - xp < 500 * level * (level - 1)) return null;
  if (
    [definition, being].some(
      (x) =>
        x.ruleset.system !== CampaignSystem.Dnd35 ||
        x.ruleset.rulesetVersion !== 1 ||
        x.ruleset.sheetVersion !== 1 ||
        x.metadata.visibility !== "catalog",
    ) ||
    definition.id !== d.spellId ||
    definition.revision !== d.spellRevision ||
    being.id !== d.creatureId ||
    being.revision !== d.creatureRevision ||
    !["outsider", "elemental"].includes(being.data.type ?? "") ||
    !hd ||
    hd * d.quantity > cap ||
    d.quantity > cap / 6 ||
    definition.data.subschool !== "calling" ||
    definition.data.level !== rank ||
    sheet.experience < xp ||
    !Number.isSafeInteger(gold) ||
    gold < 0 ||
    sheet.details?.conditions?.length ||
    sheet.details?.combat?.concentration ||
    !["srd35-equipment-holy-symbol-wooden", "srd35-equipment-holy-symbol-silver"].includes(
      d.focusId,
    )
  )
    return null;
  const sources = sheet.details?.spellcasting?.filter((s) => s.sourceId === "cleric") ?? [];
  if (sources.length !== 1) return null;
  const source = sources[0];
  if (
    source.tradition !== "divine" ||
    source.ability !== "wis" ||
    source.castingMode !== "prepared" ||
    !source.casterLevel ||
    sheet.abilityScores.wis < 10 + rank ||
    !validateClassicCasting(sheet, source, rank)
  )
    return null;
  const slots = source.slots?.filter((s) => s.level === rank) ?? [],
    spells = source.spells?.filter((s) => s.spellId === d.spellId && s.level === rank) ?? [];
  if (slots.length !== 1 || spells.length !== 1) return null;
  const slot = slots[0],
    known = spells[0];
  if (
    known.domainId ||
    known.specialistSlot ||
    known.metamagicFeatIds?.length ||
    (known.slotLevel ?? rank) !== rank ||
    (known.expended ?? 0) >= (known.prepared ?? 0) ||
    (slot.used ?? 0) >= (slot.base ?? 0) + (slot.bonus ?? 0)
  )
    return null;
  const payment =
    hd *
    d.quantity *
    { minutes: 100, hours: 500, days: 1000 }[d.term] *
    (d.hazard === "safe" ? 0.5 : 1);
  if (gold < payment || (sheet.details?.planarAllies?.length ?? 0) >= 20) return null;
  const contract = {
    contractId: d.operationId,
    creatureId: being.id,
    creatureRevision: being.revision,
    quantity: d.quantity,
    task: d.task,
    term: d.term,
    maximumDuration: source.casterLevel,
    paymentGp: payment,
    experienceCost: xp,
    status: "agreed" as const,
  };
  const next = characterSheetSchema.parse({
    ...sheet,
    experience: sheet.experience - xp,
    details: {
      ...sheet.details,
      planarAllies: [...(sheet.details?.planarAllies ?? []), contract],
      spellcasting: sheet.details?.spellcasting?.map((s) =>
        s === source
          ? {
              ...s,
              slots: s.slots?.map((v) => (v === slot ? { ...v, used: (v.used ?? 0) + 1 } : v)),
              spells: s.spells?.map((v) =>
                v === known ? { ...v, expended: (v.expended ?? 0) + 1 } : v,
              ),
            }
          : s,
      ),
    },
  });
  return { sheet: next, contract, goldRemaining: gold - payment };
}
