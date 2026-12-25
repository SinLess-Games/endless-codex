import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignCombatEngine } from "./combat-engine";
import { campaignRulesEngine } from "./index";
import { psionicResistanceSave } from "./dnd35-psionic-feats";
import { updateClassicAffliction } from "./dnd35-afflictions";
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
    astralPowerAttack?: number;
    astralTrip?: true;
    astralCharge?: true;
    astralConcussion?: true;
    astralEnergyBolt?: true;
    astralSoleLineTarget?: true;
    astralDistanceFeet?: number;
    astralVisible?: true;
    operationId?: string;
    expectedBranch?: number;
    targetId?: string;
    targetRevision?: number;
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
    (record.lastActedVersion === command.encounterVersion && !command.astralConcussion)
  )
    return null;
  const p = astralConstructProfile(
    record.astral.level,
    record.astral.choices,
    record.astral.boosted,
  );
  if (
    !p ||
    (command.astralSmite && (!p.smite || record.astral.smiteUsed)) ||
    (command.astralPowerAttack && (!p.powerAttack || command.astralPowerAttack > p.hd)) ||
    (command.astralTrip && !p.trip) ||
    (command.astralCharge &&
      (!p.pounce || record.astral.chargeVersion !== command.encounterVersion))
  )
    return null;
  const targetPosition = t.data.details?.featContext?.tacticalPosition;
  const pos = record.astral.position;
  const distance =
    pos && targetPosition?.encounterId === command.encounterId
      ? 5 * Math.max(Math.abs(pos.x - targetPosition.x), Math.abs(pos.y - targetPosition.y))
      : undefined;
  if (
    distance !== undefined &&
    distance > p.reach &&
    !command.astralConcussion &&
    !command.astralEnergyBolt
  )
    return null;
  if (command.astralEnergyBolt) {
    if (
      !p.energyBolt ||
      !command.astralSoleLineTarget ||
      command.astralConcussion ||
      !command.astralVisible ||
      command.astralDistanceFeet === undefined ||
      command.astralDistanceFeet > 120 ||
      command.fullNaturalAttack ||
      command.astralSmite ||
      command.astralTrip ||
      command.astralPowerAttack
    )
      return null;
    const hp = t.data.details?.combat?.hitPoints;
    if (!hp || hp.current === undefined || hp.current <= -10) return null;
    const saveKind = p.energyBolt === "cold" ? "fortitude" : "reflex";
    const bonus = campaignRulesEngine
      .evaluate({ system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 }, t.data)
      ?.statistics.find((x) => x.key === "save." + saveKind)?.value;
    if (bonus === undefined) return null;
    const checked = (n: number) => {
      const v = roll(n);
      if (!Number.isInteger(v) || v < 1 || v > n) throw Error("Invalid astral die");
      return v;
    };
    const pr = Math.max(
      t.data.details?.combat?.spellResistance ?? 0,
      t.data.details?.combat?.powerResistance ?? 0,
    );
    const resisted = pr > 0 && checked(20) + 8 + (p.energyBolt === "electricity" ? 2 : 0) < pr;
    const dc = 13 + (p.energyBolt === "electricity" ? 2 : 0),
      die = resisted ? 1 : checked(20);
    const saved =
      die === 20 || (die !== 1 && die + bonus + psionicResistanceSave(t.data, true) >= dc);
    let damage = 0;
    if (!resisted)
      for (let n = 0; n < 5; n++)
        damage +=
          checked(6) + (p.energyBolt === "sonic" ? -1 : p.energyBolt === "electricity" ? 0 : 1);
    if (saved) damage = Math.floor(damage / 2);
    const targetCombat = t.data.details?.combat;
    damage = targetCombat?.immunities?.includes(p.energyBolt)
      ? 0
      : Math.max(
          0,
          damage -
            Math.max(
              0,
              ...(targetCombat?.energyResistance ?? [])
                .filter((x) => x.typeId === p.energyBolt)
                .map((x) => x.amount),
            ),
        );
    const temporary = hp.temporary ?? 0,
      remainingHp = hp.current - Math.max(0, damage - temporary);
    const targetSheet = characterSheetSchema.parse({
      ...t.data,
      details: {
        ...t.data.details,
        combat: {
          ...targetCombat,
          hitPoints: {
            ...hp,
            current: remainingHp,
            temporary: Math.max(0, temporary - damage),
            stable: remainingHp < 0 ? false : hp.stable,
          },
        },
      },
    });
    const casterSheet = characterSheetSchema.parse({
      ...owner,
      details: {
        ...owner.details,
        summonedCreatures: owner.details?.summonedCreatures?.map((x) =>
          x === record ? { ...x, lastActedVersion: command.encounterVersion } : x,
        ),
      },
    });
    return {
      casterSheet,
      targetSheet,
      hit: !resisted,
      critical: false,
      roll: die,
      damage,
      remainingHp,
    };
  }
  if (command.astralConcussion) {
    if (
      !p.concussion ||
      !command.astralVisible ||
      command.astralDistanceFeet === undefined ||
      command.astralDistanceFeet > 170 ||
      command.astralSmite ||
      command.astralTrip ||
      command.astralPowerAttack ||
      command.fullNaturalAttack ||
      record.astral.lastConcussionVersion === command.encounterVersion
    )
      return null;
    const hp = t.data.details?.combat?.hitPoints;
    if (!hp || hp.current === undefined || hp.current <= -10) return null;
    const resistance = Math.max(
        t.data.details?.combat?.powerResistance ?? 0,
        t.data.details?.combat?.spellResistance ?? 0,
      ),
      die = resistance ? roll(20) : 20;
    if (!Number.isInteger(die) || die < 1 || die > 20) return null;
    const hit = die + 7 >= resistance,
      damage = hit ? roll(6) : 0;
    if (!Number.isInteger(damage) || damage < 0 || damage > 6 || (hit && !damage)) return null;
    const temporary = hp.temporary ?? 0,
      remainingHp = hp.current - Math.max(0, damage - temporary);
    const targetSheet = characterSheetSchema.parse({
      ...t.data,
      details: {
        ...t.data.details,
        combat: {
          ...t.data.details?.combat,
          hitPoints: {
            ...hp,
            current: remainingHp,
            temporary: Math.max(0, temporary - damage),
            stable: remainingHp < 0 ? false : hp.stable,
          },
        },
      },
    });
    const casterSheet = characterSheetSchema.parse({
      ...owner,
      details: {
        ...owner.details,
        summonedCreatures: owner.details?.summonedCreatures?.map((x) =>
          x === record
            ? {
                ...x,
                astral: { ...record.astral, lastConcussionVersion: command.encounterVersion },
              }
            : x,
        ),
      },
    });
    return { casterSheet, targetSheet, hit, critical: false, roll: die, damage, remainingHp };
  }
  if (
    command.fullNaturalAttack &&
    record.astral.moveVersion === command.encounterVersion &&
    !command.astralCharge
  )
    return null;
  const construct = {
    system: CampaignSystem.Dnd35,
    sheetVersion: 1,
    experience: 0,
    abilityScores: { str: p.str, dex: p.dex, con: 10, int: 10, wis: 11, cha: 10 },
    skillRankHalves: [],
    details: {
      identity: {
        creatureTypeId: "construct",
        size: p.level === 1 ? "small" : p.level <= 4 ? "medium" : p.level <= 8 ? "large" : "huge",
      },
      conditions: p.invisible ? [{ conditionId: "invisible" }] : [],
      feats: p.powerAttack ? [{ featId: "power-attack" }] : [],
      combat: {
        hitPoints: { current: record.hitPoints, maximum: record.maximumHitPoints },
        reachFeet: p.reach,
        baseAttackBonus: p.hd,
        senses: p.blindsight ? [{ senseId: "blindsight", rangeFeet: p.blindsight }] : [],
        attacks: [
          {
            id: "astral-slam",
            label: "Slam",
            mode: "natural",
            attackBonuses: [
              p.attack + (command.astralCharge ? 2 : 0) - (command.astralPowerAttack ?? 0),
            ],
            damage:
              p.count +
              "d" +
              p.sides +
              "+" +
              (Math.floor(p.damageBonus) + (command.astralPowerAttack ?? 0)),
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
  if (hits > 0 && command.astralTrip) {
    const victim = target as Classic;
    const sizes = [
      "fine",
      "diminutive",
      "tiny",
      "small",
      "medium",
      "large",
      "huge",
      "gargantuan",
      "colossal",
    ];
    const ai = sizes.indexOf(construct.details.identity.size),
      ti = sizes.indexOf(victim.details?.identity?.size ?? "medium");
    if (ti > ai + 1) return null;
    const ar = roll(20),
      tr = roll(20);
    if (!Number.isInteger(ar) || ar < 1 || ar > 20 || !Number.isInteger(tr) || tr < 1 || tr > 20)
      return null;
    const am = Math.floor((p.str - 10) / 2) + (ai - 4) * 4,
      tm =
        Math.max(
          Math.floor((victim.abilityScores.str - 10) / 2),
          Math.floor((victim.abilityScores.dex - 10) / 2),
        ) +
        (ti - 4) * 4;
    if (ar + am > tr + tm || (ar + am === tr + tm && am > tm))
      target = characterSheetSchema.parse({
        ...victim,
        details: {
          ...victim.details,
          conditions: [
            ...(victim.details?.conditions ?? []),
            {
              conditionId: "prone",
              sourceId: "astral-trip",
              managedCondition: true,
              permanent: true,
            },
          ],
        },
      });
  }
  if (hits > 0 && p.poisonTouch && remainingHp > -10) {
    if (
      !command.operationId ||
      !command.targetId ||
      !command.targetRevision ||
      command.expectedBranch === undefined
    )
      return null;
    const poisoned = updateClassicAffliction(
      target,
      {
        operationId: command.operationId,
        expectedBranch: command.expectedBranch,
        characterId: command.targetId,
        expectedRevision: command.targetRevision,
        action: "expose",
        afflictionId: command.operationId,
        encounterId: command.encounterId,
        encounterVersion: command.encounterVersion,
        profile: {
          kind: "poison",
          dc: 10 + Math.floor(p.hd / 2),
          initial: { ability: "con", dice: 1, sides: 1 },
          secondary: { ability: "con", dice: 1, sides: 2 },
        },
      },
      {
        status: "active",
        encounterId: command.encounterId,
        version: command.encounterVersion,
        round,
      },
      roll,
    );
    if (!poisoned) return null;
    target = poisoned.sheet;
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
