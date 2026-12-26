import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignCombatEngine } from "./combat-engine";
import { campaignRulesEngine } from "./index";
import { psionicResistanceSave } from "./dnd35-psionic-feats";
import { updateClassicAffliction } from "./dnd35-afflictions";
import { concentrationAfterDamage } from "./concentration";
import { barbarianDamageReduction } from "./dnd35-barbarian";
import { monkDamageReduction } from "./dnd35-monk";
import { paladinPathFeet } from "./dnd35-paladin";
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
    astralGrab?: true;
    astralBullRush?: { pushFeet: number };
    astralGrapple?: "damage" | "release" | "escape";
    astralTrample?: { x: number; y: number }[];
    astralTrampleReactionAttackId?: string;
    astralSpring?: { approach: { x: number; y: number }[]; retreat: { x: number; y: number }[] };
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
  const victimSheet = t.data;
  const owner = a.data,
    record = owner.details?.summonedCreatures?.find((x) => x.summonId === command.summonId);
  if (
    !record?.astral ||
    !record.hitPoints ||
    record.readyVersion !== undefined ||
    record.encounterId !== command.encounterId ||
    record.expiresRound <= round ||
    (record.lastActedVersion === command.encounterVersion &&
      !command.astralConcussion &&
      command.astralGrapple !== "escape" &&
      command.astralGrapple !== "release")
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
  const grapple = record.astral.grappleTargetId;
  const sourceId = "astral-grapple-" + record.summonId;
  const isHeld = t.data.details?.conditions?.some(
    (x) => x.conditionId === "grappling" && x.sourceId === sourceId,
  );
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
  const ai = p.level === 1 ? 3 : p.level <= 4 ? 4 : p.level <= 8 ? 5 : 6;
  const ti = sizes.indexOf(t.data.details?.identity?.size ?? "medium");
  const strMod = Math.floor((p.str - 10) / 2);
  const opposed = () => {
    const ar = roll(20),
      tr = roll(20);
    if (!Number.isInteger(ar) || ar < 1 || ar > 20 || !Number.isInteger(tr) || tr < 1 || tr > 20)
      return null;
    const am = p.grapple;
    const tm =
      victimSheet.details?.combat?.grappleModifier ??
      (victimSheet.details?.combat?.baseAttackBonus ?? 0) +
        Math.floor((victimSheet.abilityScores.str - 10) / 2) +
        (ti - 4) * 4;
    return ar + am > tr + tm || (ar + am === tr + tm && am > tm);
  };
  const physicalDamage = (sheet: Classic, amount: number) =>
    Math.max(
      0,
      amount -
        Math.max(
          barbarianDamageReduction(sheet),
          monkDamageReduction(sheet, new Set(["bludgeoning"])),
          ...(sheet.details?.combat?.physicalDamageReduction ?? []).map((r) =>
            r.bypass.length &&
            (r.match === "all"
              ? r.bypass.every((x) => x === "bludgeoning")
              : r.bypass.some((x) => x === "bludgeoning"))
              ? 0
              : r.amount,
          ),
        ),
    );
  const directDamage = (sheet: Classic, amount: number) => {
    const hp = sheet.details?.combat?.hitPoints;
    if (!hp || hp.current === undefined || hp.current <= -10) return null;
    const temporary = hp.temporary ?? 0;
    const changed = characterSheetSchema.parse({
      ...sheet,
      details: {
        ...sheet.details,
        combat: {
          ...sheet.details?.combat,
          hitPoints: {
            ...hp,
            current: hp.current - Math.max(0, amount - temporary),
            temporary: Math.max(0, temporary - amount),
            ...(amount > temporary && hp.current - Math.max(0, amount - temporary) < 0
              ? { stable: false }
              : {}),
          },
        },
      },
    }) as Classic;
    const result = concentrationAfterDamage(changed, amount, roll);
    return result?.sheet.system === CampaignSystem.Dnd35 ? result.sheet : null;
  };
  if (command.astralTrampleReactionAttackId && !command.astralTrample) return null;
  const exclusive =
    Number(!!command.astralBullRush) +
    Number(!!command.astralGrapple) +
    Number(!!command.astralGrab) +
    Number(!!command.astralTrample) +
    Number(!!command.astralSpring);
  if (
    exclusive > 1 ||
    (exclusive &&
      (command.astralSmite ||
        command.astralTrip ||
        command.astralCharge ||
        command.astralConcussion ||
        command.astralEnergyBolt ||
        command.fullNaturalAttack ||
        command.astralPowerAttack))
  )
    return null;
  if (grapple && !command.astralGrapple) return null;
  if (command.astralGrapple) {
    if (
      !p.grab ||
      !grapple ||
      grapple !== command.targetId ||
      (!isHeld && command.astralGrapple !== "release")
    )
      return null;
    if (
      command.astralGrapple === "escape" &&
      record.astral.lastEscapeVersion === command.encounterVersion
    )
      return null;
    const mode = command.astralGrapple;
    const won = mode === "release" ? false : opposed();
    if (won === null) return null;
    const released = mode === "release" || (mode === "escape" && !won);
    let targetSheet = t.data,
      damage = 0;
    if (released)
      targetSheet = characterSheetSchema.parse({
        ...targetSheet,
        details: {
          ...targetSheet.details,
          conditions: targetSheet.details?.conditions?.filter((x) => x.sourceId !== sourceId),
        },
      }) as Classic;
    if (mode === "damage" && won) {
      damage = Math.floor(p.damageBonus);
      for (let i = 0; i < p.count; i++) {
        const n = roll(p.sides);
        if (!Number.isInteger(n) || n < 1 || n > p.sides) return null;
        damage += n;
      }
      damage = physicalDamage(targetSheet, damage);
      if (p.constrict) {
        let constriction = Math.floor(p.damageBonus);
        for (let i = 0; i < p.count; i++) {
          const n = roll(p.sides);
          if (!Number.isInteger(n) || n < 1 || n > p.sides) return null;
          constriction += n;
        }
        damage += physicalDamage(targetSheet, constriction);
      }
      const next = directDamage(targetSheet, damage);
      if (!next) return null;
      targetSheet = next;
    }
    const casterSheet = characterSheetSchema.parse({
      ...owner,
      details: {
        ...owner.details,
        summonedCreatures: owner.details?.summonedCreatures?.map((x) =>
          x === record
            ? {
                ...x,
                lastActedVersion: mode === "damage" ? command.encounterVersion : x.lastActedVersion,
                astral: {
                  ...record.astral,
                  grappleTargetId: released ? undefined : grapple,
                  ...(mode === "escape" ? { lastEscapeVersion: command.encounterVersion } : {}),
                },
              }
            : x,
        ),
      },
    });
    return {
      casterSheet,
      targetSheet,
      hit: released || damage > 0,
      critical: false,
      roll: 0,
      damage,
      remainingHp: targetSheet.details?.combat?.hitPoints?.current ?? 0,
    };
  }
  if (command.astralGrab && (!p.grab || ti >= ai || !command.targetId || isHeld)) return null;
  if (command.astralBullRush) {
    const target = targetPosition;
    if (
      !p.bullRush ||
      !pos ||
      target?.encounterId !== command.encounterId ||
      ti > ai + 1 ||
      record.astral.moveVersion === command.encounterVersion
    )
      return null;
    const dx = target.x - pos.x,
      dy = target.y - pos.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== 1) return null;
    const ar = roll(20),
      tr = roll(20);
    if (!Number.isInteger(ar) || ar < 1 || ar > 20 || !Number.isInteger(tr) || tr < 1 || tr > 20)
      return null;
    const margin =
      ar +
      strMod +
      (ai - 4) * 4 +
      4 -
      tr -
      Math.floor((t.data.abilityScores.str - 10) / 2) -
      (ti - 4) * 4;
    const requested = command.astralBullRush.pushFeet;
    const feet = margin > 0 ? Math.min(requested, 5 + 5 * Math.floor(margin / 5), p.speed) : 0;
    const obstacle = t.data.details?.featContext?.tacticalObstacles ?? [];
    if (
      feet > 0 &&
      Array.from({ length: feet / 5 }, (_, i) => i + 1).some((i) =>
        obstacle.some(
          (o) => o.hitPoints > 0 && o.x === target.x + dx * i && o.y === target.y + dy * i,
        ),
      )
    )
      return null;
    const targetSheet = characterSheetSchema.parse({
      ...t.data,
      details: {
        ...t.data.details,
        featContext: {
          ...t.data.details?.featContext,
          tacticalPosition: {
            ...target,
            x: target.x + (dx * feet) / 5,
            y: target.y + (dy * feet) / 5,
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
                lastActedVersion: command.encounterVersion,
                astral: {
                  ...record.astral,
                  position: { x: pos.x + (dx * feet) / 5, y: pos.y + (dy * feet) / 5 },
                  moveVersion: command.encounterVersion,
                },
              }
            : x,
        ),
      },
    });
    return {
      casterSheet,
      targetSheet,
      hit: feet > 0,
      critical: false,
      roll: ar,
      damage: 0,
      remainingHp: t.data.details?.combat?.hitPoints?.current ?? 0,
    };
  }
  if (command.astralTrample) {
    const path = command.astralTrample;
    if (
      !p.trample ||
      ai < 5 ||
      ti >= ai ||
      !pos ||
      targetPosition?.encounterId !== command.encounterId ||
      record.astral.moveVersion === command.encounterVersion ||
      path.length === 0 ||
      !path.some((x) => x.x === targetPosition.x && x.y === targetPosition.y)
    )
      return null;
    const feet = paladinPathFeet(pos, path, false);
    if (
      feet === null ||
      feet > 2 * p.speed ||
      path.some((pt) =>
        victimSheet.details?.featContext?.tacticalObstacles?.some(
          (o) => o.hitPoints > 0 && o.x === pt.x && o.y === pt.y,
        ),
      )
    )
      return null;
    const bonus = campaignRulesEngine
      .evaluate({ system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 }, t.data)
      ?.statistics.find((x) => x.key === "save.reflex")?.value;
    if (bonus === undefined && !command.astralTrampleReactionAttackId) return null;
    const die = roll(20);
    if (!Number.isInteger(die) || die < 1 || die > 20) return null;
    const saved =
      !command.astralTrampleReactionAttackId &&
      (die === 20 || (die !== 1 && die + (bonus ?? 0) >= 10 + Math.floor(p.hd / 2) + strMod));
    const d = saved ? 0 : roll(8);
    if (!Number.isInteger(d) || (!saved && (d < 1 || d > 8))) return null;
    const damage = saved ? 0 : physicalDamage(t.data, d + strMod);
    const targetSheet = directDamage(t.data, damage);
    if (!targetSheet) return null;
    let reactionDamage = 0;
    if (command.astralTrampleReactionAttackId) {
      const attack = t.data.details?.combat?.attacks?.find(
        (x) => x.id === command.astralTrampleReactionAttackId,
      );
      if (!attack || !["melee", "natural"].includes(attack.mode)) return null;
      const defender = {
        ...t.data,
        details: {
          ...t.data.details,
          combat: {
            ...t.data.details?.combat,
            attacks: [{ ...attack, attackBonuses: attack.attackBonuses?.map((n) => n - 4) }],
          },
        },
      };
      const targetConstruct = {
        system: CampaignSystem.Dnd35,
        sheetVersion: 1,
        experience: 0,
        abilityScores: { str: p.str, dex: p.dex, con: 10, int: 10, wis: 11, cha: 10 },
        skillRankHalves: [],
        details: {
          combat: {
            armorClass: { miscellaneous: p.ac - 10 - Math.floor((p.dex - 10) / 2) },
            hitPoints: { current: record.hitPoints, maximum: record.maximumHitPoints },
            physicalDamageReduction: p.dr
              ? [{ amount: p.dr, bypass: ["magic"], match: "any" }]
              : [],
          },
          identity: { creatureTypeId: "construct" },
        },
      };
      const reaction = campaignCombatEngine.attack(
        { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
        { attacker: defender, target: targetConstruct, attackId: attack.id, attackIndex: 0 },
        roll,
      );
      if (!reaction) return null;
      reactionDamage = reaction.damage;
    }
    const casterSheet = characterSheetSchema.parse({
      ...owner,
      details: {
        ...owner.details,
        summonedCreatures: owner.details?.summonedCreatures?.map((x) =>
          x === record
            ? {
                ...x,
                lastActedVersion: command.encounterVersion,
                hitPoints: Math.max(0, (record.hitPoints ?? 0) - reactionDamage),
                astral: {
                  ...record.astral,
                  position: path[path.length - 1],
                  moveVersion: command.encounterVersion,
                },
              }
            : x,
        ),
      },
    });
    return {
      casterSheet,
      targetSheet,
      hit: !saved,
      critical: false,
      roll: die,
      damage,
      remainingHp: targetSheet.details?.combat?.hitPoints?.current ?? 0,
    };
  }
  let finalPosition = pos,
    attackPosition = pos;
  if (command.astralSpring) {
    const { approach, retreat } = command.astralSpring;
    if (
      !p.springAttack ||
      !pos ||
      !approach.length ||
      !retreat.length ||
      record.astral.moveVersion === command.encounterVersion ||
      targetPosition?.encounterId !== command.encounterId
    )
      return null;
    const feet = paladinPathFeet(pos, [...approach, ...retreat], false);
    if (
      feet === null ||
      feet > p.speed ||
      approach.length < 1 ||
      retreat.length < 1 ||
      [...approach, ...retreat].some((x) => x.x === targetPosition.x && x.y === targetPosition.y)
    )
      return null;
    attackPosition = approach[approach.length - 1];
    finalPosition = retreat[retreat.length - 1];
  }
  const distance =
    attackPosition && targetPosition?.encounterId === command.encounterId
      ? 5 *
        Math.max(
          Math.abs(attackPosition.x - targetPosition.x),
          Math.abs(attackPosition.y - targetPosition.y),
        )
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
    record.astral.fiveFootStepVersion !== command.encounterVersion &&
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
  let held = false;
  if (hits > 0 && command.astralGrab && remainingHp > -10) {
    const won = opposed();
    if (won === null) return null;
    if (won) {
      held = true;
      if (p.constrict) {
        let extra = Math.floor(p.damageBonus);
        for (let i = 0; i < p.count; i++) {
          const n = roll(p.sides);
          if (!Number.isInteger(n) || n < 1 || n > p.sides) return null;
          extra += n;
        }
        extra = physicalDamage(target as Classic, extra);
        const next = directDamage(target as Classic, extra);
        if (!next) return null;
        target = next;
        damage += extra;
        remainingHp = next.details?.combat?.hitPoints?.current ?? remainingHp;
      }
      const next = target as Classic;
      target = characterSheetSchema.parse({
        ...next,
        details: {
          ...next.details,
          conditions: [
            ...(next.details?.conditions ?? []),
            {
              conditionId: "grappling",
              sourceId,
              managedCondition: true,
              spellEncounterId: command.encounterId,
              spellExpiresRound: record.expiresRound,
            },
          ],
        },
      });
    }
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
              astral: {
                ...record.astral,
                ...(command.astralSmite ? { smiteUsed: true } : {}),
                ...(command.fullNaturalAttack
                  ? { fullAttackVersion: command.encounterVersion }
                  : {}),
                ...(held ? { grappleTargetId: command.targetId } : {}),
                ...(command.astralSpring
                  ? { position: finalPosition, moveVersion: command.encounterVersion }
                  : {}),
              },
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

// Resolve a single construct action over the referee-confirmed set of creatures.
// Each target has its own defense roll; one Energy Bolt shares its damage dice.
export function resolveAstralMultiAttack(
  raw: unknown,
  targets: readonly { characterId: string; revision: number; sheet: unknown }[],
  command: Parameters<typeof resolveAstralAttack>[2] & {
    astralMultiMode: "energy-bolt" | "whirlwind" | "cleave" | "trample";
  },
  round: number,
  roll: (sides: number) => number,
) {
  const owner = characterSheetSchema.safeParse(raw);
  if (!owner.success || owner.data.system !== CampaignSystem.Dnd35) return null;
  const construct = owner.data.details?.summonedCreatures?.find(
    (x) => x.summonId === command.summonId,
  );
  const a = construct?.astral;
  if (
    !a?.position ||
    !targets.length ||
    new Set(targets.map((x) => x.characterId)).size !== targets.length
  )
    return null;
  const profile = astralConstructProfile(a.level, a.choices, a.boosted);
  const mode = command.astralMultiMode;
  if (
    !profile ||
    (mode === "cleave" && (!profile.cleave || targets.length !== 2)) ||
    (mode === "whirlwind" && (!profile.whirlwind || a.moveVersion === command.encounterVersion)) ||
    (mode === "energy-bolt" && (!profile.energyBolt || !command.astralVisible)) ||
    (mode === "trample" && (!profile.trample || !command.astralTrample)) ||
    command.astralSmite ||
    command.astralTrip ||
    command.astralPowerAttack ||
    command.astralCharge ||
    command.astralConcussion ||
    command.fullNaturalAttack ||
    command.astralEnergyBolt ||
    command.astralGrab ||
    command.astralBullRush ||
    command.astralGrapple ||
    (mode !== "trample" && command.astralTrample) ||
    command.astralSpring ||
    command.astralTrampleReactionAttackId
  )
    return null;
  const positions = targets.map((x) => {
    const parsed = characterSheetSchema.safeParse(x.sheet);
    if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35) return null;
    const p = parsed.data.details?.featContext?.tacticalPosition;
    return p?.encounterId === command.encounterId ? p : null;
  });
  if (positions.some((x) => !x)) return null;
  const origin = a.position;
  const distances = positions.map(
    (p) => 5 * Math.max(Math.abs(p!.x - origin.x), Math.abs(p!.y - origin.y)),
  );
  if (
    mode !== "trample" &&
    distances.some((n) => n === 0 || n > (mode === "energy-bolt" ? 120 : profile.reach))
  )
    return null;
  if (mode === "energy-bolt") {
    const dx = positions[0]!.x - origin.x,
      dy = positions[0]!.y - origin.y;
    if (
      positions.some((p) => {
        const x = p!.x - origin.x,
          y = p!.y - origin.y;
        return dx * y !== dy * x || dx * x + dy * y <= 0;
      })
    )
      return null;
  }
  const sharedDice: number[] = [];
  const results = [];
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (mode === "cleave" && i === 1 && (!results[0].hit || results[0].remainingHp >= 0)) break;
    let damageIndex = 0;
    const next = resolveAstralAttack(
      raw,
      target.sheet,
      {
        ...command,
        targetId: target.characterId,
        targetRevision: target.revision,
        ...(mode === "energy-bolt"
          ? ({
              astralEnergyBolt: true,
              astralSoleLineTarget: true,
              astralDistanceFeet: distances[i],
            } as const)
          : {}),
      },
      round,
      (n) => {
        if (!((mode === "energy-bolt" && n === 6) || (mode === "trample" && n === 8)))
          return roll(n);
        const index = damageIndex++;
        if (sharedDice[index] === undefined) sharedDice[index] = roll(n);
        return sharedDice[index];
      },
    );
    if (!next) return null;
    results.push({ characterId: target.characterId, ...next });
  }
  if (!results.length) return null;
  const first = results[0];
  return {
    casterSheet: first.casterSheet,
    targetSheet: first.targetSheet,
    hit: first.hit,
    critical: first.critical,
    roll: first.roll,
    damage: first.damage,
    remainingHp: first.remainingHp,
    secondary: results.slice(1).map((x) => ({
      characterId: x.characterId,
      sheet: x.targetSheet,
      hit: x.hit,
      damage: x.damage,
      remainingHp: x.remainingHp,
    })),
  };
}
