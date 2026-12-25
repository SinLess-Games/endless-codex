export interface RulesetPin {
  readonly system: string;
  readonly rulesetVersion: number;
  readonly sheetVersion: number;
}
export interface RuleStatistic {
  readonly key: string;
  readonly value: number;
  readonly components: readonly { readonly key: string; readonly value: number }[];
}
export interface RulesEvaluation {
  readonly ruleset: RulesetPin;
  readonly statistics: readonly RuleStatistic[];
  readonly limitations: readonly string[];
}

// Deterministic functions, no database/network access or side effects. Each
// plugin owns its input interpretation and output semantics; the engine owns
// exact version dispatch and input/output boundaries.
export interface RulesetPlugin {
  readonly pin: RulesetPin;
  evaluate(sheet: unknown): Omit<RulesEvaluation, "ruleset"> | null;
}
const key = (pin: RulesetPin) => JSON.stringify([pin.system, pin.rulesetVersion, pin.sheetVersion]);

export function createRulesEngine(plugins: readonly RulesetPlugin[]) {
  const registry = new Map<string, RulesetPlugin>();
  for (const plugin of plugins) {
    const id = key(plugin.pin);
    if (registry.has(id)) throw new Error("Duplicate ruleset version");
    registry.set(id, plugin);
  }
  return Object.freeze({
    evaluate(pin: RulesetPin, sheet: unknown): RulesEvaluation | null {
      if (
        !sheet ||
        typeof sheet !== "object" ||
        !("system" in sheet) ||
        !("sheetVersion" in sheet) ||
        sheet.system !== pin.system ||
        sheet.sheetVersion !== pin.sheetVersion
      )
        return null;
      const plugin = registry.get(key(pin));
      if (!plugin) return null;
      const result = plugin.evaluate(sheet);
      return result ? { ruleset: { ...pin }, ...result } : null;
    },
  });
}

export function statistic(
  key: string,
  components: Readonly<Record<string, number>>,
): RuleStatistic {
  const entries = Object.entries(components).map(([key, value]) => ({ key, value }));
  return { key, value: entries.reduce((sum, entry) => sum + entry.value, 0), components: entries };
}
