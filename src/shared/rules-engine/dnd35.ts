import { expertiseDodge, opportunityAllowance } from "./dnd35-feat-fifth-sixth";
import { bulwarkDefense } from "./dnd35-feat-fourth-ten";
import { blindingSpeedActive, blindsightRange } from "./dnd35-feat-third-ten";
import { armorSkinBonus } from "./dnd35-feat-next-ten";
import { nonproficientArmorPenalty, abilityFocusBonus } from "./dnd35-feat-first-ten";
import { verifiedWilder, wilderProfile } from "./dnd35-wilder";
import { verifiedSoulknife, soulknifeProfile, soulknifeSpeedBonus } from "./dnd35-soulknife";
import { verifiedPsychicWarrior, psychicWarriorProfile } from "./dnd35-psychic-warrior";
import { psicrystalBonuses } from "./dnd35-psion";
import { verifiedWizard, wizardProfile } from "./dnd35-wizard";
import {
  verifiedSorcerer,
  sorcererProfile,
  sorcererFamiliarProfile,
  sorcererFamiliar,
  familiarMasterBonus,
} from "./dnd35-sorcerer";
import { verifiedFighter, fighterProfile } from "./dnd35-fighter";
import { verifiedRanger, rangerStyleFeats, rangerProfile } from "./dnd35-ranger";
import {
  paladinGrace,
  activePaladin,
  paladinProfile,
  paladinCharisma,
  paladinMountActive,
  paladinMountStats,
} from "./dnd35-paladin";
import {
  monkArmorBonus,
  monkSpeedBonus,
  verifiedMonk,
  monkProfile,
  monkSpellResistance,
} from "./dnd35-monk";
import { verifiedDruid, druidProfile } from "./dnd35-druid";
import {
  clericAura,
  clericTurningLimit,
  verifiedCleric,
  clericStrengthBonus,
} from "./dnd35-cleric";
import { bardEffectModifiers, bardKnowledgeBonus } from "./dnd35-bard";
import {
  barbarianRage,
  barbarianAbilityBonus,
  barbarianFastMovement,
  barbarianUncannyDodge,
  barbarianTrapSense,
  barbarianDamageReduction,
  verifiedBarbarian,
} from "./dnd35-barbarian";
import {
  campaignProgressionEngine,
  classicProgressionPin,
  classicRecordedLevel,
} from "./dnd35-progression";
import { classicConditionState } from "./dnd35-conditions";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { classicSkill, classicSkillStatistics } from "./dnd35-skills";
import { classicFeatBonuses } from "./dnd35-feats";
import { statistic, type RulesetPlugin, type RuleStatistic } from "./engine";

const abilities = ["str", "dex", "con", "int", "wis", "cha"] as const;
type Ability = (typeof abilities)[number];
const sizeModifiers = {
  fine: 8,
  diminutive: 4,
  tiny: 2,
  small: 1,
  medium: 0,
  large: -1,
  huge: -2,
  gargantuan: -4,
  colossal: -8,
} as const;
// Resolve only active, server-backed spell modifiers. Same-type bonuses do not
// stack; penalties of the same type take the worst. Dodge and distinct-source
// circumstance/untyped effects stack. Recorded same-type components count too.
export function classicSpellModifierTotal(
  modifiers: readonly { type: string; amount: number; sourceId?: string }[],
  recorded: Readonly<Record<string, number>>,
) {
  const groups = new Map<string, { positive: number; negative: number }>();
  let total = 0;
  const sourceKeys = new Set<string>();
  for (const m of modifiers) {
    if (["dodge", "circumstance", "untyped"].includes(m.type)) {
      const key = m.type + ":" + (m.sourceId ?? "");
      if (!sourceKeys.has(key)) {
        total += m.amount;
        sourceKeys.add(key);
      }
      continue;
    }
    const group = groups.get(m.type) ?? {
      positive: Math.max(0, recorded[m.type] ?? 0),
      negative: Math.min(0, recorded[m.type] ?? 0),
    };
    group.positive = Math.max(group.positive, m.amount);
    group.negative = Math.min(group.negative, m.amount);
    groups.set(m.type, group);
  }
  for (const [type, g] of groups) total += g.positive + g.negative - (recorded[type] ?? 0);
  return total;
}
export const dnd35Rules: RulesetPlugin = {
  pin: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
  evaluate(raw) {
    const parsed = characterSheetSchema.safeParse(raw);
    if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35) return null;
    const sheet = parsed.data;
    const d = sheet.details;
    const state = classicConditionState(sheet);
    const statistics: RuleStatistic[] = [];
    const modifiers = {} as Record<Ability, number>;
    const bulwark = bulwarkDefense(sheet);
    const limitations = [
      "Recorded modifiers are used as supplied. Derived feat bonuses require explicit opt-in; unreviewed prerequisites, class progressions, unreviewed conditional effects are not adjudicated; reviewed spell modifiers stack by type.",
    ];
    for (const a of abilities) {
      const score = state.effectiveAbility(
        a,
        Math.max(
          0,
          sheet.abilityScores[a] +
            barbarianAbilityBonus(sheet, a) +
            (a === "str" ? (bulwark?.str ?? 0) : a === "con" ? (bulwark?.con ?? 0) : 0) +
            (a === "str" ? clericStrengthBonus(sheet) : 0) +
            (d?.abilities?.inherent?.[a] ?? 0) +
            (d?.abilities?.temporary?.[a] ?? 0) -
            (d?.abilities?.damage?.[a] ?? 0) -
            (d?.abilities?.burn?.[a] ?? 0) -
            (d?.abilities?.drain?.[a] ?? 0),
        ),
      );
      modifiers[a] = Math.floor((score - 10) / 2);
      statistics.push(
        statistic("ability." + a + ".effective", { score }),
        statistic("ability." + a + ".modifier", { modifier: modifiers[a] }),
      );
    }
    const progress = campaignProgressionEngine.evaluate(classicProgressionPin, sheet.experience);
    const recorded = classicRecordedLevel(sheet);
    if (progress) {
      statistics.push(
        statistic("advancement.experience", { recorded: progress.experience }),
        statistic("advancement.eligibleLevel", { threshold: progress.level }),
        statistic("advancement.levelMinimumExperience", { threshold: progress.minimumExperience }),
        statistic("advancement.maxLevel", { cap: progress.maxLevel }),
      );
      if (progress.nextExperience !== null && progress.experienceToNext !== null)
        statistics.push(
          statistic("advancement.nextLevelExperience", { threshold: progress.nextExperience }),
          statistic("advancement.experienceToNext", { remaining: progress.experienceToNext }),
        );
      if (recorded)
        statistics.push(
          statistic("advancement.characterLevel", { recorded: recorded.characterLevel }),
          statistic("advancement.effectiveLevel", { recorded: recorded.effectiveLevel }),
          statistic("advancement.levelsAvailable", {
            available: Math.max(0, progress.level - recorded.effectiveLevel),
          }),
        );
    }
    for (const effect of d?.alchemicalEffects ?? []) {
      if (effect.kind === "sunrod")
        statistics.push(
          statistic("light.brightRadius", { feet: effect.amount ?? 30 }),
          statistic("light.shadowyRadius", { feet: effect.areaFeet ?? 60 }),
        );
      if (effect.kind === "smoke")
        statistics.push(statistic("terrain.smokeCube", { feet: effect.areaFeet ?? 10 }));
    }
    if (blindsightRange(sheet))
      statistics.push(statistic("sense.blindsight", { feet: blindsightRange(sheet) }));
    for (const feature of d?.features ?? []) {
      if (feature.specialAttack && feature.specialSave)
        statistics.push(
          statistic("specialAttack." + feature.featureId + ".saveDC", {
            base: feature.specialSave.dc,
            abilityFocus: abilityFocusBonus(sheet, feature.featureId),
          }),
        );
    }
    statistics.push(
      statistic("combat.opportunity-attacks", {
        maximum: opportunityAllowance(sheet, state.has("flat-footed"), state.abilityPenalty("dex")),
      }),
    );
    const c = d?.combat;
    const ac = c?.armorClass;
    if (ac) {
      // Explicit Dexterity component lets a recorded armor cap/condition be
      // represented without assuming a complete equipment catalog.
      const rawDex = Math.floor(
        (Math.max(
          0,
          sheet.abilityScores.dex +
            (d?.abilities?.inherent?.dex ?? 0) +
            (d?.abilities?.temporary?.dex ?? 0) -
            (d?.abilities?.damage?.dex ?? 0) -
            (d?.abilities?.drain?.dex ?? 0),
        ) -
          10) /
          2,
      );
      const adjustedDex =
        ac.dexterity === undefined ? modifiers.dex : ac.dexterity + modifiers.dex - rawDex;
      const dex = state.loseDex ? Math.min(0, adjustedDex) : adjustedDex;
      const size = ac.size ?? sizeModifiers[d?.identity?.size ?? "medium"];
      const shared = {
        base: 10,
        size,
        deflection: ac.deflection ?? 0,
        miscellaneous: ac.miscellaneous ?? 0,
        temporary: ac.temporary ?? 0,
        charge: d?.featContext?.chargeDefense ? -2 : 0,
      };
      const armor = {
        armor: ac.armor ?? 0,
        shield: ac.shield ?? 0,
        natural: (ac.natural ?? 0) + armorSkinBonus(sheet),
      };
      statistics.push(
        statistic("armorClass.normal", {
          ...shared,
          defendingWeapon: d?.defendingWeapon?.amount ?? 0,
          ...armor,
          dexterity: dex,
          dodge: state.loseDex
            ? 0
            : (ac.dodge ?? 0) +
              Number(blindingSpeedActive(sheet)) +
              (bulwark?.dodge ?? 0) +
              expertiseDodge(sheet),
        }),
      );
      statistics.push(
        statistic(
          "armorClass.touch",
          ac.touchOverride === undefined
            ? {
                ...shared,
                defendingWeapon: d?.defendingWeapon?.amount ?? 0,
                dexterity: dex,
                dodge: state.loseDex
                  ? 0
                  : (ac.dodge ?? 0) +
                    Number(blindingSpeedActive(sheet)) +
                    (bulwark?.dodge ?? 0) +
                    expertiseDodge(sheet),
              }
            : { recordedOverride: ac.touchOverride },
        ),
      );
      statistics.push(
        statistic(
          "armorClass.flatFooted",
          ac.flatFootedOverride === undefined
            ? {
                ...shared,
                defendingWeapon: d?.defendingWeapon?.amount ?? 0,
                ...armor,
                dexterity: barbarianUncannyDodge(sheet) ? dex : Math.min(0, dex),
              }
            : { recordedOverride: ac.flatFootedOverride },
        ),
      );
    } else limitations.push("Armor class has no recorded breakdown.");
    for (const [save, a] of [
      ["fortitude", "con"],
      ["reflex", "dex"],
      ["will", "wis"],
    ] as const) {
      const s = c?.savingThrows?.[save];
      if (s?.base !== undefined)
        statistics.push(
          statistic("save." + save, {
            base: s.base,
            divineGrace: paladinGrace(sheet),
            ability:
              s.ability === undefined
                ? modifiers[a]
                : s.ability + Math.floor(barbarianAbilityBonus(sheet, a) / 2),
            racial: s.racial ?? 0,
            equipment: s.equipment ?? 0,
            resistance: Math.max(s.resistance ?? 0, bulwark?.resistance ?? 0),
            miscellaneous: s.miscellaneous ?? 0,
            temporary: s.temporary ?? 0,
          }),
        );
    }
    if (verifiedBarbarian(sheet) && c?.savingThrows?.reflex?.base !== undefined) {
      const s = c.savingThrows.reflex;
      statistics.push(
        statistic("save.reflex-trap", {
          base: s.base ?? 0,
          ability: s.ability ?? modifiers.dex,
          racial: s.racial ?? 0,
          equipment: s.equipment ?? 0,
          resistance: Math.max(s.resistance ?? 0, bulwark?.resistance ?? 0),
          miscellaneous: s.miscellaneous ?? 0,
          temporary: s.temporary ?? 0,
          trapSense: barbarianTrapSense(sheet),
        }),
      );
    }
    if (c?.initiative) {
      const i = c.initiative;
      statistics.push(
        statistic("initiative", {
          base: i.base ?? 0,
          ability: i.ability ?? modifiers.dex,
          racial: i.racial ?? 0,
          equipment: i.equipment ?? 0,
          resistance: i.resistance ?? 0,
          miscellaneous: i.miscellaneous ?? 0,
          temporary: i.temporary ?? 0,
        }),
      );
    }
    if (c?.baseAttackBonus !== undefined) {
      const size = sizeModifiers[d?.identity?.size ?? "medium"];
      statistics.push(
        statistic("attack.melee", {
          base: c.baseAttackBonus,
          ability: modifiers.str,
          size,
          miscellaneous: c.meleeMisc ?? 0,
        }),
      );
      statistics.push(
        statistic("attack.ranged", {
          base: c.baseAttackBonus,
          ability: modifiers.dex,
          size,
          miscellaneous: c.rangedMisc ?? 0,
        }),
      );
      if (c.grappleModifier !== undefined)
        statistics.push(statistic("attack.grapple", { recorded: c.grappleModifier }));
    }
    // Only calculate a skill when the record names its key ability. No
    // inference from an unverified catalog ID or arbitrary text.
    if (d?.skillRulesMode === "core-class")
      statistics.push(...classicSkillStatistics(sheet, modifiers));
    else
      for (const skill of sheet.skillRankHalves) {
        const extra = d?.skills?.modifiers?.find((x) => x.skillId === skill.skillId);
        if (!extra?.ability) continue;
        statistics.push(
          statistic("skill." + skill.skillId, {
            ranks: Math.floor(skill.halves / 2),
            ability: modifiers[extra.ability],
            miscellaneous: extra.miscellaneous ?? 0,
            temporary: extra.temporary ?? 0,
            armorCheckPenalty: Math.min(
              extra.armorCheckPenalty ?? 0,
              ["str", "dex"].includes(extra.ability) ? nonproficientArmorPenalty(sheet) : 0,
            ),
          }),
        );
      }
    if (d?.combat?.speed?.land !== undefined)
      statistics.push(
        statistic("movement.land", {
          feet: Math.floor(
            ((d.combat.speed.land +
              barbarianFastMovement(sheet) +
              monkSpeedBonus(sheet) +
              soulknifeSpeedBonus(sheet) +
              (blindingSpeedActive(sheet) ? Math.min(30, d.combat.speed.land) : 0)) *
              state.speedPercent) /
              100,
          ),
        }),
      );
    const sorcerer = verifiedSorcerer(sheet);
    if (sorcerer) {
      const p = sorcererProfile(sorcerer.level)!;
      p.known.forEach((n, k) =>
        statistics.push(
          statistic("sorcerer.known.remaining." + k, {
            remaining: Math.max(
              0,
              n -
                (d?.spellcasting
                  ?.find((x) => x.sourceId === "sorcerer")
                  ?.spells?.filter((x) => x.level === k && x.known).length ?? 0),
            ),
          }),
        ),
      );
    }
    const wizard = verifiedWizard(sheet);
    if (wizard) {
      statistics.push(
        statistic("wizard.bonus-feats.remaining", {
          remaining:
            (wizardProfile(wizard.level)?.bonusFeats.length ?? 0) - wizard.bonusChoices.length,
        }),
        statistic("wizard.spellbook.free-choices", {
          remaining: wizard.freeSpells.reduce((n, x) => n + x.remaining, 0),
        }),
      );
    }
    if (sorcerer || wizard) {
      const f = sorcererFamiliar(sheet),
        fp = f && sorcererFamiliarProfile(sheet, f.creatureId);
      if (f && fp)
        statistics.push(
          statistic("familiar.health", { current: f.currentHp }),
          statistic("familiar.intelligence", { score: fp.int }),
          statistic("familiar.spellResistance", { resistance: fp.spellResistance }),
        );
    }
    const sk = verifiedSoulknife(sheet);
    if (sk) {
      const p = soulknifeProfile(sk.level);
      if (p)
        statistics.push(
          statistic("soulknife.blade-enhancement", { enhancement: p.enhancement }),
          statistic("soulknife.psychic-strike-dice", { dice: p.strikeDice }),
          statistic("psionic.power-points", { current: d?.psionics?.currentPowerPoints ?? 0 }),
        );
    }
    const wild = verifiedWilder(sheet);
    const wp = wild && wilderProfile(wild.level, sheet.abilityScores.cha);
    if (wp)
      statistics.push(
        statistic("psionic.power-points", { current: d?.psionics?.currentPowerPoints ?? 0 }),
        statistic("psionic.manifester-level", { level: wp.level }),
        statistic("psionic.save-dc", { base: 10, ability: modifiers.cha }),
        statistic("wilder.wild-surge", { maximum: wp.wildSurge }),
        statistic("wilder.volatile-mind", { cost: wild?.volatileLowered ? 0 : wp.volatileMind }),
      );
    const pw = verifiedPsychicWarrior(sheet);
    if (pw) {
      const p = psychicWarriorProfile(pw.level, sheet.abilityScores.wis);
      if (p)
        statistics.push(
          statistic("psychicWarrior.bonus-feats.remaining", {
            remaining: p.bonusFeats.length - pw.bonusChoices.length,
          }),
          statistic("psionic.power-points", { current: d?.psionics?.currentPowerPoints ?? 0 }),
          statistic("psionic.manifester-level", { level: pw.level }),
          statistic("psionic.save-dc", { base: 10, ability: modifiers.wis }),
        );
    }
    const fighter = verifiedFighter(sheet);
    if (fighter) {
      const p = fighterProfile(fighter.level)!;
      statistics.push(
        statistic("fighter.bonus-feats.remaining", {
          remaining: p.bonusFeats.length - fighter.bonusChoices.length,
        }),
      );
    }
    const ranger = verifiedRanger(sheet);
    if (ranger) {
      statistics.push(
        statistic("skill.wild-empathy", { classBonus: ranger.level, ability: modifiers.cha }),
      );
      const rp = rangerProfile(ranger.level)!;
      statistics.push(statistic("ranger.companion.level", { level: rp.companionLevel }));
      for (const f of rangerStyleFeats(sheet))
        statistics.push(statistic("ranger.style." + f, { active: 1 }));
      for (const e of ranger.enemies)
        statistics.push(statistic("ranger.enemy." + e.id, { bonus: e.bonus }));
    }
    const paladin = activePaladin(sheet);
    if (paladin) {
      statistics.push(statistic("paladin.aura-good", { level: paladin.level }));
      const mount = paladinMountActive(sheet),
        mp = mount && paladinMountStats(paladin.level, mount.kind);
      if (mount && mp)
        statistics.push(
          statistic("paladin.mount.speed", { feet: mp.speed }),
          statistic("paladin.mount.link", { feet: 5280 }),
          statistic("paladin.mount.health", { current: mount.currentHp }),
        );
      const p = paladinProfile(paladin.level)!;
      statistics.push(
        statistic("paladin.smite.remaining", {
          remaining: Math.max(0, p.smite - paladin.smiteUsed),
        }),
        statistic("paladin.healing.remaining", {
          remaining: Math.max(
            0,
            paladin.level * Math.max(0, paladinCharisma(sheet)) - paladin.healingUsed,
          ),
        }),
      );
    }
    const monk = verifiedMonk(sheet);
    if (monk) {
      const p = monkProfile(monk.level, d?.identity?.size ?? "medium");
      if (p)
        statistics.push(
          statistic("monk.slowFall", { feet: p.slowFall ?? 0 }),
          statistic("monk.spellResistance", { resistance: monkSpellResistance(sheet) }),
          statistic("monk.healing.remaining", {
            remaining: Math.max(0, p.healing - monk.healingUsed),
          }),
        );
    }
    const druid = verifiedDruid(sheet);
    if (druid && !druid.exDruid) {
      const profile = druidProfile(druid.level);
      if (profile)
        statistics.push(
          statistic("druid.wildShape.remaining", {
            remaining: Math.max(0, profile.shapeUses - druid.shapeUsed),
          }),
          statistic("druid.elementalShape.remaining", {
            remaining: Math.max(0, profile.elementalUses - druid.elementalUsed),
          }),
          statistic("skill.wild-empathy", { classBonus: druid.level, ability: modifiers.cha }),
        );
    }
    const cleric = verifiedCleric(sheet);
    if (cleric && !cleric.exCleric) {
      const limit = clericTurningLimit(sheet);
      statistics.push(
        statistic("cleric.turning.maximum", { limit }),
        statistic("cleric.turning.remaining", {
          remaining: Math.max(0, limit - cleric.turningUsed),
        }),
      );
      for (const aura of clericAura(sheet))
        statistics.push(statistic("cleric.aura." + aura, { level: cleric.level }));
    }
    const bardKnowledge = bardKnowledgeBonus(sheet);
    if (bardKnowledge !== null)
      statistics.push(statistic("skill.bardic-knowledge", { classBonus: bardKnowledge }));
    const barbarian = verifiedBarbarian(sheet);
    if (barbarian)
      statistics.push(
        statistic("barbarian.trapSense", { classBonus: barbarianTrapSense(sheet) }),
        statistic("barbarian.damageReduction", { classBonus: barbarianDamageReduction(sheet) }),
      );
    const evaluated = statistics.map((s) =>
      statistic(s.key, {
        ...Object.fromEntries(s.components.map((c) => [c.key, c.value])),
        ...classicFeatBonuses(sheet, s.key),
        ...(blindingSpeedActive(sheet) && (s.key === "save.reflex" || s.key.startsWith("attack."))
          ? { blindingSpeed: 1 }
          : {}),
        ...psicrystalBonuses(sheet, s.key),
        ...(barbarianRage(sheet) && s.key.startsWith("armorClass.")
          ? { rageArmorPenalty: -2 }
          : {}),
        ...((d?.artificer?.sockets ?? []).some(
          (x) =>
            x.statistic === s.key &&
            x.expiresDay > (d?.artificer?.workshopDay ?? 0) &&
            d?.equipment?.equipped?.some((eq) => eq.inventoryEntryId === x.inventoryEntryId),
        ) &&
        !(d?.conditions ?? []).some(
          (c) => c.spellModifier?.statistic === s.key && c.spellModifier.amount > 0,
        ) &&
        !s.components.some(
          (c) => ["equipment", "enhancement", "temporary"].includes(c.key) && c.value > 0,
        )
          ? { artificerSocket: 1 }
          : {}),
        ...(s.key.startsWith("armorClass.")
          ? {
              monkDefense: monkArmorBonus(
                sheet,
                modifiers.wis,
                state.helpless || state.has("pinned", "paralyzed", "petrified"),
              ),
            }
          : {}),
        ...((): Record<string, number> => {
          if (s.key.startsWith("save."))
            return state.penalty ? { conditionPenalty: -state.penalty } : {};
          if (s.key.startsWith("attack."))
            return {
              ...(state.attackPenalty ? { conditionPenalty: state.attackPenalty } : {}),
              ...(nonproficientArmorPenalty(sheet)
                ? { nonproficientArmor: nonproficientArmorPenalty(sheet) }
                : {}),
            };
          if (s.key === "initiative")
            return state.initiativePenalty ? { conditionPenalty: state.initiativePenalty } : {};
          if (s.key.startsWith("armorClass."))
            return state.acPenalty ? { conditionPenalty: state.acPenalty } : {};
          if (s.key.startsWith("skill.")) {
            const id = s.key.slice(6),
              ability =
                classicSkill(id)?.ability ??
                d?.skills?.modifiers?.find((x) => x.skillId === id)?.ability;
            const p = state.skillPenalty(id, ability ?? undefined);
            return {
              ...(p ? { conditionPenalty: p } : {}),
              ...(!state.canCheck(id) ? { conditionCheckBlocked: 0 } : {}),
            };
          }
          if (s.key.startsWith("ability.") && s.key.endsWith(".modifier"))
            return {
              ...(state.penalty ? { ["abilityCheckPenalty:" + state.penalty]: 0 } : {}),
              ...(!state.canCheck("") ? { conditionCheckBlocked: 0 } : {}),
            };
          return {};
        })(),
        ...((): Record<string, number> => {
          const familiar = familiarMasterBonus(sheet, s.key);
          return familiar ? { familiarBonus: familiar } : {};
        })(),
        ...((): Record<string, number> => {
          const spellActive = (d?.conditions ?? []).flatMap((c) =>
            (c.spellModifier?.statistic === s.key ||
              (s.key === "save.reflex-trap" && c.spellModifier?.statistic === "save.reflex")) &&
            c.spellEncounterId &&
            !(c.sourceId === "srd35-power-precognition-defensive" && state.loseDex) &&
            c.spellExpiresRound !== undefined
              ? [{ ...c.spellModifier, sourceId: c.sourceId }]
              : [],
          );
          const itemActive = (d?.wondrousEnchantments ?? []).flatMap((e) =>
            d?.equipment?.equipped?.some((x) => x.inventoryEntryId === e.inventoryEntryId)
              ? e.effects
                  .filter((x) => x.statistic === s.key)
                  .map((x) => ({ ...x, sourceId: e.id }))
              : [],
          );
          const rage = barbarianRage(sheet);
          const active = [
            ...spellActive,
            ...itemActive,
            ...bardEffectModifiers(sheet, s.key),
            ...(rage && s.key === "save.will"
              ? [{ type: "morale", amount: rage.willBonus, sourceId: "barbarian-rage" }]
              : []),
          ];
          return active.length
            ? {
                spellModifiers: classicSpellModifierTotal(
                  active,
                  Object.fromEntries(s.components.map((c) => [c.key, c.value])),
                ),
              }
            : {};
        })(),
      }),
    );
    const normal = evaluated.find((x) => x.key === "armorClass.normal"),
      touch = evaluated.find((x) => x.key === "armorClass.touch");
    if (wp?.eludeTouch && normal && touch) {
      const bonus = Math.max(0, Math.min(modifiers.cha, normal.value - touch.value));
      if (bonus)
        evaluated[evaluated.indexOf(touch)] = statistic(touch.key, {
          ...Object.fromEntries(touch.components.map((x) => [x.key, x.value])),
          eludeTouch: bonus,
        });
    }
    return { statistics: evaluated, limitations };
  },
};
