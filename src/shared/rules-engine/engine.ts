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
function validPin(pin: RulesetPin) {
  return (
    typeof pin.system === "string" &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(pin.system) &&
    Number.isSafeInteger(pin.rulesetVersion) &&
    pin.rulesetVersion > 0 &&
    Number.isSafeInteger(pin.sheetVersion) &&
    pin.sheetVersion > 0
  );
}
function safeResult(result: Omit<RulesEvaluation, "ruleset">) {
  if (
    !Array.isArray(result.statistics) ||
    !Array.isArray(result.limitations) ||
    !result.limitations.every((item) => typeof item === "string")
  )
    return false;
  const keys = new Set<string>();
  for (const item of result.statistics) {
    if (
      !item ||
      typeof item.key !== "string" ||
      !item.key ||
      keys.has(item.key) ||
      !Number.isFinite(item.value) ||
      !Array.isArray(item.components)
    )
      return false;
    keys.add(item.key);
    const parts = new Set<string>();
    for (const part of item.components) {
      if (
        !part ||
        typeof part.key !== "string" ||
        !part.key ||
        parts.has(part.key) ||
        !Number.isFinite(part.value)
      )
        return false;
      parts.add(part.key);
    }
    if (
      item.value !==
      item.components.reduce((sum: number, part: { value: number }) => sum + part.value, 0)
    )
      return false;
  }
  return true;
}

export function createRulesEngine(plugins: readonly RulesetPlugin[]) {
  const registry = new Map<string, RulesetPlugin>();
  for (const plugin of plugins) {
    if (!validPin(plugin.pin) || typeof plugin.evaluate !== "function")
      throw new Error("Invalid ruleset plugin");
    const id = key(plugin.pin);
    if (registry.has(id)) throw new Error("Duplicate ruleset version");
    registry.set(id, {
      pin: Object.freeze({ ...plugin.pin }),
      evaluate: plugin.evaluate.bind(plugin),
    });
  }
  return Object.freeze({
    evaluate(pin: RulesetPin, sheet: unknown): RulesEvaluation | null {
      if (
        !validPin(pin) ||
        !sheet ||
        typeof sheet !== "object" ||
        Array.isArray(sheet) ||
        !("system" in sheet) ||
        !("sheetVersion" in sheet) ||
        sheet.system !== pin.system ||
        sheet.sheetVersion !== pin.sheetVersion
      )
        return null;
      const plugin = registry.get(key(pin));
      if (!plugin) return null;
      // Treat a plugin's input and output as detached data. A buggy plugin
      // cannot modify the caller's saved record or return a forged pin.
      try {
        // Persisted character records are JSON; the detached copy also
        // keeps this shared module independent of browser/Worker globals.
        const result = plugin.evaluate(JSON.parse(JSON.stringify(sheet)) as unknown);
        if (!result || !safeResult(result)) return null;
        return {
          ruleset: { ...pin },
          statistics: result.statistics.map((item) => ({
            key: item.key,
            value: item.value,
            components: item.components.map((part) => ({ key: part.key, value: part.value })),
          })),
          limitations: [...result.limitations],
        };
      } catch {
        return null;
      }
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
