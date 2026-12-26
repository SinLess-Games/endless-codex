import { concentrationAfterDamage } from "./concentration";
import { updateClassicAffliction } from "./dnd35-afflictions";
import { familiarPointSchema } from "@/shared/schemas/dnd35-sorcerer";
import {
  familiarOwnerState,
  familiarOwner,
  sorcererFamiliar,
  sorcererFamiliarProfile,
  familiarNaturalRoutine,
  familiarGridDistance,
} from "./dnd35-sorcerer";
import { companionCombatProfile } from "./dnd35-companion-combat";
import { verifiedRanger } from "./dnd35-ranger";
import { activePaladin, paladinMountActive, paladinMountStats } from "./dnd35-paladin";
import { verifiedDruid, druidCompanionProfile } from "./dnd35-druid";
import { barbarianDamageReduction } from "./dnd35-barbarian";
import { campaignCombatEngine } from "./combat-engine";
import { verifiedArtificer } from "@/shared/rules-engine/original/artificer-runtime";
import { z } from "zod";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { campaignRulesEngine } from "./index";
export const summonActionSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  casterId: z.string().min(1).max(128),
  casterRevision: z.number().int().positive(),
  targetId: z.string().min(1).max(128),
  targetRevision: z.number().int().positive(),
  summonId: z.uuid(),
  fullNaturalAttack: z.literal(true).optional(),
  craftedCommand: z
    .strictObject({
      ownerDistanceFeet: z.number().int().min(0).max(60),
      targetDistanceFeet: z.number().int().min(0).max(10),
      canSeeAndHear: z.literal(true),
      hasteDay: z.number().int().positive().optional(),
      dispel: z.literal(true).optional(),
      dispelTargets: z
        .array(
          z.strictObject({
            characterId: z.string().min(1).max(128),
            revision: z.number().int().positive(),
            distanceFeet: z.number().int().min(0).max(30),
          }),
        )
        .max(32)
        .optional(),
    })
    .optional(),
  astralSmite: z.literal(true).optional(),
  astralPowerAttack: z.number().int().min(1).max(19).optional(),
  astralBullRush: z
    .strictObject({ pushFeet: z.number().int().min(5).max(100).multipleOf(5) })
    .optional(),
  astralGrab: z.literal(true).optional(),
  astralGrapple: z.enum(["damage", "release", "escape"]).optional(),
  astralTrampleReactionAttackId: z.string().min(1).max(128).optional(),
  astralTrample: z.array(familiarPointSchema).min(1).max(40).optional(),
  astralSpring: z
    .strictObject({
      approach: z.array(familiarPointSchema).min(1).max(40),
      retreat: z.array(familiarPointSchema).min(1).max(40),
    })
    .optional(),
  astralTrip: z.literal(true).optional(),
  astralCharge: z.literal(true).optional(),
  astralConcussion: z.literal(true).optional(),
  astralEnergyBolt: z.literal(true).optional(),
  astralMultiMode: z.enum(["energy-bolt", "whirlwind", "cleave", "trample"]).optional(),
  astralAdditionalTargets: z
    .array(
      z.strictObject({
        characterId: z.string().min(1).max(128),
        revision: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(32)
    .optional(),
  astralSoleLineTarget: z.literal(true).optional(),
  astralDistanceFeet: z.number().int().min(0).max(1000).optional(),
  astralVisible: z.literal(true).optional(),
  familiarTargetPosition: familiarPointSchema.optional(),
  naturalOption: z.number().int().min(0).max(4).optional(),
  encounterId: z.uuid(),
  encounterVersion: z.number().int().positive(),
});
const simpleAttack = z.strictObject({
  label: z.string(),
  bonus: z.number().int(),
  damage: z.string(),
});
export function resolveSummonAttack(
  raw: unknown,
  target: unknown,
  creature: unknown,
  command: unknown,
  round: number,
  roll: (sides: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(target),
    c = d20EntitySchema.safeParse(creature),
    d = summonActionSchema.safeParse(command);
  if (
    !a.success ||
    !t.success ||
    !c.success ||
    !d.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    t.data.system !== CampaignSystem.Dnd35 ||
    c.data.kind !== "creature" ||
    d.data.casterId === d.data.targetId
  )
    return null;
  const s = a.data.details?.summonedCreatures?.find((x) => x.summonId === d.data.summonId);
  if (
    !s ||
    s.encounterId !== d.data.encounterId ||
    s.readyVersion !== undefined ||
    s.expiresRound <= round ||
    s.lastActedVersion === d.data.encounterVersion ||
    s.creatureId !== c.data.id ||
    s.creatureRevision !== c.data.revision ||
    !s.hitPoints ||
    s.quantity !== 1
  )
    return null;
  const src = z.object({ attack: simpleAttack }).safeParse(c.data.extension?.srd35Source);
  if (!src.success) return null;
  const m = /^(\d{1,2})d(\d{1,2})([+-]\d{1,3})?$/.exec(src.data.attack.damage);
  const hp = t.data.details?.combat?.hitPoints,
    combat = t.data.details?.combat;
  if (
    !m ||
    !hp ||
    hp.current === undefined ||
    hp.current <= -10 ||
    !combat ||
    combat.damageReduction?.length ||
    combat.physicalDamageReduction?.length ||
    combat.immunities?.length ||
    t.data.details?.conditions?.length ||
    combat.concentration
  )
    return null;
  const ac = campaignRulesEngine
    .evaluate(c.data.ruleset, t.data)
    ?.statistics.find((x) => x.key === "armorClass.normal")?.value;
  if (ac === undefined) return null;
  const die = (sides: number) => {
    const n = roll(sides);
    if (!Number.isInteger(n) || n < 1 || n > sides) throw Error("Invalid summon die");
    return n;
  };
  const n = die(20),
    hit =
      n === 20 || (n !== 1 && n + src.data.attack.bonus + (s.augmentation?.attackBonus ?? 0) >= ac);
  const critical =
    hit && n === 20
      ? (() => {
          const k = die(20);
          return (
            k === 20 ||
            (k !== 1 && k + src.data.attack.bonus + (s.augmentation?.attackBonus ?? 0) >= ac)
          );
        })()
      : false;
  let amount = 0;
  if (hit)
    for (let i = 0; i < (critical ? 2 : 1); i++) {
      let v = Number(m[3] ?? 0) + (s.augmentation?.damageBonus ?? 0);
      for (let j = 0; j < Number(m[1]); j++) v += die(Number(m[2]));
      amount += Math.max(1, v);
    }
  amount = Math.max(0, amount - barbarianDamageReduction(t.data));
  const temp = Math.min(hp.temporary ?? 0, amount),
    remainingHp = hp.current - (amount - temp);
  const casterSheet = characterSheetSchema.parse({
    ...a.data,
    details: {
      ...a.data.details,
      summonedCreatures: a.data.details?.summonedCreatures?.map((x) =>
        x === s ? { ...x, lastActedVersion: d.data.encounterVersion } : x,
      ),
    },
  });
  const targetSheet = characterSheetSchema.parse({
    ...t.data,
    details: {
      ...t.data.details,
      combat: {
        ...combat,
        hitPoints: {
          ...hp,
          current: remainingHp,
          ...(hp.stable !== undefined && remainingHp < hp.current ? { stable: undefined } : {}),
          temporary: (hp.temporary ?? 0) - temp,
        },
      },
    },
  });
  return { casterSheet, targetSheet, hit, critical, roll: n, damage: amount, remainingHp };
}

// Use the same edition-pinned fantasy combat resolver for the original
// persistent construct. Its saved state, not the caller, supplies the profile.
export function resolveArtificerConstructAttack(
  raw: unknown,
  target: unknown,
  command: unknown,
  roll: (sides: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(target),
    d = summonActionSchema.safeParse(command);
  if (
    !a.success ||
    !t.success ||
    !d.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    t.data.system !== CampaignSystem.Dnd35 ||
    d.data.casterId === d.data.targetId
  )
    return null;
  const state = verifiedArtificer(a.data),
    c = state?.construct;
  if (
    !state ||
    !c ||
    !c.active ||
    c.currentHp <= 0 ||
    c.id !== d.data.summonId ||
    (c.lastEncounterId === d.data.encounterId && c.lastActedVersion === d.data.encounterVersion)
  )
    return null;
  const constructSheet = {
    system: CampaignSystem.Dnd35,
    sheetVersion: 1,
    experience: 0,
    abilityScores: { str: 14, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    skillRankHalves: [],
    details: {
      combat: {
        hitPoints: { current: c.currentHp, maximum: c.maximumHp },
        attacks: [
          {
            id: "construct-strike",
            label: "Construct strike",
            mode: "natural",
            attackBonuses: [6],
            damage: "1d6+2",
            damageType: ["bludgeoning"],
          },
        ],
      },
    },
  };
  const resolved = campaignCombatEngine.attack(
    { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
    { attacker: constructSheet, target: t.data, attackId: "construct-strike", attackIndex: 0 },
    roll,
  );
  if (!resolved) return null;
  const casterSheet = characterSheetSchema.parse({
    ...a.data,
    details: {
      ...a.data.details,
      artificer: {
        ...state,
        construct: {
          ...c,
          lastEncounterId: d.data.encounterId,
          lastActedVersion: d.data.encounterVersion,
        },
      },
    },
  });
  return {
    casterSheet,
    targetSheet: resolved.targetSheet,
    hit: resolved.hit,
    critical: resolved.critical,
    roll: resolved.attackRoll,
    damage: resolved.damage,
    remainingHp: resolved.remainingHp,
  };
}

// A permanent construct uses an owned inventory entry, never an ephemeral summon.
const permanentProfiles: Record<
  string,
  { bonus: number; damage: string; str: number; dex: number; hp: number }
> = {
  "srd35-crafted-clay-golem": { bonus: 14, damage: "2d10+7", str: 25, dex: 9, hp: 90 },
  "srd35-crafted-psion-killer": { bonus: 20, damage: "2d10+10", str: 31, dex: 10, hp: 112 },
};
export function resolveConstructDispelTarget(
  raw: unknown,
  encounterId: string,
  roll: (n: number) => number,
) {
  const parsed = characterSheetSchema.safeParse(raw);
  if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35) return null;
  const target = parsed.data,
    seen = new Map<string, boolean>(),
    checks: { sourceId: string; roll: number; dc: number; success: boolean }[] = [];
  const effects = target.details?.conditions ?? [],
    kept = effects.filter((x) => {
      if (
        !x.sourceId ||
        x.spellEncounterId !== encounterId ||
        x.spellCasterLevel === undefined ||
        x.permanent
      )
        return true;
      if (!seen.has(x.sourceId)) {
        const n = roll(20);
        if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("Invalid dispel die");
        const dc = 11 + x.spellCasterLevel;
        const success = n + 10 >= dc;
        seen.set(x.sourceId, success);
        checks.push({ sourceId: x.sourceId, roll: n, dc, success });
      }
      return !seen.get(x.sourceId);
    });
  const sheet = characterSheetSchema.parse({
    ...target,
    details: { ...target.details, conditions: kept },
  });
  return {
    sheet,
    checks,
    hit: checks.some((x) => x.success),
    remainingHp: target.details?.combat?.hitPoints?.current ?? 0,
  };
}
export function resolveCraftedConstructAttack(
  raw: unknown,
  target: unknown,
  definition: unknown,
  command: unknown,
  roll: (n: number) => number,
  clock?: { round: number; order: { characterId: string }[] },
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(target),
    q = summonActionSchema.safeParse(command),
    e = d20EntitySchema.safeParse(definition);
  if (
    !a.success ||
    !t.success ||
    !q.success ||
    !e.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    t.data.system !== CampaignSystem.Dnd35 ||
    e.data.kind !== "magic-item"
  )
    return null;
  const d = q.data,
    c = a.data.details?.craftedConstructs?.find((x) => x.inventoryEntryId === d.summonId),
    profile = permanentProfiles[e.data.id];
  if (
    !d.craftedCommand ||
    d.casterId === d.targetId ||
    !c ||
    c.itemId !== e.data.id ||
    !profile ||
    c.maximumHp !== profile.hp ||
    c.currentHp <= 0 ||
    c.berserk ||
    e.data.metadata.visibility !== "catalog" ||
    !["construct", "psionic-construct"].includes(e.data.data.category ?? "") ||
    (c.lastEncounterId === d.encounterId && c.lastActedVersion === d.encounterVersion) ||
    d.naturalOption !== undefined
  )
    return null;
  const clay = e.data.id === "srd35-crafted-clay-golem",
    killer = e.data.id === "srd35-crafted-psion-killer";
  const hasteDay = d.craftedCommand.hasteDay;
  if (
    hasteDay !== undefined &&
    (!clay ||
      !clock?.order.length ||
      c.lastEncounterId !== d.encounterId ||
      !(c.combatRounds ?? 0) ||
      hasteDay <= (c.hasteDay ?? 0))
  )
    return null;
  const hasteUntilVersion =
    hasteDay !== undefined
      ? d.encounterVersion + 3 * clock!.order.length
      : c.lastEncounterId === d.encounterId
        ? c.hasteUntilVersion
        : undefined;
  const haste = !!hasteUntilVersion && hasteUntilVersion > d.encounterVersion;
  if (
    d.craftedCommand?.dispel &&
    (!killer || !clock || (c.dispelEncounterId === d.encounterId && c.dispelRound === clock.round))
  )
    return null;
  const rounds = (c.lastEncounterId === d.encounterId ? (c.combatRounds ?? 0) : 0) + 1;
  const berserk = e.data.id === "srd35-crafted-clay-golem" && roll(100) <= rounds;
  const actor = {
    system: CampaignSystem.Dnd35,
    sheetVersion: 1,
    experience: 0,
    abilityScores: { str: profile.str, dex: profile.dex, con: 10, int: 1, wis: 11, cha: 1 },
    skillRankHalves: [],
    details: {
      identity: { creatureTypeId: "construct", size: "large" },
      combat: {
        hitPoints: { current: c.currentHp, maximum: c.maximumHp },
        attacks: [
          {
            id: "slam",
            label: "Slam",
            mode: "natural",
            attackBonuses: [profile.bonus + (haste ? 1 : 0)],
            damage: profile.damage,
            damageType: ["bludgeoning"],
          },
        ],
      },
    },
  };
  let sheet: unknown = t.data;
  const attacks = [];
  if (!berserk)
    for (let i = 0; i < (d.fullNaturalAttack && !c.slowedRounds ? (haste ? 3 : 2) : 1); i++) {
      const hit = campaignCombatEngine.attack(
        { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
        { attacker: actor, target: sheet, attackId: "slam", attackIndex: 0 },
        roll,
      );
      if (!hit) return null;
      attacks.push(hit);
      sheet = hit.targetSheet;
      if (hit.remainingHp <= -10) break;
    }
  const casterSheet = characterSheetSchema.parse({
    ...a.data,
    details: {
      ...a.data.details,
      craftedConstructs: a.data.details?.craftedConstructs?.map((x) =>
        x === c
          ? {
              ...x,
              lastEncounterId: d.encounterId,
              lastActedVersion: d.encounterVersion,
              combatRounds: rounds,
              ...(c.slowedRounds ? { slowedRounds: c.slowedRounds - 1 } : {}),
              ...(c.immobilizedRounds ? { immobilizedRounds: c.immobilizedRounds - 1 } : {}),
              berserk,
              ...(hasteDay !== undefined ? { hasteDay, hasteUntilVersion } : {}),
              ...(d.craftedCommand?.dispel
                ? { dispelEncounterId: d.encounterId, dispelRound: clock!.round }
                : {}),
            }
          : x,
      ),
    },
  });
  let targetSheet = characterSheetSchema.parse(sheet);
  const dispelled = d.craftedCommand?.dispel
    ? resolveConstructDispelTarget(targetSheet, d.encounterId, roll)
    : null;
  if (d.craftedCommand?.dispel && !dispelled) return null;
  if (dispelled) targetSheet = dispelled.sheet;
  const dispelChecks = dispelled?.checks ?? [];
  if (e.data.id === "srd35-crafted-clay-golem" && targetSheet.system === CampaignSystem.Dnd35) {
    const hp = targetSheet.details?.combat?.hitPoints,
      old = t.data.details?.combat?.hitPoints;
    if (
      hp &&
      old &&
      hp.current !== undefined &&
      old.current !== undefined &&
      old.current > hp.current
    ) {
      targetSheet = characterSheetSchema.parse({
        ...targetSheet,
        details: {
          ...targetSheet.details,
          combat: {
            ...targetSheet.details?.combat,
            hitPoints: { ...hp, cursedWound: (old.cursedWound ?? 0) + old.current - hp.current },
          },
        },
      });
    }
  }
  return {
    casterSheet,
    targetSheet,
    hit: attacks.some((x) => x.hit) || dispelChecks.some((x) => x.success),
    critical: attacks.some((x) => x.critical),
    roll: attacks[0]?.attackRoll ?? 0,
    damage: attacks.reduce((n, x) => n + x.damage, 0),
    remainingHp:
      attacks[attacks.length - 1]?.remainingHp ?? t.data.details?.combat?.hitPoints?.current ?? 0,
    berserk,
    ...(d.craftedCommand?.dispel ? { dispelChecks } : {}),
    ...(haste ? { hasteUntilVersion } : {}),
    ...(d.fullNaturalAttack
      ? {
          attacks: attacks.map((x) => ({
            hit: x.hit,
            damage: x.damage,
            critical: x.critical,
            roll: x.attackRoll,
          })),
        }
      : {}),
  };
}

export function resolveDruidCompanionAttack(
  raw: unknown,
  target: unknown,
  command: unknown,
  roll: (sides: number) => number,
  round = 1,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(target),
    q = summonActionSchema.safeParse(command);
  if (
    !a.success ||
    !t.success ||
    !q.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    t.data.system !== CampaignSystem.Dnd35 ||
    q.data.casterId === q.data.targetId
  )
    return null;
  const state = verifiedDruid(a.data),
    ranger = verifiedRanger(a.data),
    paladin = activePaladin(a.data),
    mount = paladinMountActive(a.data),
    sorcerer = familiarOwnerState(a.data),
    owner = familiarOwner(a.data),
    familiar = sorcererFamiliar(a.data),
    c = state?.companion ?? ranger?.companion ?? mount ?? familiar,
    d = q.data;
  if (
    (state ? state.exDruid : !ranger && (!paladin || !mount) && !familiar) ||
    !c ||
    !c.currentHp ||
    c.id !== d.summonId ||
    (c.lastEncounterId === d.encounterId && c.lastActedVersion === d.encounterVersion)
  )
    return null;
  const p = state?.companion
      ? druidCompanionProfile(state.level, state.companion.creatureId, true)
      : ranger?.companion
        ? druidCompanionProfile(Math.floor(ranger.level / 2), ranger.companion.creatureId, true)
        : paladin && mount
          ? paladinMountStats(paladin.level, mount.kind)
          : familiar
            ? sorcererFamiliarProfile(a.data, familiar.creatureId)
            : null,
    attack = p?.attack;
  if (!p) return null;
  const attached = familiar?.attached;
  if (
    familiar &&
    ((attached && (attached.targetId !== d.targetId || attached.encounterId !== d.encounterId)) ||
      (familiar.position &&
        (!d.familiarTargetPosition ||
          familiarGridDistance(familiar.position, d.familiarTargetPosition) > 0)) ||
      (d.fullNaturalAttack &&
        familiar.lastMove?.encounterId === d.encounterId &&
        familiar.lastMove.version === d.encounterVersion &&
        familiar.lastMove.feet > 5))
  )
    return null;
  const natural = ranger?.companion
    ? companionCombatProfile(Math.floor(ranger.level / 2), ranger.companion.creatureId)
    : state?.companion
      ? companionCombatProfile(state.level, state.companion.creatureId)
      : null;
  const attacks = d.fullNaturalAttack
    ? familiar
      ? d.naturalOption === undefined || d.naturalOption === 0
        ? familiarNaturalRoutine(a.data)
        : null
      : natural?.attacks[d.naturalOption ?? 0]
    : attack
      ? [attack]
      : natural?.attacks[0]?.slice(0, 1);
  if (!attacks?.length || (!d.fullNaturalAttack && d.naturalOption !== undefined)) return null;
  const actor = {
    system: CampaignSystem.Dnd35,
    sheetVersion: 1,
    experience: 0,
    abilityScores: { str: p.str, dex: p.dex, con: 10, int: 2, wis: 10, cha: 10 },
    skillRankHalves: [],
    details: {
      conditions: c.sharedEffects
        .filter((e) => e.modifier && e.encounterId === d.encounterId)
        .map((e) => ({
          conditionId: "magic-modifier",
          sourceId: e.spellId,
          spellModifier: e.modifier,
          spellEncounterId: e.encounterId,
          spellExpiresRound: e.expiresRound,
        })),
      combat: {
        hitPoints: { current: c.currentHp, maximum: c.maximumHp, temporary: c.temporaryHp },
        attacks: attacks.map((attack, i) => ({
          id: "companion-" + i,
          label: attack.label,
          mode: "natural",
          attackBonuses: [attack.bonus],
          damage: attack.damage,
          damageType: [
            /bite|gore/i.test(attack.label)
              ? "piercing"
              : /claw|talon/i.test(attack.label)
                ? "slashing"
                : "bludgeoning",
          ],
        })),
      },
    },
  };
  let targetSheet: unknown = t.data,
    resolved: ReturnType<typeof campaignCombatEngine.attack> = null;
  const outcomes = [];
  if (attached && familiar && sorcerer && owner) {
    const hp = t.data.details?.combat?.hitPoints;
    if (
      !hp ||
      hp.current === undefined ||
      hp.current <= -10 ||
      t.data.details?.combat?.damageReduction?.length
    )
      return null;
    const n = roll(3);
    if (!Number.isInteger(n) || n < 1 || n > 3) return null;
    const damage = Math.max(1, n - 4),
      temp = hp.temporary ?? 0,
      absorbed = Math.min(temp, damage);
    const remainingHp = hp.current - damage + absorbed;
    const damaged = characterSheetSchema.parse({
      ...t.data,
      details: {
        ...t.data.details,
        combat: {
          ...t.data.details?.combat,
          hitPoints: { ...hp, current: remainingHp, temporary: temp - absorbed },
        },
      },
    });
    const targetResult = concentrationAfterDamage(damaged, damage, roll);
    if (!targetResult) return null;
    const targetSheet = targetResult.sheet;
    const casterSheet = characterSheetSchema.parse({
      ...a.data,
      details: {
        ...a.data.details,
        [owner]: {
          ...sorcerer,
          familiar: {
            ...familiar,
            lastEncounterId: d.encounterId,
            lastActedVersion: d.encounterVersion,
          },
        },
      },
    });
    return {
      casterSheet,
      targetSheet,
      hit: true,
      critical: false,
      roll: null,
      damage,
      remainingHp,
      attached: true,
    };
  }
  for (let i = 0; i < attacks.length; i++) {
    resolved = campaignCombatEngine.attack(
      { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
      { attacker: actor, target: targetSheet, attackId: "companion-" + i, attackIndex: 0 },
      roll,
    );
    if (!resolved) return null;
    outcomes.push({
      hit: resolved.hit,
      critical: resolved.critical,
      roll: resolved.attackRoll,
      damage: resolved.damage,
    });
    targetSheet = resolved.targetSheet;
    if (resolved.remainingHp <= -10) break;
  }
  if (!resolved) return null;
  const didHit = outcomes.some((x) => x.hit);
  const affliction =
    familiar?.creatureId === "snake-tiny-viper" && didHit && resolved.remainingHp > -10
      ? updateClassicAffliction(
          resolved.targetSheet,
          {
            operationId: d.operationId,
            expectedBranch: d.expectedBranch,
            characterId: d.targetId,
            expectedRevision: d.targetRevision,
            action: "expose",
            afflictionId: d.operationId,
            encounterId: d.encounterId,
            encounterVersion: d.encounterVersion,
            profile: {
              kind: "poison",
              dc: 10,
              initial: { ability: "con", dice: 1, sides: 6 },
              secondary: { ability: "con", dice: 1, sides: 6 },
            },
          },
          { status: "active", encounterId: d.encounterId, version: d.encounterVersion, round },
          roll,
        )
      : null;
  if (
    familiar?.creatureId === "snake-tiny-viper" &&
    didHit &&
    resolved.remainingHp > -10 &&
    !affliction
  )
    return null;
  const casterSheet = characterSheetSchema.parse({
    ...a.data,
    details: {
      ...a.data.details,
      ...(state
        ? {
            druid: {
              ...state,
              companion: {
                ...c,
                lastEncounterId: d.encounterId,
                lastActedVersion: d.encounterVersion,
              },
            },
          }
        : ranger
          ? {
              ranger: {
                ...ranger,
                companion: {
                  ...c,
                  lastEncounterId: d.encounterId,
                  lastActedVersion: d.encounterVersion,
                },
              },
            }
          : familiar && sorcerer && owner
            ? {
                [owner]: {
                  ...sorcerer,
                  familiar: {
                    ...c,
                    ...(familiar.creatureId === "weasel" && didHit && resolved.remainingHp > -10
                      ? { attached: { targetId: d.targetId, encounterId: d.encounterId } }
                      : {}),
                    lastEncounterId: d.encounterId,
                    lastActedVersion: d.encounterVersion,
                  },
                },
              }
            : {
                paladin: {
                  ...paladin,
                  mount: {
                    ...c,
                    lastEncounterId: d.encounterId,
                    lastActedVersion: d.encounterVersion,
                  },
                },
              }),
    },
  });
  return {
    casterSheet,
    targetSheet: affliction?.sheet ?? resolved.targetSheet,
    ...(affliction ? { affliction: { outcome: affliction.outcome, save: affliction.save } } : {}),
    hit: outcomes.some((x) => x.hit),
    critical: resolved.critical,
    roll: resolved.attackRoll,
    damage: outcomes.reduce((n, x) => n + x.damage, 0),
    ...(d.fullNaturalAttack ? { attacks: outcomes } : {}),
    remainingHp: resolved.remainingHp,
  };
}
