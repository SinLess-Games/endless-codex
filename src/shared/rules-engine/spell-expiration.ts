import { characterSheetSchema, CampaignSystem } from "@/shared/schemas/campaign-persistence";
// Round-bound effects are persisted in the sheet and expire only at a server
// encounter transition. Ending an encounter clears this encounter-only slice.
export function expireEncounterSpellEffects(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
) {
  const parsed = characterSheetSchema.safeParse(raw);
  if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35 || !parsed.data.details)
    return null;
  const sheet = parsed.data,
    details = sheet.details!;
  const combat = details.combat,
    temp = combat?.temporarySpellHp;
  const conditions = details.conditions;
  const expired = (id: string | undefined, expires: number | undefined) =>
    id !== undefined &&
    (encounterId === null || id === encounterId) &&
    (ended || (expires !== undefined && expires <= round));
  const nextConditions = conditions
    ?.filter((c) => !expired(c.spellEncounterId, c.spellExpiresRound))
    .map((c) =>
      c.spellEncounterId === encounterId && c.spellExpiresRound !== undefined
        ? { ...c, roundsRemaining: Math.max(0, c.spellExpiresRound - round) }
        : c,
    );
  const expiredTemp = !!temp && expired(temp.encounterId, temp.expiresRound);
  if (!expiredTemp && JSON.stringify(conditions) === JSON.stringify(nextConditions)) return null;
  const nextCombat =
    expiredTemp && combat
      ? { ...combat, temporarySpellHp: undefined, hitPoints: { ...combat.hitPoints, temporary: 0 } }
      : combat;
  return characterSheetSchema.parse({
    ...sheet,
    details: {
      ...details,
      ...(nextConditions ? { conditions: nextConditions } : {}),
      ...(nextCombat ? { combat: nextCombat } : {}),
    },
  });
}
