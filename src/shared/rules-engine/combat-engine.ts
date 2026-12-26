import {
  deepImpactEligible,
  epicDamageReduction,
  deathCriticalDc,
  activeSeventhEighth,
  diehardConscious,
  sneakAttackDamage,
} from "./dnd35-feat-seventh-eighth";
import { combatExpertiseAmount, immolationDamage } from "./dnd35-feat-fifth-sixth";
import { chaoticRage, withoutOpposedPsionicInsight, bulwarkDefense } from "./dnd35-feat-fourth-ten";
import {
  baneEnemy,
  bladeproofSkin,
  concealmentHit,
  blindFight,
  blindsightRange,
  blindingSpeedActive,
  awesomeBlowEligible,
} from "./dnd35-feat-third-ten";
import { alignedAttackTag, nonproficientArmorPenalty } from "./dnd35-feat-first-ten";
import {
  applyWeaponAttacker,
  applyWeaponTarget,
  criticalImmune,
  weaponImpact,
  weaponPropertyProfile,
  isBrokenWeapon,
  type WeaponProperties,
  type WeaponImpact,
} from "./dnd35-weapon-properties";
import {
  isMindBlade,
  soulknifeAttackProfile,
  soulknifeAfterAttack,
  soulknifeStrikeEligible,
  verifiedSoulknife,
} from "./dnd35-soulknife";
import {
  fighterWeaponBonuses,
  fighterHasFeat,
  fighterWeaponDefinition,
  fighterFeatEligibility,
  verifiedFighter,
} from "./dnd35-fighter";
import { rangerFavoredEnemy, rangerStyleFeats } from "./dnd35-ranger";
import { activePaladin, paladinMountPenalty } from "./dnd35-paladin";
import { clericStrengthBonus } from "./dnd35-cleric";
import {
  monkAttackProfile,
  monkDamageReduction,
  verifiedMonk,
  monkMixedFlurryProfile,
} from "./dnd35-monk";
import { bardCourageDamage, bardEffectModifiers, bardMusicActive, bardSongs } from "./dnd35-bard";
import { barbarianAbilityBonus, barbarianDamageReduction } from "./dnd35-barbarian";
import { classicConditionState } from "./dnd35-conditions";
import { concentrationAfterDamage } from "@/shared/rules-engine/concentration";
import {
  characterSheetSchema,
  CampaignSystem,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "./index";
import type { RulesetPin } from "./engine";
type Roller = (sides: number) => number;
type Input = {
  attacker: unknown;
  weaponProperties?: WeaponProperties;
  weaponPropertiesByAttack?: Record<string, WeaponProperties>;
  encounter?: { id: string; round: number; version?: number; turnCount?: number };
  combatExpertise?: number;
  lucky?: { gameDay: number };
  gameDay?: number;
  alignedAttack?: string;
  deepImpact?: true;
  direCharge?: true;
  sneakAttackConfirmed?: true;
  awesomeBlow?: true;
  awesomeDirection?: { x: number; y: number };
  defending?: number;
  target: unknown;
  attackId: string;
  attackIndex: number;
  distanceFeet?: number;
  powerAttack?: number;
  fullAttack?: true;
  coupDeGrace?: true;
  clericSmite?: number;
  paladinSmite?: { attack: number; damage: number };
  monkFlurryStep?: true;
  monkFlurryWeapons?: string[];
  monkMixedIndex?: number;
  rangerStyle?: "rapid-shot" | "manyshot" | "two-weapon";
  rangerOffhandId?: string;
  rangerArrowCount?: number;
  targetEngagedInMelee?: boolean;
  pointBlankDistanceFeet?: number;
  movementReactionMobility?: true;
  coverBonus?: 0 | 4 | 8;
  concealmentPercent?: 0 | 20 | 50;
  rangerStep?: { attackBonus: number; attackId: string; damageScale?: number };
};
type Result = {
  attackRoll: number;
  attackBonus: number;
  armorClass: number;
  hit: boolean;
  confirmation: number | null;
  critical: boolean;
  damage: number;
  damageReduced?: number;
  sneakAttackDamage?: number;
  nonlethalDamage?: number;
  remainingNonlethal?: number;
  temporaryAbsorbed: number;
  previousHp: number;
  remainingHp: number;
  remainingTemporary: number;
  targetSheet: CharacterSheet;
  attackerSheet?: CharacterSheet;
  weaponImpact?: WeaponImpact;
  luckyRerolled?: boolean;
  alignedAttack?: { tag: string; extraDamage: number };
  awesomeBlow?: {
    roll: number;
    dc: number;
    success: boolean;
    pushFeet: number;
    position?: { x: number; y: number };
    collision?: { obstacleId: string; damage: number; obstacleHp: number };
  };
  psychicStrike?: {
    dice: number;
    damage: number;
    ability?: "int" | "wis" | "cha";
    abilityDamage: number;
  };
  fullAttack?: Omit<Result, "targetSheet" | "fullAttack">[];
  deathCriticalSaves?: {
    feat: string;
    roll: number;
    dc: number;
    modifier: number;
    success: boolean;
  }[];
  coupDeGraceSave?: { roll: number; dc: number; modifier: number; success: boolean };
  concentrationCheck?: { roll: number; dc: number; success: boolean };
};
export interface CombatPlugin {
  pin: RulesetPin;
  attack(input: Input, roll: Roller): Result | null;
}
function diceExpression(text: string | undefined) {
  const m = /^(\d{1,2})d(\d{1,3})([+-]\d{1,4})?$/.exec(text ?? "");
  if (!m) return null;
  const count = Number(m[1]),
    sides = Number(m[2]),
    modifier = Number(m[3] ?? 0);
  return count >= 1 && count <= 20 && sides >= 2 && sides <= 100
    ? { count, sides, modifier }
    : null;
}
export const classicCombat: CombatPlugin = {
  pin: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
  attack(input, roll) {
    const a = characterSheetSchema.safeParse(input.attacker),
      t = characterSheetSchema.safeParse(input.target);
    if (
      !a.success ||
      !t.success ||
      a.data.system !== CampaignSystem.Dnd35 ||
      t.data.system !== CampaignSystem.Dnd35
    )
      return null;
    const attacker = a.data,
      target = t.data,
      ad = attacker.details,
      td = target.details;
    if (!ad || !td || !ad.combat || !td.combat) return null;
    const actorState = classicConditionState(attacker),
      targetState = classicConditionState(target);
    // Distance is confirmed by the encounter referee, never inferred from attack reach.
    const sensed = (sheet: typeof attacker) =>
      input.distanceFeet !== undefined &&
      input.distanceFeet > 0 &&
      input.distanceFeet <= blindsightRange(sheet);
    const psychicAttackInsight = Math.max(
      0,
      ...(withoutOpposedPsionicInsight(attacker, target).details?.conditions ?? [])
        .filter(
          (c) =>
            c.sourceId?.startsWith("srd35-power-") &&
            c.spellModifier?.type === "insight" &&
            c.spellModifier.statistic === "attack.melee",
        )
        .map((c) => c.spellModifier!.amount),
    );
    const attackerSenses = sensed(attacker),
      targetSenses = sensed(target);
    const blade = isMindBlade(input.attackId);
    let attack =
      (blade ? soulknifeAttackProfile(attacker, input.attackId) : null) ??
      (input.monkMixedIndex !== undefined
        ? monkMixedFlurryProfile(attacker, input.attackId, input.monkMixedIndex)
        : monkAttackProfile(attacker, input.attackId)) ??
      (!blade && !input.attackId.startsWith("monk-")
        ? ad.combat.attacks?.find((x) => x.id === input.attackId)
        : undefined);
    const hp = td.combat.hitPoints;
    const diehard = diehardConscious(attacker);
    if (
      diehard &&
      (!input.encounter?.version ||
        !input.encounter.id ||
        input.fullAttack ||
        input.rangerStyle ||
        input.rangerStep ||
        input.monkFlurryStep ||
        input.monkMixedIndex !== undefined ||
        input.coupDeGrace ||
        input.direCharge ||
        (ad.featContext?.diehardAction?.encounterId === input.encounter.id &&
          ad.featContext.diehardAction.version === input.encounter.version) ||
        (ad.featContext?.tacticalMove?.encounterId === input.encounter.id &&
          ad.featContext.tacticalMove.version === input.encounter.version))
    )
      return null;
    if (
      (input.monkMixedIndex !== undefined &&
        !monkMixedFlurryProfile(attacker, input.attackId, input.monkMixedIndex)) ||
      (input.attackId.startsWith("monk-flurry") && !input.monkFlurryStep) ||
      !attack ||
      !attack.attackBonuses ||
      isBrokenWeapon(attacker, attack) ||
      !hp ||
      hp.current === undefined ||
      hp.maximum === undefined ||
      hp.current > hp.maximum ||
      hp.current <= -10 ||
      ad.combat.hitPoints?.current === undefined ||
      (!diehard && ad.combat.hitPoints.current <= 0) ||
      (!diehard && (ad.combat.hitPoints.nonlethal ?? 0) > ad.combat.hitPoints.current)
    )
      return null;
    const sk = blade ? verifiedSoulknife(attacker) : null;
    const properties = sk
      ? {
          key: "mind-blade",
          properties: sk.properties,
          manifesterLevel: sk.level,
          enhancement: attack.enhancement ?? 0,
        }
      : (input.weaponPropertiesByAttack?.[input.attackId] ?? input.weaponProperties);
    if (properties) {
      attack = weaponPropertyProfile(attack, properties) ?? undefined;
      if (!attack || !attack.attackBonuses) return null;
    }
    const aligned = input.alignedAttack ? alignedAttackTag(attacker, input.alignedAttack) : null;
    if (
      input.alignedAttack &&
      (!aligned ||
        !["melee", "ranged"].includes(attack.mode) ||
        input.fullAttack ||
        input.rangerStyle ||
        input.coupDeGrace ||
        input.monkMixedIndex !== undefined)
    )
      return null;
    if (
      input.deepImpact &&
      (!deepImpactEligible(attacker) ||
        attack.mode !== "melee" ||
        input.fullAttack ||
        input.rangerStyle ||
        input.rangerStep ||
        input.monkMixedIndex !== undefined ||
        input.coupDeGrace ||
        input.alignedAttack)
    )
      return null;
    if (
      input.direCharge &&
      (!activeSeventhEighth(attacker, "dire-charge") ||
        input.encounter?.round !== 1 ||
        attack.mode !== "melee")
    )
      return null;
    const anarchic = chaoticRage(attacker, target);
    const bane = baneEnemy(attacker, target) && ["melee", "ranged"].includes(attack.mode);
    const awesome = !!input.awesomeBlow;
    const dir = input.awesomeDirection,
      ap = ad.featContext?.tacticalPosition,
      tp = td.featContext?.tacticalPosition;
    const newPosition = dir && tp ? { x: tp.x + 2 * dir.x, y: tp.y + 2 * dir.y } : undefined;
    if (
      dir &&
      (!awesome ||
        !ap ||
        !tp ||
        ap.encounterId !== input.encounter?.id ||
        tp.encounterId !== input.encounter?.id ||
        !newPosition ||
        !Number.isInteger(dir.x) ||
        !Number.isInteger(dir.y) ||
        Math.abs(dir.x) > 1 ||
        Math.abs(dir.y) > 1 ||
        (!dir.x && !dir.y) ||
        Math.max(Math.abs(newPosition.x), Math.abs(newPosition.y)) > 10000 ||
        [1, 2].some(
          (n) =>
            Math.max(Math.abs(tp.x + n * dir.x - ap.x), Math.abs(tp.y + n * dir.y - ap.y)) <
            Math.max(Math.abs(tp.x - ap.x), Math.abs(tp.y - ap.y)),
        ))
    )
      return null;

    if (
      awesome &&
      (!awesomeBlowEligible(attacker, target) ||
        attack.mode !== "melee" ||
        input.fullAttack ||
        input.rangerStyle ||
        input.coupDeGrace)
    )
      return null;
    const has = (name: string) =>
      !!properties?.properties.includes(name as WeaponProperties["properties"][number]);
    const defending = input.defending ?? 0;
    if (
      defending &&
      (!has("defending") ||
        !input.encounter ||
        defending < 0 ||
        !Number.isInteger(defending) ||
        defending > (attack.enhancement ?? 0))
    )
      return null;
    if (
      input.lucky &&
      (!has("lucky") ||
        !input.encounter ||
        !Number.isInteger(input.lucky.gameDay) ||
        input.lucky.gameDay < 1 ||
        (ad.weaponPropertyUses ?? []).some(
          (x) => x.key === properties?.key && x.luckyDay >= input.lucky!.gameDay,
        ))
    )
      return null;
    // Explicitly refuse cases needing yet-unimplemented effect adjudication.
    if (
      !["melee", "natural", "touch", "ranged"].includes(attack.mode) ||
      attack.ammunition !== undefined ||
      attack.damageType?.length !== 1 ||
      td.combat.damageReduction?.length ||
      (td.combat.energyResistance?.length && !properties) ||
      (td.combat.immunities?.length &&
        !(
          (blade || properties) &&
          td.combat.immunities.every(
            (x) =>
              x.includes("mind-affecting") ||
              x.includes("critical") ||
              x.includes("energy-drain") ||
              [
                "fire",
                "cold",
                "electricity",
                "fire-damage",
                "cold-damage",
                "electricity-damage",
              ].includes(x),
          )
        )) ||
      td.combat.vulnerabilities?.length ||
      !actorState.canAttack ||
      (actorState.manualCombat &&
        !(
          actorState.has("invisible") &&
          actorState.active.every(
            (x) =>
              x === "invisible" ||
              !["incorporeal", "grappling", "pinned", "petrified", "dead"].includes(x),
          )
        )) ||
      (actorState.prone && attack.mode === "ranged") ||
      ad.combat.concentration ||
      (bardMusicActive(attacker) && bardSongs[bardMusicActive(attacker)!.song].concentration) ||
      (targetState.manualCombat &&
        !(
          targetState.has("invisible") &&
          targetState.active.every(
            (x) =>
              x === "invisible" ||
              !["incorporeal", "grappling", "pinned", "petrified", "dead"].includes(x),
          )
        )) ||
      targetState.unknown.length > 0
    )
      return null;
    const coup = input.coupDeGrace === true;
    // Reviewed game action: full-round, explicit helpless target, only the
    // modeled melee profile; ranged/critical-immune exceptions stay manual.
    if (
      coup &&
      (!targetState.helpless ||
        input.attackIndex !== 0 ||
        input.fullAttack ||
        input.powerAttack !== undefined ||
        attack.mode !== "melee" ||
        attack.nonlethal ||
        actorState.concealment > 0 ||
        targetState.targetConcealment > 0 ||
        td.combat.immunities?.length ||
        td.combat.damageReduction?.length)
    )
      return null;
    const previousExpertise = attacker.details?.featContext?.expertise;
    const ongoingExpertise =
      previousExpertise &&
      previousExpertise.encounterId === input.encounter?.id &&
      (input.encounter?.version === undefined ||
        previousExpertise.expiresVersion > input.encounter.version)
        ? previousExpertise.amount
        : 0;
    const expertise =
      input.combatExpertise === undefined
        ? ongoingExpertise
        : combatExpertiseAmount(attacker, input.combatExpertise);
    if (
      expertise === null ||
      (input.combatExpertise !== undefined &&
        expertise &&
        (!input.encounter?.version ||
          !input.encounter.turnCount ||
          coup ||
          !["melee", "natural"].includes(attack.mode)))
    )
      return null;
    const power = input.powerAttack ?? 0;
    if (power) {
      const feat = ad.feats?.some((f) => f.featId.replace(/^srd35-feat-/, "") === "power-attack");
      if (
        !feat ||
        actorState.effectiveAbility(
          "str",
          attacker.abilityScores.str + barbarianAbilityBonus(attacker, "str"),
        ) < 13 ||
        !Number.isInteger(power) ||
        power < 1 ||
        power > (ad.combat.baseAttackBonus ?? 0) ||
        !["melee", "natural"].includes(attack.mode) ||
        (attack.mode === "melee" && !attack.wielding)
      )
        return null;
    }
    const powerDamage =
      attack.wielding === "light" && attack.mode !== "natural"
        ? 0
        : power * (attack.wielding === "two-handed" ? 2 : 1);
    const formula = diceExpression(attack.damage);
    const storedBonus = input.rangerStep?.attackBonus ?? attack.attackBonuses?.[input.attackIndex];
    let rangePenalty = 0;
    if (attack.mode === "ranged") {
      const range =
          attack.rangeIncrementFeet === undefined
            ? undefined
            : Math.floor(
                attack.rangeIncrementFeet *
                  (fighterHasFeat(attacker, "far-shot")
                    ? attack.rangeKind === "thrown"
                      ? 2
                      : 1.5
                    : 1),
              ),
        distance = input.distanceFeet;
      if (
        !range ||
        !distance ||
        !Number.isSafeInteger(distance) ||
        distance < 1 ||
        !attack.rangeKind ||
        distance > range * (attack.rangeKind === "thrown" ? 5 : 10)
      )
        return null;
      rangePenalty = -2 * (Math.ceil(distance / range) - 1);
    } else if (
      input.distanceFeet !== undefined &&
      (!Number.isSafeInteger(input.distanceFeet) ||
        input.distanceFeet < 1 ||
        input.distanceFeet > (attack.reachFeet ?? ad.combat.reachFeet ?? 5))
    )
      return null;
    const ability = attack.mode === "ranged" ? "dex" : "str";
    const oldScore = Math.max(
      0,
      attacker.abilityScores[ability] +
        (ad.abilities?.inherent?.[ability] ?? 0) +
        (ad.abilities?.temporary?.[ability] ?? 0) -
        (ad.abilities?.damage?.[ability] ?? 0) -
        (ad.abilities?.drain?.[ability] ?? 0),
    );
    const diff =
      Math.floor((actorState.effectiveAbility(ability, oldScore) - 10) / 2) -
      Math.floor((oldScore - 10) / 2);
    const paladin = activePaladin(attacker);
    const mountPenalty = paladin
      ? paladinMountPenalty(attacker, Math.max(paladin.lastRecoveryDay, paladin.mountLossDay ?? 0))
      : 0;
    const fighterBonus = fighterWeaponBonuses(
      attacker,
      attack.weaponDefinitionId?.replace(/^srd35-weapon-/, ""),
      input.attackId,
    );
    const bonus =
      storedBonus === undefined
        ? undefined
        : storedBonus -
          expertise +
          (input.direCharge ? 2 : 0) -
          defending +
          fighterBonus.attack +
          (attack.mode === "ranged" &&
          input.distanceFeet !== undefined &&
          input.distanceFeet <= 30 &&
          fighterHasFeat(attacker, "point-blank-shot")
            ? 1
            : 0) -
          (attack.mode === "ranged" &&
          input.targetEngagedInMelee &&
          !fighterHasFeat(attacker, "precise-shot")
            ? 4
            : 0) +
          rangePenalty -
          mountPenalty +
          (input.clericSmite ? 4 : 0) +
          (input.paladinSmite?.attack ?? 0) +
          (ability === "str" ? Math.floor(clericStrengthBonus(attacker) / 2) : 0) +
          bardEffectModifiers(
            attacker,
            attack.mode === "ranged" ? "attack.ranged" : "attack.melee",
          ).reduce(
            (sum, e, _, list) =>
              sum +
              (list.filter((x) => x.type === e.type).some((x) => x.amount > e.amount) ||
              list.find((x) => x.type === e.type && x.amount === e.amount) !== e
                ? 0
                : e.amount),
            0,
          ) -
          power +
          actorState.attackPenalty +
          (bane ? 2 : 0) +
          psychicAttackInsight +
          (ability === "str" ? Math.floor((bulwarkDefense(attacker)?.str ?? 0) / 2) : 0) +
          (awesome ? -4 : 0) +
          Number(blindingSpeedActive(attacker)) +
          (actorState.has("invisible") &&
          !targetSenses &&
          !(attack.mode !== "ranged" && blindFight(target))
            ? 2
            : 0) +
          nonproficientArmorPenalty(attacker) +
          diff +
          Math.floor(barbarianAbilityBonus(attacker, ability) / 2) +
          (actorState.prone ? -4 : 0);
    if (
      !formula ||
      bonus === undefined ||
      !Number.isInteger(input.attackIndex) ||
      input.attackIndex < 0
    )
      return null;
    const evalTarget = campaignRulesEngine.evaluate(
      this.pin,
      targetSenses && targetState.has("blinded")
        ? {
            ...target,
            details: {
              ...td,
              conditions: withoutOpposedPsionicInsight(
                target,
                attacker,
              ).details?.conditions?.filter(
                (x) => x.conditionId.replace(/^srd35-condition-/, "") !== "blinded",
              ),
            },
          }
        : withoutOpposedPsionicInsight(target, attacker),
    );
    const baseAc = evalTarget?.statistics.find(
      (x) =>
        x.key ===
        (attack.mode === "touch" || input.deepImpact ? "armorClass.touch" : "armorClass.normal"),
    )?.value;
    if (baseAc === undefined || !Number.isSafeInteger(baseAc)) return null;
    const precise =
      attack.mode === "ranged" &&
      (rangerStyleFeats(attacker).includes("improved-precise-shot") ||
        fighterHasFeat(attacker, "improved-precise-shot"));
    if (
      (input.coverBonus !== undefined || input.concealmentPercent !== undefined) &&
      attack.mode !== "ranged"
    )
      return null;
    const armorClass =
      baseAc -
      (actorState.has("invisible") &&
      !targetSenses &&
      !(attack.mode !== "ranged" && blindFight(target))
        ? Math.max(
            0,
            evalTarget?.statistics
              .find((x) => x.key === "armorClass.normal")
              ?.components.find((x) => x.key === "dexterity")?.value ?? 0,
          )
        : 0) +
      (precise ? 0 : (input.coverBonus ?? 0)) +
      (input.movementReactionMobility && !targetState.loseDex ? 4 : 0) +
      (targetState.prone
        ? attack.mode === "ranged"
          ? 4
          : -4
        : targetState.helpless && attack.mode !== "ranged"
          ? -4
          : 0);
    const checked = (sides: number) => {
      const v = roll(sides);
      if (!Number.isInteger(v) || v < 1 || v > sides) throw new Error("Invalid die");
      return v;
    };
    const hits = (n: number) => n === 20 || (n !== 1 && n + bonus >= armorClass);
    let attackRoll = coup ? 20 : checked(20);
    const luckyRerolled = !!input.lucky && !hits(attackRoll);
    if (luckyRerolled) attackRoll = checked(20);
    const concealment = attackerSenses
      ? 0
      : Math.max(
          actorState.concealment,
          targetState.targetConcealment,
          precise && input.concealmentPercent === 20 ? 0 : (input.concealmentPercent ?? 0),
        );
    const hit =
      coup ||
      (hits(attackRoll) &&
        concealmentHit(
          attacker,
          concealment,
          attack.mode === "melee" || attack.mode === "natural",
          checked,
        ));
    const weaponCritical =
      !blade && attack.weaponDefinitionId
        ? fighterWeaponDefinition(attack.weaponDefinitionId)?.critical
        : undefined;
    const originalThreat = weaponCritical?.threatMinimum ?? attack.criticalThreatMinimum ?? 20,
      baseThreat = weaponCritical?.threatMinimum;
    const threat =
        (fighterBonus.critical && baseThreat === originalThreat) || has("keen")
          ? 21 - 2 * (21 - originalThreat)
          : originalThreat,
      mult = weaponCritical?.multiplier ?? attack.criticalMultiplier ?? 2;
    if (mult > 4) return null;
    const confirmation = coup ? null : hit && attackRoll >= threat ? checked(20) : null;
    const critical =
      (coup || (confirmation !== null && hits(confirmation))) && !criticalImmune(target);
    let damage = 0;
    let baseWeaponDamage = 0;
    const arrowDamage: number[] = [];
    if (hit) {
      for (let i = 0; i < (critical ? mult : 1) + (input.rangerStep?.damageScale ?? 1) - 1; i++) {
        let sum =
          formula.modifier -
          defending +
          (!blade && has("collision") ? 5 : 0) +
          actorState.damagePenalty -
          mountPenalty +
          fighterBonus.damage +
          (bane ? 2 : 0) +
          (attack.mode === "ranged" &&
          input.distanceFeet !== undefined &&
          input.distanceFeet <= 30 &&
          fighterHasFeat(attacker, "point-blank-shot")
            ? 1
            : 0) +
          powerDamage +
          (input.clericSmite ?? 0) +
          (input.paladinSmite?.damage ?? 0) +
          rangerFavoredEnemy(attacker, td.identity?.creatureTypeId, td.identity?.subtypeIds) +
          (attack.mode === "melee" || attack.mode === "natural"
            ? Math.floor(clericStrengthBonus(attacker) / 2)
            : 0) +
          bardCourageDamage(attacker) +
          (attack.mode === "melee" || attack.mode === "natural"
            ? Math.floor(
                ((barbarianAbilityBonus(attacker, "str") + (bulwarkDefense(attacker)?.str ?? 0)) /
                  2) *
                  (attack.wielding === "two-handed" ? 1.5 : 1),
              )
            : 0);
        for (let j = 0; j < formula.count; j++) {
          const n = checked(formula.sides);
          sum += n;
          baseWeaponDamage += n;
        }
        const applied = Math.max(1, sum);
        damage += applied;
        if (input.rangerStep?.damageScale) {
          if (i < (critical ? mult : 1)) arrowDamage[0] = (arrowDamage[0] ?? 0) + applied;
          else arrowDamage.push(applied);
        }
      }
    }
    // Only typed, reviewed physical DR; legacy free text remains unsupported.
    const reductions = td.combat.physicalDamageReduction ?? [];
    const tags = new Set([
      ...(anarchic.aligned ? ["chaotic"] : []),
      ...(aligned ? [aligned] : []),
      ...(attack.damageBypassTags ?? []),
      ...(attack.damageType ?? []),
      ...((attack.enhancement ?? 0) + (bane ? 2 : 0) >= 1 ? ["magic"] : []),
      ...((attack.enhancement ?? 0) >= 6 ? ["epic"] : []),
    ]);
    const physical = ["bludgeoning", "piercing", "slashing"].includes(attack.damageType?.[0] ?? "");
    const reduction =
      physical && attack.mode !== "touch"
        ? Math.max(
            0,
            barbarianDamageReduction(target) + epicDamageReduction(target),
            ...(tags.has("bludgeoning") ? [] : [bladeproofSkin(target)]),
            monkDamageReduction(target, tags) + epicDamageReduction(target),
            ...reductions.map((r) => {
              const bypass =
                r.bypass.length > 0 &&
                (r.match === "all"
                  ? r.bypass.every((t) => tags.has(t))
                  : r.bypass.some((t) => tags.has(t)));
              return bypass ? 0 : r.amount;
            }),
          )
        : 0;
    if (hit && bane) damage += checked(6) + checked(6);
    if (hit && anarchic.bonusDice)
      for (let i = 0; i < anarchic.bonusDice; i++) damage += checked(6);
    const rogueLevel =
      ad.advancement?.classLevels
        ?.filter((x) => x.classId.replace(/^srd35-class-/, "") === "rogue")
        .reduce((n, x) => n + x.level, 0) ?? 0;
    const sneakEligible =
      rogueLevel > 0 &&
      !criticalImmune(target) &&
      !targetState.targetConcealment &&
      (attack.mode !== "ranged" ||
        (input.distanceFeet !== undefined && input.distanceFeet <= 30)) &&
      (targetState.loseDex || input.sneakAttackConfirmed);
    const sneak =
      hit && sneakEligible ? sneakAttackDamage(attacker, Math.ceil(rogueLevel / 2), checked) : 0;
    if (sneak === null) return null;
    damage += sneak;
    const alignedDamage = hit && aligned ? checked(6) : 0;
    // Extra damage is not multiplied on a critical hit and shares the aligned
    // weapon hit's damage-reduction calculation.
    damage += alignedDamage;
    const damageReduced = arrowDamage.length
      ? arrowDamage.reduce((n, x) => n + Math.min(x, reduction), 0)
      : Math.min(damage, reduction);
    damage -= damageReduced;
    const charged = sk?.charge;
    const strike = hit && charged && soulknifeStrikeEligible(target) ? charged : null;
    let strikeDamage = 0;
    if (strike) for (let i = 0; i < strike.dice; i++) strikeDamage += checked(8);
    const impact = properties
      ? weaponImpact(
          {
            properties,
            attacker,
            target,
            hit,
            critical,
            multiplier: mult,
            physicalDamage: damage,
            baseWeaponDamage,
            mode: attack.mode,
            willModifier: evalTarget?.statistics.find((x) => x.key === "save.will")?.value,
          },
          checked,
        )
      : undefined;
    if (properties && !impact) return null;
    damage += impact?.extraDamage ?? 0;
    damage += strikeDamage;
    if (
      attack.nonlethal &&
      ["construct", "undead"].includes(
        td.identity?.creatureTypeId?.replace(/^srd35-creature-type-/, "") ?? "",
      )
    )
      damage = 0;
    const nonlethal = attack.nonlethal ? damage : 0;
    const lethal = attack.nonlethal ? 0 : damage;
    let temporaryAbsorbed = Math.min(hp.temporary ?? 0, lethal),
      remainingTemporary = (hp.temporary ?? 0) - temporaryAbsorbed;
    let remainingHp = hp.current - (lethal - temporaryAbsorbed);
    let coupDeGraceSave: Result["coupDeGraceSave"];
    if (coup && remainingHp > -10) {
      const modifier = evalTarget?.statistics.find((x) => x.key === "save.fortitude")?.value;
      if (modifier === undefined || !Number.isSafeInteger(modifier)) return null;
      const dc = 10 + damage,
        die = checked(20),
        success = die === 20 || (die !== 1 && die + modifier >= dc);
      coupDeGraceSave = { roll: die, dc, modifier, success };
      if (!success) remainingHp = -10;
    }
    const deathCriticalSaves: NonNullable<Result["deathCriticalSaves"]> = [];
    if (critical && remainingHp > -10) {
      const checks = deathCriticalDc(
        attacker,
        target,
        attack.weaponDefinitionId,
        rangerFavoredEnemy(attacker, td.identity?.creatureTypeId, td.identity?.subtypeIds) > 0,
      );
      for (const spec of checks) {
        const modifier = evalTarget?.statistics.find((x) => x.key === "save.fortitude")?.value;
        if (modifier === undefined) return null;
        const die = checked(20),
          success = die === 20 || (die !== 1 && die + modifier >= spec.dc);
        deathCriticalSaves.push({ ...spec, roll: die, modifier, success });
        if (!success) remainingHp = -10;
      }
    }
    const remainingNonlethal = (hp.nonlethal ?? 0) + nonlethal;
    if (remainingHp < -99999) return null;
    let awesomeResult: Result["awesomeBlow"];
    if (awesome && hit && damage > 0) {
      const modifier = evalTarget?.statistics.find((x) => x.key === "save.reflex")?.value;
      if (modifier === undefined) return null;
      const dc = damage,
        n = checked(20),
        success = n === 20 || (n !== 1 && n + modifier >= dc);
      let collision: NonNullable<Result["awesomeBlow"]>["collision"];
      let destination = newPosition;
      let pushFeet = success ? 0 : 10;
      if (!success && dir && tp) {
        for (let i = 1; i <= 2; i++) {
          const obstacle = td.featContext?.tacticalObstacles?.find(
            (o) => o.hitPoints > 0 && o.x === tp.x + i * dir.x && o.y === tp.y + i * dir.y,
          );
          if (!obstacle) continue;
          const impact = checked(6);
          collision = {
            obstacleId: obstacle.id,
            damage: impact,
            obstacleHp: Math.max(0, obstacle.hitPoints - Math.max(0, impact - obstacle.hardness)),
          };
          destination = { x: tp.x + (i - 1) * dir.x, y: tp.y + (i - 1) * dir.y };
          pushFeet = (i - 1) * 5;
          const absorbed = Math.min(remainingTemporary, impact);
          temporaryAbsorbed += absorbed;
          remainingTemporary -= absorbed;
          remainingHp -= impact - absorbed;
          damage += impact;
          break;
        }
      }
      awesomeResult = {
        roll: n,
        dc,
        success,
        pushFeet,
        ...(!success && destination ? { position: destination } : {}),
        ...(collision ? { collision } : {}),
      };
    }
    const next = characterSheetSchema.safeParse({
      ...target,
      details: {
        ...td,
        ...(awesomeResult && !awesomeResult.success
          ? {
              ...(awesomeResult.position && tp
                ? {
                    featContext: {
                      ...td.featContext,
                      tacticalPosition: { ...tp, ...awesomeResult.position },
                      tacticalObstacles: td.featContext?.tacticalObstacles?.map((o) =>
                        o.id === awesomeResult?.collision?.obstacleId
                          ? { ...o, hitPoints: awesomeResult.collision.obstacleHp }
                          : o,
                      ),
                    },
                  }
                : {}),
              conditions: [
                ...(td.conditions ?? []),
                {
                  conditionId: "prone",
                  sourceId: "awesome-blow",
                  managedCondition: true,
                  permanent: true,
                },
              ],
            }
          : {}),
        ...(strike?.ability && strike.abilityDamage
          ? {
              abilities: {
                ...td.abilities,
                damage: {
                  ...td.abilities?.damage,
                  [strike.ability]:
                    (td.abilities?.damage?.[strike.ability] ?? 0) + strike.abilityDamage,
                },
              },
            }
          : {}),
        combat: {
          ...td.combat,
          hitPoints: {
            ...hp,
            current: remainingHp,
            ...(remainingHp < 0 && remainingHp > -10 && activeSeventhEighth(target, "diehard")
              ? { stable: true }
              : hp.stable !== undefined && (remainingHp < hp.current || remainingHp >= 0)
                ? { stable: undefined }
                : {}),
            temporary: remainingTemporary,
            ...(attack.nonlethal ? { nonlethal: remainingNonlethal } : {}),
          },
        },
      },
    });
    if (!next.success) return null;
    const applied =
      impact && next.data.system === CampaignSystem.Dnd35
        ? applyWeaponTarget(next.data, impact, input.gameDay)
        : next.data;
    if (!applied) return null;
    const concentration = concentrationAfterDamage(applied, damage, roll);
    let actorAfter = blade ? soulknifeAfterAttack(attacker, input.attackId, !!strike) : null;
    if (impact && (impact.selfDamage || impact.bodyfeeder || impact.mindfeeder)) {
      const updated = applyWeaponAttacker(
        actorAfter?.system === CampaignSystem.Dnd35 ? actorAfter : attacker,
        impact,
        input.encounter,
      );
      if (!updated) return null;
      actorAfter = updated;
    }
    if (aligned || input.deepImpact) {
      const current = actorAfter?.system === CampaignSystem.Dnd35 ? actorAfter : attacker;
      actorAfter = characterSheetSchema.parse({
        ...current,
        details: {
          ...current.details,
          psionics: { ...current.details?.psionics, psionicFocus: false },
        },
      });
    }
    if (properties && (luckyRerolled || defending)) {
      const current = actorAfter?.system === CampaignSystem.Dnd35 ? actorAfter : attacker,
        details = current.details;
      const uses = details?.weaponPropertyUses ?? [];
      actorAfter = characterSheetSchema.parse({
        ...current,
        details: {
          ...details,
          ...(luckyRerolled && input.lucky
            ? {
                weaponPropertyUses: [
                  ...uses.filter((x) => x.key !== properties.key),
                  { key: properties.key, luckyDay: input.lucky.gameDay },
                ],
              }
            : {}),
          ...(defending && input.encounter
            ? {
                defendingWeapon: {
                  key: properties.key,
                  amount: defending,
                  encounterId: input.encounter.id,
                  round: input.encounter.round,
                },
              }
            : {}),
        },
      });
    }
    if (
      input.combatExpertise !== undefined &&
      expertise &&
      input.encounter?.version &&
      input.encounter.turnCount
    ) {
      const current = actorAfter?.system === CampaignSystem.Dnd35 ? actorAfter : attacker;
      actorAfter = characterSheetSchema.parse({
        ...current,
        details: {
          ...current.details,
          featContext: {
            ...current.details?.featContext,
            expertise: {
              amount: expertise,
              encounterId: input.encounter.id,
              expiresVersion: input.encounter.version + input.encounter.turnCount,
            },
          },
        },
      });
    }
    if (
      hit &&
      input.encounter &&
      target.details?.featContext?.immolation?.encounterId === input.encounter.id &&
      (!input.encounter.version ||
        target.details.featContext.immolation.expiresVersion > input.encounter.version)
    ) {
      const rawFire = immolationDamage(target, attack.mode, roll);
      if (rawFire === null) return null;
      if (rawFire > 0) {
        const current = actorAfter?.system === CampaignSystem.Dnd35 ? actorAfter : attacker;
        const combat = current.details?.combat,
          hp = combat?.hitPoints;
        if (!hp || hp.current === undefined || !combat) return null;
        const immune = combat.immunities?.some((x) => ["fire", "fire-damage"].includes(x));
        const resist = Math.max(
          0,
          ...(combat.energyResistance ?? [])
            .filter((x) => ["fire", "fire-damage"].includes(x.typeId))
            .map((x) => x.amount),
        );
        const fire = immune ? 0 : Math.max(0, rawFire - resist);
        const absorbed = Math.min(fire, hp.temporary ?? 0);
        actorAfter = characterSheetSchema.parse({
          ...current,
          details: {
            ...current.details,
            combat: {
              ...combat,
              hitPoints: {
                ...hp,
                current: hp.current - (fire - absorbed),
                temporary: (hp.temporary ?? 0) - absorbed,
              },
            },
          },
        });
      }
    }
    if (diehard) {
      const current = actorAfter?.system === CampaignSystem.Dnd35 ? actorAfter : attacker,
        combat = current.details?.combat,
        h = combat?.hitPoints;
      if (h?.current === undefined || !combat) return null;
      actorAfter = characterSheetSchema.parse({
        ...current,
        details: {
          ...current.details,
          combat: {
            ...combat,
            hitPoints: { ...h, current: h.current - 1, stable: h.current - 1 > -10 },
          },
          featContext: {
            ...current.details?.featContext,
            diehardAction: { encounterId: input.encounter!.id, version: input.encounter!.version! },
          },
        },
      });
    }
    if (!concentration) return null;
    return {
      attackRoll,
      attackBonus: bonus,
      armorClass,
      hit,
      confirmation,
      critical,
      damage,
      ...(sneak ? { sneakAttackDamage: sneak } : {}),
      ...(reductions.length ||
      epicDamageReduction(target) ||
      barbarianDamageReduction(target) ||
      monkDamageReduction(target, tags)
        ? { damageReduced }
        : {}),
      ...(attack.nonlethal ? { nonlethalDamage: nonlethal, remainingNonlethal } : {}),
      temporaryAbsorbed,
      previousHp: hp.current,
      remainingHp,
      remainingTemporary:
        concentration.sheet.system === CampaignSystem.Dnd35
          ? (concentration.sheet.details?.combat?.hitPoints?.temporary ?? remainingTemporary)
          : remainingTemporary,
      targetSheet: hit ? concentration.sheet : target,
      ...(actorAfter ? { attackerSheet: actorAfter } : {}),
      ...(impact && properties?.properties.length ? { weaponImpact: impact } : {}),
      ...(luckyRerolled ? { luckyRerolled: true } : {}),
      ...(aligned ? { alignedAttack: { tag: aligned, extraDamage: alignedDamage } } : {}),
      ...(awesomeResult ? { awesomeBlow: awesomeResult } : {}),
      ...(strike
        ? {
            psychicStrike: {
              dice: strike.dice,
              damage: strikeDamage,
              ability: strike.ability,
              abilityDamage: strike.abilityDamage,
            },
          }
        : {}),
      ...(deathCriticalSaves.length ? { deathCriticalSaves } : {}),
      ...(coupDeGraceSave ? { coupDeGraceSave } : {}),
      ...(concentration.check ? { concentrationCheck: concentration.check } : {}),
    };
  },
};
export function createCombatEngine(plugins: readonly CombatPlugin[]) {
  return {
    attack(pin: RulesetPin, input: Input, roll: Roller): Result | null {
      const plugin = plugins.find(
        (p) =>
          p.pin.system === pin.system &&
          p.pin.rulesetVersion === pin.rulesetVersion &&
          p.pin.sheetVersion === pin.sheetVersion,
      );
      if (!plugin) return null;
      try {
        if (
          input.rangerStep ||
          (input.deepImpact &&
            (input.fullAttack || input.rangerStyle || input.monkFlurryWeapons)) ||
          (input.rangerStyle && (input.lucky || input.defending))
        )
          return null;
        if (input.rangerStyle) {
          const a = characterSheetSchema.safeParse(input.attacker);
          if (
            !a.success ||
            a.data.system !== CampaignSystem.Dnd35 ||
            input.attackIndex !== 0 ||
            input.coupDeGrace ||
            input.monkFlurryWeapons ||
            input.paladinSmite ||
            input.clericSmite
          )
            return null;
          const s = a.data,
            style = [
              ...new Set([
                ...rangerStyleFeats(s),
                ...[
                  "rapid-shot",
                  "manyshot",
                  "improved-precise-shot",
                  "two-weapon-fighting",
                  "improved-two-weapon-fighting",
                  "greater-two-weapon-fighting",
                ].filter(
                  (f) =>
                    fighterHasFeat(s, f) &&
                    (!verifiedFighter(s) || fighterFeatEligibility(s, f).status === "met"),
                ),
              ]),
            ],
            profiles = [
              ...(s.details?.combat?.attacks ?? []),
              ...["mind-blade", "mind-blade-offhand"].flatMap((id) => {
                const x = soulknifeAttackProfile(s, id);
                return x ? [x] : [];
              }),
            ],
            p = profiles.find((x) => x.id === input.attackId),
            bab = s.details?.combat?.baseAttackBonus;
          if (!p || bab === undefined || !p.attackBonuses?.length) return null;
          const first = p.attackBonuses[0];
          if (input.rangerStyle === "manyshot") {
            if (
              !style.includes("manyshot") ||
              input.fullAttack ||
              p.mode !== "ranged" ||
              p.rangeKind !== "projectile" ||
              !/\bbow\b|longbow|shortbow/i.test(p.label) ||
              /crossbow/i.test(p.label) ||
              !input.distanceFeet ||
              input.distanceFeet > 30 ||
              bab < 6 ||
              input.rangerOffhandId
            )
              return null;
            const maximum = Math.min(4, 2 + Math.floor((bab - 6) / 5));
            const arrows = input.rangerArrowCount ?? maximum;
            if (arrows < 2 || arrows > maximum || !Number.isInteger(arrows) || input.powerAttack)
              return null;
            return plugin.attack(
              {
                ...input,
                rangerStyle: undefined,
                rangerStep: {
                  attackId: p.id,
                  attackBonus: first - 2 * arrows,
                  damageScale: arrows,
                },
              },
              roll,
            );
          }
          if (!input.fullAttack || input.rangerArrowCount !== undefined) return null;
          const iterative = Array.from(
            { length: Math.min(4, Math.max(1, Math.ceil(bab / 5))) },
            (_, i) => first - i * 5,
          );
          let steps: { attackId: string; attackBonus: number }[];
          if (input.rangerStyle === "rapid-shot") {
            if (!style.includes("rapid-shot") || p.mode !== "ranged" || input.rangerOffhandId)
              return null;
            steps = [first, ...iterative].map((n) => ({ attackId: p.id, attackBonus: n - 2 }));
          } else {
            const off = profiles.find((x) => x.id === input.rangerOffhandId);
            if (
              !style.includes("two-weapon-fighting") ||
              p.mode !== "melee" ||
              !off ||
              off.id === p.id ||
              off.mode !== "melee" ||
              !off.attackBonuses?.length ||
              !["light", "one-handed"].includes(off.wielding ?? "") ||
              !["light", "one-handed"].includes(p.wielding ?? "")
            )
              return null;
            const count = style.includes("greater-two-weapon-fighting")
              ? 3
              : style.includes("improved-two-weapon-fighting")
                ? 2
                : 1;
            const penalty = off.wielding === "light" ? 2 : 4;
            steps = [
              ...iterative.map((n) => ({ attackId: p.id, attackBonus: n - penalty })),
              ...Array.from({ length: count }, (_, i) => ({
                attackId: off.id,
                attackBonus: off.attackBonuses![0] - penalty - i * 5,
              })),
            ];
          }
          if (blindingSpeedActive(s)) steps.push({ ...steps[0] });
          let target = input.target,
            attacker: unknown = input.attacker,
            final: Result | null = null;
          const results: Omit<Result, "targetSheet" | "fullAttack">[] = [];
          for (const step of steps) {
            final = plugin.attack(
              {
                ...input,
                fullAttack: undefined,
                rangerStyle: undefined,
                rangerStep: step,
                attackId: step.attackId,
                attackIndex: 0,
                attacker,
                target,
              },
              roll,
            );
            if (!final) return null;
            const { targetSheet, attackerSheet, fullAttack: _nested, ...out } = final;
            if (attackerSheet) attacker = attackerSheet;
            results.push(out);
            target = targetSheet;
            if (final.remainingHp <= -10) break;
          }
          if (!final) return null;
          return {
            ...final,
            fullAttack: results,
            ...(attacker !== input.attacker ? { attackerSheet: attacker as CharacterSheet } : {}),
            damage: results.reduce((n, x) => n + x.damage, 0),
            previousHp: results[0].previousHp,
            temporaryAbsorbed: results.reduce((n, x) => n + x.temporaryAbsorbed, 0),
            hit: results.some((x) => x.hit),
            ...(results.some((x) => x.nonlethalDamage !== undefined)
              ? { nonlethalDamage: results.reduce((n, x) => n + (x.nonlethalDamage ?? 0), 0) }
              : {}),
            ...(results.some((x) => x.damageReduced !== undefined)
              ? { damageReduced: results.reduce((n, x) => n + (x.damageReduced ?? 0), 0) }
              : {}),
          };
        }
        if (!input.fullAttack) return input.monkFlurryWeapons ? null : plugin.attack(input, roll);
        if (input.coupDeGrace) return null;
        const actor = characterSheetSchema.safeParse(input.attacker);
        if (
          !actor.success ||
          actor.data.system !== CampaignSystem.Dnd35 ||
          input.attackIndex !== 0 ||
          diehardConscious(actor.data)
        )
          return null;
        const mindProfile = soulknifeAttackProfile(actor.data, input.attackId);
        const monkProfile = monkAttackProfile(actor.data, input.attackId);
        const count = (
          mindProfile ??
          monkProfile ??
          actor.data.details?.combat?.attacks?.find((a) => a.id === input.attackId)
        )?.attackBonuses?.length;
        if (!count || (count < 2 && !blindingSpeedActive(actor.data)) || count > 5) return null;
        const combat = actor.data.details?.combat;
        const profile =
          mindProfile ?? monkProfile ?? combat?.attacks?.find((a) => a.id === input.attackId);
        const bab = combat?.baseAttackBonus;
        if (
          bab === undefined ||
          !profile ||
          !["melee", "ranged"].includes(profile.mode) ||
          (!monkProfile &&
            (count !== Math.min(4, Math.max(1, Math.ceil(bab / 5))) ||
              !profile.attackBonuses?.every(
                (bonus, i) => bonus === profile.attackBonuses![0] - 5 * i,
              )))
        )
          return null;
        const mixed = input.monkFlurryWeapons;
        if (
          mixed &&
          (!input.attackId.startsWith("monk-flurry") ||
            mixed.length !== count ||
            mixed.some(
              (id, i) =>
                actor.data.system !== CampaignSystem.Dnd35 ||
                !monkMixedFlurryProfile(actor.data, id, i),
            ))
        )
          return null;
        let target = input.target;
        let attacker: unknown = input.attacker;
        const results: Omit<Result, "targetSheet" | "fullAttack">[] = [];
        let final: Result | null = null;
        for (let i = 0; i < count + Number(blindingSpeedActive(actor.data)); i++) {
          const step = plugin.attack(
            {
              ...input,
              fullAttack: undefined,
              monkFlurryStep:
                input.attackId.startsWith("monk-flurry") && verifiedMonk(actor.data)
                  ? true
                  : undefined,
              ...(mixed
                ? { attackId: mixed[i === count ? 0 : i], monkMixedIndex: i === count ? 0 : i }
                : {}),
              attackIndex: mixed || i === count ? 0 : i,
              attacker,
              target,
              ...(i > 0 ? { lucky: undefined } : {}),
            },
            roll,
          );
          if (!step) return null;
          const { targetSheet, attackerSheet, fullAttack: _nested, ...out } = step;
          if (attackerSheet) {
            attacker = attackerSheet;
            if (
              input.attackId === "mind-blade-throw" &&
              attackerSheet.system === CampaignSystem.Dnd35 &&
              attackerSheet.details?.soulknife &&
              i + 1 < count &&
              step.remainingHp > -10
            )
              attacker = characterSheetSchema.parse({
                ...attackerSheet,
                details: {
                  ...attackerSheet.details,
                  soulknife: { ...attackerSheet.details.soulknife, manifested: true },
                },
              });
          }
          results.push(out);
          final = step;
          target = targetSheet;
          if (step.remainingHp <= -10) break;
        }
        if (!final) return null;
        return {
          ...final,
          attackRoll: results[0].attackRoll,
          attackBonus: results[0].attackBonus,
          hit: results.some((r) => r.hit),
          critical: results.some((r) => r.critical),
          confirmation: results.find((r) => r.confirmation !== null)?.confirmation ?? null,
          damage: results.reduce((sum, r) => sum + r.damage, 0),
          ...(results.some((r) => r.damageReduced !== undefined)
            ? { damageReduced: results.reduce((sum, r) => sum + (r.damageReduced ?? 0), 0) }
            : {}),
          ...(results.some((r) => r.nonlethalDamage !== undefined)
            ? { nonlethalDamage: results.reduce((sum, r) => sum + (r.nonlethalDamage ?? 0), 0) }
            : {}),
          temporaryAbsorbed: results.reduce((sum, r) => sum + r.temporaryAbsorbed, 0),
          previousHp: results[0].previousHp,
          fullAttack: results,
          ...(attacker !== input.attacker ? { attackerSheet: attacker as CharacterSheet } : {}),
        };
      } catch {
        return null;
      }
    },
  };
}
export const campaignCombatEngine = createCombatEngine([classicCombat]);
