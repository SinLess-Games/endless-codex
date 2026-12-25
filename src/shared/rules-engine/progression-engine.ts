import type { RulesetPin } from "./engine";
export interface ProgressionPlugin {
  readonly pin: RulesetPin;
  readonly maxLevel: number;
  minimumExperience(level: number): number | null;
}
export function createProgressionEngine(plugins: readonly ProgressionPlugin[]) {
  const entries = new Map<string, { pin: RulesetPin; thresholds: readonly number[] }>();
  const key = (pin: RulesetPin) =>
    JSON.stringify([pin.system, pin.rulesetVersion, pin.sheetVersion]);
  for (const p of plugins) {
    if (
      !Number.isSafeInteger(p.maxLevel) ||
      p.maxLevel < 1 ||
      p.maxLevel > 1000 ||
      !p.pin.system ||
      !Number.isSafeInteger(p.pin.rulesetVersion) ||
      p.pin.rulesetVersion < 1 ||
      !Number.isSafeInteger(p.pin.sheetVersion) ||
      p.pin.sheetVersion < 1 ||
      entries.has(key(p.pin))
    )
      throw new Error("Invalid progression plugin");
    const thresholds: number[] = [];
    for (let level = 1; level <= p.maxLevel; level++) {
      const xp = p.minimumExperience(level);
      if (
        xp === null ||
        !Number.isSafeInteger(xp) ||
        xp < 0 ||
        (level === 1 ? xp !== 0 : xp <= thresholds[level - 2])
      )
        throw new Error("Invalid progression threshold");
      thresholds.push(xp);
    }
    entries.set(key(p.pin), { pin: { ...p.pin }, thresholds: Object.freeze(thresholds) });
  }
  return Object.freeze({
    table(pin: RulesetPin) {
      const e = entries.get(key(pin));
      return e
        ? e.thresholds.map((minimumExperience, i) => ({
            level: i + 1,
            minimumExperience,
            nextLevelCost:
              e.thresholds[i + 1] === undefined ? null : e.thresholds[i + 1] - minimumExperience,
          }))
        : null;
    },
    evaluate(pin: RulesetPin, experience: number) {
      const e = entries.get(key(pin));
      if (!e || !Number.isSafeInteger(experience) || experience < 0) return null;
      const t = e.thresholds;
      let low = 0,
        high = t.length - 1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (t[mid] <= experience) low = mid;
        else high = mid - 1;
      }
      const minimumExperience = t[low],
        nextExperience = t[low + 1] ?? null;
      return {
        level: low + 1,
        experience,
        minimumExperience,
        nextExperience,
        experienceIntoLevel: experience - minimumExperience,
        experienceToNext: nextExperience === null ? null : nextExperience - experience,
        maxLevel: t.length,
        atCap: nextExperience === null,
      };
    },
  });
}
