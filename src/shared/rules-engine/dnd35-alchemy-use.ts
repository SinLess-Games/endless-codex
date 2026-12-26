import { releaseDelayedPersonal } from "./dnd35-feat-seventh-eighth";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "./index";
import { classicConditionState } from "./dnd35-conditions";
import { d20EntitySchema } from "@/shared/d20/entities";
import { activeFifthSixth, controlledIgnition } from "./dnd35-feat-fifth-sixth";
import { reviewedAlchemyProfile } from "./dnd35-feat-next-ten";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Effect = NonNullable<NonNullable<Classic["details"]>["alchemicalEffects"]>[number];
const ref = z.string().min(1).max(128);
export const alchemyUseSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: ref,
  expectedRevision: z.number().int().positive(),
  targetId: ref,
  targetRevision: z.number().int().positive(),
  inventoryEntryId: ref,
  itemId: ref,
  itemRevision: z.number().int().positive(),
  encounterId: z.uuid(),
  encounterVersion: z.number().int().positive(),
  confirmed: z.literal(true),
  distanceFeet: z.number().int().nonnegative().max(1000),
  underwater: z.boolean().optional(),
  splashTargets: z
    .array(
      z.strictObject({
        characterId: ref,
        revision: z.number().int().positive(),
        distanceFeet: z.number().int().nonnegative().max(10),
      }),
    )
    .max(20)
    .optional(),
  impactConfirmed: z.literal(true).optional(),
});
type Clock = {
  status: string;
  encounterId: string;
  version: number;
  round: number;
  order: { characterId: string }[];
  turn: number;
};
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
export function alchemicalDamage(s: Classic, amount: number, type: string): Classic | null {
  const combat = s.details?.combat,
    hp = combat?.hitPoints;
  if (!combat || !hp || hp.current === undefined) return null;
  const immune = combat.immunities?.some((x) => x === type || x === type + "-damage");
  const resistance = Math.max(
    0,
    ...(combat.energyResistance ?? []).filter((x) => x.typeId === type).map((x) => x.amount),
  );
  const damage = immune ? 0 : Math.max(0, amount - resistance),
    absorbed = Math.min(hp.temporary ?? 0, damage);
  return {
    ...s,
    details: {
      ...s.details,
      combat: {
        ...combat,
        hitPoints: {
          ...hp,
          current: hp.current - (damage - absorbed),
          temporary: (hp.temporary ?? 0) - absorbed,
          stable: damage ? undefined : hp.stable,
        },
      },
    },
  };
}
export function resolveAlchemyUse(
  raw: unknown,
  targetRaw: unknown,
  definition: unknown,
  command: unknown,
  clock: Clock,
  quantity: number,
  roll: (n: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    b = characterSheetSchema.safeParse(targetRaw),
    e = d20EntitySchema.safeParse(definition),
    q = alchemyUseSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !b.success ||
    b.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    !q.success
  )
    return null;
  const s = a.data,
    t = b.data,
    c = q.data,
    d = s.details,
    item = e.data;
  if (
    !d ||
    item.kind !== "equipment" ||
    item.metadata.visibility !== "catalog" ||
    item.id !== c.itemId ||
    item.revision !== c.itemRevision ||
    item.ruleset.system !== s.system ||
    item.ruleset.rulesetVersion !== 1 ||
    item.ruleset.sheetVersion !== 1 ||
    quantity < 1 ||
    clock.status !== "active" ||
    clock.encounterId !== c.encounterId ||
    clock.version !== c.encounterVersion ||
    clock.order[clock.turn]?.characterId !== c.characterId ||
    !clock.order.some((x) => x.characterId === c.targetId) ||
    !classicConditionState(s).canAttack
  )
    return null;
  const key = item.id.replace(/^srd35-equipment-/, ""),
    profile = reviewedAlchemyProfile(item.id);
  if (!profile || key === "tindertwig") return null;
  const aug = d.augmentedAlchemyItems?.find(
    (x) => x.inventoryEntryId === c.inventoryEntryId && x.itemId === c.itemId,
  );
  if (aug && quantity !== 1) return null;
  const multiplier = aug ? 2 : 1;
  const self = c.characterId === c.targetId;
  let target = t,
    hit = true,
    damage = 0,
    save: number | undefined,
    attack: number | undefined,
    duration = 0;
  const die = (n: number) => {
    const r = roll(n);
    return Number.isInteger(r) && r >= 1 && r <= n ? r : null;
  };
  const add = (kind: Effect["kind"], rounds: number, amount?: number, areaFeet?: number) => {
    const old = target.details?.alchemicalEffects ?? [];
    if (old.length >= 64) return false;
    target = {
      ...target,
      details: {
        ...target.details,
        alchemicalEffects: [
          ...old,
          {
            kind,
            encounterId: clock.encounterId,
            expiresRound: clock.round + rounds,
            amount,
            areaFeet,
            sourceId: c.itemId,
          },
        ],
      },
    };
    duration = rounds;
    return true;
  };
  if (["antitoxin", "sunrod", "smokestick"].includes(key)) {
    if (!self || c.distanceFeet !== 0) return null;
    if (key === "antitoxin") {
      if (!add("antitoxin", 600 * multiplier, 5)) return null;
    }
    if (key === "sunrod") {
      if (!add("sunrod", 3600 * multiplier, 30, 60)) return null;
    }
    if (key === "smokestick") {
      if (!add("smoke", 2, undefined, 10 * multiplier)) return null;
    }
  } else {
    if (
      self ||
      c.distanceFeet < 1 ||
      c.distanceFeet > (key === "thunderstone" ? 100 : 50) ||
      (key === "tanglefoot-bag" && c.underwater)
    )
      return null;
    const bonus = campaignRulesEngine
      .evaluate(pin, s)
      ?.statistics.find((x) => x.key === "attack.ranged")?.value;
    const ac =
      key === "thunderstone"
        ? 5
        : campaignRulesEngine.evaluate(pin, t)?.statistics.find((x) => x.key === "armorClass.touch")
            ?.value;
    const r = die(20);
    if (r === null || bonus === undefined || ac === undefined) return null;
    attack = r;
    hit =
      r === 20 ||
      (r !== 1 &&
        r + bonus - 2 * (Math.ceil(c.distanceFeet / (key === "thunderstone" ? 20 : 10)) - 1) >= ac);
    if (hit && ["acid", "alchemist-s-fire"].includes(key)) {
      const n = die(6);
      if (n === null) return null;
      const type = key === "acid" ? "acid" : "fire";
      damage = n * multiplier;
      const applied = alchemicalDamage(target, damage, type);
      if (!applied) return null;
      target = applied;
      if (key === "alchemist-s-fire") {
        if (activeFifthSixth(target, "controlled-immolation")) {
          const ignition = controlledIgnition(target, clock, roll);
          if (!ignition) return null;
          target = ignition.sheet;
          duration = ignition.rounds;
        } else if (!add("burning", 1, multiplier)) return null;
      }
    } else if (hit && (key === "tanglefoot-bag" || key === "thunderstone")) {
      const size = t.details?.identity?.size;
      if (key === "tanglefoot-bag" && ["huge", "gargantuan", "colossal"].includes(size ?? ""))
        hit = false;
      else {
        const value = campaignRulesEngine
          .evaluate(pin, t)
          ?.statistics.find(
            (x) => x.key === "save." + (key === "thunderstone" ? "fortitude" : "reflex"),
          )?.value;
        const n = die(20);
        if (n === null || value === undefined) return null;
        save = n;
        const passed = n === 20 || (n !== 1 && n + value >= 15);
        if (key === "thunderstone") {
          if (!passed && !add("deafened", 600 * multiplier)) return null;
        } else {
          const x = die(4),
            y = die(4);
          if (x === null || y === null || !add("entangle", (x + y) * multiplier, passed ? 0 : 1))
            return null;
        }
      }
    }
  }
  const actor = self ? target : s;
  const sheet = characterSheetSchema.parse({
    ...actor,
    details: {
      ...actor.details,
      augmentedAlchemyItems: actor.details?.augmentedAlchemyItems?.filter(
        (x) => x.inventoryEntryId !== c.inventoryEntryId,
      ),
    },
  });
  return {
    sheet,
    targetSheet: self ? sheet : characterSheetSchema.parse(target),
    hit,
    damage,
    attack,
    save,
    duration,
    augmented: !!aug,
  };
}
export function activeAlchemy(s: Classic, kind: Effect["kind"]) {
  return (s.details?.alchemicalEffects ?? []).filter((x) => x.kind === kind);
}

export function tickAlchemy(
  raw: unknown,
  encounterId: string,
  round: number,
  roll: (n: number) => number,
) {
  const q = characterSheetSchema.safeParse(raw);
  if (!q.success || q.data.system !== CampaignSystem.Dnd35) return null;
  let s = q.data;
  const effects = s.details?.alchemicalEffects ?? [];
  const due = effects.filter(
    (e) => e.kind === "burning" && e.encounterId === encounterId && e.expiresRound <= round,
  );
  if (!due.length) return null;
  for (const e of due) {
    if (activeFifthSixth(s, "controlled-immolation")) continue;
    const n = roll(6);
    if (!Number.isInteger(n) || n < 1 || n > 6) return null;
    const next = alchemicalDamage(s, n * (e.amount ?? 1), "fire");
    if (!next) return null;
    s = next;
  }
  return characterSheetSchema.parse({
    ...s,
    details: { ...s.details, alchemicalEffects: effects.filter((e) => !due.includes(e)) },
  });
}

export function resolveAlchemySplash(
  raw: unknown,
  items: unknown,
  command: unknown,
  clock: Clock,
  hit: boolean,
  augmented: boolean,
  roll: (n: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    e = d20EntitySchema.safeParse(items),
    q = alchemyUseSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !e.success ||
    e.data.kind !== "equipment" ||
    !q.success
  )
    return null;
  const s = a.data,
    c = q.data,
    key = e.data.id.replace(/^srd35-equipment-/, "");
  const entry = c.splashTargets?.find(
    (x) => x.characterId !== c.targetId && x.characterId !== c.characterId,
  );
  // One target's sheet is passed at a time by the transaction, with exact confirmed distance.
  if (!entry || !c.impactConfirmed) return null;
  if (key === "acid" || key === "alchemist-s-fire") {
    if (entry.distanceFeet > 5) return null;
    return alchemicalDamage(s, augmented ? 2 : 1, key === "acid" ? "acid" : "fire");
  }
  if (key === "thunderstone" && hit) {
    if (entry.distanceFeet > 10) return null;
    const modifier = campaignRulesEngine
      .evaluate(pin, s)
      ?.statistics.find((x) => x.key === "save.fortitude")?.value;
    const n = roll(20);
    if (modifier === undefined || !Number.isInteger(n) || n < 1 || n > 20) return null;
    if (n === 20 || (n !== 1 && n + modifier >= 15)) return s;
    if ((s.details?.alchemicalEffects?.length ?? 0) >= 64) return null;
    return characterSheetSchema.parse({
      ...s,
      details: {
        ...s.details,
        alchemicalEffects: [
          ...(s.details?.alchemicalEffects ?? []),
          {
            kind: "deafened",
            encounterId: clock.encounterId,
            expiresRound: clock.round + (augmented ? 1200 : 600),
            sourceId: c.itemId,
          },
        ],
      },
    });
  }
  return null;
}
export const alchemyResolveSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: ref,
  expectedRevision: z.number().int().positive(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
  confirmed: z.literal(true),
  elapsedRounds: z.number().int().positive().max(10000000).optional(),
  action: z.enum(["extinguish", "break-free", "clear-smoke", "advance-time"]),
  rollingOnGround: z.boolean().optional(),
  magicalExtinguish: z.boolean().optional(),
});
export function resolveAlchemyCondition(
  raw: unknown,
  command: unknown,
  clock: Clock | null | undefined,
  roll: (n: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = alchemyResolveSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    c = q.data;
  if (c.action === "advance-time") {
    if (
      clock?.status === "active" ||
      c.encounterId ||
      c.encounterVersion ||
      c.elapsedRounds === undefined
    )
      return null;
    const sheet = advanceElapsedAlchemy(s, c.elapsedRounds, roll);
    return sheet ? { sheet, result: { elapsedRounds: c.elapsedRounds } } : null;
  }
  if (
    !clock ||
    c.elapsedRounds !== undefined ||
    clock.status !== "active" ||
    clock.encounterId !== c.encounterId ||
    clock.version !== c.encounterVersion ||
    clock.order[clock.turn]?.characterId !== c.characterId
  )
    return null;
  const rows = s.details?.alchemicalEffects ?? [];
  const kind =
    c.action === "extinguish" ? "burning" : c.action === "break-free" ? "entangle" : "smoke";
  const effects = rows.filter(
    (x) =>
      x.kind === kind &&
      x.encounterId === clock.encounterId &&
      (kind !== "entangle" || x.amount === 1),
  );
  if (!effects.length) return null;
  const value =
    c.action === "extinguish"
      ? campaignRulesEngine.evaluate(pin, s)?.statistics.find((x) => x.key === "save.reflex")?.value
      : Math.floor((s.abilityScores.str - 10) / 2);
  const n = c.magicalExtinguish || c.action === "clear-smoke" ? 20 : roll(20);
  if (value === undefined || !Number.isInteger(n) || n < 1 || n > 20) return null;
  const dc = c.action === "extinguish" ? 15 : 17;
  const success =
    c.magicalExtinguish ||
    c.action === "clear-smoke" ||
    (c.action === "extinguish"
      ? n === 20 || (n !== 1 && n + value + (c.rollingOnGround ? 2 : 0) >= dc)
      : n + value >= dc);
  const next = success
    ? rows.flatMap((x) =>
        !effects.includes(x) ? [x] : kind === "entangle" ? [{ ...x, amount: 0 }] : [],
      )
    : rows;
  return {
    sheet: characterSheetSchema.parse({ ...s, details: { ...s.details, alchemicalEffects: next } }),
    result: { success: !!success, roll: n, dc },
  };
}

export function attachAlchemy(raw: unknown, encounterId: string) {
  const p = characterSheetSchema.safeParse(raw);
  if (!p.success || p.data.system !== CampaignSystem.Dnd35) return null;
  const rows = p.data.details?.alchemicalEffects;
  if (!rows?.some((x) => !x.encounterId)) return null;
  return characterSheetSchema.parse({
    ...p.data,
    details: {
      ...p.data.details,
      alchemicalEffects: rows.map((x) =>
        x.encounterId ? x : { ...x, encounterId, expiresRound: x.expiresRound + 1 },
      ),
    },
  });
}
export function advanceElapsedAlchemy(raw: unknown, rounds: number, roll: (n: number) => number) {
  const p = characterSheetSchema.safeParse(raw);
  if (
    !p.success ||
    p.data.system !== CampaignSystem.Dnd35 ||
    !Number.isSafeInteger(rounds) ||
    rounds < 1 ||
    rounds > 10000000
  )
    return null;
  let s = p.data;
  const rows = s.details?.alchemicalEffects ?? [];
  if (
    !rows.some((x) => !x.encounterId) &&
    !s.details?.conditions?.some((c) => c.charmCasterId && !c.spellEncounterId) &&
    !s.details?.psionics?.delayedPowers?.some((x) => !x.encounterId)
  )
    return null;
  for (const e of rows.filter(
    (x) => !x.encounterId && x.kind === "burning" && x.expiresRound <= rounds,
  )) {
    if (activeFifthSixth(s, "controlled-immolation")) continue;
    const n = roll(6);
    if (!Number.isInteger(n) || n < 1 || n > 6) return null;
    const next = alchemicalDamage(s, n * (e.amount ?? 1), "fire");
    if (!next) return null;
    s = next;
  }
  const delayed = releaseDelayedPersonal(s, undefined, rounds);
  if (delayed?.system === CampaignSystem.Dnd35) s = delayed;
  return characterSheetSchema.parse({
    ...s,
    details: {
      ...s.details,
      conditions: s.details?.conditions?.flatMap((c) =>
        c.charmCasterId && !c.spellEncounterId && c.charmRemainingRounds !== undefined
          ? c.charmRemainingRounds > rounds
            ? [
                {
                  ...c,
                  charmRemainingRounds: c.charmRemainingRounds - rounds,
                  roundsRemaining: c.charmRemainingRounds - rounds,
                },
              ]
            : []
          : [c],
      ),
      alchemicalEffects: rows.flatMap((x) =>
        x.encounterId
          ? [x]
          : x.expiresRound > rounds
            ? [{ ...x, expiresRound: x.expiresRound - rounds }]
            : [],
      ),
    },
  });
}
