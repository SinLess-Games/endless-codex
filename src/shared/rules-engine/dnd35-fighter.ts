import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicMinimumExperience } from "./dnd35-progression";
import { d20EntitySchema } from "@/shared/d20/entities";
import sourceCatalog from "./dnd35-fighter-catalog.json";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const core = (s: string) => s.replace(/^srd35-feat-/, "");
const weaponKey = (s: string) => s.replace(/^srd35-weapon-/, "");
const weapons: Record<
  string,
  {
    category: string;
    handling: string;
    critical: { threatMinimum: number; multiplier: number } | null;
  }
> = sourceCatalog.weapons;
const allow = new Set(sourceCatalog.feats);
type Req =
  | { ability: keyof Classic["abilityScores"]; minimum: number }
  | { bab: number }
  | { feat: string; matching?: true }
  | { fighter: number }
  | { ride: number };
const ab = (ability: keyof Classic["abilityScores"], minimum: number): Req => ({
  ability,
  minimum,
});
const feat = (feat: string, matching?: true): Req => ({ feat, matching });
const reqs: Record<string, Req[]> = {
  "blind-fight": [],
  cleave: [ab("str", 13), feat("power-attack")],
  "combat-expertise": [ab("int", 13)],
  "combat-reflexes": [],
  "deflect-arrows": [ab("dex", 13), feat("improved-unarmed-strike")],
  dodge: [ab("dex", 13)],
  "exotic-weapon-proficiency": [{ bab: 1 }],
  "far-shot": [feat("point-blank-shot")],
  "great-cleave": [ab("str", 13), feat("power-attack"), feat("cleave"), { bab: 4 }],
  "greater-two-weapon-fighting": [
    ab("dex", 19),
    feat("two-weapon-fighting"),
    feat("improved-two-weapon-fighting"),
    { bab: 11 },
  ],
  "greater-weapon-focus": [{ fighter: 8 }, feat("weapon-focus", true)],
  "greater-weapon-specialization": [
    { fighter: 12 },
    feat("weapon-focus", true),
    feat("greater-weapon-focus", true),
    feat("weapon-specialization", true),
  ],
  "improved-bull-rush": [ab("str", 13), feat("power-attack")],
  "improved-critical": [{ bab: 8 }],
  "improved-disarm": [ab("int", 13), feat("combat-expertise")],
  "improved-grapple": [ab("dex", 13), feat("improved-unarmed-strike")],
  "improved-initiative": [],
  "improved-overrun": [ab("str", 13), feat("power-attack")],
  "improved-precise-shot": [
    ab("dex", 19),
    feat("point-blank-shot"),
    feat("precise-shot"),
    { bab: 11 },
  ],
  "improved-shield-bash": [],
  "improved-sunder": [ab("str", 13), feat("power-attack")],
  "improved-trip": [ab("int", 13), feat("combat-expertise")],
  "improved-feint": [ab("int", 13), feat("combat-expertise")],
  "improved-two-weapon-fighting": [ab("dex", 17), feat("two-weapon-fighting"), { bab: 6 }],
  "improved-unarmed-strike": [],
  manyshot: [ab("dex", 17), feat("point-blank-shot"), feat("rapid-shot"), { bab: 6 }],
  mobility: [ab("dex", 13), feat("dodge")],
  "mounted-archery": [{ ride: 1 }, feat("mounted-combat")],
  "mounted-combat": [{ ride: 1 }],
  "point-blank-shot": [],
  "power-attack": [ab("str", 13)],
  "precise-shot": [feat("point-blank-shot")],
  "quick-draw": [{ bab: 1 }],
  "rapid-reload": [],
  "rapid-shot": [ab("dex", 13), feat("point-blank-shot")],
  "ride-by-attack": [{ ride: 1 }, feat("mounted-combat")],
  "shot-on-the-run": [
    ab("dex", 13),
    feat("dodge"),
    feat("mobility"),
    feat("point-blank-shot"),
    { bab: 4 },
  ],
  "snatch-arrows": [ab("dex", 15), feat("deflect-arrows"), feat("improved-unarmed-strike")],
  "spirited-charge": [{ ride: 1 }, feat("mounted-combat"), feat("ride-by-attack")],
  "spring-attack": [ab("dex", 13), feat("dodge"), feat("mobility"), { bab: 4 }],
  "stunning-fist": [ab("dex", 13), ab("wis", 13), feat("improved-unarmed-strike"), { bab: 8 }],
  trample: [{ ride: 1 }, feat("mounted-combat")],
  "two-weapon-defense": [ab("dex", 15), feat("two-weapon-fighting")],
  "two-weapon-fighting": [ab("dex", 15)],
  "weapon-finesse": [{ bab: 1 }],
  "weapon-focus": [{ bab: 1 }],
  "weapon-specialization": [{ fighter: 4 }, feat("weapon-focus", true)],
  "whirlwind-attack": [
    ab("dex", 13),
    ab("int", 13),
    feat("combat-expertise"),
    feat("dodge"),
    feat("mobility"),
    feat("spring-attack"),
    { bab: 4 },
  ],
};
const weaponFeats = new Set([
  "weapon-focus",
  "greater-weapon-focus",
  "weapon-specialization",
  "greater-weapon-specialization",
  "improved-critical",
  "exotic-weapon-proficiency",
  "rapid-reload",
]);
export function fighterProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    hitDie: 10,
    baseAttack: level,
    fortitude: 2 + Math.floor(level / 2),
    reflex: Math.floor(level / 3),
    will: Math.floor(level / 3),
    bonusFeats: [1, ...Array.from({ length: Math.floor(level / 2) }, (_, n) => (n + 1) * 2)],
  };
}
export function verifiedFighter(s: Classic) {
  const f = s.details?.fighter,
    rows = s.details?.advancement?.classLevels?.filter((x) => x.classId === "fighter") ?? [];
  return f && rows.length === 1 && rows[0].level === f.level ? f : null;
}
export function fighterHasFeat(s: Classic, featId: string, choice?: string) {
  return !!s.details?.feats?.some(
    (x) =>
      core(x.featId) === featId &&
      (choice === undefined || weaponKey(x.choice ?? "") === weaponKey(choice)),
  );
}
function proficiency(s: Classic, key: string) {
  if (["unarmed-strike", "grapple"].includes(key)) return true;
  const w = weapons[key],
    owned = s.details?.proficiencies?.weaponIds ?? [];
  return (
    !!w &&
    (owned.includes(key) ||
      owned.includes("srd35-weapon-" + key) ||
      owned.includes(w.category.replace(/-weapons$/, "")) ||
      fighterHasFeat(s, "exotic-weapon-proficiency", key))
  );
}
export function fighterFeatEligibility(s: Classic, raw: string, choice?: string) {
  const id = core(raw),
    key = choice ? weaponKey(choice) : undefined,
    rule = reqs[id],
    level = verifiedFighter(s)?.level ?? 0;
  if (!allow.has(id) || !rule)
    return { status: "unknown" as const, missing: ["not-reviewed-fighter-feat"] };
  const missing: string[] = [];
  if (weaponFeats.has(id)) {
    if (!key || (!weapons[key] && !["unarmed-strike", "grapple", "ray"].includes(key)))
      missing.push("weapon-choice");
    else if (id === "exotic-weapon-proficiency") {
      if (weapons[key]?.category !== "exotic-weapons") missing.push("exotic-weapon");
      if (
        ["sword-bastard", "bastard-sword", "waraxe-dwarven", "dwarven-waraxe"].includes(key) &&
        s.abilityScores.str < 13
      )
        missing.push("str:13");
    } else {
      if (!(key === "ray" && id === "weapon-focus") && !proficiency(s, key))
        missing.push("proficiency:" + key);
      if (id === "rapid-reload" && !key.includes("crossbow")) missing.push("crossbow-choice");
    }
  } else if (choice) missing.push("unexpected-choice");
  const d = s.details;
  for (const r of rule) {
    if ("ability" in r) {
      const score =
        s.abilityScores[r.ability] +
        (d?.abilities?.inherent?.[r.ability] ?? 0) -
        (d?.abilities?.drain?.[r.ability] ?? 0);
      if (score < r.minimum) missing.push(r.ability + ":" + r.minimum);
    } else if ("bab" in r) {
      if ((d?.combat?.baseAttackBonus ?? 0) < r.bab) missing.push("bab:" + r.bab);
    } else if ("fighter" in r) {
      if (level < r.fighter) missing.push("fighter:" + r.fighter);
    } else if ("ride" in r) {
      if (
        !s.skillRankHalves.some(
          (x) => ["ride", "srd35-skill-ride"].includes(x.skillId) && x.halves >= r.ride * 2,
        )
      )
        missing.push("ride:" + r.ride);
    } else if (!fighterHasFeat(s, r.feat, r.matching ? key : undefined))
      missing.push("feat:" + r.feat);
  }
  return { status: missing.length ? ("unmet" as const) : ("met" as const), missing };
}
export const fighterBonusFeats = sourceCatalog.feats.filter((x) => !!reqs[x]);
export function fighterWeaponBonuses(s: Classic, key: string | undefined, attackId: string) {
  const f = verifiedFighter(s);
  const pw = s.details?.psychicWarrior;
  const warrior =
    !!pw &&
    s.details?.advancement?.classLevels?.some(
      (x) => x.classId === "psychic-warrior" && x.level === pw.level,
    ) &&
    s.details?.psionics?.manifesterLevel === pw.level;
  if ((!f && !warrior) || s.details?.featRulesMode !== "derived" || !key || !proficiency(s, key))
    return { attack: 0, damage: 0, critical: false };
  const active = (id: string) =>
    fighterHasFeat(s, id, key) && fighterFeatEligibility(s, id, key).status === "met";
  return {
    attack: Number(active("weapon-focus")) + Number(active("greater-weapon-focus")),
    damage:
      2 * Number(active("weapon-specialization")) +
      2 * Number(active("greater-weapon-specialization")),
    critical: active("improved-critical") && !!attackId,
  };
}
export function fighterWeaponDefinition(key: string) {
  return weapons[weaponKey(key)] ?? null;
}
const id = z.string().min(1).max(128);
export const fighterCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum(["advance", "choose-feat", "set-weapon-profile"]),
  bonusLevel: z.number().int().min(1).max(20).optional(),
  featId: id.optional(),
  attackId: id.optional(),
  weaponDefinitionId: id.optional(),
  confirmed: z.literal(true).optional(),
  choice: id.optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
type Clock = { status: string };
export function updateFighter(raw: unknown, command: unknown, clock?: Clock) {
  const a = characterSheetSchema.safeParse(raw),
    q = fighterCommandSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !q.success ||
    clock?.status === "active" ||
    q.data.encounterId ||
    q.data.encounterVersion
  )
    return null;
  const s = a.data,
    d = s.details,
    b = verifiedFighter(s),
    c = q.data;
  if (!d || (d.fighter && !b)) return null;
  if (c.action === "advance") {
    if (
      c.featId ||
      c.choice ||
      c.bonusLevel ||
      d.conditions?.length ||
      d.combat?.concentration ||
      (!b &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length)) ||
      (b && d.advancement?.classLevels?.length !== 1)
    )
      return null;
    const level = (b?.level ?? 0) + 1,
      p = fighterProfile(level),
      old = b ? fighterProfile(b.level) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || xp === null || s.experience < xp) return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 10 : 6) + Math.floor((s.abilityScores.con - 10) / 2));
    const r = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        fighter: { ...b, level },
        skillRulesMode: "core-class",
        featRulesMode: d.featRulesMode ?? "derived",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "fighter", level, hitDie: 10 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "fighter",
          unspentSkillPoints:
            (d.advancement?.unspentSkillPoints ?? 0) +
            Math.max(1, 2 + Math.floor((s.abilityScores.int - 10) / 2)) * (level === 1 ? 4 : 1),
        },
        combat: {
          ...d.combat,
          armorClass: d.combat?.armorClass ?? {},
          hitPoints: {
            ...hp,
            maximum: (hp?.maximum ?? 0) + gain,
            current: (hp?.current ?? 0) + gain,
          },
          baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + 1,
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
          weaponIds: [...new Set([...(d.proficiencies?.weaponIds ?? []), "simple", "martial"])],
          armorIds: ["light", "medium", "heavy"],
          shieldIds: ["buckler", "light-shield", "heavy-shield", "tower-shield"],
        },
        features: [
          ...(d.features ?? []),
          ...(level === 1
            ? [{ featureId: "srd35-fighter-bonus-feat", sourceId: "fighter", category: "class" }]
            : []),
        ],
      },
    });
    return r.success ? r.data : null;
  }
  if (c.action === "set-weapon-profile") {
    if (
      !b ||
      !c.confirmed ||
      !c.attackId ||
      !c.weaponDefinitionId ||
      !fighterWeaponDefinition(c.weaponDefinitionId) ||
      !d.combat?.attacks?.some((x) => x.id === c.attackId)
    )
      return null;
    const key = weaponKey(c.weaponDefinitionId);
    if (!proficiency(s, key)) return null;
    const r = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        combat: {
          ...d.combat,
          attacks: d.combat.attacks.map((x) =>
            x.id === c.attackId ? { ...x, weaponDefinitionId: "srd35-weapon-" + key } : x,
          ),
        },
      },
    });
    return r.success ? r.data : null;
  }
  if (!b || !c.bonusLevel || !c.featId) return null;
  const p = fighterProfile(b.level),
    featId = core(c.featId),
    choice = c.choice ? weaponKey(c.choice) : undefined;
  if (
    !p?.bonusFeats.includes(c.bonusLevel) ||
    b.bonusChoices.some((x) => x.level === c.bonusLevel) ||
    fighterHasFeat(s, featId, weaponFeats.has(featId) ? choice : undefined) ||
    fighterFeatEligibility(s, featId, choice).status !== "met"
  )
    return null;
  const r = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      fighter: { ...b, bonusChoices: [...b.bonusChoices, { level: c.bonusLevel, featId, choice }] },
      feats: [...(d.feats ?? []), { featId, choice, sourceId: "fighter" }],
      ...(featId === "exotic-weapon-proficiency" && choice
        ? {
            proficiencies: {
              ...d.proficiencies,
              weaponIds: [...new Set([...(d.proficiencies?.weaponIds ?? []), choice])],
            },
          }
        : {}),
    },
  });
  return r.success ? r.data : null;
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes I: Fighter",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
export const fighterCatalog = [
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "feature",
    id: "srd35-fighter-bonus-feat",
    revision: 1,
    ruleset: pin,
    name: "Fighter bonus feat",
    metadata: { visibility: "catalog", tags: ["fighter", "bonus-feat", "srd35"], source },
    data: {},
  }),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "fighter",
    revision: 1,
    ruleset: pin,
    name: "Fighter",
    summary:
      "Martial warrior with full attack progression, broad proficiencies and eleven additional combat feat choices.",
    metadata: {
      visibility: "catalog",
      tags: ["fighter", "martial", "bonus-feat", "srd35"],
      source,
    },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 10,
      keyAbilities: ["str", "dex", "con"],
      skillPoints: { perLevel: 2, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = fighterProfile(i + 1)!;
        return {
          level: p.level,
          grants: p.bonusFeats.includes(p.level)
            ? [{ kind: "feature", id: "srd35-fighter-bonus-feat", revision: 1, ruleset: pin }]
            : [],
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            "bonus-feats": p.bonusFeats.length,
          },
        };
      }),
    },
  }),
];
