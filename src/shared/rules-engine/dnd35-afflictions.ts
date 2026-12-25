import { paladinFearDiseaseImmune } from "./dnd35-paladin";
import { verifiedMonk } from "./dnd35-monk";
import { verifiedDruid } from "./dnd35-druid";
import type { z } from "zod";
import {
  characterSheetSchema,
  CampaignSystem,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  classicAfflictionCommandSchema,
  type abilityDamageProfileSchema,
  type afflictionStateSchema,
} from "@/shared/schemas/dnd35-afflictions";
import { classicRecordedLevel, classicMinimumExperience } from "./dnd35-progression";
import { campaignRulesEngine } from "./index";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Profile = z.infer<typeof abilityDamageProfileSchema>;
type State = z.infer<typeof afflictionStateSchema>;
type Clock = { encounterId: string; version: number; round: number; status: string };
type Roller = (sides: number) => number;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
function checked(roll: Roller, sides: number) {
  const value = roll(sides);
  if (!Number.isInteger(value) || value < 1 || value > sides) throw new Error("Invalid die");
  return value;
}
function save(sheet: Classic, dc: number, roll: Roller, poison = false) {
  const base = campaignRulesEngine
    .evaluate(pin, sheet)
    ?.statistics.find((s) => s.key === "save.fortitude")?.value;
  if (base === undefined || !Number.isSafeInteger(base)) return null;
  const modifier =
    base +
    (poison
      ? Math.max(
          0,
          ...(sheet.details?.alchemicalEffects ?? [])
            .filter((x) => x.kind === "antitoxin")
            .map((x) => x.amount ?? 0),
        )
      : 0);
  const die = checked(roll, 20);
  return { die, modifier, dc, success: die === 20 || (die !== 1 && die + modifier >= dc) };
}
function damage(sheet: Classic, profile: Profile | undefined, roll: Roller): Classic {
  if (!profile) return sheet;
  const d = sheet.details,
    a = d?.abilities;
  const amount = Array.from({ length: profile.dice }, () =>
    profile.sides === 1 ? 1 : checked(roll, profile.sides),
  ).reduce((sum, n) => sum + n, 0);
  return {
    ...sheet,
    details: {
      ...d,
      abilities: {
        ...a,
        damage: {
          ...a?.damage,
          [profile.ability]: Math.min(99999999, (a?.damage?.[profile.ability] ?? 0) + amount),
        },
      },
    },
  };
}
function write(sheet: Classic, rows: State[], day?: number) {
  return {
    ...sheet,
    details: {
      ...sheet.details,
      combat: {
        ...sheet.details?.combat,
        afflictions: rows,
        ...(day === undefined ? {} : { afflictionDay: day }),
      },
    },
  };
}
export function updateClassicAffliction(
  raw: unknown,
  command: unknown,
  clock: Clock | undefined,
  roll: Roller,
) {
  const s = characterSheetSchema.safeParse(raw),
    q = classicAfflictionCommandSchema.safeParse(command);
  if (!s.success || s.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const d = q.data,
    sheet = s.data,
    combat = sheet.details?.combat,
    rows = combat?.afflictions ?? [];
  const current = rows.find((r) => r.id === d.afflictionId);
  const active = clock?.status === "active";
  if (active && (clock.encounterId !== d.encounterId || clock.version !== d.encounterVersion))
    return null;
  if (!active && (d.encounterId !== undefined || d.encounterVersion !== undefined)) return null;
  if (d.action === "resolve-soulbreaker") {
    if (
      active ||
      !combat ||
      d.gameDay === undefined ||
      d.gameDay < (combat.soulbreakerDay ?? 0) ||
      d.profile ||
      d.elapsedRounds !== undefined
    )
      return null;
    const due = (combat.soulbreakerDrains ?? []).filter((x) => x.dueDay <= d.gameDay!);
    const count = due.reduce((n, x) => n + x.count, 0);
    if (!count || count > (combat.negativeLevels ?? 0)) return null;
    const recorded = classicRecordedLevel(sheet);
    if (!recorded) return null;
    let losses = 0;
    const saves = [];
    for (let i = 0; i < count; i++) {
      const result = save(sheet, 18, roll);
      if (!result) return null;
      saves.push(result);
      if (!result.success) losses++;
    }
    const effective = Math.max(1, recorded.effectiveLevel - losses);
    const low = classicMinimumExperience(effective)!,
      high = classicMinimumExperience(effective + 1) ?? low;
    const updated: Classic = {
      ...sheet,
      experience: losses
        ? Math.min(sheet.experience, Math.floor((low + high) / 2))
        : sheet.experience,
      details: {
        ...sheet.details,
        combat: {
          ...combat,
          negativeLevels: (combat.negativeLevels ?? 0) - count,
          soulbreakerDrains: (combat.soulbreakerDrains ?? []).filter((x) => x.dueDay > d.gameDay!),
          soulbreakerDay: d.gameDay,
          permanentLevelLoss: (combat.permanentLevelLoss ?? 0) + losses,
        },
      },
    };
    return {
      sheet: updated,
      save: null,
      saves,
      outcome: losses ? "permanent-level-loss" : "resisted",
      losses,
    };
  }
  if (d.action !== "expose" && d.profile) return null;
  if (d.elapsedRounds !== undefined && (active || d.action !== "advance")) return null;
  if (d.action === "cure") {
    if (!current || d.gameDay !== undefined) return null;
    return {
      sheet: write(
        sheet,
        rows.filter((r) => r.id !== current.id),
      ),
      save: null,
      outcome: "cured",
    };
  }
  const profile = d.action === "expose" ? d.profile : current?.profile;
  if (!profile) return null;
  if (profile.kind === "poison" && d.gameDay !== undefined) return null;
  if (profile.kind === "disease" && d.elapsedRounds !== undefined) return null;
  if (
    profile.kind === "disease" &&
    (active || d.gameDay === undefined || d.gameDay < (combat?.afflictionDay ?? 0))
  )
    return null;
  if (
    profile.kind === "disease" &&
    rows.some((r) => r.profile.kind === "disease" && r.nextTick < d.gameDay!)
  )
    return null;
  const tick =
    profile.kind === "poison" ? (active ? clock!.round : (d.elapsedRounds ?? 0)) : d.gameDay!;
  if (d.action === "expose") {
    if (current || rows.length >= 64) return null;
    const druid = verifiedDruid(sheet);
    const monk = verifiedMonk(sheet);
    if (
      (profile.kind === "disease" && paladinFearDiseaseImmune(sheet)) ||
      (monk &&
        ((profile.kind === "poison" && monk.level >= 11) ||
          (profile.kind === "disease" && !profile.magical && monk.level >= 5))) ||
      (profile.kind === "poison" && druid && !druid.exDruid && druid.level >= 9) ||
      combat?.immunities?.includes(profile.kind)
    )
      return { sheet, save: null, outcome: "immune" };
    const check = save(sheet, profile.dc, roll, profile.kind === "poison");
    if (!check) return null;
    if (profile.kind === "disease" && check.success)
      return { sheet: write(sheet, rows, tick), save: check, outcome: "resisted" };
    const next =
      profile.kind === "poison" && !check.success ? damage(sheet, profile.initial, roll) : sheet;
    const entry: State = {
      id: d.afflictionId,
      profile,
      nextTick: tick + (profile.kind === "poison" ? 10 : profile.incubationDays),
      consecutiveSuccesses: 0,
      ...(profile.kind === "poison"
        ? { encounterId: active ? clock?.encounterId : undefined }
        : {}),
    };
    return {
      sheet: write(next, [...rows, entry], profile.kind === "disease" ? tick : undefined),
      save: check,
      outcome: "tracked",
    };
  }
  if (
    !current ||
    tick < current.nextTick ||
    (profile.kind === "poison" && current.encounterId !== (active ? clock!.encounterId : undefined))
  )
    return null;
  // Disease days advance one check at a time, never skip missed saves.
  if (profile.kind === "disease" && tick !== current.nextTick) return null;
  return resolveTick(sheet, current, tick, roll);
}
function resolveTick(sheet: Classic, current: State, tick: number, roll: Roller) {
  const rows = sheet.details?.combat?.afflictions ?? [],
    profile = current.profile;
  const check = save(sheet, profile.dc, roll, profile.kind === "poison");
  if (!check) return null;
  const finished =
    profile.kind === "poison" || (check.success && current.consecutiveSuccesses === 1);
  const newRows = rows.filter((r) => r.id !== current.id);
  if (!finished)
    newRows.push({ ...current, nextTick: tick + 1, consecutiveSuccesses: check.success ? 1 : 0 });
  const next = check.success
    ? sheet
    : damage(sheet, profile.kind === "poison" ? profile.secondary : profile.damage, roll);
  return {
    sheet: write(next, newRows, profile.kind === "disease" ? tick : undefined),
    save: check,
    outcome: finished ? "resolved" : "ongoing",
  };
}
export function tickClassicPoison(raw: unknown, encounterId: string, round: number, roll: Roller) {
  const s = characterSheetSchema.safeParse(raw);
  if (!s.success || s.data.system !== CampaignSystem.Dnd35) return null;
  let sheet = s.data,
    changed = false;
  for (const row of sheet.details?.combat?.afflictions ?? []) {
    if (row.profile.kind !== "poison" || row.encounterId !== encounterId || row.nextTick > round)
      continue;
    const result = resolveTick(sheet, row, round, roll);
    if (!result) return null;
    sheet = result.sheet;
    changed = true;
  }
  return changed ? sheet : null;
}

// Preserve unfinished secondary saves when combat ends. The GM can then
// confirm elapsed game rounds outside combat; no wall-clock timers.
export function carryClassicPoison(raw: unknown, encounterId: string, round: number) {
  const s = characterSheetSchema.safeParse(raw);
  if (!s.success || s.data.system !== CampaignSystem.Dnd35) return null;
  const rows = s.data.details?.combat?.afflictions ?? [];
  if (!rows.some((r) => r.profile.kind === "poison" && r.encounterId === encounterId)) return null;
  return write(
    s.data,
    rows.map((r) =>
      r.profile.kind === "poison" && r.encounterId === encounterId
        ? { ...r, encounterId: undefined, nextTick: Math.max(1, r.nextTick - round) }
        : r,
    ),
  );
}

export function attachClassicPoison(raw: unknown, encounterId: string) {
  const s = characterSheetSchema.safeParse(raw);
  if (!s.success || s.data.system !== CampaignSystem.Dnd35) return null;
  const rows = s.data.details?.combat?.afflictions ?? [];
  if (!rows.some((r) => r.profile.kind === "poison" && !r.encounterId)) return null;
  return write(
    s.data,
    rows.map((r) =>
      r.profile.kind === "poison" && !r.encounterId
        ? { ...r, encounterId, nextTick: r.nextTick + 1 }
        : r,
    ),
  );
}
