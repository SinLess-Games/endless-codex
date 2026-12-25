import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicConditionState } from "./dnd35-conditions";
import { fighterHasFeat } from "./dnd35-fighter";
import { campaignCombatEngine } from "./combat-engine";
import { paladinPathFeet } from "./dnd35-paladin";
import { astralConstructProfile } from "./dnd35-astral-construct";

type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Point = { x: number; y: number };
type Participant = { characterId: string; sheet: unknown };
type Clock = { encounterId: string; round: number; turn: number; order: { characterId: string }[] };
type Construct = NonNullable<NonNullable<Classic["details"]>["summonedCreatures"]>[number];
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
export function tacticalGridFeet(a: Point, b: Point) {
  const x = Math.abs(a.x - b.x),
    y = Math.abs(a.y - b.y);
  return 5 * Math.max(x, y) + 5 * Math.floor(Math.min(x, y) / 2);
}

export function movementProvokes(from: Point, to: Point, enemy: Point, reach: number) {
  // A departure from any threatened square provokes, even into another
  // threatened square. Entering the reach alone does not.
  return (
    tacticalGridFeet(from, enemy) > 0 &&
    tacticalGridFeet(from, enemy) <= reach &&
    (from.x !== to.x || from.y !== to.y)
  );
}

export function resolveConstructMovementReactions(
  raw: unknown,
  summonId: string,
  ownerId: string,
  participants: readonly Participant[],
  path: readonly Point[],
  clock: Clock,
  roll: (sides: number) => number,
  options: {
    springTarget?: string;
    fiveFootStep?: boolean;
    alreadyReacted?: readonly string[];
  } = {},
) {
  const owner = characterSheetSchema.safeParse(raw);
  if (!owner.success || owner.data.system !== CampaignSystem.Dnd35) return null;
  const sheet = owner.data;
  const summon = sheet.details?.summonedCreatures?.find((x) => x.summonId === summonId);
  if (!summon?.astral?.position || !summon.hitPoints || summon.encounterId !== clock.encounterId)
    return null;
  const profile = astralConstructProfile(
    summon.astral.level,
    summon.astral.choices,
    summon.astral.boosted,
  );
  const feet = paladinPathFeet(summon.astral.position, path, false);
  if (!profile || !feet || (options.fiveFootStep && (feet !== 5 || path.length !== 1))) return null;
  const parsed = participants.map((p) => ({
    ...p,
    parsed: characterSheetSchema.safeParse(p.sheet),
  }));
  if (parsed.some((p) => !p.parsed.success || p.parsed.data.system !== CampaignSystem.Dnd35))
    return null;
  const actors = parsed.map((p) => ({
    characterId: p.characterId,
    sheet: p.parsed.data as Classic,
  }));
  const ownerPosition = sheet.details?.featContext?.tacticalPosition;
  const side = ownerPosition?.encounterId === clock.encounterId ? ownerPosition.side : undefined;
  const anySide = actors.some(
    (p) =>
      p.sheet.details?.featContext?.tacticalPosition?.encounterId === clock.encounterId &&
      p.sheet.details.featContext.tacticalPosition.side !== undefined,
  );
  // Legacy encounters have no assigned sides. Retain explicit referee
  // adjudication rather than inventing an enemy/ally relationship.
  if (!anySide && !side)
    return { sheet, updates: [], reactions: [], stopped: false, mapped: false };
  if (
    !side ||
    actors.some(
      (p) =>
        p.characterId !== ownerId &&
        (p.sheet.details?.featContext?.tacticalPosition?.encounterId !== clock.encounterId ||
          !p.sheet.details.featContext.tacticalPosition.side),
    )
  )
    return null;
  const enemies = actors.filter(
    (p) =>
      p.characterId !== ownerId && p.sheet.details?.featContext?.tacticalPosition?.side !== side,
  );
  const updates: { characterId: string; sheet: Classic }[] = [];
  const reactions: {
    characterId: string;
    attackId: string;
    roll: number;
    hit: boolean;
    damage: number;
  }[] = [];
  const seen = new Set(options.alreadyReacted ?? []);
  let hp = summon.hitPoints,
    previous = summon.astral.position;
  for (const point of path) {
    // DM-assigned squares and declared obstacles are authoritative.
    if (
      actors.some(
        (p) =>
          p.characterId !== ownerId &&
          p.sheet.details?.featContext?.tacticalPosition?.x === point.x &&
          p.sheet.details.featContext.tacticalPosition.y === point.y &&
          (p.sheet.details?.combat?.hitPoints?.current ?? 1) > 0,
      ) ||
      [...actors, { sheet }].some((p) =>
        p.sheet.details?.featContext?.tacticalObstacles?.some(
          (o) => o.hitPoints > 0 && o.x === point.x && o.y === point.y,
        ),
      )
    )
      return null;
    if (!options.fiveFootStep)
      for (const enemy of enemies) {
        if (seen.has(enemy.characterId) || enemy.characterId === options.springTarget) continue;
        const actor = enemy.sheet,
          pos = actor.details!.featContext!.tacticalPosition!;
        const state = classicConditionState(actor);
        const reflexes = fighterHasFeat(actor, "combat-reflexes");
        const index = clock.order.findIndex((p) => p.characterId === enemy.characterId);
        if (
          !state.canAttack ||
          (!reflexes && (state.has("flat-footed") || (clock.round === 1 && index > clock.turn)))
        )
          continue;
        const budget =
          1 +
          (reflexes
            ? Math.max(
                0,
                Math.floor((state.effectiveAbility("dex", actor.abilityScores.dex) - 10) / 2),
              )
            : 0);
        const ledger = actor.details?.featContext?.movementReactions;
        const used =
          ledger?.encounterId === clock.encounterId && ledger.round === clock.round
            ? ledger.used
            : 0;
        if (used >= budget) continue;
        // Only explicit melee/natural attack profiles actually threaten. An
        // unarmed profile without Improved Unarmed Strike does not threaten.
        const attack = actor.details?.combat?.attacks?.find(
          (a) =>
            ["melee", "natural"].includes(a.mode) &&
            !a.nonlethal &&
            a.attackBonuses?.[0] !== undefined &&
            a.damageType?.length === 1 &&
            ((a.weaponDefinitionId !== "unarmed-strike" &&
              a.weaponDefinitionId !== "srd35-weapon-unarmed-strike") ||
              fighterHasFeat(actor, "improved-unarmed-strike")) &&
            movementProvokes(
              previous,
              point,
              pos,
              a.reachFeet ?? actor.details?.combat?.reachFeet ?? 5,
            ),
        );
        if (!attack) continue;
        seen.add(enemy.characterId);
        const target = {
          system: CampaignSystem.Dnd35,
          sheetVersion: 1,
          experience: 0,
          abilityScores: { str: profile.str, dex: profile.dex, con: 10, int: 10, wis: 11, cha: 10 },
          skillRankHalves: [],
          details: {
            identity: { creatureTypeId: "construct" },
            combat: {
              armorClass: {
                miscellaneous: profile.ac - 10 - Math.floor((profile.dex - 10) / 2),
                dexterity: Math.floor((profile.dex - 10) / 2),
                dodge: profile.mobility ? 4 : 0,
              },
              hitPoints: { current: hp, maximum: summon.maximumHitPoints },
              physicalDamageReduction: profile.dr
                ? [{ amount: profile.dr, bypass: ["magic"], match: "any" }]
                : [],
            },
            ...(profile.invisible
              ? { conditions: [{ conditionId: "invisible", permanent: true }] }
              : {}),
          },
        };
        const result = campaignCombatEngine.attack(
          pin,
          {
            attacker: actor,
            target,
            attackId: attack.id,
            attackIndex: 0,
            distanceFeet: tacticalGridFeet(previous, pos),
            encounter: { id: clock.encounterId, round: clock.round },
          },
          roll,
        );
        if (!result) return null;
        hp = Math.max(0, result.remainingHp);
        const after = (result.attackerSheet ?? actor) as Classic;
        const changed = characterSheetSchema.parse({
          ...after,
          details: {
            ...after.details,
            featContext: {
              ...after.details?.featContext,
              movementReactions: {
                encounterId: clock.encounterId,
                round: clock.round,
                used: used + 1,
              },
            },
          },
        }) as Classic;
        updates.push({ characterId: enemy.characterId, sheet: changed });
        reactions.push({
          characterId: enemy.characterId,
          attackId: attack.id,
          roll: result.attackRoll,
          hit: result.hit,
          damage: result.damage,
        });
        if (!hp) break;
      }
    if (!hp) break;
    previous = point;
  }
  const next: Construct = {
    ...summon,
    hitPoints: hp,
    astral: { ...summon.astral, position: previous },
  };
  return {
    sheet: characterSheetSchema.parse({
      ...sheet,
      details: {
        ...sheet.details,
        summonedCreatures: sheet.details?.summonedCreatures?.map((x) => (x === summon ? next : x)),
      },
    }) as Classic,
    updates,
    reactions,
    stopped: hp === 0,
    mapped: true,
  };
}
