import { psionicFeatEligibility, psionicFeatRule } from "./dnd35-psionic-feats";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicSkillPointBudget } from "./dnd35-skills";
import {
  fighterFeatEligibility,
  fighterHasFeat,
  fighterBonusFeats,
  fighterWeaponDefinition,
} from "./dnd35-fighter";
import { d20EntitySchema } from "@/shared/d20/entities";
import powerData from "./dnd35-psionic-powers.json";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const powers: Record<string, { lists: Record<string, number> }> = powerData;
const points = [0, 1, 3, 5, 7, 11, 15, 19, 23, 27, 35, 43, 51, 59, 67, 79, 91, 103, 115, 127];
const bonusLevels = [1, 2, 5, 8, 11, 14, 17, 20];
const id = z.string().min(1).max(128);
const norm = (s: string) => s.replace(/^srd35-feat-/, "");
const canonicalWeapon = (s: string) => s.replace(/^srd35-weapon-/, "");
export function psychicWarriorProfile(level: number, wisdom: number) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > 20 ||
    !Number.isInteger(wisdom) ||
    wisdom < 0
  )
    return null;
  const bonus = Math.floor((Math.max(0, Math.floor((wisdom - 10) / 2)) * level) / 2);
  return {
    level,
    hitDie: 8,
    baseAttack: Math.floor((3 * level) / 4),
    fortitude: 2 + Math.floor(level / 2),
    reflex: Math.floor(level / 3),
    will: Math.floor(level / 3),
    basePoints: points[level - 1],
    bonusPoints: bonus,
    maximumPoints: points[level - 1] + bonus,
    powersKnown: level,
    maximumPowerLevel: Math.min(6, Math.ceil(level / 3)),
    bonusFeats: bonusLevels.filter((x) => x <= level),
  };
}
export function verifiedPsychicWarrior(s: Classic) {
  const b = s.details?.psychicWarrior,
    rows =
      s.details?.advancement?.classLevels?.filter((x) => x.classId === "psychic-warrior") ?? [];
  return b &&
    rows.length === 1 &&
    rows[0].level === b.level &&
    s.details?.psionics?.manifesterLevel === b.level &&
    s.details.psionics.ability === "wis"
    ? b
    : null;
}
export function psychicWarriorPowerLevel(id: string, expanded = false) {
  const p = Object.prototype.hasOwnProperty.call(powers, id) ? powers[id] : undefined;
  return p
    ? expanded
      ? Math.min(...Object.values(p.lists))
      : (p.lists["psychic-warrior"] ?? null)
    : null;
}
export function psychicWarriorFeatEligibility(s: Classic, raw: string, choice?: string) {
  const feat = norm(raw),
    rule = psionicFeatRule(feat);
  if (rule?.category === "psionic") {
    const result = psionicFeatEligibility(s, feat, choice);
    if (
      choice &&
      ![
        "expanded-knowledge",
        "aligned-attack",
        "improved-psicrystal",
        "metamorphic-transfer",
      ].includes(feat)
    )
      return { status: "unmet" as const, missing: [...result.missing, "unexpected-choice"] };
    return result;
  }
  return fighterBonusFeats.includes(feat)
    ? fighterFeatEligibility(s, feat, choice)
    : { status: "unknown" as const, missing: ["unreviewed-psychic-warrior-feat"] };
}
export const psychicWarriorCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum(["advance", "learn", "choose-feat", "recover", "set-weapon-profile"]),
  powerIds: z.array(id).min(1).max(20).optional(),
  featId: id.optional(),
  bonusLevel: z.number().int().min(1).max(20).optional(),
  choice: id.optional(),
  confirmed: z.literal(true).optional(),
  gameDay: z.number().int().min(1).max(99999999).optional(),
  attackId: id.optional(),
  weaponDefinitionId: id.optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
export function updatePsychicWarrior(raw: unknown, command: unknown, clock?: { status: string }) {
  const parsed = characterSheetSchema.safeParse(raw),
    req = psychicWarriorCommandSchema.safeParse(command);
  if (
    !parsed.success ||
    parsed.data.system !== CampaignSystem.Dnd35 ||
    !req.success ||
    clock?.status === "active" ||
    req.data.encounterId ||
    req.data.encounterVersion
  )
    return null;
  const s = parsed.data,
    d = s.details,
    c = req.data,
    old = verifiedPsychicWarrior(s);
  if (!d || (d.psychicWarrior && !old)) return null;
  const psi = d.psionics,
    wis = s.abilityScores.wis;
  const save = (details: Classic["details"]) => {
    const r = characterSheetSchema.safeParse({ ...s, details });
    return r.success ? r.data : null;
  };
  if (c.action === "advance") {
    if (
      (!old &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length ||
          psi?.powers?.length)) ||
      (old && d.advancement?.classLevels?.length !== 1) ||
      d.conditions?.length ||
      d.combat?.concentration
    )
      return null;
    const level = (old?.level ?? 0) + 1,
      p = psychicWarriorProfile(level, wis),
      prev = old ? psychicWarriorProfile(old.level, wis) : null,
      threshold = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || threshold === null || s.experience < threshold) return null;
    const hp = d.combat?.hitPoints,
      hpGain = Math.max(1, (level === 1 ? 8 : 5) + Math.floor((s.abilityScores.con - 10) / 2));
    // Recorded bonus sources are carried forward, but only a class advancement adds the new allotment.
    const extra = old
      ? Math.max(0, (psi?.maximumPowerPoints ?? 0) - (prev?.maximumPoints ?? 0))
      : Math.max(0, psi?.bonusPowerPoints ?? 0);
    const max = p.maximumPoints + extra,
      current = old
        ? Math.min(
            max,
            (psi?.currentPowerPoints ?? 0) + Math.max(0, max - (psi?.maximumPowerPoints ?? 0)),
          )
        : max;
    return save({
      ...d,
      psychicWarrior: { ...old, level, bonusChoices: old?.bonusChoices ?? [] },
      psionics: {
        ability: "wis",
        manifesterLevel: level,
        maximumPowerPoints: max,
        currentPowerPoints: current,
        bonusPowerPoints: p.bonusPoints + extra,
        psionicFocus: !!old && current > 0 && !!psi?.psionicFocus,
        powers: psi?.powers ?? [],
      },
      skillRulesMode: "core-class",
      featRulesMode: d.featRulesMode ?? "derived",
      advancement: {
        ...d.advancement,
        classLevels: [{ classId: "psychic-warrior", level, hitDie: 8 }],
        skillAllocationLevel: level,
        skillAllocationClassId: "psychic-warrior",
        unspentSkillPoints:
          (d.advancement?.unspentSkillPoints ?? 0) +
          (classicSkillPointBudget(
            "psychic-warrior",
            Math.floor((s.abilityScores.int - 10) / 2),
            level === 1,
            ["human", "srd35-race-human"].includes(d.identity?.raceId ?? ""),
          ) ?? 0),
      },
      combat: {
        ...d.combat,
        armorClass: d.combat?.armorClass ?? {},
        hitPoints: {
          ...hp,
          current: (hp?.current ?? 0) + hpGain,
          maximum: (hp?.maximum ?? 0) + hpGain,
        },
        baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + p.baseAttack - (prev?.baseAttack ?? 0),
        savingThrows: Object.fromEntries(
          (["fortitude", "reflex", "will"] as const).map((k) => [
            k,
            {
              ...d.combat?.savingThrows?.[k],
              base: (d.combat?.savingThrows?.[k]?.base ?? 0) + p[k] - (prev?.[k] ?? 0),
            },
          ]),
        ),
      },
      proficiencies: {
        ...d.proficiencies,
        weaponIds: [...new Set([...(d.proficiencies?.weaponIds ?? []), "simple", "martial"])],
        armorIds: ["light", "medium", "heavy"],
        shieldIds: ["buckler", "light-shield", "heavy-shield"],
      },
    });
  }
  if (!old || !psi) return null;
  const p = psychicWarriorProfile(old.level, wis);
  if (!p) return null;
  const learned = psi.powers ?? [];
  if (c.action === "learn") {
    if (
      !c.powerIds ||
      new Set(c.powerIds).size !== c.powerIds.length ||
      c.powerIds.length + learned.filter((x) => x.sourceId !== "expanded-knowledge").length >
        p.powersKnown
    )
      return null;
    const newPowers = c.powerIds.map((powerId) => ({
      powerId,
      level: psychicWarriorPowerLevel(powerId),
      sourceId: "psychic-warrior",
    }));
    if (
      newPowers.some(
        (x) =>
          x.level === null ||
          x.level > p.maximumPowerLevel ||
          wis < 10 + x.level ||
          learned.some((y) => y.powerId === x.powerId),
      )
    )
      return null;
    return save({
      ...d,
      psionics: {
        ...psi,
        powers: [...learned, ...newPowers.map((x) => ({ ...x, level: x.level ?? 0 }))],
      },
    });
  }
  if (c.action === "recover") {
    if (!c.confirmed || !c.gameDay || c.gameDay <= (old.lastRecoveryDay ?? 0)) return null;
    return save({
      ...d,
      psychicWarrior: { ...old, lastRecoveryDay: c.gameDay },
      psionics: {
        ...psi,
        currentPowerPoints: psi.maximumPowerPoints,
        temporaryPowerPoints: 0,
        temporaryPowerExpiry: undefined,
        psionicFocus: false,
      },
    });
  }
  if (c.action === "set-weapon-profile") {
    if (
      !c.confirmed ||
      !c.attackId ||
      !c.weaponDefinitionId ||
      !d.combat?.attacks?.some((x) => x.id === c.attackId)
    )
      return null;
    const weapon = canonicalWeapon(c.weaponDefinitionId),
      def = fighterWeaponDefinition(weapon);
    if (
      !def ||
      (!["simple-weapons", "martial-weapons"].includes(def.category) &&
        !fighterHasFeat(s, "exotic-weapon-proficiency", weapon))
    )
      return null;
    return save({
      ...d,
      combat: {
        ...d.combat,
        attacks: d.combat.attacks.map((x) =>
          x.id === c.attackId ? { ...x, weaponDefinitionId: "srd35-weapon-" + weapon } : x,
        ),
      },
    });
  }
  const feat = norm(c.featId ?? ""),
    choice = c.choice
      ? feat === "expanded-knowledge"
        ? c.choice
        : canonicalWeapon(c.choice)
      : undefined;
  if (
    !c.bonusLevel ||
    !p.bonusFeats.includes(c.bonusLevel) ||
    old.bonusChoices.some((x) => x.level === c.bonusLevel) ||
    (fighterHasFeat(s, feat, choice) && !psionicFeatRule(feat)?.repeatable) ||
    psychicWarriorFeatEligibility(s, feat, choice).status !== "met"
  )
    return null;
  let next = psi;
  if (feat === "expanded-knowledge") {
    const rank = choice ? psychicWarriorPowerLevel(choice, true) : null;
    if (
      !choice ||
      rank === null ||
      rank >= p.maximumPowerLevel ||
      wis < 10 + rank ||
      learned.some((x) => x.powerId === choice)
    )
      return null;
    next = {
      ...psi,
      powers: [...learned, { powerId: choice, level: rank, sourceId: "expanded-knowledge" }],
    };
  }
  if (feat === "psionic-talent") {
    const n = 2 + (d.feats ?? []).filter((x) => norm(x.featId) === feat).length;
    next = {
      ...psi,
      maximumPowerPoints: (psi.maximumPowerPoints ?? 0) + n,
      currentPowerPoints: (psi.currentPowerPoints ?? 0) + n,
      bonusPowerPoints: (psi.bonusPowerPoints ?? 0) + n,
    };
  }
  const hp = d.combat?.hitPoints,
    psionic = (x: string) => psionicFeatRule(norm(x))?.category === "psionic";
  const gain =
    feat === "psionic-body"
      ? 2 * (1 + (d.feats ?? []).filter((x) => psionic(x.featId)).length)
      : psionic(feat) && fighterHasFeat(s, "psionic-body")
        ? 2
        : 0;
  return save({
    ...d,
    psychicWarrior: {
      ...old,
      bonusChoices: [...old.bonusChoices, { level: c.bonusLevel, featId: feat, choice }],
    },
    psionics: next,
    feats: [...(d.feats ?? []), { featId: feat, choice, sourceId: "psychic-warrior" }],
    ...(gain && hp
      ? {
          combat: {
            ...d.combat,
            hitPoints: {
              ...hp,
              maximum: (hp.maximum ?? 0) + gain,
              current: (hp.current ?? 0) + gain,
            },
          },
        }
      : {}),
    ...(feat === "exotic-weapon-proficiency" && choice
      ? {
          proficiencies: {
            ...d.proficiencies,
            weaponIds: [...new Set([...(d.proficiencies?.weaponIds ?? []), choice])],
          },
        }
      : {}),
  });
}
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const source = {
  key: "revised-srd-35-psionic-classes",
  locator: "PsionicClasses: Psychic Warrior",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
const feature = {
  kind: "feature",
  id: "srd35-psychic-warrior-bonus-feat",
  revision: 1,
  ruleset: pin,
};
export const psychicWarriorCatalog = [
  d20EntitySchema.parse({
    schemaVersion: 1,
    ...feature,
    name: "Psychic Warrior bonus feat",
    metadata: { visibility: "catalog", tags: ["psychic-warrior", "psionic", "bonus-feat"], source },
    data: {},
  }),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "psychic-warrior",
    revision: 1,
    ruleset: pin,
    name: "Psychic Warrior",
    summary:
      "Martial psionic manifester with Wisdom-based power points and eight combat or psionic bonus feats.",
    metadata: { visibility: "catalog", tags: ["psychic-warrior", "psionic", "martial"], source },
    data: {
      category: "base",
      maximumClassLevel: 20,
      adjudication: "reference",
      hitDie: 8,
      keyAbilities: ["wis", "str", "con"],
      skillPoints: { perLevel: 2, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      casting: [{ tradition: "psionic", ability: "wis", mode: "spontaneous", maximumRank: 6 }],
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = psychicWarriorProfile(i + 1, 10)!;
        return {
          level: p.level,
          grants: p.bonusFeats.includes(p.level) ? [feature] : [],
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
