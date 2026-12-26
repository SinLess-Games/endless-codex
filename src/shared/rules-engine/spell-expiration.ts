import { characterSheetSchema, CampaignSystem } from "@/shared/schemas/campaign-persistence";
// Round-bound effects are persisted in the sheet and expire only at a server
// encounter transition. Ending an encounter clears this encounter-only slice.
export function expireEncounterSpellEffects(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
  version?: number,
) {
  const parsed = characterSheetSchema.safeParse(raw);
  if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35 || !parsed.data.details)
    return null;
  const sheet = parsed.data,
    details = sheet.details!;
  const combat = details.combat,
    temp = combat?.temporarySpellHp;
  const conditions = details.conditions;
  const summons = details.summonedCreatures;
  const nextSummons = summons
    ?.filter(
      (s) =>
        !(encounterId === null || s.encounterId === encounterId) ||
        (!ended && s.expiresRound > round),
    )
    .map((s) => {
      if (s.encounterId !== encounterId) return s;
      const next =
        s.readyVersion !== undefined && version !== undefined && version >= s.readyVersion
          ? { ...s, readyVersion: undefined }
          : s;
      if (
        !next.astral ||
        next.readyVersion !== undefined ||
        !next.hitPoints ||
        !next.maximumHitPoints ||
        !next.astral.choices.some((x) => x.ability === "fast-healing") ||
        (next.astral.lastHealingRound ?? 0) >= round
      )
        return next;
      return {
        ...next,
        hitPoints: Math.min(next.maximumHitPoints, next.hitPoints + 2),
        astral: { ...next.astral, lastHealingRound: round },
      };
    });
  const ready = combat?.readiedCounterspell;
  const clearReady =
    !!ready &&
    (encounterId === null || ready.encounterId === encounterId) &&
    (ended || round > ready.round + 1);
  const expired = (id: string | undefined, expires: number | undefined) =>
    id !== undefined &&
    (encounterId === null || id === encounterId) &&
    (ended || (expires !== undefined && expires <= round));
  const bs = details.featContext?.blindingSpeed;
  const featTimed = (x: { encounterId: string; expiresVersion: number } | undefined) =>
    !!x &&
    (encounterId === null || x.encounterId === encounterId) &&
    (ended || (version !== undefined && version >= x.expiresVersion));
  const expertiseExpired = featTimed(details.featContext?.expertise),
    immolationExpired = featTimed(details.featContext?.immolation),
    chargeExpired = featTimed(details.featContext?.chargeDefense);
  const cloakExpired = featTimed(details.featContext?.cloakDance),
    stanceExpired = featTimed(details.featContext?.defensiveStanceActive);
  const bsExpired =
    !!bs?.active &&
    (encounterId === null || bs.active.encounterId === encounterId) &&
    (ended || (version !== undefined && version >= bs.active.expiresVersion));
  const w = details.wilder;
  const wExpired = (x: { encounterId: string; expiresVersion: number } | undefined) =>
    !!x &&
    (encounterId === null || x.encounterId === encounterId) &&
    (ended || (version !== undefined && version >= x.expiresVersion));
  const euphoriaExpired = wExpired(w?.euphoria),
    enervationExpired = wExpired(w?.enervation),
    volatileExpired = wExpired(w?.volatileLowered);
  const ppExpiry = details.psionics?.temporaryPowerExpiry;
  const ppExpired = !!ppExpiry && expired(ppExpiry.encounterId, ppExpiry.expiresRound);
  const defendingExpired =
    !!details.defendingWeapon &&
    expired(details.defendingWeapon.encounterId, details.defendingWeapon.round + 1);
  const crystal = details.psion?.psicrystal;
  const crystalExpired =
    !!crystal?.vigor && expired(crystal.vigor.encounterId, crystal.vigor.expiresRound);
  const alchemy = details.alchemicalEffects;
  const nextAlchemy = alchemy?.flatMap((e) => {
    if (!e.encounterId || (encounterId !== null && e.encounterId !== encounterId)) return [e];
    if (ended) {
      const remaining = e.expiresRound - round;
      return remaining > 0 ? [{ ...e, encounterId: undefined, expiresRound: remaining }] : [];
    }
    return e.expiresRound > round ? [e] : [];
  });
  const nextConditions = conditions?.flatMap((c) => {
    if (
      c.charmCasterId &&
      c.spellEncounterId === encounterId &&
      c.spellExpiresRound !== undefined
    ) {
      const remaining = Math.max(0, c.spellExpiresRound - round);
      return remaining
        ? [
            {
              ...c,
              charmRemainingRounds: remaining,
              roundsRemaining: remaining,
              ...(ended ? { spellEncounterId: undefined, spellExpiresRound: undefined } : {}),
            },
          ]
        : [];
    }
    if (expired(c.spellEncounterId, c.spellExpiresRound)) return [];
    return [
      c.spellEncounterId === encounterId && c.spellExpiresRound !== undefined
        ? { ...c, roundsRemaining: Math.max(0, c.spellExpiresRound - round) }
        : c,
    ];
  });
  const concentration = combat?.concentration;
  const concentrationExpired =
    !!concentration &&
    (encounterId === null || concentration.encounterId === encounterId) &&
    (ended || round >= concentration.maximumRound || round > concentration.lastMaintainedRound + 1);
  const expiredTemp =
    !!temp && (expired(temp.encounterId, temp.expiresRound) || concentrationExpired);
  if (
    JSON.stringify(summons) === JSON.stringify(nextSummons) &&
    !expertiseExpired &&
    !immolationExpired &&
    !chargeExpired &&
    !bsExpired &&
    !cloakExpired &&
    !stanceExpired &&
    !euphoriaExpired &&
    !enervationExpired &&
    !volatileExpired &&
    !ppExpired &&
    !defendingExpired &&
    !crystalExpired &&
    !clearReady &&
    !expiredTemp &&
    !concentrationExpired &&
    JSON.stringify(alchemy) === JSON.stringify(nextAlchemy) &&
    JSON.stringify(conditions) === JSON.stringify(nextConditions)
  )
    return null;
  let nextCombat =
    (expiredTemp || concentrationExpired || clearReady) && combat
      ? {
          ...combat,
          ...(clearReady ? { readiedCounterspell: undefined } : {}),
          ...(expiredTemp || concentrationExpired
            ? { temporarySpellHp: undefined, hitPoints: { ...combat.hitPoints, temporary: 0 } }
            : {}),
          ...(concentrationExpired ? { concentration: undefined } : {}),
        }
      : combat;
  if (
    stanceExpired &&
    nextCombat?.hitPoints?.current !== undefined &&
    nextCombat.hitPoints.maximum !== undefined
  ) {
    const bonus = details.featContext?.defensiveStanceActive?.hpBonus ?? 0;
    nextCombat = {
      ...nextCombat,
      hitPoints: {
        ...nextCombat.hitPoints,
        current: Math.max(-99999, nextCombat.hitPoints.current - bonus),
        maximum: Math.max(1, nextCombat.hitPoints.maximum - bonus),
      },
    };
  }
  return characterSheetSchema.parse({
    ...sheet,
    details: {
      ...details,
      ...(alchemy ? { alchemicalEffects: nextAlchemy } : {}),
      ...(bsExpired ||
      cloakExpired ||
      stanceExpired ||
      expertiseExpired ||
      immolationExpired ||
      chargeExpired
        ? {
            featContext: {
              ...details.featContext,
              ...(bsExpired ? { blindingSpeed: { ...bs, active: undefined } } : {}),
              ...(cloakExpired ? { cloakDance: undefined } : {}),
              ...(expertiseExpired ? { expertise: undefined } : {}),
              ...(immolationExpired ? { immolation: undefined } : {}),
              ...(chargeExpired ? { chargeDefense: undefined } : {}),
              ...(stanceExpired ? { defensiveStanceActive: undefined } : {}),
            },
          }
        : {}),
      ...(w && (euphoriaExpired || enervationExpired || volatileExpired)
        ? {
            wilder: {
              ...w,
              ...(euphoriaExpired ? { euphoria: undefined } : {}),
              ...(enervationExpired ? { enervation: undefined } : {}),
              ...(volatileExpired ? { volatileLowered: undefined } : {}),
            },
          }
        : {}),
      ...(defendingExpired ? { defendingWeapon: undefined } : {}),
      ...(ppExpired
        ? {
            psionics: {
              ...details.psionics,
              temporaryPowerPoints: 0,
              temporaryPowerExpiry: undefined,
            },
          }
        : {}),
      ...(crystalExpired && details.psion && crystal
        ? {
            psion: {
              ...details.psion,
              psicrystal: { ...crystal, vigor: undefined, temporaryHp: 0 },
            },
          }
        : {}),
      ...(stanceExpired && !ended
        ? {
            conditions: [
              ...(nextConditions ?? []),
              {
                conditionId: "fatigued",
                sourceId: "defensive-stance-fatigue",
                managedCondition: true,
                spellEncounterId: encounterId ?? undefined,
              },
            ],
          }
        : nextConditions
          ? { conditions: nextConditions }
          : {}),
      ...(nextSummons ? { summonedCreatures: nextSummons } : {}),
      ...(nextCombat ? { combat: nextCombat } : {}),
    },
  });
}
