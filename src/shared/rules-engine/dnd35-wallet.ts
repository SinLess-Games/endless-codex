import { z } from "zod";
const integer = z.number().int().min(0).max(99_999_999);
export const craftingWalletSchema = z.strictObject({
  cp: integer,
  sp: integer,
  gp: integer,
  pp: integer,
});
export type CraftingWallet = z.infer<typeof craftingWalletSchema>;
export const weights = { cp: 1, sp: 10, gp: 100, pp: 1000 };
export function walletCopper(w: CraftingWallet) {
  return w.cp + 10 * w.sp + 100 * w.gp + 1000 * w.pp;
}
export function spendCraftCopper(raw: CraftingWallet, cost: number): CraftingWallet | null {
  const w = craftingWalletSchema.safeParse(raw);
  if (!w.success || !Number.isSafeInteger(cost) || cost < 0 || walletCopper(w.data) < cost)
    return null;
  const next = { ...w.data };
  // Spend small denominations first, making exact change only when required.
  for (const unit of ["cp", "sp", "gp", "pp"] as const) {
    const weight = weights[unit],
      used = Math.min(next[unit], Math.floor(cost / weight));
    next[unit] -= used;
    cost -= used * weight;
    if (cost > 0 && cost < weight && next[unit] > 0) {
      next[unit]--;
      const change = weight - cost;
      next.gp += Math.floor(change / 100);
      next.sp += Math.floor((change % 100) / 10);
      next.cp += change % 10;
      cost = 0;
    }
  }
  return cost === 0 && craftingWalletSchema.safeParse(next).success ? next : null;
}
