import { activeSeventhEighth, releaseDelayedPersonal } from "./dnd35-feat-seventh-eighth";
import {
  astralChoicesSchema,
  createAstralConstruct,
  astralConstructProfile,
} from "./dnd35-astral-construct";
import { dnd35Rules } from "./dnd35";
import { classicConditionState } from "./dnd35-conditions";
import { verifiedWilder } from "./dnd35-wilder";
import { verifiedPsychicWarrior } from "./dnd35-psychic-warrior";
import { psionicCraftRecipeSchema, psionicDeviceEquipped } from "./dnd35-psionic-item-recipe";
import { psionicFeatEligibility, psionicFeatRule, psionicFeatIds } from "./dnd35-psionic-feats";
import { availablePowerPoints, spendPowerPoints } from "./dnd35-weapon-properties";
import { paladinPathFeet } from "./dnd35-paladin";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  crystalPointSchema,
  psionDisciplines,
  psicrystalPersonalities,
} from "@/shared/schemas/dnd35-psion";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicSkill, classicSkillPointBudget } from "./dnd35-skills";
import { d20EntitySchema } from "@/shared/d20/entities";
import powers from "./dnd35-psionic-powers.json";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Discipline = (typeof psionDisciplines)[number];
type Power = { school: string; lists: Record<string, number>; xp: boolean; variable: boolean };
const powerCatalog: Record<string, Power> = powers;
const basePoints = [
  2, 6, 11, 17, 25, 35, 46, 58, 72, 88, 106, 126, 147, 170, 195, 221, 250, 280, 311, 343,
];
const known = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 22, 24, 25, 27, 28, 30, 31, 33, 34, 36];
const featLevels = [1, 5, 10, 15, 20];
const id = z.string().min(1).max(128);
const normal = (s: string) => s.replace(/^srd35-feat-/, "");
export function psionProfile(level: number, intelligence: number) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > 20 ||
    !Number.isInteger(intelligence) ||
    intelligence < 0
  )
    return null;
  const bonus = Math.floor((Math.max(0, Math.floor((intelligence - 10) / 2)) * level) / 2);
  return {
    level,
    hitDie: 4,
    baseAttack: Math.floor(level / 2),
    fortitude: Math.floor(level / 3),
    reflex: Math.floor(level / 3),
    will: 2 + Math.floor(level / 2),
    basePoints: basePoints[level - 1],
    bonusPoints: bonus,
    maximumPoints: basePoints[level - 1] + bonus,
    powersKnown: known[level - 1],
    maximumPowerLevel: Math.min(9, Math.ceil(level / 2)),
    bonusFeats: featLevels.filter((n) => n <= level),
  };
}
export function verifiedPsion(s: Classic) {
  const b = s.details?.psion,
    rows = s.details?.advancement?.classLevels?.filter((c) => c.classId === "psion") ?? [];
  return b &&
    rows.length === 1 &&
    rows[0].level === b.level &&
    s.details?.psionics?.manifesterLevel === b.level &&
    s.details.psionics.disciplines?.length === 1 &&
    s.details.psionics.disciplines[0] === b.discipline
    ? b
    : null;
}
export function psionPowerLevel(powerId: string, discipline: Discipline, expanded = false) {
  const p = Object.prototype.hasOwnProperty.call(powerCatalog, powerId)
    ? powerCatalog[powerId]
    : undefined;
  return p
    ? expanded
      ? Math.min(...Object.values(p.lists))
      : (p.lists.psion ?? p.lists[discipline] ?? null)
    : null;
}
export function psicrystalProfile(s: Classic) {
  const b = verifiedPsion(s),
    c = b?.psicrystal,
    hp = s.details?.combat?.hitPoints?.maximum;
  if (!b || !c || !hp) return null;
  const n = Math.floor((b.level - 1) / 2),
    day = b.lastRecoveryDay ?? 0;
  return {
    maximumHp: Math.max(1, Math.floor(hp / 2)),
    naturalArmor: n,
    intelligence: 6 + n,
    size: "diminutive",
    hardness: 8,
    construct: true,
    armorClass: 14 + n + (c.propulsionDay === day ? 2 : 0),
    touchArmorClass: 14 + (c.propulsionDay === day ? 2 : 0),
    improvedEvasion: true,
    sightedFeet: 40,
    landSpeed: c.propulsionDay !== undefined && c.propulsionDay === day ? 30 : 0,
    climbSpeed: c.propulsionDay !== undefined && c.propulsionDay === day ? 20 : 0,
    flySpeed: c.flightDay !== undefined && c.flightDay === day ? 50 : 0,
    telepathy: c.distanceFeet <= 5280,
    sharePowers: c.distanceFeet <= 5,
    touchDelivery: b.level >= 3,
    speech: b.level >= 5,
    flight: b.level >= 9,
    powerResistance: b.level >= 11 ? b.level + 5 : 0,
    sightLink: b.level >= 13,
    channelPower: b.level >= 15,
  };
}
function gridDistance(a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = Math.abs(a.x - b.x),
    dy = Math.abs(a.y - b.y);
  return 5 * Math.max(dx, dy) + 5 * Math.floor(Math.min(dx, dy) / 2);
}
const personalityModifiers: Record<string, string> = {
  artiste: "skill.craft",
  bully: "skill.intimidate",
  coward: "skill.hide",
  friendly: "skill.diplomacy",
  hero: "save.fortitude",
  liar: "skill.bluff",
  meticulous: "skill.search",
  nimble: "initiative",
  observant: "skill.spot",
  poised: "skill.balance",
  resolved: "save.will",
  "single-minded": "skill.concentration",
  sneaky: "skill.move-silently",
  sympathetic: "skill.sense-motive",
};
export function psicrystalBonuses(s: Classic, key: string) {
  const b = verifiedPsion(s),
    c = b?.psicrystal;
  if (!c || c.currentHp <= 0 || c.distanceFeet > 5280) return {};
  const target =
    c.personality === "sage" ? "skill." + c.knowledgeSkill : personalityModifiers[c.personality];
  const bonus =
    key === target || (c.personality === "artiste" && key.startsWith("skill.craft-"))
      ? key.startsWith("skill.")
        ? 3
        : 2
      : 0;
  const alert =
    c.distanceFeet <= 5 &&
    ["skill.listen", "skill.spot"].includes(key) &&
    !s.details?.feats?.some((f) => normal(f.featId) === "alertness")
      ? 2
      : 0;
  return {
    ...(bonus ? { psicrystalPersonality: bonus } : {}),
    ...(alert ? { psicrystalAlertness: alert } : {}),
  };
}
export const psionCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "advance",
    "learn",
    "choose-feat",
    "recover",
    "manifest",
    "delay-personal-power",
    "release-delayed-power",
    "astral-construct",
    "item-vigor",
    "astral-injury",
    "astral-position",
    "astral-move",
    "astral-slide",
    "precognition",
    "create-crystal",
    "crystal-distance",
    "crystal-injury",
    "crystal-propel",
    "crystal-flight",
    "crystal-sight",
    "crystal-save",
    "crystal-resistance",
    "crystal-skill",
    "crystal-communicate",
    "crystal-position",
    "crystal-move",
    "crystal-focus",
    "crystal-spend-focus",
    "crystal-repair",
    "crystal-vigor",
    "crystal-touch-charge",
  ]),
  discipline: z.enum(psionDisciplines).optional(),
  powerIds: z.array(id).min(1).max(36).optional(),
  powerId: id.optional(),
  delayedPowerId: z.uuid().optional(),
  delayTrigger: z.enum(["manual", "automatic"]).optional(),
  metapsionic: z.enum(["empower-power", "maximize-power"]).optional(),
  points: z.number().int().min(1).max(100).optional(),
  astralChoices: astralChoicesSchema.optional(),
  storedInventoryEntryId: id.optional(),
  usePsionicDevice: z.literal(true).optional(),
  gameMinute: z.number().int().nonnegative().optional(),
  boostConstruct: z.literal(true).optional(),
  astralCharge: z.literal(true).optional(),
  astralFiveFootStep: z.literal(true).optional(),
  astralOpportunityAttack: z
    .strictObject({
      attackRoll: z.number().int().min(1).max(20),
      attackBonus: z.number().int().min(-100).max(100),
      damage: z.number().int().min(0).max(10000),
    })
    .optional(),
  astralDestinationVisible: z.literal(true).optional(),
  astralId: z.uuid().optional(),
  damageType: z
    .enum([
      "bludgeoning",
      "piercing",
      "slashing",
      "fire",
      "cold",
      "acid",
      "electricity",
      "sonic",
      "untyped",
    ])
    .optional(),
  magicDamage: z.literal(true).optional(),
  featId: id.optional(),
  bonusLevel: z.number().int().min(1).max(20).optional(),
  confirmed: z.literal(true).optional(),
  gameDay: z.number().int().min(1).max(99999999).optional(),
  personality: z.enum(psicrystalPersonalities).optional(),
  knowledgeSkill: id.optional(),
  language: id.optional(),
  distanceFeet: z.number().int().min(0).max(1000000).optional(),
  ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]).optional(),
  damage: z.number().int().min(1).max(1000000).optional(),
  location: id.optional(),
  skillId: id.optional(),
  dc: z.number().int().min(0).max(1000).optional(),
  take10: z.literal(true).optional(),
  saveKind: z.enum(["fortitude", "reflex", "will"]).optional(),
  saveForHalf: z.boolean().optional(),
  effect: z
    .enum([
      "ordinary",
      "poison",
      "disease",
      "sleep",
      "paralysis",
      "stun",
      "death",
      "necromancy",
      "mind-affecting",
      "nonlethal",
      "ability-damage",
      "ability-drain",
      "fatigue",
      "exhaustion",
      "energy-drain",
    ])
    .optional(),
  affectsObjects: z.literal(true).optional(),
  harmless: z.literal(true).optional(),
  ignoreHardness: z.literal(true).optional(),
  manifesterLevel: z.number().int().min(1).max(200).optional(),
  communicationMode: z.enum(["link", "speech"]).optional(),
  message: z.string().min(1).max(500).optional(),
  target: id.optional(),
  targetLanguage: z.literal(true).optional(),
  targetDistance: z.number().int().min(0).max(1000).optional(),
  position: crystalPointSchema.optional(),
  masterPosition: crystalPointSchema.optional(),
  path: z.array(crystalPointSchema).min(1).max(60).optional(),
  movementMode: z.enum(["walk", "climb", "fly", "swim"]).optional(),
  difficultTerrain: z.literal(true).optional(),
  shareMode: z.enum(["both", "crystal"]).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
export function updatePsion(
  raw: unknown,
  command: unknown,
  clock?: {
    status: string;
    encounterId?: string;
    version?: number;
    round?: number;
    order?: { characterId: string }[];
    turn?: number;
  },
  roll: (sides: number) => number = () => 1,
  itemDefinition?: unknown,
  onDeviceCheck?: (result: {
    roll: number;
    modifier: number;
    dc: number;
    success: boolean;
  }) => void,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = psionCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    c = q.data,
    b = verifiedPsion(s);
  if (
    !d ||
    (d.psion && !b) ||
    (c.storedInventoryEntryId && !["astral-construct", "item-vigor"].includes(c.action)) ||
    (c.usePsionicDevice && !["item-vigor", "astral-construct"].includes(c.action))
  )
    return null;
  const active = clock?.status === "active";
  const crystalActions = [
    "delay-personal-power",
    "release-delayed-power",
    "astral-construct",
    "item-vigor",
    "astral-injury",
    "astral-position",
    "astral-move",
    "astral-slide",
    "precognition",
    "crystal-save",
    "crystal-resistance",
    "crystal-skill",
    "crystal-communicate",
    "crystal-position",
    "crystal-move",
    "crystal-propel",
    "crystal-flight",
    "crystal-focus",
    "crystal-spend-focus",
    "crystal-repair",
    "crystal-vigor",
    "crystal-touch-charge",
    "crystal-injury",
  ];
  if (active) {
    if (
      !crystalActions.includes(c.action) ||
      !clock?.encounterId ||
      !clock.version ||
      !clock.round ||
      clock.encounterId !== c.encounterId ||
      clock.version !== c.encounterVersion
    )
      return null;
    if (
      ![
        "astral-injury",
        "astral-position",
        "crystal-save",
        "crystal-resistance",
        "crystal-injury",
        "crystal-communicate",
        "crystal-position",
      ].includes(c.action) &&
      clock.order?.[clock.turn ?? -1]?.characterId !== c.characterId
    )
      return null;
  } else if (c.encounterId || c.encounterVersion) return null;
  const psi = d.psionics,
    int = s.abilityScores.int;
  const effectiveInt = Math.max(
    0,
    int +
      (d.abilities?.inherent?.int ?? 0) +
      (d.abilities?.temporary?.int ?? 0) -
      (d.abilities?.damage?.int ?? 0) -
      (d.abilities?.drain?.int ?? 0),
  );
  const incapacitated =
    (d.combat?.hitPoints?.current ?? 1) <= 0 ||
    effectiveInt <= 0 ||
    (d.combat?.hitPoints?.nonlethal ?? 0) > (d.combat?.hitPoints?.current ?? 1);
  if (c.action === "manifest" && incapacitated) return null;
  const save = (details: Classic["details"]) => {
    const r = characterSheetSchema.safeParse({ ...s, details });
    return r.success ? r.data : null;
  };
  if (c.action === "advance") {
    if (
      (!b &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length ||
          psi?.powers?.length)) ||
      (b && d.advancement?.classLevels?.length !== 1) ||
      d.conditions?.length ||
      d.combat?.concentration
    )
      return null;
    const discipline = b?.discipline ?? c.discipline,
      level = (b?.level ?? 0) + 1,
      p = psionProfile(level, int),
      old = b ? psionProfile(b.level, int) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (
      !discipline ||
      (c.discipline && c.discipline !== discipline) ||
      !p ||
      xp === null ||
      s.experience < xp
    )
      return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 4 : 3) + Math.floor((s.abilityScores.con - 10) / 2)),
      extra = b ? Math.max(0, (psi?.maximumPowerPoints ?? 0) - (old?.maximumPoints ?? 0)) : 0;
    const max = p.maximumPoints + extra,
      current = b
        ? Math.min(
            max,
            (psi?.currentPowerPoints ?? 0) + Math.max(0, max - (psi?.maximumPowerPoints ?? 0)),
          )
        : max;
    return save({
      ...d,
      psion: { ...b, level, discipline, bonusChoices: b?.bonusChoices ?? [] },
      psionics: {
        ...psi,
        ability: "int",
        manifesterLevel: level,
        disciplines: [discipline],
        maximumPowerPoints: max,
        bonusPowerPoints: p.bonusPoints + extra,
        currentPowerPoints: current,
        psionicFocus: current > 0 && !!psi?.psionicFocus,
        powers: psi?.powers ?? [],
      },
      skillRulesMode: "core-class",
      featRulesMode: d.featRulesMode ?? "derived",
      advancement: {
        ...d.advancement,
        classLevels: [{ classId: "psion", level, hitDie: 4 }],
        skillAllocationLevel: level,
        skillAllocationClassId: "psion",
        unspentSkillPoints:
          (d.advancement?.unspentSkillPoints ?? 0) +
          (classicSkillPointBudget(
            "psion",
            Math.floor((int - 10) / 2),
            level === 1,
            ["human", "srd35-race-human"].includes(d.identity?.raceId ?? ""),
          ) ?? 0),
      },
      combat: {
        ...d.combat,
        armorClass: d.combat?.armorClass ?? {},
        hitPoints: {
          ...hp,
          maximum: (hp?.maximum ?? 0) + gain,
          current: (hp?.current ?? 0) + gain,
        },
        baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + p.baseAttack - (old?.baseAttack ?? 0),
        savingThrows: Object.fromEntries(
          (["fortitude", "reflex", "will"] as const).map((k) => [
            k,
            {
              ...d.combat?.savingThrows?.[k],
              base: (d.combat?.savingThrows?.[k]?.base ?? 0) + p[k] - (old?.[k] ?? 0),
            },
          ]),
        ),
      },
      proficiencies: {
        ...d.proficiencies,
        weaponIds: [
          ...new Set([
            ...(d.proficiencies?.weaponIds ?? []),
            "club",
            "dagger",
            "crossbow-heavy",
            "crossbow-light",
            "quarterstaff",
            "shortspear",
          ]),
        ],
        armorIds: d.proficiencies?.armorIds ?? [],
        shieldIds: d.proficiencies?.shieldIds ?? [],
      },
    });
  }
  if (c.action === "item-vigor") {
    const owned = d.psionicItems?.find(
      (x) => x.inventoryEntryId === c.storedInventoryEntryId && x.category === "dorje",
    );
    const item = d20EntitySchema.safeParse(itemDefinition);
    const recipe = psionicCraftRecipeSchema.safeParse(
      item.success ? item.data.extension?.dnd35PsionicCraftRecipe : undefined,
    );
    const hp = d.combat?.hitPoints;
    const classList = !!(b || verifiedWilder(s) || verifiedPsychicWarrior(s));
    if (
      !owned ||
      !psionicDeviceEquipped(s, owned.inventoryEntryId, "dorje") ||
      !owned.remaining ||
      !item.success ||
      item.data.kind !== "magic-item" ||
      item.data.id !== owned.itemId ||
      item.data.metadata.visibility !== "catalog" ||
      !recipe.success ||
      recipe.data.category !== "dorje" ||
      recipe.data.powers.length !== 1 ||
      recipe.data.powers[0].id !== "srd35-power-vigor" ||
      !active ||
      !clock?.encounterId ||
      !clock.round ||
      !c.confirmed ||
      !hp ||
      incapacitated ||
      c.points !== undefined ||
      !classicConditionState(s).canCast ||
      (!classList && !c.usePsionicDevice) ||
      (c.usePsionicDevice &&
        (classList ||
          c.gameMinute === undefined ||
          c.gameMinute < (owned.deviceLockedUntilMinute ?? 0)))
    )
      return null;
    const temporary = recipe.data.powers[0].points * 5;
    if ((hp.temporary ?? 0) > temporary) return null;
    if (c.usePsionicDevice) {
      const stat = dnd35Rules
        .evaluate(s)
        ?.statistics.find((x) => x.key === "skill.use-psionic-device");
      if (!stat || stat.components.some((x) => x.key === "conditionCheckBlocked")) return null;
      const die = roll(20);
      if (!Number.isInteger(die) || die < 1 || die > 20) return null;
      const check = { roll: die, modifier: stat.value, dc: 20, success: die + stat.value >= 20 };
      onDeviceCheck?.(check);
      if (!check.success)
        return save({
          ...d,
          psionicItems: d.psionicItems?.map((x) =>
            x === owned && die === 1
              ? { ...x, deviceLockedUntilMinute: (c.gameMinute ?? 0) + 1440 }
              : x,
          ),
        });
    }
    return save({
      ...d,
      psionicItems: d.psionicItems?.map((x) =>
        x === owned ? { ...x, remaining: x.remaining - 1 } : x,
      ),
      combat: {
        ...d.combat,
        hitPoints: { ...hp, temporary },
        temporarySpellHp: {
          encounterId: clock.encounterId,
          expiresRound: clock.round + recipe.data.minimumManifester * 10,
        },
      },
    });
  }
  if (c.action === "astral-construct" && c.storedInventoryEntryId) {
    const owned = d.psionicItems?.find(
      (x) => x.inventoryEntryId === c.storedInventoryEntryId && x.category === "psicrown",
    );
    const item = d20EntitySchema.safeParse(itemDefinition);
    const recipe = psionicCraftRecipeSchema.safeParse(
      item.success ? item.data.extension?.dnd35PsionicCraftRecipe : undefined,
    );
    const power =
      recipe.success &&
      recipe.data.powers.find((x) => x.id === "srd35-power-astral-construct" && x.level === 1);
    const classList =
      b?.discipline === "metacreativity" ||
      !!(
        (b || verifiedWilder(s) || verifiedPsychicWarrior(s)) &&
        psi?.powers?.some((x) => x.powerId === "srd35-power-astral-construct")
      );
    const ml = recipe.success
      ? Math.max(recipe.data.minimumManifester, psi?.manifesterLevel ?? 0)
      : 0;
    if (
      !owned ||
      !psionicDeviceEquipped(s, owned.inventoryEntryId, "psicrown") ||
      !item.success ||
      item.data.kind !== "magic-item" ||
      item.data.id !== owned.itemId ||
      item.data.metadata.visibility !== "catalog" ||
      !recipe.success ||
      recipe.data.category !== "psicrown" ||
      !power ||
      !active ||
      !clock?.encounterId ||
      !clock.round ||
      !clock.version ||
      !clock.order ||
      !c.confirmed ||
      !c.points ||
      c.points > ml ||
      c.points > owned.remaining ||
      c.boostConstruct ||
      !c.astralChoices ||
      c.distanceFeet === undefined ||
      c.distanceFeet > 25 + 5 * Math.floor(ml / 2) ||
      incapacitated ||
      !classicConditionState(s).canCast ||
      (d.summonedCreatures?.length ?? 0) >= 20 ||
      (!classList && !c.usePsionicDevice) ||
      (c.usePsionicDevice &&
        (classList ||
          c.gameMinute === undefined ||
          c.gameMinute < (owned.deviceLockedUntilMinute ?? 0)))
    )
      return null;
    const construct = createAstralConstruct(
      { ...s, details: { ...d, psionics: { ...psi, manifesterLevel: ml } } },
      c.points,
      c.astralChoices,
      false,
      c.operationId,
      {
        encounterId: clock.encounterId,
        round: clock.round,
        version: clock.version,
        order: clock.order,
      },
    );
    if (!construct) return null;
    if (c.usePsionicDevice) {
      const stat = dnd35Rules
        .evaluate(s)
        ?.statistics.find((x) => x.key === "skill.use-psionic-device");
      if (!stat || stat.components.some((x) => x.key === "conditionCheckBlocked")) return null;
      const die = roll(20);
      if (!Number.isInteger(die) || die < 1 || die > 20) return null;
      const check = { roll: die, modifier: stat.value, dc: 20, success: die + stat.value >= 20 };
      onDeviceCheck?.(check);
      if (!check.success)
        return save({
          ...d,
          psionicItems: d.psionicItems?.map((x) =>
            x === owned && die === 1
              ? { ...x, deviceLockedUntilMinute: (c.gameMinute ?? 0) + 1440 }
              : x,
          ),
        });
    }
    return save({
      ...d,
      psionicItems: d.psionicItems?.map((x) =>
        x === owned ? { ...x, remaining: x.remaining - c.points! } : x,
      ),
      summonedCreatures: [...(d.summonedCreatures ?? []), construct],
    });
  }
  if (
    c.action === "astral-injury" ||
    c.action === "astral-position" ||
    c.action === "astral-move" ||
    c.action === "astral-slide"
  ) {
    const record = d.summonedCreatures?.find((x) => x.summonId === c.astralId);
    if (
      !c.confirmed ||
      !active ||
      !record?.astral ||
      record.encounterId !== clock?.encounterId ||
      record.readyVersion !== undefined ||
      !record.hitPoints ||
      !clock?.round ||
      record.expiresRound <= clock.round
    )
      return null;
    const profile = astralConstructProfile(
      record.astral.level,
      record.astral.choices,
      record.astral.boosted,
    );
    if (!profile) return null;
    let next = record;
    if (c.action === "astral-injury") {
      if (c.damage === undefined || !c.damageType) return null;
      let amount = c.damage;
      if (
        (c.effect && c.effect !== "ordinary") ||
        (c.saveKind === "fortitude" && !c.affectsObjects && !c.harmless)
      )
        amount = 0;
      else {
        if (c.manifesterLevel && profile.powerResistance) {
          const n = roll(20);
          if (!Number.isInteger(n) || n < 1 || n > 20) return null;
          if (n + c.manifesterLevel < profile.powerResistance) amount = 0;
        }
        if (amount && c.saveKind) {
          if (c.dc === undefined) return null;
          const n = roll(20);
          if (!Number.isInteger(n) || n < 1 || n > 20) return null;
          const success = n === 20 || (n !== 1 && n + profile.saves[c.saveKind] >= c.dc);
          if (success) amount = c.saveForHalf ? Math.floor(amount / 2) : 0;
        }
      }
      if (c.astralOpportunityAttack) {
        if (
          record.astral.automaticReactionVersion === clock.version ||
          record.astral.moveVersion !== clock.version ||
          c.damage !== c.astralOpportunityAttack.damage
        )
          return null;
        const { attackRoll, attackBonus } = c.astralOpportunityAttack;
        if (
          attackRoll === 1 ||
          (attackRoll !== 20 && attackRoll + attackBonus < profile.ac + (profile.mobility ? 4 : 0))
        )
          return s;
      }
      const reduction =
        !c.magicDamage && ["bludgeoning", "piercing", "slashing"].includes(c.damageType)
          ? profile.dr
          : 0;
      next = {
        ...record,
        hitPoints: Math.max(
          0,
          record.hitPoints -
            Math.max(
              0,
              amount - Math.max(reduction, profile.resistances.includes(c.damageType) ? 5 : 0),
            ),
        ),
      };
    } else if (c.action === "astral-position") {
      if (!c.position || record.astral.position) return null;
      next = { ...record, astral: { ...record.astral, position: c.position } };
    } else if (c.action === "astral-slide") {
      if (
        record.astral.grappleTargetId ||
        !profile.dimensionSlide ||
        !record.astral.position ||
        !c.position ||
        !c.astralDestinationVisible ||
        record.astral.moveVersion === clock.version
      )
        return null;
      const distance = gridDistance(record.astral.position, c.position);
      if (distance > 25 + 5 * Math.floor(profile.hd / 2)) return null;
      next = {
        ...record,
        astral: { ...record.astral, position: c.position, moveVersion: clock.version },
      };
    } else {
      if (
        record.astral.grappleTargetId ||
        !c.path ||
        !c.movementMode ||
        !record.astral.position ||
        record.astral.moveVersion === clock.version
      )
        return null;
      const speed =
        c.movementMode === "fly"
          ? profile.fly
          : c.movementMode === "walk"
            ? profile.speed
            : c.movementMode === "swim"
              ? profile.swim
              : 0;
      const feet = paladinPathFeet(record.astral.position, c.path, !!c.difficultTerrain);
      if (feet === null || !speed || feet > speed * (c.astralCharge ? 2 : 1)) return null;
      if (record.astral.fullAttackVersion === clock.version && !c.astralFiveFootStep) return null;
      if (c.astralCharge && record.lastActedVersion === clock.version) return null;
      if (
        c.astralFiveFootStep &&
        (feet !== 5 ||
          c.path.length !== 1 ||
          c.astralCharge ||
          c.difficultTerrain ||
          c.movementMode !== "walk")
      )
        return null;
      if (c.astralCharge) {
        if (!profile.pounce || c.movementMode !== "walk" || c.difficultTerrain || feet < 10)
          return null;
        const first = c.path[0],
          start = record.astral.position,
          dx = first.x - start.x,
          dy = first.y - start.y;
        if (c.path.some((p, i) => p.x !== start.x + (i + 1) * dx || p.y !== start.y + (i + 1) * dy))
          return null;
      }
      next = {
        ...record,
        astral: {
          ...record.astral,
          position: c.path[c.path.length - 1],
          moveVersion: clock.version,
          ...(c.astralCharge ? { chargeVersion: clock.version } : {}),
          ...(c.astralFiveFootStep ? { fiveFootStepVersion: clock.version } : {}),
        },
      };
    }
    return save({
      ...d,
      summonedCreatures: d.summonedCreatures?.map((x) => (x === record ? next : x)),
    });
  }
  if (!b || !psi) return null;
  const p = psionProfile(b.level, int)!;
  const learned = psi.powers ?? [];
  if (c.action === "release-delayed-power")
    return c.confirmed && c.delayedPowerId && clock?.encounterId && clock.round && !incapacitated
      ? releaseDelayedPersonal(s, clock.encounterId, clock.round, c.delayedPowerId)
      : null;
  if (c.action === "delay-personal-power") {
    if (
      !active ||
      !clock?.encounterId ||
      !clock.round ||
      !c.confirmed ||
      !c.delayTrigger ||
      !c.points ||
      c.points < 7 ||
      c.points > b.level ||
      c.points > availablePowerPoints(psi) ||
      !psi.psionicFocus ||
      !activeSeventhEighth(s, "delay-power") ||
      incapacitated ||
      d.conditions?.length ||
      effectiveInt < 13 ||
      !c.powerId ||
      !learned.some((x) => x.powerId === c.powerId && x.level === 3) ||
      (psi.delayedPowers?.length ?? 0) >= 16
    )
      return null;
    const baseCost = c.points - 2;
    let amount = 0;
    if (c.powerId === "srd35-power-body-adjustment") {
      if (c.ability || (baseCost - 5) % 2 !== 0) return null;
      for (let i = 0; i < 1 + (baseCost - 5) / 2; i++) {
        const n = roll(12);
        if (!Number.isInteger(n) || n < 1 || n > 12) return null;
        amount += n;
      }
    } else if (c.powerId === "srd35-power-body-purification" && c.ability) amount = baseCost - 3;
    else return null;
    return save({
      ...d,
      psionics: {
        ...spendPowerPoints(psi, c.points),
        psionicFocus: false,
        delayedPowers: [
          ...(psi.delayedPowers ?? []),
          {
            id: c.operationId,
            powerId: c.powerId,
            encounterId: clock.encounterId,
            releaseRound: clock.round + 5,
            trigger: c.delayTrigger,
            manifesterLevel: b.level,
            points: baseCost,
            amount,
            ...(c.ability ? { ability: c.ability } : {}),
          },
        ],
      },
    });
  }

  const has = (f: string) => d.feats?.some((x) => normal(x.featId) === f);
  const update = (psion: typeof b = b, psionics = psi) => save({ ...d, psion, psionics });
  if (c.action === "learn") {
    if (
      !c.powerIds ||
      new Set(c.powerIds).size !== c.powerIds.length ||
      learned.filter((x) => x.sourceId !== "expanded-knowledge").length + c.powerIds.length >
        p.powersKnown
    )
      return null;
    const add = c.powerIds.map((powerId) => ({
      powerId,
      level: psionPowerLevel(powerId, b.discipline),
      sourceId: "psion",
    }));
    if (
      add.some(
        (x) =>
          x.level === null ||
          x.level > p.maximumPowerLevel ||
          int < 10 + x.level ||
          learned.some((y) => y.powerId === x.powerId),
      )
    )
      return null;
    return update(b, {
      ...psi,
      powers: [...learned, ...add.map((x) => ({ ...x, level: x.level ?? 0 }))],
    });
  }
  if (c.action === "choose-feat") {
    const f = normal(c.featId ?? "");
    if (
      !c.bonusLevel ||
      !p.bonusFeats.includes(c.bonusLevel) ||
      b.bonusChoices.some((x) => x.level === c.bonusLevel) ||
      !psionicFeatRule(f) ||
      psionicFeatRule(f)?.category === "general" ||
      (has(f) && !psionicFeatRule(f)?.repeatable) ||
      psionicFeatEligibility(s, f, c.powerId).status !== "met"
    )
      return null;
    if (f === "psicrystal-containment" && (!has("psicrystal-affinity") || b.level < 3)) return null;
    let next = psi;
    if (f === "expanded-knowledge") {
      const rank = c.powerId ? psionPowerLevel(c.powerId, b.discipline, true) : null;
      if (
        !c.powerId ||
        rank === null ||
        b.level < 3 ||
        rank >= p.maximumPowerLevel ||
        int < 10 + rank ||
        learned.some((x) => x.powerId === c.powerId)
      )
        return null;
      next = {
        ...psi,
        powers: [...learned, { powerId: c.powerId, level: rank, sourceId: "expanded-knowledge" }],
      };
    } else if (
      c.powerId &&
      f !== "aligned-attack" &&
      f !== "improved-psicrystal" &&
      f !== "metamorphic-transfer"
    )
      return null;
    if (f === "psionic-talent") {
      const n = 2 + (d.feats ?? []).filter((x) => normal(x.featId) === f).length;
      next = {
        ...psi,
        maximumPowerPoints: (psi.maximumPowerPoints ?? 0) + n,
        currentPowerPoints: (psi.currentPowerPoints ?? 0) + n,
        bonusPowerPoints: (psi.bonusPowerPoints ?? 0) + n,
      };
    }
    const psionicCategory = new Set(
      psionicFeatIds.filter((id) => psionicFeatRule(id)?.category === "psionic"),
    );
    const hp = d.combat?.hitPoints;
    const hpGain =
      f === "psionic-body"
        ? 2 * (1 + (d.feats ?? []).filter((x) => psionicCategory.has(normal(x.featId))).length)
        : has("psionic-body") && psionicCategory.has(f)
          ? 2
          : 0;
    return save({
      ...d,
      ...(hpGain && hp
        ? {
            combat: {
              ...d.combat,
              hitPoints: {
                ...hp,
                maximum: (hp.maximum ?? 0) + hpGain,
                current: (hp.current ?? 0) + hpGain,
              },
            },
          }
        : {}),
      psion: {
        ...b,
        bonusChoices: [...b.bonusChoices, { level: c.bonusLevel, featId: f, choice: c.powerId }],
      },
      psionics: next,
      feats: [...(d.feats ?? []), { featId: f, choice: c.powerId, sourceId: "psion" }],
    });
  }
  if (c.action === "recover") {
    if (!c.confirmed || !c.gameDay || c.gameDay <= (b.lastRecoveryDay ?? 0)) return null;
    return update(
      {
        ...b,
        lastRecoveryDay: c.gameDay,
        ...(b.psicrystal
          ? {
              psicrystal: {
                ...b.psicrystal,
                focus: false,
                heldTouch: undefined,
                temporaryHp: 0,
                vigor: undefined,
              },
            }
          : {}),
      },
      {
        ...psi,
        currentPowerPoints: psi.maximumPowerPoints,
        temporaryPowerPoints: 0,
        temporaryPowerExpiry: undefined,
        psionicFocus: false,
      },
    );
  }
  if (c.action === "precognition") {
    const offensive = c.powerId === "srd35-power-precognition-offensive";
    if (
      !active ||
      !clock?.encounterId ||
      !clock.round ||
      !c.confirmed ||
      !c.points ||
      c.points > b.level ||
      c.points > availablePowerPoints(psi) ||
      (c.points - 1) % 3 !== 0 ||
      effectiveInt < 11 ||
      incapacitated ||
      d.conditions?.some((x) => !x.spellModifier) ||
      !c.powerId ||
      (!offensive && c.powerId !== "srd35-power-precognition-defensive") ||
      !learned.some((x) => x.powerId === c.powerId && x.level === 1)
    )
      return null;
    const keys = offensive
      ? ["attack.melee", "attack.ranged"]
      : ["armorClass.normal", "armorClass.touch", "save.fortitude", "save.reflex", "save.will"];
    const amount = 1 + Math.floor((c.points - 1) / 3);
    return save({
      ...d,
      psionics: spendPowerPoints(psi, c.points),
      conditions: [
        ...(d.conditions ?? []).filter((x) => x.sourceId !== c.powerId),
        ...keys.map((statistic) => ({
          conditionId: "psionic-insight",
          sourceId: c.powerId,
          managedCondition: true,
          spellEncounterId: clock.encounterId,
          spellExpiresRound: clock.round! + 10 * b.level,
          roundsRemaining: 10 * b.level,
          spellModifier: { statistic, type: "insight", amount },
        })),
      ] as NonNullable<Classic["details"]>["conditions"],
    });
  }
  if (c.action === "astral-construct") {
    if (c.usePsionicDevice) return null;
    if (
      !active ||
      !clock?.encounterId ||
      !clock.round ||
      !clock.version ||
      !clock.order ||
      !c.confirmed ||
      !c.points ||
      c.points > b.level ||
      c.points > availablePowerPoints(psi) ||
      !c.astralChoices ||
      c.distanceFeet === undefined ||
      c.distanceFeet > 25 + 5 * Math.floor(b.level / 2) ||
      effectiveInt < 11 ||
      incapacitated ||
      d.conditions?.length ||
      !learned.some((x) => x.powerId === "srd35-power-astral-construct" && x.level === 1) ||
      (d.summonedCreatures?.length ?? 0) >= 20
    )
      return null;
    const construct = createAstralConstruct(
      s,
      c.points,
      c.astralChoices,
      !!c.boostConstruct,
      c.operationId,
      {
        encounterId: clock.encounterId,
        round: clock.round,
        version: clock.version,
        order: clock.order,
      },
    );
    if (!construct) return null;
    return save({
      ...d,
      psionics: spendPowerPoints(psi, c.points),
      summonedCreatures: [...(d.summonedCreatures ?? []), construct],
      psion: {
        ...b,
        ...(b.psicrystal ? { psicrystal: { ...b.psicrystal, heldTouch: undefined } } : {}),
      },
    });
  }
  if (c.action === "manifest" && c.powerId === "srd35-power-body-purification") {
    const known = learned.find((x) => x.powerId === c.powerId);
    if (
      !c.confirmed ||
      !known ||
      effectiveInt < 10 + known.level ||
      !c.points ||
      c.points < 5 ||
      c.points > p.level ||
      c.points > availablePowerPoints(psi) ||
      !c.ability ||
      c.metapsionic ||
      d.conditions?.length
    )
      return null;
    const spent = spendPowerPoints(psi, c.points);
    return save({
      ...d,
      psion: {
        ...b,
        ...(b.psicrystal ? { psicrystal: { ...b.psicrystal, heldTouch: undefined } } : {}),
      },
      psionics: {
        ...spent,
      },
      abilities: {
        ...d.abilities,
        damage: {
          ...d.abilities?.damage,
          [c.ability]: Math.max(0, (d.abilities?.damage?.[c.ability] ?? 0) - (c.points - 3)),
        },
      },
    });
  }
  if (c.action === "manifest") {
    // Only reviewed effects execute, never reference-only powers.
    const surcharge =
      c.metapsionic === "empower-power" ? 2 : c.metapsionic === "maximize-power" ? 4 : 0;
    const baseCost = (c.points ?? 0) - surcharge;
    if (c.metapsionic && (!has(c.metapsionic) || !psi.psionicFocus)) return null;
    const known = learned.find((x) => x.powerId === c.powerId),
      power = c.powerId ? powerCatalog[c.powerId] : undefined;
    if (
      !c.confirmed ||
      !known ||
      !power ||
      power.xp ||
      effectiveInt < 10 + known.level ||
      c.powerId !== "srd35-power-body-adjustment" ||
      !c.points ||
      c.points > p.level ||
      c.points > availablePowerPoints(psi) ||
      baseCost < 5 ||
      (baseCost - 5) % 2 !== 0 ||
      d.conditions?.length
    )
      return null;
    const hp = d.combat?.hitPoints;
    if (!hp || hp.current === undefined || !hp.maximum || hp.current <= -10) return null;
    let amount = 0;
    for (let n = 0; n < 1 + (baseCost - 5) / 2; n++) {
      const die = c.metapsionic === "maximize-power" ? 12 : roll(12);
      if (!Number.isInteger(die) || die < 1 || die > 12) return null;
      amount += die;
    }
    if (c.metapsionic === "empower-power") amount = Math.floor(amount * 1.5);
    const spent = spendPowerPoints(psi, c.points);
    return save({
      ...d,
      psion: {
        ...b,
        ...(b.psicrystal ? { psicrystal: { ...b.psicrystal, heldTouch: undefined } } : {}),
      },
      psionics: {
        ...spent,
        psionicFocus: !!spent.psionicFocus && !c.metapsionic,
      },
      combat: {
        ...d.combat,
        hitPoints: {
          ...hp,
          current: Math.min(hp.maximum, hp.current + amount),
          nonlethal: Math.max(0, (hp.nonlethal ?? 0) - amount),
          stable: hp.current + amount >= 0 ? undefined : hp.stable,
        },
      },
    });
  }
  if (c.action === "create-crystal") {
    const hp = d.combat?.hitPoints?.maximum;
    const k = c.knowledgeSkill ? classicSkill(c.knowledgeSkill) : null;
    if (
      !has("psicrystal-affinity") ||
      b.psicrystal ||
      !c.personality ||
      !c.language ||
      !d.identity?.languages?.includes(c.language) ||
      !hp ||
      (c.personality === "sage" &&
        (!k ||
          !k.key.startsWith("knowledge-") ||
          !s.skillRankHalves.some((x) => x.skillId === k.key && x.halves >= 2))) ||
      (c.personality !== "sage" && c.knowledgeSkill)
    )
      return null;
    return update({
      ...b,
      psicrystal: {
        personality: c.personality,
        knowledgeSkill: k?.key,
        language: c.language,
        distanceFeet: 0,
        currentHp: Math.max(1, Math.floor(hp / 2)),
      },
    });
  }
  const crystal = b.psicrystal,
    cp = psicrystalProfile(s);
  if (!crystal || !cp || !c.confirmed || crystal.currentHp <= 0) return null;
  const die = (sides: number) => {
    const n = roll(sides);
    return Number.isInteger(n) && n >= 1 && n <= sides ? n : null;
  };
  const mutate = (patch: Partial<typeof crystal>, newPsi = psi) =>
    update({ ...b, psicrystal: { ...crystal, ...patch } }, newPsi);
  const mark =
    active && clock?.encounterId && clock.version
      ? { lastActed: { encounterId: clock.encounterId, version: clock.version } }
      : {};
  const acted =
    active &&
    crystal.lastActed?.encounterId === clock?.encounterId &&
    crystal.lastActed?.version === clock?.version;
  const injury = (damage: number) => ({
    temporaryHp: Math.max(0, (crystal.temporaryHp ?? 0) - damage),
    currentHp: Math.max(0, crystal.currentHp - Math.max(0, damage - (crystal.temporaryHp ?? 0))),
  });
  const abilityMod = (ability: keyof Classic["abilityScores"]) =>
    Math.floor(
      (s.abilityScores[ability] +
        (d.abilities?.inherent?.[ability] ?? 0) +
        (d.abilities?.temporary?.[ability] ?? 0) -
        (d.abilities?.damage?.[ability] ?? 0) -
        (d.abilities?.drain?.[ability] ?? 0) -
        10) /
        2,
    );
  const concentration = () =>
    Math.floor(
      (s.skillRankHalves.find((r) => r.skillId.replace(/^srd35-skill-/, "") === "concentration")
        ?.halves ?? 0) / 2,
    ) +
    abilityMod("con") +
    (psicrystalBonuses(s, "skill.concentration").psicrystalPersonality ?? 0);
  const clearShared = (distance: number) =>
    distance > 5 && crystal.vigor?.shared ? { temporaryHp: 0, vigor: undefined } : {};
  if (c.action === "crystal-position" && c.position && c.masterPosition) {
    const distance = gridDistance(c.position, c.masterPosition);
    return mutate({
      position: c.position,
      masterPosition: c.masterPosition,
      distanceFeet: distance,
      ...clearShared(distance),
    });
  }
  if (c.action === "crystal-move") {
    if (
      !active ||
      !clock?.encounterId ||
      !clock.version ||
      !crystal.position ||
      !crystal.masterPosition ||
      !c.path ||
      !c.movementMode ||
      c.movementMode === "swim" ||
      (crystal.move?.encounterId === clock.encounterId && crystal.move.version === clock.version)
    )
      return null;
    const speed =
      c.movementMode === "fly"
        ? cp.flySpeed
        : c.movementMode === "climb"
          ? cp.climbSpeed
          : cp.landSpeed;
    const feet = paladinPathFeet(crystal.position, c.path, !!c.difficultTerrain);
    if (feet === null || feet > speed || (acted && feet > 5)) return null;
    const position = c.path[c.path.length - 1],
      distance = gridDistance(position, crystal.masterPosition);
    return mutate({
      position,
      distanceFeet: distance,
      move: { encounterId: clock.encounterId, version: clock.version, feet },
      ...clearShared(distance),
    });
  }
  if (c.action === "crystal-skill") {
    const skill = c.skillId ? classicSkill(c.skillId) : null;
    if (!skill?.ability || c.dc === undefined || acted || (c.take10 && skill.key !== "climb"))
      return null;
    const prop = cp.landSpeed > 0,
      minimum = ["spot", "listen", "move-silently", "search"].includes(skill.key) ? 4 : 0;
    const ranks = Math.max(
      minimum,
      Math.floor(
        (s.skillRankHalves.find((r) => r.skillId.replace(/^srd35-skill-/, "") === skill.key)
          ?.halves ?? 0) / 2,
      ),
    );
    if ((skill.trained && ranks < 1) || (["str", "dex"].includes(skill.ability) && !prop))
      return null;
    const mod =
      skill.key === "climb"
        ? 2 + 8
        : skill.ability === "str"
          ? -5
          : skill.ability === "dex"
            ? 2
            : skill.ability === "int"
              ? Math.floor((cp.intelligence - 10) / 2)
              : 0;
    const modifier =
      ranks +
      mod +
      (["listen", "spot"].includes(skill.key) ? 2 : 0) +
      (skill.key === "hide" ? 12 : 0);
    const n = c.take10 ? 10 : die(20);
    if (n === null) return null;
    return mutate({
      lastSkill: { skillId: skill.key, roll: n, modifier, dc: c.dc, success: n + modifier >= c.dc },
      ...mark,
    });
  }
  if (c.action === "crystal-communicate" && c.communicationMode && c.message && cp.telepathy) {
    if (
      c.communicationMode === "speech" &&
      (!cp.speech ||
        !c.target ||
        !c.targetLanguage ||
        c.targetDistance === undefined ||
        c.targetDistance > 30)
    )
      return null;
    return mutate({
      lastCommunication: { mode: c.communicationMode, message: c.message, target: c.target },
    });
  }
  if (c.action === "crystal-resistance" && c.manifesterLevel && cp.powerResistance) {
    const n = die(20);
    if (n === null) return null;
    return mutate({
      lastResistance: {
        roll: n,
        manifesterLevel: c.manifesterLevel,
        resisted: n + c.manifesterLevel < cp.powerResistance,
      },
    });
  }
  if (c.action === "crystal-save" && c.saveKind && c.dc !== undefined && c.damage !== undefined) {
    const immune =
      (!!c.effect && c.effect !== "ordinary") ||
      (c.saveKind === "fortitude" && !c.affectsObjects && !c.harmless);
    const ability = c.saveKind === "fortitude" ? "con" : c.saveKind === "reflex" ? "dex" : "wis";
    const modifier = (d.combat?.savingThrows?.[c.saveKind]?.base ?? 0) + abilityMod(ability);
    const n = immune ? undefined : die(20);
    if (n === null) return null;
    const success = immune || n === 20 || (n !== 1 && (n ?? 0) + modifier >= c.dc);
    const damage = immune
      ? 0
      : success
        ? c.saveForHalf && c.saveKind !== "reflex"
          ? Math.floor(c.damage / 2)
          : 0
        : c.saveForHalf && c.saveKind === "reflex"
          ? Math.floor(c.damage / 2)
          : c.damage;
    return mutate({
      ...injury(Math.max(0, damage - (c.ignoreHardness ? 0 : 8))),
      lastSave: {
        kind: c.saveKind,
        roll: n,
        modifier,
        success,
        immune,
        damage: Math.max(0, damage - (c.ignoreHardness ? 0 : 8)),
      },
    });
  }
  if (c.action === "crystal-focus" || c.action === "crystal-spend-focus") {
    if (
      !has("psicrystal-containment") ||
      crystal.distanceFeet > 5 ||
      !(psi.currentPowerPoints ?? 0) ||
      acted
    )
      return null;
    if (c.action === "crystal-focus") {
      if (crystal.focus) return null;
      const n = die(20);
      if (n === null) return null;
      return mutate({ focus: n + concentration() >= 20, ...mark });
    }
    if (!crystal.focus || c.dc === undefined) return null;
    const modifier = concentration();
    return mutate({
      focus: false,
      lastSkill: {
        skillId: "concentration",
        roll: 15,
        modifier,
        dc: c.dc,
        success: 15 + modifier >= c.dc,
      },
      ...mark,
    });
  }
  if (["crystal-repair", "crystal-vigor", "crystal-touch-charge"].includes(c.action)) {
    const powerId =
      c.action === "crystal-repair"
        ? "srd35-power-psionic-repair-damage"
        : c.action === "crystal-vigor"
          ? "srd35-power-vigor"
          : "srd35-power-dissipating-touch";
    const known = learned.find((x) => x.powerId === powerId);
    if (
      !known ||
      effectiveInt < 10 + known.level ||
      !c.points ||
      c.points > b.level ||
      c.points > availablePowerPoints(psi) ||
      crystal.distanceFeet > 5 ||
      incapacitated ||
      acted ||
      d.conditions?.length
    )
      return null;
    const nextPsi = spendPowerPoints(psi, c.points);
    if (c.action === "crystal-touch-charge") {
      if (!cp.touchDelivery || crystal.heldTouch) return null;
      return mutate(
        { heldTouch: { powerId: "srd35-power-dissipating-touch", points: c.points }, ...mark },
        nextPsi,
      );
    }
    if (c.action === "crystal-repair") {
      if (c.points < 3 || (c.points - 3) % 2 !== 0) return null;
      let total = b.level;
      for (let j = 0; j < 3 + (c.points - 3) / 2; j++) {
        const n = die(8);
        if (n === null) return null;
        total += n;
      }
      const amount = Math.min(total, Math.max(0, cp.maximumHp - crystal.currentHp));
      return mutate(
        {
          currentHp: crystal.currentHp + amount,
          heldTouch: undefined,
          lastPower: { powerId, amount },
          ...mark,
        },
        nextPsi,
      );
    }
    if (!active || !clock?.encounterId || !clock.round || !c.shareMode) return null;
    const temporaryHp = c.points * 5,
      expiresRound = clock.round + b.level * 10;
    const crystalNext = {
      ...crystal,
      heldTouch: undefined,
      temporaryHp,
      vigor: { encounterId: clock.encounterId, expiresRound, shared: c.shareMode === "both" },
      lastPower: { powerId, amount: temporaryHp },
      ...mark,
    };
    if (c.shareMode === "crystal") return update({ ...b, psicrystal: crystalNext }, nextPsi);
    const hp = d.combat?.hitPoints;
    if (!hp) return null;
    return save({
      ...d,
      psion: { ...b, psicrystal: crystalNext },
      psionics: nextPsi,
      combat: {
        ...d.combat,
        hitPoints: { ...hp, temporary: temporaryHp },
        temporarySpellHp: { encounterId: clock.encounterId, expiresRound },
      },
    });
  }
  if (c.action === "crystal-distance" && c.distanceFeet !== undefined)
    return update({
      ...b,
      psicrystal: {
        ...crystal,
        distanceFeet: c.distanceFeet,
        location: c.location,
        position: undefined,
        masterPosition: undefined,
        ...clearShared(c.distanceFeet),
      },
    });
  if (c.action === "crystal-injury" && c.damage)
    return update({
      ...b,
      psicrystal: { ...crystal, ...injury(Math.max(0, c.damage - (c.ignoreHardness ? 0 : 8))) },
    });
  if (c.action === "crystal-propel")
    return update({ ...b, psicrystal: { ...crystal, propulsionDay: b.lastRecoveryDay ?? 0 } });
  if (c.action === "crystal-flight" && cp.flight)
    return update({ ...b, psicrystal: { ...crystal, flightDay: b.lastRecoveryDay ?? 0 } });
  if (
    c.action === "crystal-sight" &&
    cp.sightLink &&
    crystal.location &&
    c.gameDay &&
    c.gameDay === (b.lastRecoveryDay ?? 0) &&
    crystal.lastSightDay !== c.gameDay
  )
    return update({ ...b, psicrystal: { ...crystal, lastSightDay: c.gameDay } });
  return null;
}
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const source = {
  key: "revised-srd-35-psionic-classes",
  locator: "PsionicClasses: Psion and Psicrystals",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
const feature = (id: string, name: string) =>
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "feature",
    id,
    revision: 1,
    ruleset: pin,
    name,
    metadata: { visibility: "catalog", tags: ["psion", "psionic", "srd35"], source },
    data: {},
  });
export const psionCatalog = [
  feature("srd35-psion-bonus-feat", "Psion bonus feat"),
  feature("srd35-psion-psicrystal", "Psicrystal abilities"),
  ...psionDisciplines.map((name) =>
    d20EntitySchema.parse({
      schemaVersion: 1,
      kind: "subclass",
      id: name,
      revision: 1,
      ruleset: pin,
      name: name[0].toUpperCase() + name.slice(1),
      metadata: { visibility: "catalog", tags: ["psion", "psionic", name], source },
      data: { category: "subclass", maximumClassLevel: 20, adjudication: "reference" },
    }),
  ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "psion",
    revision: 1,
    ruleset: pin,
    name: "Psion",
    summary:
      "Intelligence-based manifester with six disciplines, power points, and psionic bonus feats.",
    metadata: { visibility: "catalog", tags: ["psion", "psionic", "srd35"], source },
    data: {
      category: "base",
      maximumClassLevel: 20,
      adjudication: "reference",
      hitDie: 4,
      keyAbilities: ["int"],
      skillPoints: { perLevel: 2, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = psionProfile(i + 1, 10)!;
        return {
          level: p.level,
          grants: p.bonusFeats.includes(p.level)
            ? [{ kind: "feature", id: "srd35-psion-bonus-feat", revision: 1, ruleset: pin }]
            : [],
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            "power-points": p.basePoints,
            "powers-known": p.powersKnown,
            "max-power-level": p.maximumPowerLevel,
            "bonus-feats": p.bonusFeats.length,
          },
        };
      }),
    },
  }),
];

export const crystalDeliverySchema = z.strictObject({
  operationId: z.uuid(),
  characterId: id,
  targetId: id,
  expectedRevision: z.number().int().positive(),
  targetRevision: z.number().int().positive(),
  expectedBranch: z.number().int().nonnegative(),
  encounterId: z.uuid(),
  encounterVersion: z.number().int().positive(),
  mode: z.enum(["touch", "channel"]),
  confirmed: z.literal(true),
  distanceFeet: z.number().int().min(0).max(1000),
  powerId: id.optional(),
  points: z.number().int().min(1).max(20).optional(),
});
export function resolveCrystalDelivery(
  raw: unknown,
  targetRaw: unknown,
  command: unknown,
  clock: {
    status: string;
    encounterId: string;
    version: number;
    round: number;
    order: { characterId: string }[];
    turn: number;
  },
  touchAC: number | undefined,
  resistance: number,
  roll: (sides: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(targetRaw),
    q = crystalDeliverySchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !t.success ||
    t.data.system !== CampaignSystem.Dnd35 ||
    !q.success
  )
    return null;
  const s = a.data,
    d = s.details,
    b = verifiedPsion(s),
    p = psicrystalProfile(s),
    c = q.data,
    crystal = b?.psicrystal,
    psi = d?.psionics;
  if (
    !b ||
    !crystal ||
    !p ||
    !psi ||
    !d ||
    crystal.currentHp <= 0 ||
    c.characterId === c.targetId ||
    clock.status !== "active" ||
    c.encounterId !== clock.encounterId ||
    c.encounterVersion !== clock.version ||
    clock.order[clock.turn]?.characterId !== c.characterId ||
    (crystal.lastActed?.encounterId === clock.encounterId &&
      crystal.lastActed.version === clock.version) ||
    touchAC === undefined
  )
    return null;
  const target = t.data,
    hp = target.details?.combat?.hitPoints;
  if (!hp || hp.current === undefined || hp.maximum === undefined || hp.current <= -10) return null;
  const int =
    s.abilityScores.int +
    (d.abilities?.inherent?.int ?? 0) +
    (d.abilities?.temporary?.int ?? 0) -
    (d.abilities?.damage?.int ?? 0) -
    (d.abilities?.drain?.int ?? 0);
  let points: number,
    nextPsi = psi,
    bonus: number;
  if (c.mode === "touch") {
    if (
      !p.touchDelivery ||
      !crystal.heldTouch ||
      c.distanceFeet !== 0 ||
      c.powerId ||
      c.points ||
      p.landSpeed === 0
    )
      return null;
    points = crystal.heldTouch.points;
    bonus = 4 + 2 + Math.floor(b.level / 2);
  } else {
    if (
      !p.channelPower ||
      !p.telepathy ||
      c.powerId !== "srd35-power-energy-ray" ||
      !c.points ||
      c.points > b.level ||
      c.points > availablePowerPoints(psi) ||
      c.distanceFeet > 25 + 5 * Math.floor(b.level / 2) ||
      !psi.powers?.some((x) => x.powerId === c.powerId && int >= 10 + x.level) ||
      d.conditions?.length ||
      (d.combat?.hitPoints?.current ?? 0) <= 0
    )
      return null;
    points = c.points;
    bonus = (d.combat?.baseAttackBonus ?? 0) + Math.floor((s.abilityScores.dex - 10) / 2);
    nextPsi = spendPowerPoints(psi, points);
  }
  const die = roll(20);
  if (!Number.isInteger(die) || die < 1 || die > 20) return null;
  const hit = die === 20 || (die !== 1 && die + bonus >= touchAC);
  let resisted = false,
    damage = 0;
  if (hit && resistance > 0) {
    const n = roll(20);
    if (n < 1 || n > 20 || !Number.isInteger(n)) return null;
    resisted = n + b.level < resistance;
  }
  if (hit && !resisted) {
    for (let i = 0; i < points; i++) {
      const n = roll(6);
      if (n < 1 || n > 6 || !Number.isInteger(n)) return null;
      damage += n;
    }
    // Channeled Energy Ray uses the reviewed sonic option (one less damage per die, minimum zero).
    if (c.mode === "channel") {
      const resist =
        target.details?.combat?.energyResistance?.filter((r) => r.typeId === "sonic") ?? [];
      if (resist.length > 1) return null;
      damage = Math.max(0, damage - points - (resist[0]?.amount ?? 0));
    }
  }
  const next = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      psionics: nextPsi,
      psion: {
        ...b,
        psicrystal: {
          ...crystal,
          heldTouch: c.mode === "touch" && !hit ? crystal.heldTouch : undefined,
          lastActed: { encounterId: clock.encounterId, version: clock.version },
          lastPower: {
            powerId:
              c.mode === "touch" ? "srd35-power-dissipating-touch" : "srd35-power-energy-ray",
            amount: damage,
          },
        },
      },
    },
  });
  const temporary = hp.temporary ?? 0,
    remaining = hp.current - Math.max(0, damage - temporary);
  const targetNext = characterSheetSchema.safeParse({
    ...target,
    details: {
      ...target.details,
      combat: {
        ...target.details?.combat,
        hitPoints: {
          ...hp,
          current: remaining,
          temporary: Math.max(0, temporary - damage),
          stable: remaining < 0 && damage > 0 ? false : hp.stable,
        },
      },
    },
  });
  return next.success && targetNext.success
    ? {
        sheet: next.data,
        targetSheet: targetNext.data,
        hit,
        resisted,
        damage,
        roll: die,
        modifier: bonus,
      }
    : null;
}
