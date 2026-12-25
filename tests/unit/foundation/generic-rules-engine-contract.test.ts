import { describe, expect, it, vi } from "vitest";
import {
  createRulesEngine,
  statistic,
  type RulesetPin,
  type RulesetPlugin,
} from "@/shared/rules-engine/engine";

const v1 = { system: "example-rules", rulesetVersion: 1, sheetVersion: 1 };
const v2 = { ...v1, rulesetVersion: 2 };
const v3 = { ...v2, sheetVersion: 2 };
const data = { system: v1.system, sheetVersion: 1, attributes: { power: 7 } };
const response = (value: number) => ({
  statistics: [statistic("power", { base: value, bonus: 2 })],
  limitations: [],
});
const plugin = (pin: RulesetPin, value: number): RulesetPlugin => ({
  pin,
  evaluate: () => response(value),
});

describe("generic rules engine plugin contract", () => {
  it("dispatches multiple systems and versions without changing a pinned historical calculation", () => {
    const other = { system: "different-system", rulesetVersion: 1, sheetVersion: 1 };
    const a = vi.fn(() => response(1));
    const b = vi.fn(() => response(2));
    const engine = createRulesEngine([
      { pin: v1, evaluate: a },
      { pin: v2, evaluate: b },
      plugin(v3, 3),
      plugin(other, 10),
    ]);
    expect(engine.evaluate(v1, data)?.statistics[0]?.value).toBe(3);
    expect(engine.evaluate(v2, data)?.statistics[0]?.value).toBe(4);
    expect(engine.evaluate(v3, { ...data, sheetVersion: 2 })?.statistics[0]?.value).toBe(5);
    expect(engine.evaluate(other, { ...data, system: other.system })?.statistics[0]?.value).toBe(
      12,
    );
    expect(engine.evaluate(v3, data)).toBeNull();
    expect(engine.evaluate({ ...v1, rulesetVersion: 999 }, data)).toBeNull();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });
  it("fails closed on invalid registration, duplicates, invalid pins and malformed sheets", () => {
    for (const pin of [
      { ...v1, system: "" },
      { ...v1, rulesetVersion: 0 },
      { ...v1, sheetVersion: 1.1 },
      { ...v1, rulesetVersion: Infinity },
    ]) {
      expect(() => createRulesEngine([plugin(pin, 1)])).toThrow("Invalid");
      expect(createRulesEngine([]).evaluate(pin, data)).toBeNull();
    }
    expect(() => createRulesEngine([plugin(v1, 1), plugin(v1, 2)])).toThrow("Duplicate");
    const evaluate = vi.fn(() => response(1));
    const engine = createRulesEngine([{ pin: v1, evaluate }]);
    for (const bad of [
      null,
      undefined,
      [],
      {},
      42,
      "record",
      { system: v1.system },
      { ...data, sheetVersion: "1" },
      { ...data, system: "foreign" },
    ])
      expect(engine.evaluate(v1, bad)).toBeNull();
    expect(evaluate).not.toHaveBeenCalled();
  });
  it("isolates input, registry pin and returned results from mutation", () => {
    const pin = { ...v1 };
    const result = response(7);
    const implementation: RulesetPlugin = {
      pin,
      evaluate(input) {
        (input as typeof data).attributes.power = 999;
        return { ...result, ruleset: { ...v2 } } as typeof result;
      },
    };
    const engine = createRulesEngine([implementation]);
    pin.rulesetVersion = 10;
    const first = engine.evaluate(v1, data);
    expect(first?.ruleset).toEqual(v1);
    expect(data.attributes.power).toBe(7);
    if (!first) throw new Error("Expected evaluation");
    (first.statistics[0] as { value: number }).value = 123;
    expect(engine.evaluate(v1, data)).toEqual({ ruleset: v1, ...result });
    expect(result.statistics[0]?.value).toBe(9);
  });
  it("isolates plugin failures, non-finite values and invalid component breakdowns", () => {
    const badResults = [
      { statistics: [{ key: "x", value: NaN, components: [] }], limitations: [] },
      {
        statistics: [{ key: "x", value: 2, components: [{ key: "base", value: 1 }] }],
        limitations: [],
      },
      { statistics: [statistic("x", { base: 1 }), statistic("x", { base: 2 })], limitations: [] },
      {
        statistics: [
          {
            key: "x",
            value: 2,
            components: [
              { key: "base", value: 1 },
              { key: "base", value: 1 },
            ],
          },
        ],
        limitations: [],
      },
      {
        statistics: [{ key: "x", value: 1, components: [{ key: "base", value: Infinity }] }],
        limitations: [],
      },
    ];
    for (const bad of badResults) {
      const engine = createRulesEngine([{ pin: v1, evaluate: () => bad }, plugin(v2, 4)]);
      expect(engine.evaluate(v1, data)).toBeNull();
      expect(engine.evaluate(v2, data)?.statistics[0]?.value).toBe(6);
    }
    const engine = createRulesEngine([
      {
        pin: v1,
        evaluate: () => {
          throw Error("fixture exception");
        },
      },
      plugin(v2, 4),
    ]);
    expect(engine.evaluate(v1, data)).toBeNull();
    expect(engine.evaluate(v2, data)?.statistics[0]?.value).toBe(6);
    expect(createRulesEngine([{ pin: v1, evaluate: () => null }]).evaluate(v1, data)).toBeNull();
  });
  it("is deterministic and represents zero, positive, and negative contributions", () => {
    const engine = createRulesEngine([plugin(v1, -2)]);
    expect(engine.evaluate(v1, data)).toEqual(engine.evaluate(v1, data));
    expect(statistic("empty", {})).toEqual({ key: "empty", value: 0, components: [] });
    expect(statistic("signed", { base: 3, penalty: -5, bonus: 2 }).value).toBe(0);
  });
});
