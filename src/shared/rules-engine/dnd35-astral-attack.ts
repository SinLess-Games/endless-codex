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
  if (!p) return null;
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
        attacks: [
          {
            id: "astral-slam",
            label: "Slam",
            mode: "natural",
            attackBonuses: [p.attack],
            damage: p.count + "d" + p.sides + "+" + Math.floor(p.damageBonus),
            damageType: ["bludgeoning"],
            criticalThreatMinimum: p.critical,
          },
        ],
      },
    },
  };
  let target: unknown = t.data,
    hit = false,
    critical = false,
    damage = 0,
    first = 0,
    remainingHp = t.data.details?.combat?.hitPoints?.current ?? 0;
  for (let i = 0; i < (command.fullNaturalAttack ? p.attacks : 1) && remainingHp > -10; i++) {
    const next = campaignCombatEngine.attack(
      { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
      { attacker: construct, target, attackId: "astral-slam", attackIndex: 0 },
      roll,
    );
    if (!next) return null;
    target = next.targetSheet;
    hit ||= next.hit;
    critical ||= next.critical;
    damage += next.damage;
    remainingHp = next.remainingHp;
    if (i === 0) first = next.attackRoll;
  }
  if (!first) return null;
  const casterSheet = characterSheetSchema.safeParse({
    ...owner,
    details: {
      ...owner.details,
      summonedCreatures: owner.details?.summonedCreatures?.map((x) =>
        x === record ? { ...x, lastActedVersion: command.encounterVersion } : x,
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
