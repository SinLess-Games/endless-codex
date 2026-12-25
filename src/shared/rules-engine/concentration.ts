import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
// The first sustained effect is self-only. Damage uses a recorded, server-owned
// concentration modifier. Failing the check removes only the sustained effect.
export function concentrationAfterDamage(
  raw: unknown,
  damage: number,
  roll: (sides: number) => number,
) {
  const parsed = characterSheetSchema.safeParse(raw);
  if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35) return null;
  const sheet = parsed.data,
    combat = sheet.details?.combat,
    c = combat?.concentration;
  if (!combat || damage <= 0) return { sheet };
  // Pending one-round summons can be disrupted before their activation; the
  // slot was already consumed at the start of casting.
  const pending =
    sheet.details?.summonedCreatures?.filter((s) => s.readyVersion !== undefined) ?? [];
  if (!c && pending.length) {
    const next = [...(sheet.details?.summonedCreatures ?? [])];
    let check: { roll: number; dc: number; success: boolean } | undefined;
    for (const summon of pending) {
      const die = roll(20);
      if (!Number.isInteger(die) || die < 1 || die > 20) return null;
      const dc = 10 + damage + (summon.spellLevel ?? 0),
        success = die + (summon.concentrationModifier ?? 0) >= dc;
      check = { roll: die, dc, success };
      if (!success) next.splice(next.indexOf(summon), 1);
    }
    return {
      sheet: characterSheetSchema.parse({
        ...sheet,
        details: { ...sheet.details, summonedCreatures: next },
      }),
      check,
    };
  }
  if (!c) return { sheet };
  const die = roll(20);
  if (!Number.isInteger(die) || die < 1 || die > 20) return null;
  const dc = 10 + damage + c.level,
    success = die + c.modifier >= dc;
  if (success) return { sheet, check: { roll: die, dc, success } };
  const next = characterSheetSchema.parse({
    ...sheet,
    details: {
      ...sheet.details,
      combat: {
        ...combat,
        concentration: undefined,
        temporarySpellHp: undefined,
        hitPoints: { ...combat.hitPoints, temporary: 0 },
      },
    },
  });
  return { sheet: next, check: { roll: die, dc, success } };
}
