import { activeSeventhEighth, diehardConscious } from "./dnd35-feat-seventh-eighth";
import { opportunityAllowance } from "./dnd35-feat-fifth-sixth";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicConditionState } from "./dnd35-conditions";
import { fighterHasFeat } from "./dnd35-fighter";
import { campaignCombatEngine } from "./combat-engine";
import { paladinPathFeet } from "./dnd35-paladin";
import { barbarianFastMovement } from "./dnd35-barbarian";
import { monkSpeedBonus } from "./dnd35-monk";
import { soulknifeSpeedBonus } from "./dnd35-soulknife";
import { blindingSpeedActive } from "./dnd35-feat-third-ten";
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
        const budget = opportunityAllowance(actor, false, state.abilityPenalty("dex"));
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

// Server-authoritative single move action (or a five-foot step) for mapped
// characters. One path per turn; movement and all reactions commit together.
export function resolveCharacterMovement(
  raw: unknown,
  moverId: string,
  participants: readonly Participant[],
  path: readonly Point[],
  clock: Clock & { version: number },
  roll: (sides: number) => number,
  fiveFootStep = false,
  stationaryProvocation = false,
  direChargeTargetId?: string,
) {
  const parsed = characterSheetSchema.safeParse(raw);
  if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35) return null;
  let sheet = parsed.data;
  const context = sheet.details?.featContext;
  const position = context?.tacticalPosition;
  const state = classicConditionState(sheet);
  const combat = sheet.details?.combat;
  const base = combat?.speed?.land;
  const hp = combat?.hitPoints?.current;
  const diehard = diehardConscious(sheet);
  if (
    !position?.side ||
    position.encounterId !== clock.encounterId ||
    (!stationaryProvocation && base === undefined) ||
    hp === undefined ||
    (hp <= 0 && !diehard) ||
    (diehard &&
      (stationaryProvocation ||
        direChargeTargetId ||
        (context?.diehardAction?.encounterId === clock.encounterId &&
          context.diehardAction.version === clock.version))) ||
    state.noAction ||
    state.forced ||
    (!stationaryProvocation && state.has("grappling", "pinned", "prone")) ||
    clock.order[clock.turn]?.characterId !== moverId ||
    (!stationaryProvocation &&
      ((context?.tacticalMove?.encounterId === clock.encounterId &&
        context.tacticalMove.version === clock.version) ||
        (context?.cloakDance?.encounterId === clock.encounterId &&
          context.cloakDance.percent === 20)))
  )
    return null;
  const speed = Math.floor(
    (((base ?? 0) +
      barbarianFastMovement(sheet) +
      monkSpeedBonus(sheet) +
      soulknifeSpeedBonus(sheet) +
      (blindingSpeedActive(sheet) ? Math.min(30, base ?? 0) : 0)) *
      state.speedPercent) /
      100,
  );
  const feet = stationaryProvocation ? 0 : paladinPathFeet(position, path, false);
  if (
    direChargeTargetId &&
    (!activeSeventhEighth(sheet, "dire-charge") ||
      clock.round !== 1 ||
      fiveFootStep ||
      stationaryProvocation ||
      !feet ||
      feet < 10 ||
      path.length < 2)
  )
    return null;
  if (
    (!stationaryProvocation && (!feet || feet > speed * (direChargeTargetId ? 2 : 1))) ||
    feet === null ||
    (fiveFootStep && (feet !== 5 || path.length !== 1 || state.speedPercent < 100))
  )
    return null;
  const actors: { characterId: string; sheet: Classic }[] = [];
  for (const participant of participants) {
    const entry = characterSheetSchema.safeParse(participant.sheet);
    if (!entry.success || entry.data.system !== CampaignSystem.Dnd35) return null;
    const pos = entry.data.details?.featContext?.tacticalPosition;
    if (!pos?.side || pos.encounterId !== clock.encounterId) return null;
    actors.push({ characterId: participant.characterId, sheet: entry.data });
  }
  if (direChargeTargetId) {
    const foe = actors.find((x) => x.characterId === direChargeTargetId)?.sheet.details?.featContext
      ?.tacticalPosition;
    const last = path[path.length - 1],
      first = path[0],
      dx = first.x - position.x,
      dy = first.y - position.y;
    if (
      !foe ||
      foe.side === position.side ||
      !last ||
      Math.max(Math.abs(dx), Math.abs(dy)) !== 1 ||
      path.some((p, i) => p.x !== position.x + dx * (i + 1) || p.y !== position.y + dy * (i + 1)) ||
      tacticalGridFeet(last, foe) !== 5 ||
      tacticalGridFeet(last, foe) >= tacticalGridFeet(position, foe)
    )
      return null;
  }
  for (const point of stationaryProvocation ? [] : path) {
    if (
      actors.some((p) => {
        const pos = p.sheet.details!.featContext!.tacticalPosition!;
        return (
          (p.characterId !== moverId &&
            pos.x === point.x &&
            pos.y === point.y &&
            (p.sheet.details?.combat?.hitPoints?.current ?? 1) > 0) ||
          p.sheet.details?.featContext?.tacticalObstacles?.some(
            (o) => o.hitPoints > 0 && o.x === point.x && o.y === point.y,
          ) ||
          p.sheet.details?.summonedCreatures?.some(
            (s) =>
              s.encounterId === clock.encounterId &&
              (s.hitPoints ?? 0) > 0 &&
              s.astral?.position?.x === point.x &&
              s.astral.position.y === point.y,
          )
        );
      })
    )
      return null;
  }
  const updates: { characterId: string; sheet: Classic }[] = [];
  const reactions: {
    characterId: string;
    attackId: string;
    roll: number;
    hit: boolean;
    damage: number;
  }[] = [];
  let previous: Point = position;
  const seen = new Set<string>();
  for (const point of stationaryProvocation ? [position] : path) {
    if (!fiveFootStep)
      for (const enemy of actors) {
        const actor = enemy.sheet,
          pos = actor.details!.featContext!.tacticalPosition!;
        if (
          enemy.characterId === moverId ||
          pos.side === position.side ||
          seen.has(enemy.characterId)
        )
          continue;
        const enemyState = classicConditionState(actor);
        const reflexes = fighterHasFeat(actor, "combat-reflexes");
        const index = clock.order.findIndex((p) => p.characterId === enemy.characterId);
        if (
          !enemyState.canAttack ||
          (!reflexes &&
            (enemyState.has("flat-footed") || (clock.round === 1 && index > clock.turn)))
        )
          continue;
        const budget = opportunityAllowance(actor, false, enemyState.abilityPenalty("dex"));
        const ledger = actor.details?.featContext?.movementReactions;
        const used =
          ledger?.encounterId === clock.encounterId && ledger.round === clock.round
            ? ledger.used
            : 0;
        if (used >= budget) continue;
        const attack = actor.details?.combat?.attacks?.find(
          (a) =>
            ["melee", "natural"].includes(a.mode) &&
            !a.nonlethal &&
            a.attackBonuses?.[0] !== undefined &&
            a.damageType?.length === 1 &&
            (!["unarmed-strike", "srd35-weapon-unarmed-strike"].includes(
              a.weaponDefinitionId ?? "",
            ) ||
              fighterHasFeat(actor, "improved-unarmed-strike")) &&
            (stationaryProvocation
              ? tacticalGridFeet(previous, pos) > 0 &&
                tacticalGridFeet(previous, pos) <=
                  (a.reachFeet ?? actor.details?.combat?.reachFeet ?? 5)
              : movementProvokes(
                  previous,
                  point,
                  pos,
                  a.reachFeet ?? actor.details?.combat?.reachFeet ?? 5,
                )),
        );
        if (!attack) continue;
        seen.add(enemy.characterId);
        const result = campaignCombatEngine.attack(
          pin,
          {
            attacker: actor,
            target: sheet,
            attackId: attack.id,
            attackIndex: 0,
            distanceFeet: tacticalGridFeet(previous, pos),
            encounter: { id: clock.encounterId, round: clock.round },
            ...(!stationaryProvocation && fighterHasFeat(sheet, "mobility")
              ? { movementReactionMobility: true as const }
              : {}),
          },
          roll,
        );
        if (!result || result.targetSheet.system !== CampaignSystem.Dnd35) return null;
        sheet = result.targetSheet;
        const after = (result.attackerSheet ?? actor) as Classic;
        updates.push({
          characterId: enemy.characterId,
          sheet: characterSheetSchema.parse({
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
          }) as Classic,
        });
        reactions.push({
          characterId: enemy.characterId,
          attackId: attack.id,
          roll: result.attackRoll,
          hit: result.hit,
          damage: result.damage,
        });
        if (
          (result.remainingHp <= 0 && !diehardConscious(sheet)) ||
          classicConditionState(sheet).noAction
        )
          break;
      }
    if (
      ((sheet.details?.combat?.hitPoints?.current ?? 0) <= 0 && !diehardConscious(sheet)) ||
      classicConditionState(sheet).noAction
    )
      break;
    previous = point;
  }
  return {
    sheet: characterSheetSchema.parse({
      ...sheet,
      details: {
        ...sheet.details,
        featContext: {
          ...sheet.details?.featContext,
          tacticalPosition: { ...position, ...previous },
          ...(!stationaryProvocation
            ? {
                tacticalMove: {
                  encounterId: clock.encounterId,
                  version: clock.version,
                  feet,
                  fiveFootStep,
                  ...(direChargeTargetId &&
                  previous.x === path[path.length - 1]?.x &&
                  previous.y === path[path.length - 1]?.y
                    ? { direChargeTargetId }
                    : {}),
                },
                ...(diehard
                  ? { diehardAction: { encounterId: clock.encounterId, version: clock.version } }
                  : {}),
                ...(direChargeTargetId
                  ? {
                      chargeDefense: {
                        encounterId: clock.encounterId,
                        expiresVersion: clock.version + clock.order.length,
                      },
                    }
                  : {}),
              }
            : {}),
        },
      },
    }) as Classic,
    updates,
    reactions,
    stopped: stationaryProvocation
      ? (sheet.details?.combat?.hitPoints?.current ?? 0) <= 0 ||
        !classicConditionState(sheet).canAttack
      : previous.x !== path[path.length - 1]?.x || previous.y !== path[path.length - 1]?.y,
  };
}

// Provoking actions use the same ledger as movement, but Mobility and
// five-foot-step suppression never apply to a stationary provocation.
export function resolveActionReactions(
  raw: unknown,
  actorId: string,
  participants: readonly Participant[],
  clock: Clock & { version: number },
  roll: (sides: number) => number,
) {
  return resolveCharacterMovement(raw, actorId, participants, [], clock, roll, false, true);
}
