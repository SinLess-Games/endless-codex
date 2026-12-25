import { verifiedWizard, adjustWizard } from "./dnd35-wizard";
import { wizardSchools } from "@/shared/schemas/dnd35-wizard";
import { paladinPathFeet } from "./dnd35-paladin";
import { classicSkill } from "./dnd35-skills";
import { classicSpellModifierTotal } from "./dnd35";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { familiarKinds, familiarPointSchema } from "@/shared/schemas/dnd35-sorcerer";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicCastingProfile } from "./dnd35-casting";
import { druidForms } from "./dnd35-druid";
import { spendCraftCopper, type CraftingWallet } from "./dnd35-wallet";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const knownRows = [
  "42",
  "52",
  "53",
  "631",
  "642",
  "7421",
  "7532",
  "85321",
  "85432",
  "954321",
  "955432",
  "9554321",
  "9554432",
  "95544321",
  "95544432",
  "955444321",
  "955444332",
  "9554443321",
  "9554443332",
  "9554443333",
];
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
export function sorcererProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    hitDie: 4,
    baseAttack: Math.floor(level / 2),
    fortitude: Math.floor(level / 3),
    reflex: Math.floor(level / 3),
    will: 2 + Math.floor(level / 2),
    known: [...knownRows[level - 1]].map(Number),
  };
}
export function verifiedSorcerer(s: Classic) {
  const b = s.details?.sorcerer,
    rows = s.details?.advancement?.classLevels?.filter((c) => c.classId === "sorcerer") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
export function familiarOwner(s: Classic) {
  return verifiedSorcerer(s)
    ? ("sorcerer" as const)
    : verifiedWizard(s)
      ? ("wizard" as const)
      : null;
}
export function familiarOwnerState(s: Classic) {
  return verifiedSorcerer(s) ?? verifiedWizard(s);
}
export function sorcererFamiliar(s: Classic) {
  const f = familiarOwnerState(s)?.familiar;
  return f && f.currentHp > 0 ? f : null;
}
export function familiarProfile(
  level: number,
  kind: string,
  masterHp: number,
  masterBab: number,
  baseSaves: { fortitude: number; reflex: number; will: number },
) {
  const form = druidForms[kind],
    p = sorcererProfile(level);
  if (!p || !form || !(familiarKinds as readonly string[]).includes(kind) || masterHp < 1)
    return null;
  const tier = Math.ceil(level / 2),
    mod = (n: number) => Math.floor((n - 10) / 2),
    score = form.abilities;
  return {
    naturalArmor: tier,
    int: 5 + tier,
    str: score.str.score,
    dex: score.dex.score,
    con: score.con.score,
    wis: score.wis.score,
    cha: score.cha.score,
    maximumHp: Math.max(1, Math.floor(masterHp / 2)),
    armorClass: form.armorClass + tier,
    hitDice: Math.max(level, form.hitDice),
    baseAttack: masterBab,
    saves: {
      fortitude: Math.max(2, baseSaves.fortitude) + mod(score.con.score),
      reflex: Math.max(2, baseSaves.reflex) + mod(score.dex.score),
      will: Math.max(0, baseSaves.will) + mod(score.wis.score),
    },
    improvedEvasion: true,
    shareSpells: true,
    empathicLink: true,
    deliverTouch: level >= 3,
    speakMaster: level >= 5,
    speakKind: level >= 7,
    spellResistance: level >= 11 ? level + 5 : 0,
    scry: level >= 13,
    speed: (
      {
        bat: 5,
        cat: 30,
        hawk: 10,
        lizard: 20,
        owl: 10,
        rat: 15,
        raven: 10,
        "snake-tiny-viper": 15,
        toad: 5,
        weasel: 20,
      } as Record<string, number>
    )[kind],
    flightSpeed: ({ bat: 40, hawk: 60, owl: 40, raven: 40 } as Record<string, number>)[kind] ?? 0,
    climbSpeed:
      ({ lizard: 20, rat: 15, "snake-tiny-viper": 15, weasel: 20 } as Record<string, number>)[
        kind
      ] ?? 0,
    swimSpeed: ["rat", "snake-tiny-viper"].includes(kind) ? 15 : 0,
    touchAttackBonus:
      masterBab +
      Math.max(mod(score.str.score), mod(score.dex.score)) +
      ({ fine: 8, diminutive: 4, tiny: 2, small: 1, medium: 0 }[form.size] ?? 0),
    attack:
      kind === "snake-tiny-viper"
        ? { label: "Bite", bonus: masterBab + 5, damage: "1d2-3" }
        : form.attack
          ? {
              ...form.attack,
              bonus:
                masterBab +
                Math.max(mod(score.str.score), mod(score.dex.score)) +
                ({ fine: 8, diminutive: 4, tiny: 2, small: 1, medium: 0 }[form.size] ?? 0),
            }
          : null,
  };
}
export function sorcererFamiliarProfile(s: Classic, kind: string) {
  const b = familiarOwnerState(s),
    c = s.details?.combat;
  if (!b || !c?.hitPoints?.maximum) return null;
  const profile = familiarProfile(
    b.level,
    kind,
    c.hitPoints.maximum -
      (b.familiar?.creatureId === "toad" && b.familiar.distanceFeet <= 5280 ? 3 : 0),
    c.baseAttackBonus ?? 0,
    {
      fortitude: c.savingThrows?.fortitude?.base ?? 0,
      reflex: c.savingThrows?.reflex?.base ?? 0,
      will: c.savingThrows?.will?.base ?? 0,
    },
  );
  return profile && b.familiar?.attached
    ? { ...profile, armorClass: 12 + profile.naturalArmor }
    : profile;
}
// Reviewed ordinary animal checks, decomposed from MonstersAnimals SRD stat blocks.
// [natural ranks, racial/feat/size modifier, optional ability substitution].
const familiarSkills: Record<string, Record<string, [number, number, ("dex" | "str")?]>> = {
  bat: { hide: [0, 12], listen: [0, 6], "move-silently": [4, 0], spot: [0, 6] },
  cat: {
    balance: [0, 8],
    climb: [0, 4, "dex"],
    hide: [0, 12],
    jump: [0, 8, "dex"],
    listen: [2, 0],
    "move-silently": [0, 4],
    spot: [2, 0],
  },
  hawk: { listen: [0, 0], spot: [4, 8] },
  lizard: { balance: [0, 8], climb: [2, 8, "dex"], hide: [0, 8], listen: [2, 0], spot: [2, 0] },
  owl: { listen: [4, 8], "move-silently": [0, 14], spot: [4, 0] },
  rat: {
    balance: [0, 8],
    climb: [2, 8, "dex"],
    hide: [0, 12],
    "move-silently": [4, 4],
    swim: [0, 8, "dex"],
  },
  raven: { listen: [1, 0], spot: [3, 0] },
  "snake-tiny-viper": {
    balance: [0, 8],
    climb: [0, 8, "dex"],
    hide: [0, 12],
    listen: [1, 4],
    spot: [1, 4],
    swim: [0, 0],
  },
  toad: { hide: [0, 20], listen: [0, 2], spot: [0, 2] },
  weasel: {
    balance: [0, 8],
    climb: [0, 8, "dex"],
    hide: [1, 8],
    "move-silently": [2, 4],
    spot: [2, 0],
  },
};
export function familiarSkillModifier(
  s: Classic,
  skillId: string,
  context?: "shadow" | "undergrowth" | "no-blindsense" | "hazard-swim",
) {
  const f = sorcererFamiliar(s),
    sk = classicSkill(skillId),
    p = f && sorcererFamiliarProfile(s, f.creatureId);
  if (
    !f ||
    !p ||
    !sk?.ability ||
    ![
      "balance",
      "climb",
      "hide",
      "jump",
      "listen",
      "move-silently",
      "search",
      "spot",
      "swim",
      "survival",
      "escape-artist",
      "sense-motive",
      "concentration",
      "bluff",
      "intimidate",
      "knowledge-arcana",
      "knowledge-nature",
      "knowledge-the-planes",
      "spellcraft",
      "appraise",
    ].includes(sk.key)
  )
    return null;
  const spec = familiarSkills[f.creatureId]?.[sk.key];
  let misc =
    spec?.[1] ??
    (sk.key === "hide" ? (druidForms[f.creatureId].size === "diminutive" ? 16 : 8) : 0);
  if (f.creatureId === "cat" && sk.key === "hide" && context === "undergrowth") misc += 4;
  if (f.creatureId === "owl" && sk.key === "spot" && context === "shadow") misc += 8;
  if (f.creatureId === "bat" && ["listen", "spot"].includes(sk.key) && context === "no-blindsense")
    misc -= 4;

  if (f.creatureId === "snake-tiny-viper" && sk.key === "swim") misc += 8;
  const ranks = Math.max(
    spec?.[0] ?? 0,
    Math.floor(
      (s.skillRankHalves.find((x) => x.skillId.replace(/^srd35-skill-/, "") === sk.key)?.halves ??
        0) / 2,
    ),
  );
  if (sk.trained && ranks === 0) return null;
  return ranks + misc + Math.floor((p[spec?.[2] ?? sk.ability] - 10) / 2);
}
export function familiarGridDistance(a: { x: number; y: number }, b: { x: number; y: number }) {
  const x = Math.abs(a.x - b.x),
    y = Math.abs(a.y - b.y),
    diagonals = Math.min(x, y);
  return 5 * (Math.max(x, y) + Math.floor(diagonals / 2));
}
export function familiarNaturalRoutine(s: Classic) {
  const f = sorcererFamiliar(s),
    p = f && sorcererFamiliarProfile(s, f.creatureId);
  if (!f || !p || !p.attack) return null;
  if (f.creatureId === "cat")
    return [
      p.attack,
      { ...p.attack },
      { label: "Bite", bonus: p.attack.bonus - 5, damage: "1d3-4" },
    ];
  return [p.attack];
}
export function familiarAnimalKind(kind: string, animalKind: string) {
  const families = [
    ["bat"],
    ["cat", "feline"],
    ["rat", "rodent"],
    ["hawk", "owl", "raven", "bird"],
    ["lizard", "snake-tiny-viper", "reptile"],
    ["toad", "amphibian"],
    ["weasel", "badger", "mink", "skunk", "wolverine", "polecat", "ermine"],
  ];
  return families.some((f) => f.includes(kind) && f.includes(animalKind));
}
export function familiarMasterBonus(s: Classic, statistic: string, light?: "bright" | "shadow") {
  const f = sorcererFamiliar(s);
  if (!f || f.distanceFeet > 5280) return 0;
  const bonuses: Record<string, string> = {
    bat: "skill.listen",
    cat: "skill.move-silently",
    lizard: "skill.climb",
    rat: "save.fortitude",
    raven: "skill.appraise",
    "snake-tiny-viper": "skill.bluff",
    weasel: "save.reflex",
  };
  const own =
    bonuses[f.creatureId] === statistic
      ? statistic.startsWith("save.")
        ? 2
        : 3
      : statistic === "skill.spot" &&
          ((f.creatureId === "hawk" && light === "bright") ||
            (f.creatureId === "owl" && light === "shadow"))
        ? 3
        : 0;
  const alertness =
    f.distanceFeet <= 5 &&
    ["skill.listen", "skill.spot"].includes(statistic) &&
    !s.details?.feats?.some((x) => ["alertness", "srd35-feat-alertness"].includes(x.featId))
      ? 2
      : 0;
  return own + alertness;
}
const id = z.string().min(1).max(128);
export const sorcererCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "advance",
    "claim-feat",
    "copy-spell",
    "buy-spellbook",
    "register-spellbook",
    "duplicate-spell",
    "lose-spellbook",
    "gear",
    "familiar",
    "dismiss-familiar",
    "lose-familiar",
    "raise-familiar",
    "familiar-distance",
    "familiar-injury",
    "familiar-heal",
    "familiar-scry",
    "familiar-save",
    "familiar-communicate",
    "familiar-resistance",
    "familiar-skill",
    "familiar-location",
    "familiar-position",
    "familiar-move",
    "familiar-detach",
  ]),
  wizardVariant: z.literal("school-savant").optional(),
  specialization: z.enum(wizardSchools).optional(),
  prohibitedSchools: z.array(z.enum(wizardSchools)).max(2).optional(),
  bonusLevel: z.number().int().min(1).max(20).optional(),
  featId: id.optional(),
  masteredSpells: z.array(id).max(100).optional(),
  bookId: id.optional(),
  copySpellId: id.optional(),
  copySpellRevision: z.number().int().positive().optional(),
  studyHours: z.number().int().min(1).max(1000).optional(),
  position: familiarPointSchema.optional(),
  masterPosition: familiarPointSchema.optional(),
  path: z.array(familiarPointSchema).min(1).max(60).optional(),
  movementMode: z.enum(["walk", "fly", "climb", "swim"]).optional(),
  difficultTerrain: z.boolean().optional(),
  pinnedConfirmed: z.literal(true).optional(),
  skillId: id.optional(),
  skillDc: z.number().int().min(1).max(1000).optional(),
  skillContext: z.enum(["shadow", "undergrowth", "no-blindsense", "hazard-swim"]).optional(),
  animalKind: id.optional(),
  communicationMode: z
    .enum(["empathic", "master-speech", "kind-speech", "raven-speech"])
    .optional(),
  message: z.string().trim().min(1).max(500).optional(),
  locationId: id.optional(),
  casterLevel: z.number().int().min(1).max(200).optional(),
  familiarKind: z.enum(familiarKinds).optional(),
  gameDay: z.number().int().positive().optional(),
  ceremonyHours: z.number().int().min(0).max(1000).optional(),
  confirmed: z.literal(true).optional(),
  language: id.optional(),
  armorFailure: z.number().int().min(0).max(100).optional(),
  shieldFailure: z.number().int().min(0).max(100).optional(),
  distanceFeet: z.number().int().min(0).max(100000).optional(),
  amount: z.number().int().positive().optional(),
  saveKind: z.enum(["fortitude", "reflex", "will"]).optional(),
  saveDc: z.number().int().min(1).max(1000).optional(),
  saveForHalf: z.boolean().optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
type Clock = {
  status: string;
  encounterId: string;
  version: number;
  round: number;
  order: { characterId: string }[];
  turn: number;
};
export function updateSorcerer(
  raw: unknown,
  command: unknown,
  clock?: Clock,
  roll?: (sides: number) => number,
  fortitude?: number,
  wallet?: CraftingWallet,
  classId: "sorcerer" | "wizard" = "sorcerer",
  definition?: unknown,
  bookContext?: { startingBookId?: string; ownedIds: readonly string[]; newBookId?: string },
) {
  const a = characterSheetSchema.safeParse(raw),
    q = sorcererCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    b = classId === "wizard" ? verifiedWizard(s) : verifiedSorcerer(s),
    c = q.data;
  if (
    !d ||
    (d[classId] && !b) ||
    (classId === "sorcerer" && d.wizard) ||
    (classId === "wizard" && d.sorcerer)
  )
    return null;
  if (
    clock?.status === "active"
      ? ![
          "familiar-distance",
          "familiar-injury",
          "familiar-save",
          "lose-familiar",
          "familiar-communicate",
          "familiar-resistance",
          "familiar-skill",
          "familiar-location",
          "familiar-position",
          "familiar-move",
          "familiar-detach",
        ].includes(c.action) ||
        c.encounterId !== clock.encounterId ||
        c.encounterVersion !== clock.version ||
        clock.order[clock.turn]?.characterId !== c.characterId
      : !!c.encounterId || !!c.encounterVersion
  )
    return null;
  if (
    classId === "wizard" &&
    [
      "advance",
      "claim-feat",
      "copy-spell",
      "buy-spellbook",
      "register-spellbook",
      "duplicate-spell",
      "lose-spellbook",
    ].includes(c.action)
  )
    return adjustWizard(s, c, definition, roll, wallet, bookContext);
  if (c.action === "advance") {
    if (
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
      p = sorcererProfile(level),
      old = b ? sorcererProfile(b.level) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || xp === null || s.experience < xp) return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 4 : 3) + Math.floor((s.abilityScores.con - 10) / 2)),
      source = d.spellcasting?.find((x) => x.sourceId === "sorcerer"),
      cast = classicCastingProfile(
        "sorcerer",
        level,
        s.abilityScores.cha + (d.abilities?.inherent?.cha ?? 0) - (d.abilities?.drain?.cha ?? 0),
      );
    if (!cast) return null;
    const familiar = b?.familiar,
      newMax = Math.max(
        1,
        Math.floor(
          ((hp?.maximum ?? 0) +
            gain -
            (familiar?.creatureId === "toad" && familiar.distanceFeet <= 5280 ? 3 : 0)) /
            2,
        ),
      );
    const r = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        sorcerer: {
          ...b,
          level,
          ...(familiar
            ? {
                familiar: {
                  ...familiar,
                  maximumHp: newMax,
                  currentHp: familiar.currentHp
                    ? Math.max(0, familiar.currentHp + newMax - familiar.maximumHp)
                    : 0,
                },
              }
            : {}),
        },
        skillRulesMode: "core-class",
        spellRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "sorcerer", level, hitDie: 4 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "sorcerer",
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
        proficiencies: { ...d.proficiencies, weaponIds: ["simple"], armorIds: [], shieldIds: [] },
        features: [
          ...(d.features ?? []),
          ...(level === 1
            ? ["spontaneous-casting", "familiar"].map((f) => ({
                featureId: "srd35-sorcerer-" + f,
                sourceId: "sorcerer",
                category: "class",
              }))
            : []),
        ],
        spellcasting: [
          {
            ...source,
            sourceId: "sorcerer",
            tradition: "arcane",
            castingMode: "spontaneous",
            ability: "cha",
            casterLevel: level,
            slots: cast.slots.map((x) => ({
              ...x,
              used: source?.slots?.find((y) => y.level === x.level)?.used ?? 0,
            })),
            spells: source?.spells ?? [],
          },
        ],
      },
    });
    return r.success ? { sheet: r.data, wallet } : null;
  }
  if (!b) return null;
  let next = { ...b },
    details = { ...d },
    experience = s.experience,
    paid = wallet;
  const f = b.familiar;
  const loss = () => {
    if (!f || !c.gameDay || !roll || fortitude === undefined) return false;
    const n = roll(20);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("Invalid game die");
    const success = n === 20 || (n !== 1 && n + fortitude >= 15),
      experienceLost = Math.min(experience, b.level * (success ? 100 : 200));
    experience -= experienceLost;
    next = {
      ...b,
      familiar: undefined,
      lostFamiliar: {
        ...f,
        currentHp: 0,
        sharedEffects: [],
        temporaryHp: 0,
        heldTouch: undefined,
        attached: undefined,
      },
      replacementAfterDay: c.gameDay + 366,
      lastFamiliarLoss: { roll: n, modifier: fortitude, success, experienceLost },
    };
    return true;
  };
  const hpBonus = (n: number) => {
    const hp = details.combat?.hitPoints;
    if (!hp || hp.maximum === undefined || hp.current === undefined) return false;
    details = {
      ...details,
      combat: {
        ...details.combat,
        hitPoints: { ...hp, maximum: Math.max(1, hp.maximum + n), current: hp.current + n },
      },
    };
    return true;
  };
  if (c.action === "gear" && c.armorFailure !== undefined && c.shieldFailure !== undefined) {
    next = { ...b, armorFailure: c.armorFailure, shieldFailure: c.shieldFailure };
    details = {
      ...d,
      spellcasting: d.spellcasting?.map((x) =>
        x.sourceId === classId
          ? { ...x, arcaneSpellFailurePercent: Math.min(100, c.armorFailure! + c.shieldFailure!) }
          : x,
      ),
    };
  } else if (c.action === "familiar") {
    if (
      f ||
      !c.confirmed ||
      !c.gameDay ||
      c.gameDay < b.replacementAfterDay ||
      !c.familiarKind ||
      !c.ceremonyHours ||
      c.ceremonyHours < 24 ||
      !wallet ||
      !!c.language !== (c.familiarKind === "raven")
    )
      return null;
    if (c.language && !d.identity?.languages?.some((x) => x === c.language)) return null;
    const p = sorcererFamiliarProfile(s, c.familiarKind);
    if (!p) return null;
    const w = spendCraftCopper(wallet, 10000);
    if (!w) return null;
    paid = w;
    next = {
      ...b,
      familiar: {
        id: c.operationId,
        creatureId: c.familiarKind,
        currentHp: p.maximumHp,
        maximumHp: p.maximumHp,
        distanceFeet: 0,
        temporaryHp: 0,
        sharedEffects: [],
        lastScryDay: 0,
        language: c.language,
      },
      lostFamiliar: undefined,
    };
    if (c.familiarKind === "toad" && !hpBonus(3)) return null;
  } else if (
    (c.action === "dismiss-familiar" || c.action === "lose-familiar") &&
    c.confirmed &&
    f
  ) {
    if (!loss()) return null;
    if (f.creatureId === "toad" && f.distanceFeet <= 5280 && !hpBonus(-3)) return null;
    if (c.action === "dismiss-familiar") next.lostFamiliar = undefined;
  } else if (c.action === "raise-familiar" && c.confirmed && !f && b.lostFamiliar) {
    const p = sorcererFamiliarProfile(s, b.lostFamiliar.creatureId);
    if (!p) return null;
    next = {
      ...b,
      familiar: {
        ...b.lostFamiliar,
        currentHp: p.maximumHp,
        maximumHp: p.maximumHp,
        distanceFeet: 0,
      },
      lostFamiliar: undefined,
      replacementAfterDay: 0,
    };
    if (next.familiar?.creatureId === "toad" && !hpBonus(3)) return null;
  } else if (f && f.currentHp && c.confirmed) {
    if (c.action === "familiar-detach" && f.attached && c.pinnedConfirmed) {
      next = { ...b, familiar: { ...f, attached: undefined } };
    } else if (c.action === "familiar-position" && c.position && c.masterPosition && !f.attached) {
      if (clock?.status === "active" && f.position) return null;
      const distanceFeet = familiarGridDistance(c.position, c.masterPosition);
      next = {
        ...b,
        familiar: {
          ...f,
          position: c.position,
          masterPosition: c.masterPosition,
          distanceFeet,
          ...(distanceFeet > 5 ? { sharedEffects: [], temporaryHp: 0 } : {}),
        },
      };
      if (
        f.creatureId === "toad" &&
        f.distanceFeet <= 5280 !== distanceFeet <= 5280 &&
        !hpBonus(distanceFeet <= 5280 ? 3 : -3)
      )
        return null;
    } else if (
      c.action === "familiar-move" &&
      clock?.status === "active" &&
      f.position &&
      c.path &&
      c.movementMode &&
      !f.attached
    ) {
      const p = sorcererFamiliarProfile(s, f.creatureId);
      if (
        !p ||
        (f.lastMove?.encounterId === clock.encounterId && f.lastMove.version === clock.version)
      )
        return null;
      const speed =
        c.movementMode === "fly"
          ? p.flightSpeed
          : c.movementMode === "climb"
            ? p.climbSpeed
            : c.movementMode === "swim"
              ? p.swimSpeed
              : p.speed;
      const feet = paladinPathFeet(f.position, c.path, !!c.difficultTerrain);
      if (
        feet === null ||
        feet > speed ||
        (f.lastEncounterId === clock.encounterId &&
          f.lastActedVersion === clock.version &&
          feet > 5)
      )
        return null;
      const position = c.path[c.path.length - 1],
        masterPosition = c.masterPosition ?? f.masterPosition;
      if (!masterPosition) return null;
      const distanceFeet = familiarGridDistance(position, masterPosition);
      next = {
        ...b,
        familiar: {
          ...f,
          position,
          masterPosition,
          distanceFeet,
          lastMove: { encounterId: clock.encounterId, version: clock.version, feet },
          ...(distanceFeet > 5 ? { sharedEffects: [], temporaryHp: 0 } : {}),
        },
      };
      if (
        f.creatureId === "toad" &&
        f.distanceFeet <= 5280 !== distanceFeet <= 5280 &&
        !hpBonus(distanceFeet <= 5280 ? 3 : -3)
      )
        return null;
    } else if (
      c.action === "familiar-distance" &&
      c.distanceFeet !== undefined &&
      !f.attached &&
      !f.position
    ) {
      next = {
        ...b,
        familiar: {
          ...f,
          distanceFeet: c.distanceFeet,
          ...(c.distanceFeet > 5 ? { temporaryHp: 0, sharedEffects: [] } : {}),
        },
      };
      if (
        f.creatureId === "toad" &&
        f.distanceFeet <= 5280 !== c.distanceFeet <= 5280 &&
        !hpBonus(c.distanceFeet <= 5280 ? 3 : -3)
      )
        return null;
    } else if (c.action === "familiar-location" && c.locationId) {
      next = { ...b, familiar: { ...f, locationId: c.locationId } };
    } else if (c.action === "familiar-skill" && c.skillId && c.skillDc && roll) {
      const modifier = familiarSkillModifier(s, c.skillId, c.skillContext);
      if (
        modifier === null ||
        (clock?.status === "active" &&
          f.lastEncounterId === clock.encounterId &&
          f.lastActedVersion === clock.version)
      )
        return null;
      const n = roll(20);
      if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("Invalid game die");
      next = {
        ...b,
        familiar: {
          ...f,
          lastSkill: {
            skillId: c.skillId,
            roll: n,
            modifier,
            dc: c.skillDc,
            success: n + modifier >= c.skillDc,
          },
          ...(clock?.status === "active"
            ? { lastEncounterId: clock.encounterId, lastActedVersion: clock.version }
            : {}),
        },
      };
    } else if (
      c.action === "familiar-scry" &&
      b.level >= 13 &&
      c.gameDay &&
      c.gameDay > f.lastScryDay &&
      (!c.locationId || c.locationId === f.locationId)
    ) {
      next = { ...b, familiar: { ...f, lastScryDay: c.gameDay, lastScryLocation: f.locationId } };
    } else if (
      c.action === "familiar-communicate" &&
      c.communicationMode &&
      c.message &&
      c.gameDay
    ) {
      const mode = c.communicationMode;
      if (
        mode === "empathic"
          ? f.distanceFeet > 5280 ||
            ![
              "fear",
              "anger",
              "joy",
              "sadness",
              "calm",
              "surprise",
              "distress",
              "curiosity",
            ].includes(c.message)
          : mode === "master-speech"
            ? b.level < 5
            : mode === "kind-speech"
              ? b.level < 7 || !c.animalKind || !familiarAnimalKind(f.creatureId, c.animalKind)
              : f.creatureId !== "raven" || !f.language
      )
        return null;
      next = {
        ...b,
        familiar: { ...f, lastCommunication: { mode, message: c.message, gameDay: c.gameDay } },
      };
    } else if (c.action === "familiar-resistance" && c.casterLevel && roll) {
      const resistance = sorcererFamiliarProfile(s, f.creatureId)?.spellResistance;
      if (!resistance) return null;
      const n = roll(20);
      if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("Invalid game die");
      next = {
        ...b,
        familiar: {
          ...f,
          lastResistance: {
            roll: n,
            casterLevel: c.casterLevel,
            resistance,
            resisted: n + c.casterLevel < resistance,
          },
        },
      };
    } else if (c.action === "familiar-heal" && c.amount && c.amount <= f.maximumHp - f.currentHp)
      next = { ...b, familiar: { ...f, currentHp: f.currentHp + c.amount } };
    else if ((c.action === "familiar-injury" || c.action === "familiar-save") && c.amount) {
      let damage = c.amount;
      if (c.action === "familiar-save") {
        const p = sorcererFamiliarProfile(s, f.creatureId);
        if (!p || !c.saveKind || !c.saveDc || !roll) return null;
        const n = roll(20);
        if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("Invalid game die");
        const modifier =
          p.saves[c.saveKind] +
          classicSpellModifierTotal(
            f.sharedEffects.flatMap((e) =>
              e.modifier?.statistic === "save." + c.saveKind
                ? [{ ...e.modifier, sourceId: e.spellId }]
                : [],
            ),
            {},
          );
        const success = n === 20 || (n !== 1 && n + modifier >= c.saveDc);
        damage = success
          ? c.saveForHalf && c.saveKind !== "reflex"
            ? Math.floor(damage / 2)
            : 0
          : c.saveForHalf && c.saveKind === "reflex"
            ? Math.floor(damage / 2)
            : damage;
      }
      const currentHp = Math.max(0, f.currentHp - Math.max(0, damage - f.temporaryHp));
      if (currentHp === 0) {
        if (!loss()) return null;
        if (f.creatureId === "toad" && f.distanceFeet <= 5280 && !hpBonus(-3)) return null;
      } else
        next = {
          ...b,
          familiar: { ...f, currentHp, temporaryHp: Math.max(0, f.temporaryHp - damage) },
        };
    } else return null;
  } else return null;
  const out = characterSheetSchema.safeParse({
    ...s,
    experience,
    details: { ...details, [classId]: next },
  });
  return out.success ? { sheet: out.data, wallet: paid } : null;
}
export function learnSorcererSpells(
  raw: unknown,
  request: {
    sourceId: string;
    preparations: {
      spellId: string;
      level: number;
      slotLevel: number;
      count: number;
      metamagicFeatIds?: string[];
      domainId?: string;
      specialistSlot?: boolean;
    }[];
    replaceSpellId?: string;
  },
  definitions: readonly unknown[],
) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
  const s = a.data,
    d = s.details,
    b = verifiedSorcerer(s),
    p = b && sorcererProfile(b.level),
    source = d?.spellcasting?.find((x) => x.sourceId === "sorcerer");
  if (!d || !b || !p || !source || request.sourceId !== "sorcerer" || !request.preparations.length)
    return null;
  const spells = (source.spells ?? []).filter((x) => x.known),
    cha = s.abilityScores.cha + (d.abilities?.inherent?.cha ?? 0) - (d.abilities?.drain?.cha ?? 0);
  let swapped = false;
  if (request.replaceSpellId) {
    const old = spells.find((x) => x.spellId === request.replaceSpellId),
      max = Math.min(p.known.length - 1, cha - 10);
    if (
      !old ||
      b.level < 4 ||
      b.level % 2 !== 0 ||
      b.lastSwapLevel === b.level ||
      b.lastLearningLevel === b.level ||
      old.level > max - 2 ||
      !request.preparations.some((x) => x.level === old.level && x.spellId !== old.spellId)
    )
      return null;
    spells.splice(spells.indexOf(old), 1);
    swapped = true;
  }
  for (const e of request.preparations) {
    const defs = definitions
      .map((x) => d20EntitySchema.safeParse(x))
      .filter((x) => x.success && x.data.id === e.spellId);
    const def = defs[0];
    if (
      defs.length !== 1 ||
      !def.success ||
      def.data.kind !== "spell" ||
      def.data.metadata.visibility !== "catalog" ||
      def.data.ruleset.system !== s.system ||
      def.data.ruleset.rulesetVersion !== 1 ||
      def.data.ruleset.sheetVersion !== 1 ||
      !def.data.data.traditions?.includes("arcane") ||
      !def.data.data.spellLists?.some(
        (x) => x.source.kind === "class" && x.source.id === "sorcerer" && x.level === e.level,
      ) ||
      e.count !== 1 ||
      e.slotLevel !== e.level ||
      e.metamagicFeatIds?.length ||
      e.domainId ||
      e.specialistSlot ||
      cha < 10 + e.level ||
      spells.some((x) => x.spellId === e.spellId) ||
      e.spellId === request.replaceSpellId ||
      spells.filter((x) => x.level === e.level).length >= (p.known[e.level] ?? 0)
    )
      return null;
    spells.push({ spellId: e.spellId, level: e.level, known: true });
  }
  const out = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      sorcerer: {
        ...b,
        lastLearningLevel: b.level,
        ...(swapped ? { lastSwapLevel: b.level } : {}),
      },
      spellcasting: d.spellcasting?.map((x) => (x === source ? { ...x, spells } : x)),
    },
  });
  return out.success ? out.data : null;
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes II: Sorcerer and Familiars",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
export const sorcererCatalog = [
  ...["spontaneous-casting", "familiar"].map((id) =>
    d20EntitySchema.parse({
      schemaVersion: 1,
      kind: "feature",
      id: "srd35-sorcerer-" + id,
      revision: 1,
      ruleset: pin,
      name: id.replace(/-/g, " "),
      metadata: { visibility: "catalog", tags: ["sorcerer", id, "srd35"], source },
      data: {},
    }),
  ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "sorcerer",
    revision: 1,
    ruleset: pin,
    name: "Sorcerer",
    summary:
      "Charisma-based spontaneous arcane caster, limited known spells and familiar companion.",
    metadata: {
      visibility: "catalog",
      tags: ["sorcerer", "arcane", "spontaneous", "familiar", "srd35"],
      source,
    },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 4,
      keyAbilities: ["cha", "con"],
      skillPoints: { perLevel: 2, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = sorcererProfile(i + 1)!;
        return {
          level: p.level,
          grants:
            i === 0
              ? ["spontaneous-casting", "familiar"].map((id) => ({
                  kind: "feature",
                  id: "srd35-sorcerer-" + id,
                  revision: 1,
                  ruleset: pin,
                }))
              : [],
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            ...Object.fromEntries(p.known.map((n, k) => ["known-" + k, n])),
          },
        };
      }),
    },
  }),
];

export function expireFamiliarEffects(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
) {
  const q = characterSheetSchema.safeParse(raw);
  if (!q.success || q.data.system !== CampaignSystem.Dnd35) return null;
  const b = familiarOwnerState(q.data),
    owner = familiarOwner(q.data),
    f = b?.familiar;
  if (!b || !f || !owner) return null;
  const keep = f.sharedEffects.filter(
    (e) =>
      (encounterId !== null && e.encounterId !== encounterId) || (!ended && e.expiresRound > round),
  );
  const clearAttach =
    !!f.attached && ended && (encounterId === null || f.attached.encounterId === encounterId);
  if (keep.length === f.sharedEffects.length && !clearAttach) return null;
  const removed = f.sharedEffects
    .filter((e) => !keep.includes(e))
    .reduce((n, e) => n + (e.temporaryHp ?? 0), 0);
  return characterSheetSchema.parse({
    ...q.data,
    details: {
      ...q.data.details,
      [owner]: {
        ...b,
        familiar: {
          ...f,
          sharedEffects: keep,
          temporaryHp: Math.max(0, f.temporaryHp - removed),
          ...(clearAttach ? { attached: undefined } : {}),
        },
      },
    },
  });
}
