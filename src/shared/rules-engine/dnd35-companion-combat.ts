import { druidCompanionProfile, druidForms, druidCompanionSave } from "./dnd35-druid";
import rawCombat from "./dnd35-companion-combat.json";
type Kind = "fortitude" | "reflex" | "will";
type Attack = { label: string; bonus: number; damage: string };
const records: Record<
  string,
  {
    saves: Record<Kind, number>;
    finesse: boolean;
    dire: boolean;
    fullAttacks: Attack[][];
    sourceBlob: string;
  }
> = rawCombat;
const mod = (n: number) => Math.floor((n - 10) / 2);
export function companionCombatProfile(level: number, creatureId: string) {
  const p = druidCompanionProfile(level, creatureId, true),
    f = druidForms[creatureId],
    r = records[creatureId];
  if (!p || !f || !r || f.sourceBlob !== r.sourceBlob) return null;
  const hd = f.hitDice + p.bonusHd;
  const baseSave = (h: number, k: Kind) =>
    k === "will" && !r.dire ? Math.floor(h / 3) : 2 + Math.floor(h / 2);
  const saves = Object.fromEntries(
    (["fortitude", "reflex", "will"] as const).map((k) => [
      k,
      r.saves[k] +
        baseSave(hd, k) -
        baseSave(f.hitDice, k) +
        (k === "reflex" ? mod(p.dex) - mod(f.abilities.dex.score) : 0),
    ]),
  ) as Record<Kind, number>;
  const delta =
    p.baseAttack -
    Math.floor((f.hitDice * 3) / 4) +
    (r.finesse ? mod(p.dex) - mod(f.abilities.dex.score) : mod(p.str) - mod(f.abilities.str.score));
  const strDelta = mod(p.str) - mod(f.abilities.str.score);
  const attacks = r.fullAttacks.map((arr) => {
    const primary = Math.max(...arr.map((x) => x.bonus));
    const result = arr.map((x) => {
      const secondary = x.bonus <= primary - 5;
      const bonus = x.bonus + delta + (p.effective >= 9 && secondary ? 3 : 0);
      const d = /^(\d+d\d+)([+-]\d+)?$/.exec(x.damage);
      const damage = d
        ? d[1] +
          (Number(d[2] ?? 0) + (secondary ? Math.floor(strDelta / 2) : strDelta) >= 0 ? "+" : "") +
          (Number(d[2] ?? 0) + (secondary ? Math.floor(strDelta / 2) : strDelta))
        : x.damage;
      return { ...x, bonus, damage };
    });
    // Multiattack grants a second primary at -5 if fewer than three natural attacks.
    if (p.effective >= 9 && result.length < 3 && result[0])
      result.push({ ...result[0], bonus: result[0].bonus - 5 });
    return result;
  });
  return {
    saves,
    attacks,
    armorClass: f.armorClass + p.naturalArmor + mod(p.dex) - mod(f.abilities.dex.score),
    effective: p.effective,
  };
}
export function resolveCompanionSave(
  level: number,
  creatureId: string,
  kind: Kind,
  dc: number,
  damage: number,
  half: boolean,
  enchantment: boolean,
  roll: (sides: number) => number,
  bonus = 0,
) {
  const c = companionCombatProfile(level, creatureId),
    defense = druidCompanionSave(level, creatureId, kind, false, half, enchantment);
  if (!c || !defense || !Number.isInteger(dc) || dc < 1 || !Number.isInteger(damage) || damage < 0)
    return null;
  const modifier = c.saves[kind] + defense.bonus + bonus,
    n = roll(20);
  if (!Number.isInteger(n) || n < 1 || n > 20) throw Error("Invalid game die");
  const passed = n === 20 || (n !== 1 && n + modifier >= dc);
  const factor = druidCompanionSave(level, creatureId, kind, passed, half, enchantment)?.factor;
  if (factor === undefined) return null;
  return { roll: n, modifier, success: passed, damage: Math.floor(damage * factor) };
}
