import { activePaladin } from "./dnd35-paladin";
import domainSpells from "./dnd35-cleric-domain-spells.json";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { clericAlignment, clericDomains } from "@/shared/schemas/dnd35-cleric";
import { d20EntitySchema } from "@/shared/d20/entities";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicCastingProfile } from "./dnd35-casting";
import { classicConditionState } from "./dnd35-conditions";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const id = z.string().min(1).max(128);
const domain = z.enum(clericDomains);
type Domain = z.infer<typeof domain>;
const axis: Record<string, [number, number]> = {
  lg: [-1, 1],
  ng: [0, 1],
  cg: [1, 1],
  ln: [-1, 0],
  n: [0, 0],
  cn: [1, 0],
  le: [-1, -1],
  ne: [0, -1],
  ce: [1, -1],
};
export const clericDomainSpells = domainSpells;
export const clericDomainPowers: Record<Domain, string> = {
  air: "Turn earth creatures; rebuke air creatures, shared daily pool.",
  animal: "Speak with animals once daily; Knowledge (nature) class skill.",
  chaos: "Chaos spells gain one caster level.",
  death: "Once-daily supernatural death touch.",
  destruction: "Once-daily melee smite.",
  earth: "Turn air creatures; rebuke earth creatures, shared daily pool.",
  evil: "Evil spells gain one caster level.",
  fire: "Turn water creatures; rebuke fire creatures, shared daily pool.",
  good: "Good spells gain one caster level.",
  healing: "Healing subschool spells gain one caster level.",
  knowledge: "All Knowledge skills become class skills; divination gains one caster level.",
  law: "Law spells gain one caster level.",
  luck: "Once daily reroll before the outcome is applied.",
  magic: "Use spell-trigger and spell-completion devices as a half-level wizard (minimum one).",
  plant: "Rebuke plant creatures; Knowledge (nature) class skill.",
  protection: "Once-daily touch ward grants resistance on the next save.",
  strength: "Once-daily enhancement to Strength equal to cleric level for one round.",
  sun: "One greater turning daily, replacing turning with destruction.",
  travel:
    "Limited daily rounds of freedom from magical movement restrictions; Survival class skill.",
  trickery: "Bluff, Disguise and Hide become class skills.",
  war: "Proficiency and Weapon Focus with patron's favored weapon.",
  water: "Turn fire creatures; rebuke water creatures, shared daily pool.",
};
export function clericProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    hitDie: 8,
    baseAttack: Math.floor((level * 3) / 4),
    fortitude: 2 + Math.floor(level / 2),
    reflex: Math.floor(level / 3),
    will: 2 + Math.floor(level / 2),
  };
}
export function verifiedCleric(s: Classic) {
  const b = s.details?.cleric,
    rows = s.details?.advancement?.classLevels?.filter((c) => c.classId === "cleric") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
export function clericAlignmentAllowed(alignment: string, patron?: string) {
  const a = axis[alignment],
    b = patron ? axis[patron] : undefined;
  return (
    !!a &&
    (!patron ||
      (!!b &&
        (alignment !== "n" || patron === "n") &&
        Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) <= 1))
  );
}
function matchesDomain(alignment: string, d: Domain) {
  const a = axis[alignment];
  return (
    !!a &&
    ({ chaos: a[0] === 1, law: a[0] === -1, good: a[1] === 1, evil: a[1] === -1 }[d as "chaos"] ??
      true)
  );
}
export function clericSpellAllowed(s: Classic, descriptors: readonly string[]) {
  const b = verifiedCleric(s);
  if (!b) return !s.details?.cleric;
  if (b.exCleric) return false;
  const align = s.details?.identity?.alignment;
  if (!align) return false;
  return descriptors.every((d) => {
    const opposite = { good: "evil", evil: "good", law: "chaos", chaos: "law" }[d as "good"] as
      Domain | undefined;
    return (
      !opposite ||
      (!matchesDomain(align, opposite) &&
        (!b.patronAlignment || !matchesDomain(b.patronAlignment, opposite)))
    );
  });
}
export function clericCasterBonus(
  s: Classic,
  school: string | undefined,
  subschool: string | undefined,
  descriptors: readonly string[],
) {
  const b = verifiedCleric(s);
  if (!b || b.exCleric) return 0;
  return b.domains.filter(
    (d) =>
      (["chaos", "good", "evil", "law"].includes(d) && descriptors.includes(d)) ||
      (d === "healing" && subschool === "healing") ||
      (d === "knowledge" && school === "divination"),
  ).length;
}
export function clericAura(s: Classic) {
  const b = verifiedCleric(s);
  if (!b || b.exCleric) return [];
  const a = b.patronAlignment ? axis[b.patronAlignment] : undefined;
  const traits: string[] = [];
  if (a) {
    if (a[0] === 1) traits.push("chaos");
    if (a[0] === -1) traits.push("law");
    if (a[1] === 1) traits.push("good");
    if (a[1] === -1) traits.push("evil");
  } else traits.push(...b.domains.filter((x) => ["chaos", "law", "good", "evil"].includes(x)));
  return traits;
}
export function clericTurningLimit(s: Classic) {
  const bonus = Math.floor(
    (s.abilityScores.cha +
      (s.details?.abilities?.inherent?.cha ?? 0) -
      (s.details?.abilities?.drain?.cha ?? 0) -
      10) /
      2,
  );
  const extra = (s.details?.feats ?? []).filter((f) =>
    ["extra-turning", "srd35-feat-extra-turning"].includes(f.featId),
  ).length;
  return Math.max(0, 3 + bonus + 4 * extra);
}
export const clericCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum(["advance", "recover", "fall", "atone"]),
  domains: z.tuple([domain, domain]).optional(),
  patronAlignment: clericAlignment.optional(),
  patronDomains: z.array(domain).max(22).optional(),
  conversion: z.enum(["cure", "inflict"]).optional(),
  prayerHour: z.number().int().min(0).max(23).optional(),
  favoredWeapon: id.optional(),
  gameDay: z.number().int().positive().optional(),
  prayerConfirmed: z.literal(true).optional(),
});
export function updateCleric(raw: unknown, command: unknown, activeEncounter = false) {
  const a = characterSheetSchema.safeParse(raw),
    q = clericCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success || activeEncounter)
    return null;
  const s = a.data,
    d = s.details,
    b = verifiedCleric(s),
    cmd = q.data,
    alignment = d?.identity?.alignment;
  if (!d || !alignment || (d.cleric && !b)) return null;
  if (cmd.action === "advance") {
    if (
      b?.exCleric ||
      !clericAlignmentAllowed(alignment, b?.patronAlignment ?? cmd.patronAlignment) ||
      d.conditions?.length ||
      d.combat?.concentration
    )
      return null;
    if (
      b &&
      (cmd.domains ||
        cmd.conversion ||
        cmd.patronAlignment ||
        cmd.patronDomains ||
        cmd.prayerHour !== undefined ||
        cmd.favoredWeapon)
    )
      return null;
    if (
      !b &&
      (d.advancement?.classLevels?.length ||
        d.advancement?.racialHitDice ||
        s.experience !== 0 ||
        d.spellcasting?.length)
    )
      return null;
    const level = (b?.level ?? 0) + 1,
      p = clericProfile(level),
      previous = b ? clericProfile(b.level) : null;
    const xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0)),
      cast = classicCastingProfile("cleric", level, s.abilityScores.wis);
    if (!p || !cast || xp === null || s.experience < xp) return null;
    const domains = b?.domains ?? cmd.domains,
      patronAlignment = b?.patronAlignment ?? cmd.patronAlignment,
      patronDomains = b?.patronDomains ?? cmd.patronDomains;
    const conversion = b?.conversion ?? cmd.conversion,
      prayerHour = b?.prayerHour ?? cmd.prayerHour,
      favoredWeapon = b?.favoredWeapon ?? cmd.favoredWeapon;
    if (
      !domains ||
      domains[0] === domains[1] ||
      !conversion ||
      prayerHour === undefined ||
      domains.some((x) => !matchesDomain(alignment, x)) ||
      (!!d.identity?.deity && (!patronAlignment || !patronDomains)) ||
      (!d.identity?.deity && (patronAlignment || patronDomains)) ||
      (patronDomains && !domains.every((x) => patronDomains.includes(x))) ||
      (domains.includes("war") && !favoredWeapon)
    )
      return null;
    const moral = axis[alignment][1] || (axis[patronAlignment ?? "n"]?.[1] ?? 0);
    if ((moral === 1 && conversion !== "cure") || (moral === -1 && conversion !== "inflict"))
      return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 8 : 5) + Math.floor((s.abilityScores.con - 10) / 2)),
      source = d.spellcasting?.find((x) => x.sourceId === "cleric");
    const updated = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        cleric: {
          ...b,
          level,
          domains,
          patronAlignment,
          patronDomains,
          conversion,
          prayerHour,
          favoredWeapon,
          turningUsed: b?.turningUsed ?? 0,
          domainUses: b?.domainUses ?? {},
          exCleric: false,
        },
        skillRulesMode: "core-class",
        spellRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "cleric", level, hitDie: 8 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "cleric",
          unspentSkillPoints:
            (d.advancement?.unspentSkillPoints ?? 0) +
            Math.max(1, 2 + Math.floor((s.abilityScores.int - 10) / 2)) * (level === 1 ? 4 : 1),
        },
        combat: {
          ...d.combat,
          hitPoints: {
            ...hp,
            maximum: (hp?.maximum ?? 0) + gain,
            current: (hp?.current ?? 0) + gain,
          },
          baseAttackBonus:
            (d.combat?.baseAttackBonus ?? 0) + p.baseAttack - (previous?.baseAttack ?? 0),
          savingThrows: Object.fromEntries(
            (["fortitude", "reflex", "will"] as const).map((k) => [
              k,
              {
                ...d.combat?.savingThrows?.[k],
                base: (d.combat?.savingThrows?.[k]?.base ?? 0) + p[k] - (previous?.[k] ?? 0),
              },
            ]),
          ),
        },
        proficiencies: {
          ...d.proficiencies,
          weaponIds: ["simple", ...(favoredWeapon ? [favoredWeapon] : [])],
          armorIds: ["light", "medium", "heavy"],
          shieldIds: ["buckler", "light-shield", "heavy-shield"],
        },
        features: [
          ...(d.features ?? []),
          ...(level === 1
            ? ["aura", "turn-undead", "divine-casting", ...domains.map((x) => "domain-" + x)].map(
                (f) => ({ featureId: "srd35-cleric-" + f, sourceId: "cleric", category: "class" }),
              )
            : []),
        ],
        feats: [
          ...(d.feats ?? []),
          ...(level === 1 && favoredWeapon && domains.includes("war")
            ? [{ featId: "weapon-focus", choice: favoredWeapon, sourceId: "cleric" }]
            : []),
        ],
        spellcasting: [
          {
            ...source,
            sourceId: "cleric",
            tradition: "divine",
            castingMode: "prepared",
            casterLevel: level,
            ability: "wis",
            conversion,
            domains,
            slots: cast.slots.map((x) => ({
              ...x,
              used: source?.slots?.find((y) => y.level === x.level)?.used ?? 0,
              domainUsed: source?.slots?.find((y) => y.level === x.level)?.domainUsed ?? 0,
            })),
            spells: source?.spells ?? [],
          },
        ],
      },
    });
    return updated.success ? updated.data : null;
  }
  if (!b) return null;
  if (cmd.action === "recover") {
    if (
      b.exCleric ||
      !cmd.prayerConfirmed ||
      !cmd.gameDay ||
      cmd.gameDay <= (b.lastRecoveryDay ?? 0)
    )
      return null;
    return {
      ...s,
      details: {
        ...d,
        cleric: {
          ...b,
          turningUsed: 0,
          domainUses: {},
          luckReady: false,
          destructionReady: false,
          lastRecoveryDay: cmd.gameDay,
        },
      },
    };
  }
  if (cmd.action === "fall" && !b.exCleric)
    return { ...s, details: { ...d, cleric: { ...b, exCleric: true } } };
  if (
    cmd.action === "atone" &&
    b.exCleric &&
    clericAlignmentAllowed(alignment, b.patronAlignment) &&
    b.domains.every((x) => matchesDomain(alignment, x))
  )
    return { ...s, details: { ...d, cleric: { ...b, exCleric: false } } };
  return null;
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes I: Cleric; Cleric Domains",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
const featureIds = [
  "aura",
  "turn-undead",
  "divine-casting",
  ...clericDomains.map((x) => "domain-" + x),
];
export const clericCatalog = [
  ...clericDomains.map((x) =>
    d20EntitySchema.parse({
      schemaVersion: 1,
      kind: "domain",
      id: x,
      revision: 1,
      ruleset: pin,
      name: x[0].toUpperCase() + x.slice(1) + " Domain",
      summary: clericDomainPowers[x],
      metadata: { visibility: "catalog", tags: ["cleric", "domain", x, "srd35"], source },
      data: {
        grants: domainSpells[x].map((id) => ({ kind: "spell", id, revision: 1, ruleset: pin })),
      },
    }),
  ),
  ...featureIds.map((x) =>
    d20EntitySchema.parse({
      schemaVersion: 1,
      kind: "feature",
      id: "srd35-cleric-" + x,
      revision: 1,
      ruleset: pin,
      name: x.replace(/-/g, " "),
      metadata: { visibility: "catalog", tags: ["cleric", x, "srd35"], source },
      data: {},
    }),
  ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "cleric",
    revision: 1,
    ruleset: pin,
    name: "Cleric",
    summary: "Wisdom-based prepared divine caster with two domains and turn or rebuke undead.",
    metadata: { visibility: "catalog", tags: ["cleric", "divine", "srd35"], source },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 8,
      keyAbilities: ["wis", "cha"],
      skillPoints: { perLevel: 2, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      casting: [
        {
          tradition: "divine",
          ability: "wis",
          mode: "prepared",
          maximumRank: 9,
          progressionKey: "cleric-spells",
        },
      ],
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = clericProfile(i + 1)!;
        return {
          level: p.level,
          grants:
            i === 0
              ? featureIds.slice(0, 3).map((id) => ({
                  kind: "feature",
                  id: "srd35-cleric-" + id,
                  revision: 1,
                  ruleset: pin,
                }))
              : [],
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
          },
        };
      }),
    },
  }),
];

export const clericTurningSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  encounterId: z.uuid(),
  encounterVersion: z.number().int().positive(),
  round: z.number().int().positive(),
  channel: z.enum(["undead", "air", "earth", "fire", "water", "plant"]).default("undead"),
  mode: z.enum(["turn", "rebuke", "bolster", "dispel-turning"]),
  greater: z.boolean().default(false),
  targets: z
    .array(
      z.strictObject({
        characterId: id,
        revision: z.number().int().positive(),
        distanceFeet: z.number().int().min(0).max(60),
        turnResistance: z.number().int().min(0).max(100).default(0),
        lineOfEffect: z.literal(true),
      }),
    )
    .min(1)
    .max(20),
});
type Clock = {
  encounterId: string;
  version: number;
  round: number;
  status: string;
  order: { characterId: string }[];
  turn: number;
};
export function resolveClericTurning(
  raw: unknown,
  command: unknown,
  members: readonly { characterId: string; sheet: unknown }[],
  clock: Clock | undefined,
  roll: (sides: number) => number,
  symbol: boolean,
) {
  const parsed = characterSheetSchema.safeParse(raw),
    q = clericTurningSchema.safeParse(command);
  if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35 || !q.success || !symbol)
    return null;
  const s = parsed.data,
    d = s.details,
    cleric = verifiedCleric(s),
    paladin = activePaladin(s),
    b =
      cleric ??
      (paladin && paladin.level >= 4
        ? {
            level: paladin.level - 3,
            exCleric: false,
            conversion: "cure",
            domains: [] as Domain[],
            turningUsed: paladin.turningUsed,
            domainUses: {} as Partial<Record<Domain, number>>,
            command: [] as NonNullable<ReturnType<typeof verifiedCleric>>["command"],
          }
        : null),
    cmd = q.data;
  if (
    !d ||
    !b ||
    b.exCleric ||
    !classicConditionState(s).canAttack ||
    d.combat?.concentration ||
    clock?.status !== "active" ||
    clock.encounterId !== cmd.encounterId ||
    clock.version !== cmd.encounterVersion ||
    clock.round !== cmd.round ||
    clock.order[clock.turn]?.characterId !== cmd.characterId
  )
    return null;
  if (
    cmd.targets.length !== members.length ||
    new Set(cmd.targets.map((t) => t.characterId)).size !== members.length ||
    cmd.targets.some((t) => t.characterId === cmd.characterId)
  )
    return null;
  const opposed: Record<string, string> = {
    air: "earth",
    earth: "air",
    fire: "water",
    water: "fire",
  };
  const pool = cmd.channel === "undead" ? "undead" : cmd.channel;
  if (!cleric && (pool !== "undead" || cmd.mode !== "turn" || cmd.greater)) return null;
  if (
    pool === "undead"
      ? b.conversion === "cure"
        ? !["turn", "dispel-turning"].includes(cmd.mode)
        : !["rebuke", "bolster"].includes(cmd.mode)
      : !b.domains.includes(cmd.channel as Domain) ||
        (pool === "plant" && !["rebuke", "bolster"].includes(cmd.mode))
  )
    return null;
  if (
    cmd.greater &&
    (pool !== "undead" ||
      cmd.mode !== "turn" ||
      !b.domains.includes("sun") ||
      (b.domainUses.sun ?? 0) > 0)
  )
    return null;
  const used = pool === "undead" ? b.turningUsed : (b.domainUses[pool as Domain] ?? 0);
  if (used >= clericTurningLimit(s)) return null;
  const targetKind =
    pool === "undead" ? "undead" : ["rebuke", "bolster"].includes(cmd.mode) ? pool : opposed[pool];
  const list = cmd.targets.map((t) => {
    const entry = members.find((m) => m.characterId === t.characterId),
      a = characterSheetSchema.safeParse(entry?.sheet);
    if (
      !a.success ||
      a.data.system !== CampaignSystem.Dnd35 ||
      !a.data.details ||
      !clock.order.some((x) => x.characterId === t.characterId)
    )
      return null;
    const target = a.data,
      td = target.details;
    if (classicConditionState(target).has("dead")) return null;
    const creature = td?.identity?.creatureTypeId,
      subtypes = td?.identity?.subtypeIds ?? [];
    if (!targetKind || (creature !== targetKind && !subtypes.includes(targetKind))) return null;
    const hd =
      (td?.advancement?.classLevels ?? []).reduce((n, c) => n + c.level, 0) +
      (td?.advancement?.racialHitDice ?? 0);
    return hd > 0
      ? {
          ...t,
          sheet: target,
          hd:
            Math.max(
              hd,
              td?.clericBolster?.encounterId === cmd.encounterId &&
                td.clericBolster.expiresRound > cmd.round
                ? td.clericBolster.effectiveHd
                : 0,
            ) + t.turnResistance,
        }
      : null;
  });
  if (list.some((x) => x === null)) return null;
  const targets = list
    .filter((x) => x !== null)
    .sort((a, b) => a.distanceFeet - b.distanceFeet || a.characterId.localeCompare(b.characterId));
  const cha = Math.floor(
    (s.abilityScores.cha +
      (d.abilities?.inherent?.cha ?? 0) -
      (d.abilities?.drain?.cha ?? 0) -
      10) /
      2,
  );
  const synergy = s.skillRankHalves.some(
    (x) =>
      ["knowledge-religion", "srd35-skill-knowledge-religion"].includes(x.skillId) &&
      x.halves >= 10,
  )
    ? 2
    : 0;
  const die = (sides: number) => {
    const n = roll(sides);
    if (!Number.isInteger(n) || n < 1 || n > sides) throw Error("Invalid game die");
    return n;
  };
  const check = die(20) + cha + (pool === "undead" ? synergy : 0),
    maxHd = b.level + Math.min(4, Math.max(-4, Math.floor((check - 10) / 3)));
  const dice = [die(6), die(6)],
    total = Math.max(0, dice[0] + dice[1] + b.level + cha);
  let remaining = total;
  const commanded = [...b.command];
  let commandedHd = commanded.filter((x) => x.channel === pool).reduce((n, x) => n + x.hitDice, 0);
  const changes: { characterId: string; sheet: Classic }[] = [],
    results: Record<string, unknown>[] = [];
  for (const t of targets) {
    if (t.hd > maxHd || t.hd > remaining) {
      results.push({ characterId: t.characterId, outcome: "unaffected" });
      continue;
    }
    remaining -= t.hd;
    const td = t.sheet.details;
    if (!td) return null;
    if (cmd.mode === "bolster" || cmd.mode === "dispel-turning") {
      const outcome = cmd.mode === "bolster" ? "bolstered" : "dispelled";
      const conditions = (td.conditions ?? []).filter(
        (x) => cmd.mode !== "dispel-turning" || x.conditionId !== "turned",
      );
      const next = characterSheetSchema.safeParse({
        ...t.sheet,
        details: {
          ...td,
          conditions,
          ...(cmd.mode === "bolster"
            ? {
                clericBolster: {
                  effectiveHd: Math.max(t.hd, maxHd),
                  encounterId: cmd.encounterId,
                  expiresRound: cmd.round + 10,
                },
              }
            : {}),
        },
      });
      if (!next.success || next.data.system !== CampaignSystem.Dnd35) return null;
      changes.push({ characterId: t.characterId, sheet: next.data });
      results.push({ characterId: t.characterId, outcome, hitDice: t.hd });
      continue;
    }
    const double = b.level >= 2 * t.hd;
    const outcome =
      cmd.mode === "turn"
        ? cmd.greater || double
          ? "destroyed"
          : "turned"
        : double
          ? "command-eligible"
          : "rebuked";
    if (outcome === "command-eligible") {
      if (
        !commanded.some((x) => x.characterId === t.characterId) &&
        commandedHd + t.hd <= b.level
      ) {
        commanded.push({ characterId: t.characterId, channel: pool, hitDice: t.hd });
        commandedHd += t.hd;
        results.push({ characterId: t.characterId, outcome: "commanded", hitDice: t.hd });
      } else
        results.push({ characterId: t.characterId, outcome: "command-capacity", hitDice: t.hd });
      continue;
    }
    const cond = outcome === "destroyed" ? "dead" : outcome === "turned" ? "turned" : "cowering";
    const next = characterSheetSchema.safeParse({
      ...t.sheet,
      details: {
        ...td,
        conditions: [
          ...(td.conditions ?? []).filter((x) => x.conditionId !== cond),
          {
            conditionId: cond,
            sourceId: cmd.operationId,
            managedCondition: true,
            ...(cond === "dead"
              ? { permanent: true }
              : {
                  roundsRemaining: 10,
                  spellEncounterId: cmd.encounterId,
                  spellExpiresRound: cmd.round + 10,
                }),
          },
        ],
      },
    });
    if (!next.success || next.data.system !== CampaignSystem.Dnd35) return null;
    changes.push({ characterId: t.characterId, sheet: next.data });
    results.push({ characterId: t.characterId, outcome, hitDice: t.hd });
  }
  const updated = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      ...(cleric
        ? {
            cleric: {
              ...cleric,
              command: commanded,
              turningUsed: b.turningUsed + (pool === "undead" ? 1 : 0),
              domainUses: {
                ...b.domainUses,
                ...(pool !== "undead" ? { [pool]: used + 1 } : {}),
                ...(cmd.greater ? { sun: 1 } : {}),
              },
            },
          }
        : { paladin: { ...paladin, turningUsed: b.turningUsed + 1 } }),
    },
  });
  return updated.success && updated.data.system === CampaignSystem.Dnd35
    ? {
        sheet: updated.data,
        targets: changes,
        results: [{ check, maxHd, dice, total, remaining }, ...results],
      }
    : null;
}

export const clericPowerSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  power: z.enum([
    "animal",
    "death",
    "destruction",
    "luck",
    "protection",
    "strength",
    "travel",
    "dismiss-command",
  ]),
  targetId: id.optional(),
  targetRevision: z.number().int().positive().optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
  round: z.number().int().positive().optional(),
  gameMinute: z.number().int().nonnegative().optional(),
  touchConfirmed: z.literal(true).optional(),
  commandTargetId: id.optional(),
  rounds: z.number().int().positive().optional(),
});
export function clericStrengthBonus(s: Classic) {
  const b = verifiedCleric(s);
  return b && !b.exCleric && b.strength ? b.level : 0;
}
export function clericTravelActive(s: Classic) {
  const b = verifiedCleric(s);
  return !!b && !b.exCleric && !!b.travel;
}
export function clericMagicDeviceLevel(s: Classic) {
  const b = verifiedCleric(s);
  return b && !b.exCleric && b.domains.includes("magic") ? Math.max(1, Math.floor(b.level / 2)) : 0;
}
export function resolveClericPower(
  raw: unknown,
  command: unknown,
  targetRaw: unknown,
  clock: Clock | undefined,
  roll: (sides: number) => number,
  statistic: (s: Classic, key: string) => number | undefined,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = clericPowerSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    b = verifiedCleric(s),
    cmd = q.data;
  if (!d || !b || b.exCleric || !classicConditionState(s).canAttack) return null;
  const active = clock?.status === "active";
  if (
    active
      ? clock.encounterId !== cmd.encounterId ||
        clock.version !== cmd.encounterVersion ||
        clock.round !== cmd.round ||
        clock.order[clock.turn]?.characterId !== cmd.characterId
      : !!cmd.encounterId || !!cmd.encounterVersion || !!cmd.round
  )
    return null;
  if (cmd.power === "dismiss-command") {
    if (
      !cmd.commandTargetId ||
      !b.command.some((x) => x.characterId === cmd.commandTargetId) ||
      targetRaw !== undefined
    )
      return null;
    return {
      sheet: characterSheetSchema.parse({
        ...s,
        details: {
          ...d,
          cleric: { ...b, command: b.command.filter((x) => x.characterId !== cmd.commandTargetId) },
        },
      }),
      targets: [],
      results: [{ dismissed: cmd.commandTargetId }],
    };
  }
  if (!b.domains.includes(cmd.power as Domain)) return null;
  const used = b.domainUses[cmd.power as Domain] ?? 0;
  if (cmd.power !== "travel" && used >= 1) return null;
  let next = { ...b, domainUses: { ...b.domainUses, [cmd.power]: used + 1 } },
    sheet = s;
  const targets: { characterId: string; sheet: Classic }[] = [],
    results: Record<string, unknown>[] = [];
  if (cmd.power === "strength") {
    if (!active || !cmd.encounterId || !cmd.round || b.strength || targetRaw !== undefined)
      return null;
    next = { ...next, strength: { encounterId: cmd.encounterId, expiresRound: cmd.round + 1 } };
  } else if (cmd.power === "travel") {
    if (
      !active ||
      !cmd.encounterId ||
      !cmd.round ||
      !cmd.rounds ||
      b.travel ||
      used + cmd.rounds > b.level ||
      targetRaw !== undefined
    )
      return null;
    next = {
      ...next,
      domainUses: { ...b.domainUses, travel: used + cmd.rounds },
      travel: { encounterId: cmd.encounterId, expiresRound: cmd.round + cmd.rounds },
    };
  } else if (cmd.power === "luck") {
    if (b.luckReady || targetRaw !== undefined) return null;
    next = { ...next, luckReady: true };
  } else if (cmd.power === "animal") {
    if (cmd.gameMinute === undefined || targetRaw !== undefined) return null;
    next = { ...next, animalSpeechThroughMinute: cmd.gameMinute + b.level };
  } else if (cmd.power === "destruction") {
    // Smite is armed for the next confirmed melee strike, consumed by the combat receipt.
    if (targetRaw !== undefined || b.destructionReady) return null;
    return {
      sheet: characterSheetSchema.parse({
        ...s,
        details: { ...d, cleric: { ...b, destructionReady: true } },
      }),
      targets: [],
      results: [{ armed: true }],
    };
  } else if (cmd.power === "protection" || cmd.power === "death") {
    const t = characterSheetSchema.safeParse(targetRaw);
    if (
      !t.success ||
      t.data.system !== CampaignSystem.Dnd35 ||
      !cmd.targetId ||
      !cmd.targetRevision ||
      !cmd.touchConfirmed ||
      !t.data.details
    )
      return null;
    const target = t.data,
      td = target.details;
    if (!td) return null;
    if (cmd.power === "protection") {
      if (cmd.gameMinute === undefined) return null;
      const updated = characterSheetSchema.parse({
        ...target,
        details: {
          ...td,
          divineWard: {
            id: cmd.operationId,
            sourceCharacterId: cmd.characterId,
            amount: b.level,
            expiresMinute: cmd.gameMinute + 60,
          },
        },
      }) as Classic;
      if (cmd.targetId === cmd.characterId) sheet = updated;
      else targets.push({ characterId: cmd.targetId, sheet: updated });
    } else {
      if (
        !active ||
        cmd.targetId === cmd.characterId ||
        !td.identity?.creatureTypeId ||
        ["undead", "construct"].includes(td.identity.creatureTypeId) ||
        classicConditionState(target).has("dead")
      )
        return null;
      const bonus = statistic(s, "attack.melee"),
        ac = statistic(target, "armorClass.touch"),
        hp = td.combat?.hitPoints?.current;
      if (bonus === undefined || ac === undefined || hp === undefined || hp <= 0) return null;
      const n = roll(20);
      if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("Invalid game die");
      const hit = n === 20 || (n !== 1 && n + bonus >= ac);
      let total = 0;
      if (hit)
        for (let i = 0; i < b.level; i++) {
          const x = roll(6);
          if (!Number.isInteger(x) || x < 1 || x > 6) throw Error("Invalid game die");
          total += x;
        }
      const death = hit && total >= hp;
      if (death)
        targets.push({
          characterId: cmd.targetId,
          sheet: characterSheetSchema.parse({
            ...target,
            details: {
              ...td,
              conditions: [
                ...(td.conditions ?? []),
                {
                  conditionId: "dead",
                  managedCondition: true,
                  sourceId: cmd.operationId,
                  permanent: true,
                },
              ],
            },
          }) as Classic,
        });
      results.push({ hit, roll: n, total, death });
    }
  } else return null;
  const updated = characterSheetSchema.safeParse({
    ...sheet,
    details: { ...sheet.details, cleric: next },
  });
  return updated.success ? { sheet: updated.data, targets, results } : null;
}
export function expireClericPowers(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
  const s = a.data,
    b = verifiedCleric(s),
    d = s.details;
  const expired = (x: { encounterId: string; expiresRound: number } | undefined) =>
    !!x &&
    (encounterId === null || x.encounterId === encounterId) &&
    (ended || x.expiresRound <= round);
  if (!expired(b?.strength) && !expired(b?.travel) && !expired(d?.clericBolster)) return null;
  return characterSheetSchema.parse({
    ...s,
    details: {
      ...d,
      ...(b
        ? {
            cleric: {
              ...b,
              strength: expired(b.strength) ? undefined : b.strength,
              travel: expired(b.travel) ? undefined : b.travel,
            },
          }
        : {}),
      clericBolster: expired(d?.clericBolster) ? undefined : d?.clericBolster,
    },
  });
}

export function consumeClericLuck(s: Classic) {
  const b = verifiedCleric(s);
  if (!b || b.exCleric || !b.luckReady) return null;
  return characterSheetSchema.parse({
    ...s,
    details: { ...s.details, cleric: { ...b, luckReady: false } },
  });
}
export function consumeDivineWard(
  s: Classic,
  gameMinute: number | undefined,
  existingResistance: number,
) {
  const ward = s.details?.divineWard;
  if (!ward || gameMinute === undefined || gameMinute < ward.expiresMinute - 60)
    return { bonus: 0, sheet: s };
  const bonus = gameMinute < ward.expiresMinute ? Math.max(0, ward.amount - existingResistance) : 0;
  return {
    bonus,
    sheet: characterSheetSchema.parse({
      ...s,
      details: { ...s.details, divineWard: undefined },
    }) as Classic,
  };
}
