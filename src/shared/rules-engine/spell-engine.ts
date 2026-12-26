import {
  dexterousSaveState,
  activeSeventhEighth,
  diehardConscious,
} from "./dnd35-feat-seventh-eighth";
import { augmentSummon, automaticMetamagicRank } from "./dnd35-feat-next-ten";
import { antipsionicMagicBonus, antipsionicDispelDc } from "./dnd35-feat-first-ten";
import {
  familiarOwnerState,
  familiarOwner,
  sorcererFamiliar,
  sorcererFamiliarProfile,
  familiarGridDistance,
} from "./dnd35-sorcerer";
import { rangerEvasion, verifiedRanger } from "./dnd35-ranger";
import {
  activePaladin,
  paladinMountActive,
  paladinMountStats,
  paladinFearDiseaseImmune,
} from "./dnd35-paladin";
import { monkEnchantmentSave, monkEvasion, monkSpellResistance } from "./dnd35-monk";
import { druidMagicAllowed, verifiedDruid, druidCompanionProfile, druidForms } from "./dnd35-druid";
import { clericSpellAllowed, clericCasterBonus, consumeDivineWard } from "./dnd35-cleric";
import { bardSituationalSave } from "./dnd35-bard";
import { barbarianEnchantmentSave } from "./dnd35-barbarian";
import {
  artificerReagentId,
  artificerSource,
  artificerSpellRank,
  verifiedArtificer,
} from "@/shared/rules-engine/original/artificer-runtime";
import { classicConditionState, reviewedClassicCondition } from "./dnd35-conditions";
import { combatCastingBonus } from "./dnd35-feat-fifth-sixth";
import { concentrationAfterDamage } from "@/shared/rules-engine/concentration";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import type { RulesetPin } from "./engine";
import { classicMetamagic } from "./dnd35-metamagic";
import { validateClassicCasting, validWizardSpecialization } from "./dnd35-casting";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
export function grappleCasting(s: Classic, level: number) {
  const pinned = s.details?.conditions?.some((c) => c.conditionId === "pinned");
  if (!pinned && !s.details?.conditions?.some((c) => c.conditionId === "grappling")) return null;
  const freed = {
    ...s,
    details: {
      ...s.details,
      conditions: s.details?.conditions?.filter(
        (c) => !["grappling", "pinned"].includes(c.conditionId),
      ),
    },
  };
  if (!classicConditionState(freed).canCast) return null;
  const concentration = campaignRulesEngine
    .evaluate({ system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 }, freed)
    ?.statistics.find((x) => x.key === "skill.concentration");
  return {
    modifier:
      (concentration?.value ?? 0) + combatCastingBonus(s, pinned ? "cast-pinned" : "cast-grappled"),
    dc: 20 + level,
    pinned: !!pinned,
  };
}
type Roller = (sides: number) => number;
type Input = {
  caster: unknown;
  target: unknown;
  definition: unknown;
  sourceId: string;
  spellId: string;
  spellRevision: number;
  level: number;
  slotLevel?: number;
  specialistSlot?: true;
  metamagicFeatIds?: string[];
  conversionSpellId?: string;
  quickened?: boolean;
  verifiedGrappleCheck?: boolean;
  dexterousSave?: "fortitude" | "will";
  gameMinute?: number;
  companionTarget?: true;
  familiarTouch?: {
    mode: "charge" | "deliver";
    familiarId: string;
    contactConfirmed: true;
    targetPosition?: { x: number; y: number };
  };
  encounterVersion?: number;
  shareCompanion?: { companionId: string; mode: "both" | "companion-only"; distanceFeet: number };
  confirmedDistanceFeet?: number;
  confirmedAreaRadiusFeet?: number;
  verifiedFocusIds?: readonly string[];
  verifiedMaterialIds?: readonly string[];
  verifiedSummon?: {
    id: string;
    revision: number;
    hitPoints?: number;
    hitDice?: number;
    str?: number;
    con?: number;
  };
  summonId?: string;
  summonReadyVersion?: number;
  self: boolean;
  encounterId?: string;
  encounterRound?: number;
  areaTargetCount?: number;
  sharedMagnitude?: number;
};
type Result = {
  casterSheet: CharacterSheet;
  targetSheet: CharacterSheet;
  slotsUsed: number;
  familiarTouch?: {
    familiarId: string;
    mode: "charge" | "deliver";
    holding: boolean;
    hit?: boolean;
  };
  slotLevel?: number;
  domainSlotUsed?: boolean;
  specialistSlotUsed?: boolean;
  healing: number;
  nonlethalHealed?: number;
  previousHp: number;
  remainingHp: number;
  damage?: number;
  temporaryAbsorbed?: number;
  temporaryGranted?: number;
  attackRoll?: number;
  attackHit?: boolean;
  critical?: boolean;
  confirmationRoll?: number;
  resistanceRoll?: number;
  resisted?: boolean;
  disguised?: true;
  dexterousSave?: "fortitude" | "will";
  arcaneFailure?: { roll: number; chance: number; failed: boolean };
  conditionFailure?: {
    condition: "deafened" | "entangled";
    roll: number;
    difficulty: number;
    failed: boolean;
  };
  save?: { roll: number; modifier: number; dc: number; success: boolean };
  appliedConditions?: string[];
  dispelledConditions?: string[];
  summoned?: {
    summonId: string;
    creatureId: string;
    creatureRevision: number;
    quantity: number;
    expiresRound: number;
    readyVersion?: number;
  };
  dispelChecks?: { conditionId: string; roll: number; dc: number; success: boolean }[];
  rawMagnitude?: number;
  sharedCompanion?: {
    companionId: string;
    mode: "both" | "companion-only";
    healing: number;
    remainingHp: number;
    temporaryHp: number;
    effects: string[];
  };
  concentrationCheck?: { roll: number; dc: number; success: boolean };
};
export interface SpellPlugin {
  pin: RulesetPin;
  cast(input: Input, roll: Roller): Result | null;
}
const effect = z.strictObject({
  kind: z.literal("heal-living"),
  count: z.number().int().min(1).max(20),
  sides: z.number().int().min(2).max(100),
  modifier: z.number().int().min(0).max(100),
  casterLevelCap: z.number().int().min(0).max(100),
});
export const classicSpells: SpellPlugin = {
  pin: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
  cast(input, roll) {
    const a = characterSheetSchema.safeParse(input.caster),
      t = characterSheetSchema.safeParse(input.target),
      d = d20EntitySchema.safeParse(input.definition);
    if (
      !a.success ||
      !t.success ||
      !d.success ||
      a.data.system !== CampaignSystem.Dnd35 ||
      t.data.system !== CampaignSystem.Dnd35 ||
      d.data.kind !== "spell" ||
      d.data.id !== input.spellId ||
      d.data.revision !== input.spellRevision ||
      (!d.data.data.spellLists?.length && d.data.data.level !== input.level) ||
      d.data.metadata.visibility !== "catalog" ||
      d.data.ruleset.system !== this.pin.system ||
      d.data.ruleset.rulesetVersion !== this.pin.rulesetVersion ||
      d.data.ruleset.sheetVersion !== this.pin.sheetVersion
    )
      return null;
    const caster = a.data,
      target = t.data,
      sources = caster.details?.spellcasting,
      hp = target.details?.combat?.hitPoints;
    const e = effect.safeParse(d.data.extension?.["dnd35Cast"]);
    const rules = d.data.data;
    const structured = rules.resolution;
    const touch = input.familiarTouch,
      holding = sorcererFamiliar(caster),
      sorcerer = familiarOwnerState(caster),
      owner = familiarOwner(caster),
      charge = touch?.mode === "charge",
      deliver = touch?.mode === "deliver",
      held = holding?.heldTouch;
    if (
      touch &&
      (input.sourceId !== owner ||
        !sorcerer ||
        sorcerer.level < 3 ||
        !holding ||
        holding.id !== touch.familiarId ||
        !!holding.attached ||
        (deliver &&
          holding.position &&
          (!touch.targetPosition ||
            familiarGridDistance(holding.position, touch.targetPosition) > 0)) ||
        touch.contactConfirmed !== true ||
        input.shareCompanion ||
        input.areaTargetCount ||
        input.quickened ||
        input.metamagicFeatIds?.length ||
        input.conversionSpellId ||
        input.slotLevel !== undefined ||
        input.confirmedDistanceFeet !== undefined ||
        !structured ||
        rules.targeting?.mode !== "touch" ||
        structured.effects.length !== 1 ||
        !["damage", "healing", "modifier", "temporary-hit-points", "condition"].includes(
          structured.effects[0].kind,
        ) ||
        (structured.attack && structured.attack !== "melee-touch") ||
        rules.persistence?.mode === "concentration" ||
        (charge && (!input.self || holding.distanceFeet !== 0)) ||
        (deliver &&
          (input.self ||
            !held ||
            held.spellId !== input.spellId ||
            held.spellRevision !== input.spellRevision ||
            held.level !== input.level ||
            (input.encounterId &&
              (!input.encounterVersion ||
                (holding.lastEncounterId === input.encounterId &&
                  holding.lastActedVersion === input.encounterVersion))))))
    )
      return null;
    const componentCosts = deliver ? [] : (rules.casting?.costs ?? []);
    const focuses = (deliver ? [] : (rules.componentRequirements ?? [])).filter(
      (c) => c.kind === "focus" || c.kind === "divine-focus",
    );
    if (
      !deliver &&
      ["focus", "divine-focus"].some(
        (k) => rules.components?.includes(k) && !focuses.some((c) => c.kind === k),
      )
    )
      return null;
    if (
      focuses.some((c) => !("item" in c) || !c.item || !input.verifiedFocusIds?.includes(c.item.id))
    )
      return null;

    if (
      componentCosts.some(
        (c) =>
          c.item &&
          (c.item.ruleset.system !== this.pin.system ||
            c.item.ruleset.rulesetVersion !== this.pin.rulesetVersion ||
            c.item.ruleset.sheetVersion !== this.pin.sheetVersion ||
            focuses.some((f) => "item" in f && f.item?.id === c.item?.id)),
      )
    )
      return null;
    if (
      focuses.some(
        (c) =>
          "item" in c &&
          c.item &&
          (c.item.ruleset.system !== this.pin.system ||
            c.item.ruleset.rulesetVersion !== this.pin.rulesetVersion ||
            c.item.ruleset.sheetVersion !== this.pin.sheetVersion),
      )
    )
      return null;
    const legacy = !structured;
    if (input.areaTargetCount !== undefined && legacy) return null;
    // Reference-only imports never become executable merely by having stat-block data.
    if (d.data.extension?.["srd35Source"] && !structured) return null;
    const grapple = input.verifiedGrappleCheck ? grappleCasting(caster, input.level) : null;
    const casterState = classicConditionState(caster),
      targetState = classicConditionState(target);
    // Reject mechanics not yet implemented. A DM confirms distance and willingness
    // in this first single-target slice; the server owns all dice and state changes.
    if (
      (legacy && (!e.success || casterState.has("deafened", "entangled"))) ||
      !sources ||
      !hp ||
      hp.current === undefined ||
      hp.maximum === undefined ||
      hp.current <= 0 ||
      hp.current > hp.maximum ||
      ((caster.details?.combat?.hitPoints?.current ?? 0) <= 0 && !diehardConscious(caster)) ||
      (!deliver && !casterState.canCast && !grapple) ||
      (!deliver && caster.details?.combat?.concentration) ||
      ((targetState.manualCombat || targetState.unknown.length > 0) &&
        !(input.self && grapple) &&
        !structured?.effects.some(
          (e) => e.kind === "special" && e.mechanic === "targeted-dispel",
        )) ||
      (target.details?.identity?.creatureTypeId !== "humanoid" &&
        !(
          input.companionTarget &&
          ["animal", "magical-beast"].includes(target.details?.identity?.creatureTypeId ?? "")
        )) ||
      (legacy && (target.details?.combat?.spellResistance || target.details?.conditions?.length)) ||
      target.details?.combat?.immunities?.length ||
      target.details?.combat?.vulnerabilities?.length ||
      (legacy &&
        (rules.savingThrow !== "none" ||
          rules.duration !== "instantaneous" ||
          rules.castingTime !== "standard" ||
          rules.range !== "touch" ||
          rules.components?.length ||
          rules.componentRequirements?.length)) ||
      (!legacy &&
        (rules.components?.some(
          (c) => !["verbal", "somatic", "material", "focus", "divine-focus"].includes(c),
        ) ||
          rules.componentRequirements?.some(
            (c) => !["verbal", "somatic", "material", "focus", "divine-focus"].includes(c.kind),
          ) ||
          (!deliver && rules.components?.includes("material") && !componentCosts.length) ||
          (!deliver &&
            rules.componentRequirements?.some((c) => c.kind === "material") &&
            !componentCosts.length))) ||
      d.data.data.effects?.length ||
      d.data.data.prerequisites?.length ||
      (legacy &&
        (rules.casting || rules.targeting || rules.persistence || rules.spellLists?.length)) ||
      d.data.data.grants?.length
    )
      return null;
    const resources = caster.details?.resources ?? [];
    const costTotals = new Map<string, number>();
    for (const cost of componentCosts) {
      if (cost.item) {
        if (!input.verifiedMaterialIds?.includes(cost.item.id)) return null;
      } else costTotals.set(cost.resource, (costTotals.get(cost.resource) ?? 0) + cost.amount);
    }
    for (const [id, amount] of costTotals) {
      const matches = resources.filter((r) => r.id === id);
      if (
        matches.length !== 1 ||
        matches[0].maximum === undefined ||
        matches[0].maximum - (matches[0].used ?? 0) < amount
      )
        return null;
    }
    const matching = sources.filter((s) => s.sourceId === input.sourceId);
    if (matching.length !== 1) return null;
    const source = matching[0];
    if (source.sourceId === "druid" && !druidMagicAllowed(caster, rules.descriptors ?? [], true))
      return null;
    if (source.sourceId === "cleric" && !clericSpellAllowed(caster, rules.descriptors ?? []))
      return null;
    const casterLevel = deliver
      ? held!.casterLevel
      : (source.casterLevel ?? 0) +
        (source.sourceId === "cleric"
          ? clericCasterBonus(caster, rules.school, rules.subschool, rules.descriptors ?? [])
          : 0);
    const original = source.sourceId === artificerSource;
    const alchemy = original && verifiedArtificer(caster)?.discipline === "alchemy";
    if (original && !verifiedArtificer(caster)) return null;
    // Reviewed self-administered extract path; no remote targeting, area,
    // summoning, concentration or transfer into inventory.
    if (
      alchemy &&
      (!input.self ||
        input.areaTargetCount ||
        !input.verifiedMaterialIds?.includes(artificerReagentId) ||
        !structured ||
        !structured.effects.every((e) =>
          ["healing", "temporary-hit-points", "modifier", "condition"].includes(e.kind),
        ) ||
        !["instantaneous", "timed"].includes(rules.persistence?.mode ?? ""))
    )
      return null;
    const slotLevel = input.slotLevel ?? input.level;
    if (!deliver && !validateClassicCasting(caster, source, slotLevel)) return null;
    const conversion = input.conversionSpellId !== undefined;
    const requestedMeta = input.metamagicFeatIds ?? [];
    const chosenSpell: typeof source.spells = deliver
      ? [
          {
            spellId: input.spellId,
            level: input.level,
            known: true,
            prepared: 1,
            expended: 0,
            slotLevel: input.level,
          },
        ]
      : source.spells?.filter((s) =>
          conversion
            ? s.spellId === input.conversionSpellId && (s.slotLevel ?? s.level) === slotLevel
            : s.spellId === input.spellId &&
              s.level === input.level &&
              (input.specialistSlot
                ? !!s.specialistSlot
                : !s.specialistSlot ||
                  !source.spells?.some(
                    (x) =>
                      x.spellId === input.spellId &&
                      x.level === input.level &&
                      (x.slotLevel ?? x.level) === slotLevel &&
                      !x.specialistSlot,
                  )) &&
              (source.castingMode === "spontaneous" || (s.slotLevel ?? s.level) === slotLevel),
        );
    if (chosenSpell?.length !== 1) return null;
    const preparedMeta = chosenSpell[0].metamagicFeatIds ?? [];
    const meta = classicMetamagic(
      caster,
      input.level,
      slotLevel,
      source.castingMode === "prepared"
        ? [
            ...new Set([
              ...preparedMeta,
              ...requestedMeta.filter(
                (id) =>
                  automaticMetamagicRank(caster, id.replace(/^srd35-feat-/, "")) >= input.level,
              ),
            ]),
          ]
        : requestedMeta,
    );
    if (
      !meta ||
      meta.quicken !== (input.quickened === true) ||
      (meta.quicken &&
        ((source.castingMode !== "prepared" && !meta.automatic.includes("quicken-spell")) ||
          conversion ||
          (rules.casting?.action ?? "standard") !== "standard")) ||
      (source.castingMode === "spontaneous" &&
        slotLevel !== input.level &&
        !requestedMeta.length) ||
      (source.castingMode === "prepared" &&
        requestedMeta.length &&
        JSON.stringify(
          [...requestedMeta]
            .filter((id) => !meta.automatic.includes(id.replace(/^srd35-feat-/, "")))
            .sort(),
        ) !==
          JSON.stringify(
            [...preparedMeta]
              .filter((id) => !meta.automatic.includes(id.replace(/^srd35-feat-/, "")))
              .sort(),
          )) ||
      (source.castingMode === "spontaneous" &&
        (input.encounterId || input.areaTargetCount) &&
        requestedMeta.some((id) => !meta.automatic.includes(id.replace(/^srd35-feat-/, "")))) ||
      (source.sourceId === "bard" && meta.silent) ||
      (legacy && (preparedMeta.length || requestedMeta.length)) ||
      (meta.extend && rules.persistence?.mode !== "timed") ||
      ((meta.empower || meta.maximize) &&
        (!structured ||
          !structured.effects.some(
            (e) => "amount" in e && typeof e.amount === "object" && e.amount.kind === "dice",
          ))) ||
      (meta.enlarge && !/^(close|medium|long)\b/i.test(rules.range ?? "")) ||
      (meta.widen &&
        (!rules.targeting?.area ||
          !["burst", "emanation", "spread", "line"].includes(rules.targeting.area.shape))) ||
      (meta.empower && meta.maximize)
    )
      return null;
    if (grapple) {
      if (
        legacy ||
        rules.casting?.action === "full-round" ||
        input.quickened ||
        (grapple.pinned &&
          !meta.silent &&
          (rules.components?.includes("verbal") ||
            rules.componentRequirements?.some((c) => c.kind === "verbal"))) ||
        (!meta.still &&
          (rules.components?.includes("somatic") ||
            rules.componentRequirements?.some((c) => c.kind === "somatic"))) ||
        rules.components?.some((c) => ["material", "focus", "divine-focus"].includes(c)) ||
        rules.componentRequirements?.some((c) =>
          ["material", "focus", "divine-focus"].includes(c.kind),
        )
      )
        return null;
    }
    if (
      conversion &&
      ((source.conversion === "summon-nature-ally"
        ? source.sourceId !== "druid"
        : source.sourceId !== "cleric") ||
        source.tradition !== "divine" ||
        source.castingMode !== "prepared" ||
        !["cure", "inflict", "summon-nature-ally"].includes(source.conversion ?? "") ||
        input.conversionSpellId === input.spellId ||
        !(
          source.conversion === "cure"
            ? /^cure-(light|moderate|serious|critical)-wounds$/
            : source.conversion === "inflict"
              ? /^inflict-(light|moderate|serious|critical)-wounds$/
              : /^summon-nature-?s-ally-[ivx]+$/
        ).test(input.spellId) ||
        chosenSpell[0].domainId ||
        preparedMeta.length ||
        requestedMeta.length ||
        !structured ||
        !structured.effects.every((e) =>
          source.conversion === "cure"
            ? e.kind === "healing"
            : source.conversion === "inflict"
              ? e.kind === "damage" && e.damageType === "negative-energy"
              : e.kind === "summon",
        ))
    )
      return null;
    if (meta.enlarge || input.confirmedDistanceFeet !== undefined) {
      const range = rules.range ?? "";
      const base = /^close\b/i.test(range)
        ? 25 + 5 * Math.floor(casterLevel / 2)
        : /^medium\b/i.test(range)
          ? 100 + 10 * casterLevel
          : /^long\b/i.test(range)
            ? 400 + 40 * casterLevel
            : null;
      if (
        base === null ||
        input.confirmedDistanceFeet === undefined ||
        !Number.isInteger(input.confirmedDistanceFeet) ||
        input.confirmedDistanceFeet < 0 ||
        input.confirmedDistanceFeet > base * (meta.enlarge ? 2 : 1)
      )
        return null;
    }
    if (meta.widen || input.confirmedAreaRadiusFeet !== undefined) {
      const area = rules.targeting?.area;
      if (
        !input.areaTargetCount ||
        !area ||
        area.size.unit !== "feet" ||
        input.confirmedAreaRadiusFeet === undefined ||
        !Number.isInteger(input.confirmedAreaRadiusFeet) ||
        input.confirmedAreaRadiusFeet < 0 ||
        input.confirmedAreaRadiusFeet > area.size.value * (meta.widen ? 2 : 1)
      )
        return null;
    }
    const domainId = chosenSpell?.length === 1 ? chosenSpell[0].domainId : undefined;
    const domainCast = !!domainId;
    if (
      domainCast &&
      (source.sourceId !== "cleric" ||
        source.tradition !== "divine" ||
        source.castingMode !== "prepared" ||
        !source.domains?.includes(domainId) ||
        input.level < 1 ||
        !rules.spellLists?.some(
          (x) => x.source.kind === "domain" && x.source.id === domainId && x.level === input.level,
        ))
    )
      return null;
    if (
      !domainCast &&
      (original
        ? artificerSpellRank(d.data) !== input.level
        : rules.spellLists?.length &&
          !rules.spellLists.some(
            (x) =>
              x.source.kind === "class" &&
              x.source.id === source.sourceId &&
              x.level === input.level,
          ))
    )
      return null;
    if (
      !legacy &&
      (!structured ||
        !rules.targeting ||
        ![
          "self",
          "touch",
          "creature",
          ...(input.areaTargetCount ? ["area", "multiple"] : []),
        ].includes(rules.targeting.mode) ||
        (rules.targeting.mode === "self" && !input.self && !input.companionTarget) ||
        (!input.areaTargetCount &&
          (rules.targeting.area ||
            (rules.targeting.maximumTargets ?? 1) !== 1 ||
            (rules.targeting.minimumTargets ?? 1) > 1)) ||
        (input.areaTargetCount !== undefined &&
          (!["area", "multiple"].includes(rules.targeting.mode) ||
            input.areaTargetCount < (rules.targeting.minimumTargets ?? 1) ||
            input.areaTargetCount > (rules.targeting.maximumTargets ?? 20) ||
            !!structured.attack)) ||
        (!charge &&
          rules.targeting.eligibleCreatureTypes?.length &&
          !rules.targeting.eligibleCreatureTypes.includes(
            target.details?.identity?.creatureTypeId ?? "humanoid",
          )) ||
        (rules.targeting.willing === false && input.self && !charge) ||
        componentCosts.some(
          (c) => !c.resource.startsWith("material-") || c.amount < 1 || c.consumed !== true,
        ) ||
        (rules.casting?.concentration &&
          (!input.self ||
            rules.persistence?.mode !== "concentration" ||
            !!input.areaTargetCount)) ||
        rules.casting?.ritual ||
        ((rules.casting?.action ?? "standard") !== "standard" &&
          !(
            rules.casting?.action === "full-round" &&
            structured.effects.every((e) => e.kind === "summon") &&
            input.summonReadyVersion
          )) ||
        !rules.persistence ||
        !["instantaneous", "timed", "concentration"].includes(rules.persistence.mode) ||
        rules.persistence.repeat ||
        (structured.attack !== undefined &&
          !["melee-touch", "ranged-touch"].includes(structured.attack)) ||
        structured.effects.length !== 1)
    )
      return null;
    if (
      !source.castingMode ||
      !source.ability ||
      !source.casterLevel ||
      !source.slots ||
      !source.spells ||
      (legacy && source.tradition === "arcane" && source.arcaneSpellFailurePercent) ||
      !validWizardSpecialization(source) ||
      source.prohibitedSchools?.includes(d.data.data.school ?? "") ||
      (!original && !d.data.data.traditions?.includes(source.tradition))
    )
      return null;
    const score = deliver
      ? held!.score
      : campaignRulesEngine
          .evaluate(this.pin, caster)
          ?.statistics.find((x) => x.key === "ability." + source.ability + ".effective")?.value;
    if (score === undefined || score < 10 + meta.effectiveLevel) return null;
    const slots = source.slots.filter((s) => s.level === slotLevel),
      spells = chosenSpell;
    if (slots.length !== 1 || spells.length !== 1) return null;
    const slot = slots[0],
      spell = spells[0];
    const specialistCast = !!spell.specialistSlot;
    if (
      specialistCast &&
      (domainCast ||
        conversion ||
        !source.specialization ||
        rules.school !== source.specialization ||
        source.castingMode !== "prepared" ||
        (slot.specialist ?? 0) < 1)
    )
      return null;
    const used = domainCast
      ? (slot.domainUsed ?? 0)
      : specialistCast
        ? (slot.specialistUsed ?? 0)
        : (slot.used ?? 0);
    if (
      (domainCast && ((slot.domain ?? 0) !== 1 || used >= 1)) ||
      (!deliver && specialistCast && used >= (slot.specialist ?? 0)) ||
      (!deliver &&
        !domainCast &&
        !specialistCast &&
        used >= (slot.base ?? 0) + (slot.bonus ?? 0)) ||
      (domainCast && (slotLevel !== input.level || preparedMeta.length || requestedMeta.length))
    )
      return null;
    if (
      !deliver &&
      (source.castingMode === "prepared"
        ? (spell.expended ?? 0) >= (spell.prepared ?? 0)
        : !spell.known)
    )
      return null;
    let nonlethalHealed = 0;
    let remainingHp = hp.current,
      remainingTemporary = hp.temporary ?? 0;
    let rawMagnitude: number | undefined;
    let concentrationState:
      | {
          encounterId: string;
          sourceId: string;
          spellId: string;
          level: number;
          lastMaintainedRound: number;
          maximumRound: number;
          modifier: number;
        }
      | undefined;
    let damage = 0,
      temporaryAbsorbed = 0,
      temporaryGranted = 0;
    let attackRoll: number | undefined, attackHit: boolean | undefined;
    let dexterous: ReturnType<typeof dexterousSaveState> = null;
    if (
      input.dexterousSave &&
      (!input.encounterId ||
        !input.encounterRound ||
        structured?.save?.statistic !== "save." + input.dexterousSave ||
        input.self ||
        input.familiarTouch ||
        input.shareCompanion)
    )
      return null;
    let critical = false,
      confirmationRoll: number | undefined;
    let resistanceRoll: number | undefined, resisted: boolean | undefined;
    let arcaneFailure: Result["arcaneFailure"];
    let conditionFailure: Result["conditionFailure"];
    let save: Result["save"];
    let appliedConditions: string[] | undefined;
    let summoned: Result["summoned"];
    let dispelledConditions: string[] | undefined;
    let dispelChecks: Result["dispelChecks"];
    let nextConditions = target.details?.conditions;
    let wardConsumed = false;
    const checked = (sides: number) => {
      const n = roll(sides);
      if (!Number.isInteger(n) || n < 1 || n > sides) throw Error("Invalid die");
      return n;
    };
    let curseCleared = false;
    const canHeal = () => {
      if (!(hp.cursedWound ?? 0)) return true;
      const success = checked(20) + casterLevel >= 26;
      if (success) curseCleared = true;
      return success;
    };
    if (legacy) {
      if (!e.success) return null;
      let amount = e.data.modifier + Math.min(casterLevel, e.data.casterLevelCap);
      for (let i = 0; i < e.data.count; i++) amount += checked(e.data.sides);
      if (canHeal()) {
        remainingHp = Math.min(hp.maximum, hp.current + amount);
        nonlethalHealed = Math.min(hp.nonlethal ?? 0, amount);
      }
    } else if (structured) {
      const mechanic = structured.effects[0];
      const concentration = rules.persistence?.mode === "concentration";
      const timed = rules.persistence?.mode === "timed" || concentration;
      if (
        concentration &&
        (!input.self ||
          input.areaTargetCount ||
          mechanic.kind !== "temporary-hit-points" ||
          !rules.casting?.concentration)
      )
        return null;
      // Only one typed effect and explicit supported saves. No ongoing damage,
      // summon, concentration, material costs or attack rolls in this slice.
      if (
        ![
          "damage",
          "healing",
          "temporary-hit-points",
          "condition",
          "special",
          "summon",
          "modifier",
        ].includes(mechanic.kind)
      )
        return null;
      if (
        mechanic.kind === "special" &&
        (mechanic.mechanic !== "targeted-dispel" ||
          structured.attack ||
          structured.save ||
          structured.resistance ||
          timed ||
          input.areaTargetCount)
      )
        return null;
      if (
        timed !==
        (mechanic.kind === "condition" ||
          mechanic.kind === "modifier" ||
          mechanic.kind === "temporary-hit-points" ||
          mechanic.kind === "summon")
      )
        return null;
      const baseDuration =
        mechanic.kind === "condition" ||
        mechanic.kind === "modifier" ||
        mechanic.kind === "temporary-hit-points" ||
        mechanic.kind === "summon"
          ? (mechanic.duration ?? rules.persistence?.duration)
          : undefined;
      const duration =
        baseDuration && meta.extend
          ? { ...baseDuration, value: baseDuration.value * 2 }
          : baseDuration;
      if (
        timed &&
        (!input.encounterId ||
          !input.encounterRound ||
          !duration ||
          duration.unit !== "round" ||
          duration.value < 1 ||
          duration.value > 1000)
      )
        return null;
      if (
        mechanic.kind === "modifier" &&
        (![
          "armorClass.normal",
          "armorClass.touch",
          "armorClass.flatFooted",
          "save.fortitude",
          "save.reflex",
          "save.will",
          "initiative",
        ].includes(mechanic.modifier.statistic) ||
          !mechanic.modifier.type ||
          ![
            "armor",
            "shield",
            "natural",
            "deflection",
            "dodge",
            "resistance",
            "morale",
            "luck",
            "competence",
            "insight",
            "sacred",
            "profane",
            "untyped",
            "circumstance",
          ].includes(mechanic.modifier.type) ||
          (mechanic.modifier.statistic !== "armorClass.normal" &&
            ["armor", "shield", "natural"].includes(mechanic.modifier.type)) ||
          (mechanic.modifier.statistic === "armorClass.flatFooted" &&
            mechanic.modifier.type === "dodge"))
      )
        return null;
      if (
        mechanic.kind === "condition" &&
        (mechanic.operation !== "apply" ||
          !reviewedClassicCondition(mechanic.condition.id) ||
          [
            "dead",
            "dying",
            "stable",
            "disabled",
            "energy-drained",
            "ability-damaged",
            "ability-drained",
            "staggered",
          ].includes(mechanic.condition.id))
      )
        return null;
      if (
        mechanic.kind === "temporary-hit-points" &&
        !charge &&
        (remainingTemporary > 0 || target.details?.combat?.temporarySpellHp)
      )
        return null;
      if (
        mechanic.kind === "damage" &&
        (!["acid", "cold", "electricity", "fire", "sonic", "force", "negative-energy"].includes(
          mechanic.damageType,
        ) ||
          (target.details?.combat?.energyResistance?.some(
            (r) => r.typeId === mechanic.damageType,
          ) &&
            !["acid", "cold", "electricity", "fire", "sonic"].includes(mechanic.damageType)))
      )
        return null;
      let factor = 1;
      if (casterState.has("deafened", "entangled") && input.areaTargetCount !== undefined)
        return null;
      if (
        !deliver &&
        casterState.has("deafened") &&
        !meta.silent &&
        (source.sourceId === "bard" ||
          rules.components?.includes("verbal") ||
          rules.componentRequirements?.some((c) => c.kind === "verbal"))
      ) {
        const die = checked(100);
        conditionFailure = { condition: "deafened", roll: die, difficulty: 20, failed: die <= 20 };
        if (conditionFailure.failed) factor = 0;
      }
      if (!deliver && factor > 0 && casterState.has("entangled")) {
        const modifier =
          source.concentrationModifier ??
          campaignRulesEngine
            .evaluate(this.pin, caster)
            ?.statistics.find((x) => x.key === "skill.concentration")?.value;
        if (modifier === undefined) return null;
        const die = checked(20),
          difficulty = 15 + input.level;
        conditionFailure = {
          condition: "entangled",
          roll: die,
          difficulty,
          failed: die + modifier < difficulty,
        };
        if (conditionFailure.failed) factor = 0;
      }
      const chance =
        !deliver &&
        !meta.still &&
        source.tradition === "arcane" &&
        (rules.components?.includes("somatic") ||
          rules.componentRequirements?.some((c) => c.kind === "somatic"))
          ? (source.arcaneSpellFailurePercent ?? 0)
          : 0;
      if (chance > 0 && factor > 0) {
        // One casting attempt per receipt. Area failure needs a single shared
        // percentile roll across all targets; fail closed until supported.
        if (input.areaTargetCount !== undefined) return null;
        const n = checked(100);
        arcaneFailure = { roll: n, chance, failed: n <= chance };
        if (arcaneFailure.failed) factor = 0;
      }
      if (charge) factor = 0;
      if ((structured.attack || (deliver && rules.targeting?.willing === false)) && factor > 0) {
        const stats = campaignRulesEngine.evaluate(this.pin, caster)?.statistics;
        const bonus = deliver
          ? sorcererFamiliarProfile(caster, holding!.creatureId)?.touchAttackBonus
          : stats?.find(
              (x) =>
                x.key === "attack." + (structured.attack === "melee-touch" ? "melee" : "ranged"),
            )?.value;
        const ac = campaignRulesEngine
          .evaluate(this.pin, target)
          ?.statistics.find((x) => x.key === "armorClass.touch")?.value;
        if (bonus === undefined || ac === undefined) return null;
        attackRoll = checked(20);
        attackHit = attackRoll === 20 || (attackRoll !== 1 && attackRoll + bonus >= ac);
        if (!attackHit) factor = 0;
        if (attackHit && attackRoll === 20 && mechanic.kind === "damage") {
          confirmationRoll = checked(20);
          critical =
            confirmationRoll === 20 || (confirmationRoll !== 1 && confirmationRoll + bonus >= ac);
        }
      }
      if (
        factor > 0 &&
        structured.resistance === true &&
        Math.max(
          target.details?.combat?.spellResistance ?? 0,
          target.details?.combat?.powerResistance ?? 0,
          monkSpellResistance(target),
        ) > 0
      ) {
        resistanceRoll = checked(20);
        resisted =
          resistanceRoll +
            casterLevel +
            (deliver ? held!.resistanceBonus : (source.spellResistanceCheck ?? 0)) +
            (target.details?.combat?.powerResistance &&
            target.details.combat.powerResistance >=
              Math.max(target.details.combat.spellResistance ?? 0, monkSpellResistance(target))
              ? antipsionicMagicBonus(caster, target)
              : 0) <
          Math.max(
            target.details?.combat?.spellResistance ?? 0,
            target.details?.combat?.powerResistance ?? 0,
            monkSpellResistance(target),
          );
        if (resisted) factor = 0;
      }
      if (structured.save) {
        const spec = structured.save;
        const success = spec.outcomes.find((o) => o.degree === "success")?.result;
        const failure = spec.outcomes.find((o) => o.degree === "failure")?.result;
        if (
          !["save.fortitude", "save.reflex", "save.will"].includes(spec.statistic) ||
          !success ||
          !["half", "none"].includes(success) ||
          failure !== "full" ||
          spec.outcomes.length !== 2 ||
          (success === "half" && mechanic.kind !== "damage")
        )
          return null;
        if (input.dexterousSave && factor > 0) {
          dexterous = dexterousSaveState(
            target,
            input.dexterousSave,
            input.encounterId!,
            input.encounterRound!,
          );
          if (!dexterous) return null;
        }
        const baseModifier = campaignRulesEngine
          .evaluate(this.pin, target)
          ?.statistics.find((x) => x.key === (dexterous ? "save.reflex" : spec.statistic))?.value;
        if (baseModifier === undefined && !charge) return null;
        const ward = consumeDivineWard(target, input.gameMinute, 0);
        const modifier =
          (baseModifier ?? 0) +
          (factor > 0 ? ward.bonus : 0) +
          monkEnchantmentSave(target, rules.school) +
          (spec.statistic === "save.will" && rules.school === "enchantment"
            ? barbarianEnchantmentSave(target)
            : 0);
        if (factor > 0) {
          wardConsumed = !!target.details?.divineWard && !ward.sheet.details?.divineWard;
          const n = checked(20),
            dc =
              10 +
              meta.effectiveLevel +
              Math.floor((score - 10) / 2) +
              (deliver ? held!.saveBonus : (source.spellSaveDcMisc ?? 0));
          const effectiveModifier = bardSituationalSave(
            target,
            [...(rules.descriptors ?? []), rules.subschool ?? ""],
            modifier,
            n,
          );
          const passed = n === 20 || (n !== 1 && n + effectiveModifier >= dc);
          save = { roll: n, modifier: effectiveModifier, dc, success: passed };
          const evasion =
            spec.statistic === "save.reflex" && success === "half"
              ? Math.max(
                  monkEvasion(target, classicConditionState(target).helpless),
                  rangerEvasion(target, classicConditionState(target).helpless),
                )
              : 0;
          if (passed) factor = success === "half" ? (evasion ? 0 : 0.5) : 0;
          else if (evasion === 2) factor = 0.5;
        }
      }
      if (
        mechanic.kind === "damage" ||
        mechanic.kind === "healing" ||
        mechanic.kind === "temporary-hit-points"
      ) {
        const magnitude = mechanic.amount;
        let amount = 0;
        if (arcaneFailure?.failed) {
          amount = 0;
        } else if (input.sharedMagnitude !== undefined) {
          amount = input.sharedMagnitude;
        } else if (magnitude.kind === "fixed") {
          if (magnitude.value > 10000) return null;
          amount = magnitude.value * (critical ? 2 : 1);
        } else {
          const scaling = magnitude.scaling;
          if (
            scaling &&
            (!["caster-level", "caster-level-minus-one"].includes(scaling.basis) ||
              scaling.maximum === undefined)
          )
            return null;
          const steps = scaling
            ? Math.min(
                scaling.maximum!,
                Math.floor(
                  Math.max(0, casterLevel - (scaling.basis === "caster-level-minus-one" ? 1 : 0)) /
                    scaling.step,
                ),
              )
            : 0;
          const count = magnitude.dice.count + steps * (scaling?.dicePerStep ?? 0);
          if (count > 100 || magnitude.dice.sides > 100) return null;
          amount =
            ((magnitude.dice.modifier ?? 0) + steps * (scaling?.modifierPerStep ?? 0)) *
            (critical ? 2 : 1);
          for (
            let i = 0;
            i < count * (critical ? 2 : 1) && (factor > 0 || input.areaTargetCount !== undefined);
            i++
          )
            amount += meta.maximize ? magnitude.dice.sides : checked(magnitude.dice.sides);
          amount = Math.max(0, amount);
          if (meta.empower) amount = Math.floor(amount * 1.5);
        }
        rawMagnitude = amount;
        amount = Math.floor(amount * factor);
        if (mechanic.kind === "damage") {
          const resistances =
            target.details?.combat?.energyResistance?.filter(
              (r) => r.typeId === mechanic.damageType,
            ) ?? [];
          if (resistances.length > 1) return null;
          damage = Math.max(0, amount - (resistances[0]?.amount ?? 0));
          temporaryAbsorbed = Math.min(remainingTemporary, damage);
          remainingTemporary -= temporaryAbsorbed;
          remainingHp -= damage - temporaryAbsorbed;
        } else if (mechanic.kind === "healing") {
          if (amount > 0 && canHeal()) {
            remainingHp = Math.min(hp.maximum, hp.current + amount);
            nonlethalHealed = Math.min(hp.nonlethal ?? 0, amount);
          }
        } else if (mechanic.kind === "temporary-hit-points") {
          temporaryGranted = amount;
          remainingTemporary += amount;
          if (
            concentration &&
            amount > 0 &&
            input.encounterId &&
            input.encounterRound &&
            duration
          ) {
            if (source.concentrationModifier === undefined) return null;
            concentrationState = {
              encounterId: input.encounterId,
              sourceId: input.sourceId,
              spellId: input.spellId,
              level: input.level,
              lastMaintainedRound: input.encounterRound,
              maximumRound: input.encounterRound + duration.value,
              modifier: source.concentrationModifier,
            };
          }
        }
      }
      if (mechanic.kind === "summon") {
        if (
          !input.self ||
          input.areaTargetCount ||
          !input.encounterId ||
          !input.encounterRound ||
          !input.summonId ||
          !duration ||
          !input.verifiedSummon ||
          input.verifiedSummon.id !== mechanic.creature.id ||
          input.verifiedSummon.revision !== mechanic.creature.revision ||
          mechanic.quantity > 10 ||
          (caster.details?.summonedCreatures?.length ?? 0) >= 20 ||
          structured.attack ||
          structured.save ||
          structured.resistance ||
          concentration
        )
          return null;
        if (factor > 0)
          summoned = {
            summonId: input.summonId,
            creatureId: mechanic.creature.id,
            creatureRevision: mechanic.creature.revision,
            quantity: mechanic.quantity,
            expiresRound:
              input.encounterRound +
              Math.min(duration.value, casterLevel * (meta.extend ? 2 : 1)) +
              (input.summonReadyVersion ? 1 : 0),
            ...(input.summonReadyVersion ? { readyVersion: input.summonReadyVersion } : {}),
          };
      }
      if (mechanic.kind === "special" && mechanic.mechanic === "targeted-dispel" && factor > 0) {
        dispelledConditions = [];
        dispelChecks = [];
        const removed = new Set<NonNullable<typeof nextConditions>[number]>();
        for (const c of nextConditions ?? []) {
          if (!c.spellEncounterId || c.spellCasterLevel === undefined || c.permanent || !c.sourceId)
            continue;
          const n = checked(20),
            dc = 11 + c.spellCasterLevel,
            success = n + Math.min(casterLevel, 10) >= dc;
          dispelChecks.push({ conditionId: c.conditionId, roll: n, dc, success });
          if (success) {
            dispelledConditions.push(c.conditionId);
            removed.add(c);
          }
        }
        nextConditions = nextConditions?.filter((c) => !removed.has(c));
      }
      if (mechanic.kind === "modifier" && factor > 0) {
        const modifier = mechanic.modifier;
        const effectId = "magic-modifier";
        const parsedCondition = characterSheetSchema.safeParse({
          ...target,
          details: {
            ...target.details,
            conditions: [
              {
                conditionId: effectId,
                sourceId: input.spellId,
                roundsRemaining: duration!.value,
                spellEncounterId: input.encounterId,
                spellExpiresRound: input.encounterRound! + duration!.value,
                spellCasterLevel: casterLevel,
                ...(antipsionicDispelDc(caster, 0) === 13
                  ? { antipsionicDispel: true as const }
                  : {}),
                spellModifier: {
                  statistic: modifier.statistic,
                  type: modifier.type,
                  amount: modifier.amount,
                },
              },
            ],
          },
        });
        if (!parsedCondition.success || parsedCondition.data.system !== CampaignSystem.Dnd35)
          return null;
        const incoming = parsedCondition.data.details!.conditions![0];
        const others = (nextConditions ?? []).filter(
          (c) =>
            !(
              c.sourceId === incoming.sourceId &&
              c.spellModifier?.statistic === incoming.spellModifier?.statistic &&
              c.spellModifier?.type === incoming.spellModifier?.type
            ),
        );
        if (others.length >= 64) return null;
        nextConditions = [...others, incoming];
        appliedConditions = [effectId];
      }
      if (
        mechanic.kind === "condition" &&
        !(
          paladinFearDiseaseImmune(target) &&
          ["shaken", "frightened", "panicked", "cowering"].includes(mechanic.condition.id)
        ) &&
        factor > 0 &&
        !nextConditions?.some((c) => c.conditionId === mechanic.condition.id)
      ) {
        appliedConditions = [mechanic.condition.id];
        nextConditions = [
          ...(nextConditions ?? []),
          {
            conditionId: mechanic.condition.id,
            managedCondition: true,
            sourceId: input.spellId,
            roundsRemaining: duration!.value,
            spellEncounterId: input.encounterId,
            spellExpiresRound: input.encounterRound! + duration!.value,
            spellCasterLevel: casterLevel,
            ...(antipsionicDispelDc(caster, 0) === 13 ? { antipsionicDispel: true as const } : {}),
          },
        ];
      }
    }
    const touchHeld = charge && !arcaneFailure?.failed && !conditionFailure?.failed;
    const nextFamiliar =
      holding && sorcerer
        ? {
            ...holding,
            heldTouch:
              charge && touchHeld
                ? {
                    spellId: input.spellId,
                    spellRevision: input.spellRevision,
                    level: input.level,
                    casterLevel,
                    score,
                    resistanceBonus: source.spellResistanceCheck ?? 0,
                    saveBonus: source.spellSaveDcMisc ?? 0,
                  }
                : deliver && attackHit === false
                  ? held
                  : undefined,
            ...(deliver && input.encounterId
              ? { lastEncounterId: input.encounterId, lastActedVersion: input.encounterVersion }
              : {}),
          }
        : undefined;
    const sourceNext = {
      ...source,
      slots: deliver
        ? source.slots
        : source.slots.map((s) =>
            s === slot
              ? {
                  ...s,
                  ...(domainCast
                    ? { domainUsed: used + 1 }
                    : specialistCast
                      ? { specialistUsed: used + 1 }
                      : { used: used + 1 }),
                }
              : s,
          ),
      spells: source.spells.map((s) =>
        !deliver && s === spell && source.castingMode === "prepared"
          ? { ...s, expended: (s.expended ?? 0) + 1 }
          : s,
      ),
    };
    const augmentation =
      summoned && input.verifiedSummon ? augmentSummon(caster, input.verifiedSummon) : undefined;
    const casterNext = {
      ...caster,
      details: {
        ...caster.details,
        spellcasting: sources.map((s) => (s === source ? sourceNext : s)),
        ...(nextFamiliar && sorcerer && owner
          ? { [owner]: { ...sorcerer, familiar: nextFamiliar } }
          : {}),
        ...(summoned && input.encounterId
          ? {
              summonedCreatures: [
                ...(caster.details?.summonedCreatures ?? []),
                {
                  ...summoned,
                  spellId: input.spellId,
                  encounterId: input.encounterId,
                  spellLevel: input.level,
                  ...(augmentation ? { augmentation } : {}),
                  concentrationModifier:
                    source.concentrationModifier ??
                    campaignRulesEngine
                      .evaluate(this.pin, caster)
                      ?.statistics.find((x) => x.key === "skill.concentration")?.value ??
                    0,
                  ...(input.verifiedSummon?.hitPoints !== undefined
                    ? {
                        hitPoints:
                          (input.verifiedSummon.hitPoints + (augmentation?.bonusHp ?? 0)) *
                          summoned.quantity,
                        maximumHitPoints:
                          (input.verifiedSummon.hitPoints + (augmentation?.bonusHp ?? 0)) *
                          summoned.quantity,
                      }
                    : {}),
                },
              ],
            }
          : {}),
        ...(costTotals.size
          ? {
              resources: resources.map((r) =>
                costTotals.has(r.id)
                  ? { ...r, used: (r.used ?? 0) + (costTotals.get(r.id) ?? 0) }
                  : r,
              ),
            }
          : {}),
      },
    };
    const heal = (sheet: typeof target) => ({
      ...sheet,
      details: {
        ...sheet.details,
        ...(wardConsumed ? { divineWard: undefined } : {}),
        ...(dexterous
          ? { featContext: { ...sheet.details?.featContext, dexterousSaves: dexterous } }
          : {}),
        ...(nextConditions ? { conditions: nextConditions } : {}),
        combat: {
          ...sheet.details?.combat,
          hitPoints: {
            ...hp,
            current: remainingHp,
            ...(curseCleared
              ? {
                  cursedWound: Math.max(
                    0,
                    (hp.cursedWound ?? 0) - (remainingHp - (hp.current ?? 0)),
                  ),
                }
              : {}),
            ...(remainingHp < 0 && remainingHp > -10 && activeSeventhEighth(target, "diehard")
              ? { stable: true }
              : hp.stable !== undefined && (remainingHp < (hp.current ?? 0) || remainingHp >= 0)
                ? { stable: undefined }
                : {}),
            ...(nonlethalHealed ? { nonlethal: (hp.nonlethal ?? 0) - nonlethalHealed } : {}),
            ...(!legacy ? { temporary: remainingTemporary } : {}),
          },
          ...(concentrationState ? { concentration: concentrationState } : {}),
          ...(temporaryGranted > 0
            ? {
                temporarySpellHp: {
                  encounterId: input.encounterId!,
                  expiresRound:
                    input.encounterRound! +
                    (structured!.effects[0].kind === "temporary-hit-points"
                      ? (structured!.effects[0].duration ?? rules.persistence!.duration)!.value *
                        (meta.extend ? 2 : 1)
                      : 0),
                },
              }
            : {}),
        },
      },
    });
    const finalCaster = input.self ? heal(casterNext) : casterNext;
    const activeDiehard = diehardConscious(caster);
    if (
      activeDiehard &&
      (!input.encounterId ||
        !input.encounterVersion ||
        input.quickened ||
        (caster.details?.featContext?.diehardAction?.encounterId === input.encounterId &&
          caster.details.featContext.diehardAction.version === input.encounterVersion) ||
        rules.casting?.action === "full-round")
    )
      return null;
    const casterHp = finalCaster.details?.combat?.hitPoints;
    const casterSheet = characterSheetSchema.safeParse(
      activeDiehard && casterHp?.current !== undefined
        ? {
            ...finalCaster,
            details: {
              ...finalCaster.details,
              combat: {
                ...finalCaster.details?.combat,
                hitPoints: {
                  ...casterHp,
                  current: casterHp.current - 1,
                  stable: casterHp.current - 1 < 0 && casterHp.current - 1 > -10 ? true : undefined,
                },
              },
              featContext: {
                ...finalCaster.details?.featContext,
                diehardAction: { encounterId: input.encounterId, version: input.encounterVersion },
              },
            },
          }
        : finalCaster,
    );
    const targetSheet = characterSheetSchema.safeParse(
      input.self ? casterSheet.data : heal(target),
    );
    if (!casterSheet.success || !targetSheet.success) return null;
    const concentration = concentrationAfterDamage(targetSheet.data, damage, roll);
    if (!concentration) return null;
    return {
      casterSheet: input.self ? concentration.sheet : casterSheet.data,
      targetSheet: concentration.sheet,
      ...(concentration.check ? { concentrationCheck: concentration.check } : {}),
      slotsUsed: used + (deliver ? 0 : 1),
      ...(touch
        ? {
            familiarTouch: {
              familiarId: touch.familiarId,
              mode: touch.mode,
              holding: !!nextFamiliar?.heldTouch,
              ...(deliver ? { hit: attackHit !== false } : {}),
            },
          }
        : {}),
      ...(slotLevel !== input.level ? { slotLevel } : {}),
      ...(meta.disguise ? { disguised: true as const } : {}),
      ...(dexterous && input.dexterousSave ? { dexterousSave: input.dexterousSave } : {}),
      ...(domainCast ? { domainSlotUsed: true } : {}),
      ...(specialistCast ? { specialistSlotUsed: true } : {}),
      healing: Math.max(0, remainingHp - hp.current),
      ...(nonlethalHealed ? { nonlethalHealed } : {}),
      ...(!legacy
        ? {
            damage,
            ...(input.areaTargetCount !== undefined || input.shareCompanion
              ? { rawMagnitude }
              : {}),
            temporaryAbsorbed,
            temporaryGranted,
            ...(attackRoll !== undefined
              ? {
                  attackRoll,
                  attackHit,
                  critical,
                  ...(confirmationRoll !== undefined ? { confirmationRoll } : {}),
                }
              : {}),
            ...(resistanceRoll !== undefined ? { resistanceRoll, resisted } : {}),
            ...(arcaneFailure ? { arcaneFailure } : {}),
            ...(conditionFailure ? { conditionFailure } : {}),
            ...(save ? { save } : {}),
            ...(appliedConditions ? { appliedConditions } : {}),
            ...(dispelledConditions ? { dispelledConditions, dispelChecks } : {}),
            ...(summoned ? { summoned } : {}),
          }
        : {}),
      previousHp: hp.current,
      remainingHp,
    };
  },
};

function castSharedCompanion(plugin: SpellPlugin, input: Input, roll: Roller): Result | null {
  const q = input.shareCompanion,
    a = characterSheetSchema.safeParse(input.caster),
    def = d20EntitySchema.safeParse(input.definition);
  if (
    !q ||
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !def.success ||
    def.data.kind !== "spell" ||
    !input.self ||
    input.areaTargetCount ||
    !["druid", "paladin", "ranger", "sorcerer", "wizard"].includes(input.sourceId) ||
    q.distanceFeet < 0 ||
    q.distanceFeet > 5 ||
    !Number.isInteger(q.distanceFeet)
  )
    return null;
  const caster = a.data,
    b = verifiedDruid(caster),
    ranger = verifiedRanger(caster),
    sorcerer = familiarOwnerState(caster),
    owner = familiarOwner(caster),
    familiar = input.sourceId === owner ? sorcererFamiliar(caster) : null,
    paladin = activePaladin(caster),
    mount = input.sourceId === "paladin" ? paladinMountActive(caster) : null,
    c =
      input.sourceId === "paladin"
        ? mount
        : input.sourceId === owner
          ? familiar
          : input.sourceId === "ranger"
            ? ranger?.companion
            : b?.companion,
    spell = def.data.data,
    r = spell.resolution;
  if (
    (input.sourceId === "druid"
      ? !b || b.exDruid
      : input.sourceId === owner
        ? !sorcerer || !familiar
        : input.sourceId === "ranger"
          ? !ranger || !ranger.companion
          : !paladin ||
            !mount ||
            input.gameMinute === undefined ||
            Math.floor(input.gameMinute / 60) >= mount.expiresHour ||
            Math.floor(input.gameMinute / 60) < paladin.gameHour) ||
    !c ||
    c.id !== q.companionId ||
    !c.currentHp ||
    (c.distanceFeet !== undefined && c.distanceFeet > 5) ||
    !r ||
    r.effects.length !== 1 ||
    r.attack ||
    r.save ||
    r.resistance ||
    spell.persistence?.mode === "concentration"
  )
    return null;
  const effect = r.effects[0];
  if (
    !["healing", "temporary-hit-points", "modifier"].includes(effect.kind) ||
    !["self", "touch"].includes(spell.targeting?.mode ?? "") ||
    (q.mode === "companion-only" && spell.targeting?.mode !== "self")
  )
    return null;
  if (effect.kind === "modifier" && effect.modifier.amount < 0) return null;
  if (effect.kind === "temporary-hit-points" && c.temporaryHp > 0) return null;
  const creatureId = mount
    ? mount.kind === "warpony"
      ? "pony-war"
      : "warhorse-heavy"
    : familiar
      ? familiar.creatureId
      : input.sourceId === "ranger"
        ? ranger?.companion?.creatureId
        : b?.companion?.creatureId;
  if (!creatureId) return null;
  const profile =
      mount && paladin
        ? paladinMountStats(paladin.level, mount.kind)
        : familiar
          ? sorcererFamiliarProfile(caster, familiar.creatureId)
          : ranger && input.sourceId === "ranger"
            ? druidCompanionProfile(Math.floor(ranger.level / 2), creatureId, true)
            : b
              ? druidCompanionProfile(b.level, creatureId, true)
              : null,
    form = druidForms[creatureId];
  if (!profile || !form) return null;
  const virtual = {
    system: CampaignSystem.Dnd35,
    sheetVersion: 1,
    experience: 0,
    abilityScores: {
      str: profile.str,
      dex: profile.dex,
      con: form.abilities.con.score,
      int: form.abilities.int?.score ?? 2,
      wis: form.abilities.wis?.score ?? 10,
      cha: form.abilities.cha?.score ?? 10,
    },
    skillRankHalves: [],
    details: {
      identity: { creatureTypeId: mount || familiar ? "magical-beast" : "animal" },
      combat: {
        hitPoints: { current: c.currentHp, maximum: c.maximumHp, temporary: c.temporaryHp },
      },
      conditions: c.sharedEffects
        .filter((e) => e.modifier)
        .map((e) => ({
          conditionId: "magic-modifier",
          sourceId: e.spellId,
          spellEncounterId: e.encounterId,
          spellExpiresRound: e.expiresRound,
          spellModifier: e.modifier,
        })),
    },
  };
  // Both branches use the same original pre-cast source and share one magnitude; only one caster write survives.
  const original = q.mode === "both" ? plugin.cast({ ...input, shareCompanion: q }, roll) : null;
  if (q.mode === "both" && !original) return null;
  const failed = original?.arcaneFailure?.failed || original?.conditionFailure?.failed;
  const other = failed
    ? null
    : plugin.cast(
        {
          ...input,
          target: virtual,
          self: false,
          companionTarget: true,
          shareCompanion: undefined,
          sharedMagnitude: original?.rawMagnitude,
        },
        roll,
      );
  if (!other && !failed) return null;
  const result = original ?? other;
  if (!result || result.casterSheet.system !== CampaignSystem.Dnd35) return null;
  let next = { ...c, distanceFeet: q.distanceFeet, ...(familiar ? { heldTouch: undefined } : {}) };
  const effectIds: string[] = [];
  if (other && other.targetSheet.system === CampaignSystem.Dnd35) {
    const hp = other.targetSheet.details?.combat?.hitPoints;
    next = {
      ...next,
      currentHp: hp?.current ?? c.currentHp,
      temporaryHp: hp?.temporary ?? c.temporaryHp,
    };
    if (effect.kind === "modifier" && other.appliedConditions?.length) {
      const modifier = other.targetSheet.details?.conditions?.find(
        (x) => x.sourceId === input.spellId && x.spellModifier,
      );
      if (!modifier?.spellModifier || !modifier.spellEncounterId || !modifier.spellExpiresRound)
        return null;
      next.sharedEffects = [
        ...c.sharedEffects.filter((x) => x.spellId !== input.spellId),
        {
          spellId: input.spellId,
          encounterId: modifier.spellEncounterId,
          expiresRound: modifier.spellExpiresRound,
          modifier: modifier.spellModifier,
        },
      ];
      effectIds.push(input.spellId);
    }
    if (effect.kind === "temporary-hit-points" && (other.temporaryGranted ?? 0) > 0) {
      const temp = other.targetSheet.details?.combat?.temporarySpellHp;
      if (!temp) return null;
      next.sharedEffects = [
        ...c.sharedEffects.filter((x) => x.spellId !== input.spellId),
        {
          spellId: input.spellId,
          encounterId: temp.encounterId,
          expiresRound: temp.expiresRound,
          temporaryHp: other.temporaryGranted,
        },
      ];
      effectIds.push(input.spellId);
    }
  }
  const casterSheet = characterSheetSchema.safeParse({
    ...result.casterSheet,
    details: {
      ...result.casterSheet.details,
      ...(mount
        ? { paladin: { ...paladin, mount: next } }
        : familiar && sorcerer && owner
          ? { [owner]: { ...sorcerer, familiar: next } }
          : ranger && input.sourceId === "ranger"
            ? { ranger: { ...ranger, companion: next } }
            : { druid: { ...b, companion: next } }),
    },
  });
  if (!casterSheet.success) return null;
  // Companion-only does not affect the druid; return the druid sheet to the existing self-cast transaction.
  const { rawMagnitude: unusedMagnitude, ...publicResult } = result;
  void unusedMagnitude;
  return {
    ...publicResult,
    ...(q.mode === "companion-only"
      ? {
          healing: 0,
          damage: 0,
          temporaryGranted: 0,
          appliedConditions: undefined,
          previousHp: caster.details?.combat?.hitPoints?.current ?? 0,
          remainingHp: caster.details?.combat?.hitPoints?.current ?? 0,
        }
      : {}),
    casterSheet: casterSheet.data,
    targetSheet: casterSheet.data,
    sharedCompanion: {
      companionId: c.id,
      mode: q.mode,
      healing: other?.healing ?? 0,
      remainingHp: next.currentHp,
      temporaryHp: next.temporaryHp,
      effects: effectIds,
    },
  };
}
export function createSpellEngine(plugins: readonly SpellPlugin[]) {
  return {
    cast(pin: RulesetPin, input: Input, roll: Roller): Result | null {
      const p = plugins.find(
        (p) =>
          p.pin.system === pin.system &&
          p.pin.rulesetVersion === pin.rulesetVersion &&
          p.pin.sheetVersion === pin.sheetVersion,
      );
      if (!p) return null;
      try {
        return input.companionTarget || (input.familiarTouch && input.shareCompanion)
          ? null
          : input.shareCompanion
            ? castSharedCompanion(p, input, roll)
            : p.cast(input, roll);
      } catch {
        return null;
      }
    },
  };
}
export const campaignSpellEngine = createSpellEngine([classicSpells]);

// Area spells share one damage roll and one slot, with independent saves and
// resistance. Only the DM-supplied, validated target set is resolved.
export function castSpellArea(
  pin: RulesetPin,
  input: Omit<Input, "target" | "self" | "areaTargetCount" | "sharedMagnitude">,
  targets: readonly {
    id: string;
    sheet: unknown;
    self: boolean;
    dexterousSave?: "fortitude" | "will";
  }[],
  roll: Roller,
) {
  if (
    !targets.length ||
    targets.length > 20 ||
    new Set(targets.map((t) => t.id)).size !== targets.length
  )
    return null;
  let sharedMagnitude: number | undefined;
  const results: { id: string; result: Result; self: boolean }[] = [];
  for (const t of targets) {
    const result = campaignSpellEngine.cast(
      pin,
      {
        ...input,
        target: t.sheet,
        self: t.self,
        dexterousSave: t.dexterousSave,
        areaTargetCount: targets.length,
        sharedMagnitude,
      },
      roll,
    );
    if (!result) return null;
    if (result.rawMagnitude !== undefined) sharedMagnitude = result.rawMagnitude;
    results.push({ id: t.id, result, self: t.self });
  }
  return {
    casterSheet: results.find((x) => x.self)?.result.casterSheet ?? results[0].result.casterSheet,
    slotsUsed: results[0].result.slotsUsed,
    targets: results,
  };
}
