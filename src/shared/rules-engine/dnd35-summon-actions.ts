import { z } from "zod";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { campaignRulesEngine } from "./index";
export const summonActionSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  casterId: z.string().min(1).max(128),
  casterRevision: z.number().int().positive(),
  targetId: z.string().min(1).max(128),
  targetRevision: z.number().int().positive(),
  summonId: z.uuid(),
  encounterId: z.uuid(),
  encounterVersion: z.number().int().positive(),
});
const simpleAttack = z.strictObject({
  label: z.string(),
  bonus: z.number().int(),
  damage: z.string(),
});
export function resolveSummonAttack(
  raw: unknown,
  target: unknown,
  creature: unknown,
  command: unknown,
  round: number,
  roll: (sides: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    t = characterSheetSchema.safeParse(target),
    c = d20EntitySchema.safeParse(creature),
    d = summonActionSchema.safeParse(command);
  if (
    !a.success ||
    !t.success ||
    !c.success ||
    !d.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    t.data.system !== CampaignSystem.Dnd35 ||
    c.data.kind !== "creature" ||
    d.data.casterId === d.data.targetId
  )
    return null;
  const s = a.data.details?.summonedCreatures?.find((x) => x.summonId === d.data.summonId);
  if (
    !s ||
    s.encounterId !== d.data.encounterId ||
    s.readyVersion !== undefined ||
    s.expiresRound <= round ||
    s.lastActedVersion === d.data.encounterVersion ||
    s.creatureId !== c.data.id ||
    s.creatureRevision !== c.data.revision ||
    !s.hitPoints ||
    s.quantity !== 1
  )
    return null;
  const src = z.object({ attack: simpleAttack }).safeParse(c.data.extension?.srd35Source);
  if (!src.success) return null;
  const m = /^(\d{1,2})d(\d{1,2})([+-]\d{1,3})?$/.exec(src.data.attack.damage);
  const hp = t.data.details?.combat?.hitPoints,
    combat = t.data.details?.combat;
  if (
    !m ||
    !hp ||
    hp.current === undefined ||
    hp.current <= -10 ||
    !combat ||
    combat.damageReduction?.length ||
    combat.physicalDamageReduction?.length ||
    combat.immunities?.length ||
    t.data.details?.conditions?.length ||
    combat.concentration
  )
    return null;
  const ac = campaignRulesEngine
    .evaluate(c.data.ruleset, t.data)
    ?.statistics.find((x) => x.key === "armorClass.normal")?.value;
  if (ac === undefined) return null;
  const die = (sides: number) => {
    const n = roll(sides);
    if (!Number.isInteger(n) || n < 1 || n > sides) throw Error("Invalid summon die");
    return n;
  };
  const n = die(20),
    hit = n === 20 || (n !== 1 && n + src.data.attack.bonus >= ac);
  const critical =
    hit && n === 20
      ? (() => {
          const k = die(20);
          return k === 20 || (k !== 1 && k + src.data.attack.bonus >= ac);
        })()
      : false;
  let amount = 0;
  if (hit)
    for (let i = 0; i < (critical ? 2 : 1); i++) {
      let v = Number(m[3] ?? 0);
      for (let j = 0; j < Number(m[1]); j++) v += die(Number(m[2]));
      amount += Math.max(1, v);
    }
  const temp = Math.min(hp.temporary ?? 0, amount),
    remainingHp = hp.current - (amount - temp);
  const casterSheet = characterSheetSchema.parse({
    ...a.data,
    details: {
      ...a.data.details,
      summonedCreatures: a.data.details?.summonedCreatures?.map((x) =>
        x === s ? { ...x, lastActedVersion: d.data.encounterVersion } : x,
      ),
    },
  });
  const targetSheet = characterSheetSchema.parse({
    ...t.data,
    details: {
      ...t.data.details,
      combat: {
        ...combat,
        hitPoints: {
          ...hp,
          current: remainingHp,
          ...(hp.stable !== undefined && remainingHp < hp.current ? { stable: undefined } : {}),
          temporary: (hp.temporary ?? 0) - temp,
        },
      },
    },
  });
  return { casterSheet, targetSheet, hit, critical, roll: n, damage: amount, remainingHp };
}
