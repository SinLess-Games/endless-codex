import { activeSeventhEighth, diehardConscious } from "./dnd35-feat-seventh-eighth";
import { cloakDanceConcealment } from "./dnd35-feat-fourth-ten";
import { blindFight } from "./dnd35-feat-third-ten";
import { wilderEnervated } from "./dnd35-wilder";
import { paladinFearDiseaseImmune } from "./dnd35-paladin";
import { clericTravelActive } from "./dnd35-cleric";
import { bardMusicActive } from "./dnd35-bard";
import { barbarianAbilityBonus, barbarianRage, barbarianUncannyDodge } from "./dnd35-barbarian";
import { classicSkill } from "./dnd35-skills";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Ability = keyof Classic["abilityScores"];
export const classicConditionIds = [
  "ability-damaged",
  "ability-drained",
  "blinded",
  "blown-away",
  "checked",
  "confused",
  "cowering",
  "dazed",
  "dazzled",
  "dead",
  "deafened",
  "disabled",
  "dying",
  "energy-drained",
  "entangled",
  "exhausted",
  "fascinated",
  "fatigued",
  "flat-footed",
  "frightened",
  "grappling",
  "helpless",
  "incorporeal",
  "invisible",
  "knocked-down",
  "nauseated",
  "panicked",
  "paralyzed",
  "petrified",
  "pinned",
  "prone",
  "shaken",
  "sickened",
  "stable",
  "staggered",
  "stunned",
  "turned",
  "unconscious",
] as const;
type Condition = (typeof classicConditionIds)[number];
const ids = new Set<string>(classicConditionIds);
const norm = (x: string) => x.replace(/^srd35-condition-/, "");
export function classicConditionState(sheet: Classic) {
  const d = sheet.details,
    hp = d?.combat?.hitPoints;
  const active = new Set(
    (d?.conditions ?? [])
      .filter(
        (c) =>
          !c.spellModifier &&
          !c.charmCasterId &&
          !(
            clericTravelActive(sheet) &&
            c.spellCasterLevel !== undefined &&
            ["entangled", "paralyzed", "grappling", "pinned"].includes(c.conditionId)
          ),
      )
      .map((c) => norm(c.conditionId)),
  );
  for (const e of d?.alchemicalEffects ?? []) {
    if (e.kind === "entangle") {
      active.add("entangled");
      if (e.amount === 1) active.add("checked");
    }
    if (e.kind === "deafened") active.add("deafened");
  }
  if (paladinFearDiseaseImmune(sheet))
    for (const fear of ["shaken", "frightened", "panicked", "cowering"]) active.delete(fear);
  if (d?.paladinMountCommand) {
    if (d.paladinMountCommand.command === "fall") active.add("prone");
    else if (d.paladinMountCommand.command === "halt") active.add("dazed");
    else active.add("confused");
  }
  if (wilderEnervated(sheet)) active.add("dazed");
  const unknown = [...active].filter((x) => !ids.has(x));
  const rage = barbarianRage(sheet);
  const rawAbility = (a: Ability) =>
    sheet.abilityScores[a] +
    barbarianAbilityBonus(sheet, a) +
    (d?.abilities?.inherent?.[a] ?? 0) +
    (d?.abilities?.temporary?.[a] ?? 0) -
    (d?.abilities?.damage?.[a] ?? 0) -
    (d?.abilities?.burn?.[a] ?? 0) -
    (d?.abilities?.drain?.[a] ?? 0);
  if (Object.values(d?.abilities?.damage ?? {}).some((v) => v > 0)) active.add("ability-damaged");
  if (Object.values(d?.abilities?.drain ?? {}).some((v) => v > 0)) active.add("ability-drained");
  if (hp?.current !== undefined) {
    if (hp.current <= -10) active.add("dead");
    else if (hp.current < 0) {
      if (diehardConscious(sheet)) {
        active.add("stable");
        active.add("disabled");
      } else {
        active.add(hp.stable ? "stable" : "dying");
        active.add("unconscious");
      }
    } else if (hp.current === 0) active.add("disabled");
    else if ((hp.nonlethal ?? 0) > hp.current) active.add("unconscious");
    else if ((hp.nonlethal ?? 0) === hp.current) active.add("staggered");
  }
  if (rawAbility("con") <= 0) active.add("dead");
  if (rawAbility("str") <= 0) active.add("helpless");
  if (rawAbility("dex") <= 0) active.add("paralyzed");
  if (["int", "wis", "cha"].some((a) => rawAbility(a as Ability) <= 0)) active.add("unconscious");
  if (active.has("knocked-down")) active.add("prone");
  if (active.has("blown-away")) active.add("prone");
  if (["paralyzed", "petrified", "unconscious"].some((x) => active.has(x))) active.add("helpless");
  const has = (...keys: string[]) => keys.some((k) => active.has(k));
  const fear = has("panicked", "frightened", "shaken") ? 2 : 0;
  const sick = has("sickened") ? 2 : 0;
  const negativeLevels = d?.combat?.negativeLevels ?? (active.has("energy-drained") ? 1 : 0);
  if (negativeLevels > 0) active.add("energy-drained");
  const hd =
    (d?.advancement?.classLevels ?? []).reduce((n, c) => n + c.level, 0) +
    (d?.advancement?.racialHitDice ?? 0);
  if (hd > 0 && negativeLevels + (d?.combat?.permanentLevelLoss ?? 0) >= hd) active.add("dead");
  const permanentLoss = d?.combat?.permanentLevelLoss ?? 0;
  const totalDrain = negativeLevels + permanentLoss;
  const penalty = fear + sick + totalDrain;
  const abilityPenalty = (a: Ability) =>
    a === "str" || a === "dex"
      ? (has("exhausted") ? 6 : has("fatigued") ? 2 : 0) + (a === "dex" && has("entangled") ? 4 : 0)
      : 0;
  const effectiveAbility = (a: Ability, score: number) =>
    (has("paralyzed") && (a === "str" || a === "dex")) || (a === "dex" && has("helpless"))
      ? 0
      : Math.max(0, score - abilityPenalty(a));
  const noAction = has(
    "dead",
    "dying",
    "unconscious",
    "helpless",
    "cowering",
    "dazed",
    "stunned",
    "fascinated",
  );
  const forced = has(
    "confused",
    "frightened",
    "panicked",
    "turned",
    "grappling",
    "pinned",
    "incorporeal",
    "blown-away",
  );
  const blocked =
    noAction ||
    forced ||
    has("nauseated") ||
    (has("disabled") && !diehardConscious(sheet)) ||
    permanentLoss > 0 ||
    unknown.length > 0;
  const loseDex =
    has("blinded", "cowering", "helpless", "stunned") ||
    (has("flat-footed") && !barbarianUncannyDodge(sheet));
  const acPenalty = has("blinded") ? -2 : 0;
  const ac = acPenalty + (has("cowering") ? -2 : 0) + (has("stunned") ? -2 : 0);
  const attackPenalty = -(
    (has("panicked") ? 0 : fear) +
    sick +
    totalDrain +
    (has("dazzled") ? 1 : 0) +
    (has("entangled") ? 2 : 0)
  );
  const damagePenalty = -sick;
  const speedPercent =
    noAction || has("pinned", "checked") || d?.featContext?.defensiveStanceActive
      ? 0
      : has("blinded", "entangled", "exhausted", "disabled")
        ? has("blinded") && !has("entangled", "exhausted", "disabled") && blindFight(sheet)
          ? 75
          : 50
        : 100;
  return {
    active: [...active],
    unknown,
    has,
    effectiveAbility,
    abilityPenalty,
    penalty,
    attackPenalty,
    damagePenalty,
    loseDex,
    acPenalty: ac,
    speedPercent,
    blocked,
    noAction,
    forced,
    negativeLevels,
    canAttack: !blocked,
    canCast:
      !bardMusicActive(sheet) &&
      !rage &&
      !blocked &&
      !has("blinded", "invisible", "prone", "energy-drained"),
    canCheck: (skill: string) =>
      !blocked &&
      (!rage ||
        ["balance", "escape-artist", "intimidate", "ride"].includes(skill) ||
        (skill !== "concentration" &&
          !["cha", "dex", "int"].includes(classicSkill(skill)?.ability ?? ""))) &&
      !(has("blinded") && ["spot", "decipher-script", "appraise", "forgery"].includes(skill)) &&
      !(has("deafened") && skill === "listen"),
    skillPenalty: (skill: string, ability?: string) =>
      -penalty -
      (has("dazzled") && ["spot", "search"].includes(skill) ? 1 : 0) -
      (has("blinded") && (skill === "search" || ability === "str" || ability === "dex") ? 4 : 0) -
      (has("fascinated") && ["listen", "spot"].includes(skill) ? 4 : 0),
    initiativePenalty: -totalDrain - (has("deafened") ? 4 : 0),
    manualCombat: has("incorporeal", "invisible", "grappling", "pinned", "petrified", "dead"),
    concealment: has("blinded") ? 50 : 0,
    targetConcealment: Math.max(
      has("invisible") ? 50 : 0,
      cloakDanceConcealment(sheet),
      d?.alchemicalEffects?.some((x) => x.kind === "smoke") ? 20 : 0,
    ),
    prone: has("prone"),
    helpless: has("helpless"),
  };
}
export function reviewedClassicCondition(id: string): id is Condition {
  return ids.has(id);
}
export const classicConditionCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  conditionId: z.enum(classicConditionIds),
  action: z.enum(["apply", "remove", "rest-recover"]),
  sourceId: z.string().min(1).max(128).optional(),
  rounds: z.number().int().min(1).max(1000).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
  restHours: z.number().int().min(1).max(24).optional(),
});
export function updateClassicCondition(
  raw: unknown,
  command: unknown,
  clock?: { encounterId: string; version: number; round: number; status: string },
) {
  const a = characterSheetSchema.safeParse(raw),
    q = classicConditionCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const d = q.data,
    s = a.data,
    details = s.details,
    rows = details?.conditions ?? [];
  // These are derived from health/ability/level state, never editable tags.
  if (
    [
      "ability-damaged",
      "ability-drained",
      "dying",
      "stable",
      "disabled",
      "staggered",
      "dead",
      "energy-drained",
    ].includes(d.conditionId)
  )
    return null;
  if (
    d.conditionId === "fatigued" &&
    rows.some((c) => c.sourceId === "barbarian-rage-fatigue") &&
    clock?.status === "active"
  )
    return null;
  let next = rows.filter((c) => norm(c.conditionId) !== d.conditionId || c.spellModifier);
  if (d.action === "rest-recover") {
    if (
      clock?.status === "active" ||
      !d.restHours ||
      !["fatigued", "exhausted"].includes(d.conditionId) ||
      !rows.some((c) => norm(c.conditionId) === d.conditionId) ||
      d.restHours < (d.conditionId === "exhausted" ? 1 : 8)
    )
      return null;
    if (d.conditionId === "exhausted" && !next.some((c) => norm(c.conditionId) === "fatigued"))
      next.push({
        conditionId: "fatigued",
        sourceId: "condition-rest",
        permanent: true,
        managedCondition: true,
      });
  } else if (d.action === "remove") {
    if (!rows.some((c) => norm(c.conditionId) === d.conditionId && !c.spellModifier)) return null;
  } else {
    if (!d.sourceId || d.restHours) return null;
    if (
      d.rounds !== undefined &&
      (!clock ||
        clock.status !== "active" ||
        d.encounterId !== clock.encounterId ||
        d.encounterVersion !== clock.version)
    )
      return null;
    if (
      d.rounds === undefined &&
      (d.encounterId || d.encounterVersion) &&
      (!clock ||
        clock.status !== "active" ||
        clock.encounterId !== d.encounterId ||
        clock.version !== d.encounterVersion)
    )
      return null;
    let condition: Condition = d.conditionId;
    if (
      condition === "fatigued" &&
      rows.some((c) => norm(c.conditionId) === "fatigued" || norm(c.conditionId) === "exhausted")
    )
      condition = "exhausted";
    if (condition === "exhausted")
      next = next.filter(
        (c) => norm(c.conditionId) !== "fatigued" && norm(c.conditionId) !== "exhausted",
      );
    if (next.length >= 64) return null;
    next.push({
      conditionId: condition,
      sourceId: d.sourceId,
      ...(d.rounds !== undefined && clock
        ? {
            roundsRemaining: d.rounds,
            spellEncounterId: clock.encounterId,
            spellExpiresRound: clock.round + d.rounds,
          }
        : { permanent: true }),
      managedCondition: true,
    });
  }
  const updated = characterSheetSchema.safeParse({
    ...s,
    details: { ...details, conditions: next },
  });
  return updated.success ? updated.data : null;
}
export function classicDyingTick(raw: unknown, roll: () => number) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
  const d = a.data.details,
    hp = d?.combat?.hitPoints;
  if (
    hp?.current === undefined ||
    hp.current >= 0 ||
    hp.current <= -10 ||
    hp.stable ||
    classicConditionState(a.data).has("dead")
  )
    return null;
  if (activeSeventhEighth(a.data, "diehard"))
    return characterSheetSchema.parse({
      ...a.data,
      details: { ...d, combat: { ...d?.combat, hitPoints: { ...hp, stable: true } } },
    });
  const die = roll();
  if (!Number.isInteger(die) || die < 1 || die > 100) return null;
  const stable = die <= 10,
    current = stable ? hp.current : hp.current - 1;
  return characterSheetSchema.parse({
    ...a.data,
    details: { ...d, combat: { ...d?.combat, hitPoints: { ...hp, current, stable } } },
  });
}
