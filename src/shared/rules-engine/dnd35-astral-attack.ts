import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignCombatEngine } from "./combat-engine";
import { astralConstructProfile } from "./dnd35-astral-construct";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
export function resolveAstralAttack(
  raw: unknown,
  targetRaw: unknown,
  command: {
    summonId: string;
    encounterId: string;
    encounterVersion: number;
    fullNaturalAttack?: true;
    astralSmite?: true;
  },
  round: number,
  roll: (sides: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(targetRaw);
  if (
    !a.success ||
    !t.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    t.data.system !== CampaignSystem.Dnd35
  )
    return null;
  const owner = a.data,
    record = owner.details?.summonedCreatures?.find((x) => x.summonId === command.summonId);
  if (
    !record?.astral ||
    !record.hitPoints ||
    record.readyVersion !== undefined ||
    record.encounterId !== command.encounterId ||
    record.expiresRound <= round ||
    record.lastActedVersion === command.encounterVersion
  )
    return null;
  const p = astralConstructProfile(
    record.astral.level,
    record.astral.choices,
    record.astral.boosted,
  );
  if (!p || (command.astralSmite && (!p.smite || record.astral.smiteUsed))) return null;
  const targetPosition = t.data.details?.featContext?.tacticalPosition;
  const pos = record.astral.position;
  const distance =
    pos && targetPosition?.encounterId === command.encounterId
      ? 5 * Math.max(Math.abs(pos.x - targetPosition.x), Math.abs(pos.y - targetPosition.y))
      : undefined;
  if (distance !== undefined && distance > p.reach) return null;
  if (command.fullNaturalAttack && record.astral.moveVersion === command.encounterVersion)
    return null;
  const construct = {
    system: CampaignSystem.Dnd35,
    sheetVersion: 1,
    experience: 0,
    abilityScores: { str: p.str, dex: p.dex, con: 10, int: 10, wis: 11, cha: 10 },
    skillRankHalves: [],
    details: {
      identity: { creatureTypeId: "construct" },
      combat: {
        hitPoints: { current: record.hitPoints, maximum: record.maximumHitPoints },
        reachFeet: p.reach,
        senses: p.blindsight ? [{ senseId: "blindsight", rangeFeet: p.blindsight }] : [],
        attacks: [
          {
            id: "astral-slam",
            label: "Slam",
            mode: "natural",
            attackBonuses: [p.attack],
            damage: p.count + "d" + p.sides + "+" + Math.floor(p.damageBonus),
            damageType: [p.rend ? "slashing" : "bludgeoning"],
            criticalThreatMinimum: p.critical,
          },
        ],
      },
    },
  };
  let hits = 0;
  let target: unknown = t.data,
    hit = false,
    critical = false,
    damage = 0,
    first = 0,
    remainingHp = t.data.details?.combat?.hitPoints?.current ?? 0;
  for (let i = 0; i < (command.fullNaturalAttack ? p.attacks : 1) && remainingHp > -10; i++) {
    const next = campaignCombatEngine.attack(
      { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
      {
        attacker: construct,
        target,
        attackId: "astral-slam",
        attackIndex: 0,
        ...(distance !== undefined && distance > 0 ? { distanceFeet: distance } : {}),
      },
      roll,
    );
    if (!next) return null;
    target = next.targetSheet;
    if (next.hit) {
      hits++;
      const raw = next.targetSheet;
      if (raw.system !== CampaignSystem.Dnd35) return null;
      const hp = raw.details?.combat?.hitPoints;
      if (!hp || hp.current === undefined) return null;
      let extra = command.astralSmite && hits === 1 ? p.hd : 0;
      if (p.energyTouch) {
        const sides = owner.details?.psion?.discipline === "psychokinesis" ? 6 : 4,
          n = roll(sides);
        if (!Number.isInteger(n) || n < 1 || n > sides) return null;
        const resistance = Math.max(
          0,
          ...(raw.details?.combat?.energyResistance ?? [])
            .filter((x) => x.typeId === p.energyTouch)
            .map((x) => x.amount),
        );
        if (!raw.details?.combat?.immunities?.includes(p.energyTouch))
          extra += Math.max(0, n - resistance);
      }
      if (p.rend && hits === 2) {
        const a = roll(6),
          b = roll(6);
        if (a < 1 || a > 6 || b < 1 || b > 6 || !Number.isInteger(a) || !Number.isInteger(b))
          return null;
        extra += a + b + Math.floor(1.5 * Math.floor((p.str - 10) / 2));
      }
      if (extra) {
        const temporary = hp.temporary ?? 0;
        remainingHp = hp.current - Math.max(0, extra - temporary);
        target = characterSheetSchema.parse({
          ...raw,
          details: {
            ...raw.details,
            combat: {
              ...raw.details?.combat,
              hitPoints: {
                ...hp,
                current: remainingHp,
                temporary: Math.max(0, temporary - extra),
                stable: remainingHp < 0 ? false : hp.stable,
              },
            },
          },
        });
        damage += extra;
      }
    }
    hit ||= next.hit;
    critical ||= next.critical;
    damage += next.damage;
    remainingHp = (target as Classic).details?.combat?.hitPoints?.current ?? next.remainingHp;
    if (i === 0) first = next.attackRoll;
  }
  if (!first) return null;
  const casterSheet = characterSheetSchema.safeParse({
    ...owner,
    details: {
      ...owner.details,
      summonedCreatures: owner.details?.summonedCreatures?.map((x) =>
        x === record
          ? {
              ...x,
              lastActedVersion: command.encounterVersion,
              astral: { ...record.astral, ...(command.astralSmite ? { smiteUsed: true } : {}) },
            }
          : x,
      ),
    },
  });
  return casterSheet.success
    ? {
        casterSheet: casterSheet.data,
        targetSheet: target as Classic,
        hit,
        critical,
        roll: first,
        damage,
        remainingHp,
      }
    : null;
}
