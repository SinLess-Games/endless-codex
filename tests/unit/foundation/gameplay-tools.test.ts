import { describe, it, expect } from "vitest";
import {
  defaultGameplayTools,
  addStack,
  moveStack,
  splitStack,
  mergeStacks,
  inventoryWeight,
  gameplayToolsSchema,
  startEncounter,
  nextTurn,
} from "@/ui/adventure/gameplay-tools";
import {
  actionDraftSchema,
  entrySchema,
  appendEntry,
  previewRoll,
} from "@/ui/adventure/gameplay-model";
import { dieMesh, projectDie } from "@/ui/adventure/dice-geometry";
const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
describe("isolated gameplay tools", () => {
  it("splits, moves and merges bounded stacks without changing totals", () => {
    const original = addStack(defaultGameplayTools(), a, "ration", 5);
    let state = splitStack(original, a, b, 2);
    expect(state.inventory.map((s) => s.quantity)).toEqual([3, 2]);
    expect(inventoryWeight(state)).toBe(5);
    state = moveStack(state, b, "party");
    expect(() => mergeStacks(state, a, b)).toThrow();
    state = moveStack(state, b, "pack");
    state = mergeStacks(state, b, a);
    expect(state.inventory[0].quantity).toBe(5);
    expect(original.inventory).toHaveLength(1);
    expect(() => splitStack(state, a, b, 5)).toThrow();
    expect(() => addStack(state, a, "ration", 1)).toThrow();
  });
  it("rejects incompatible equipment slots, oversized stacks and duplicate records", () => {
    let state = addStack(defaultGameplayTools(), a, "cloak", 1);
    state = moveStack(state, a, "body");
    state = addStack(state, b, "cloak", 1);
    expect(() => moveStack(state, b, "body")).toThrow();
    expect(() => moveStack(state, b, "hand")).toThrow();
    expect(() => addStack(defaultGameplayTools(), a, "ration", 100)).toThrow();
    expect(
      gameplayToolsSchema.safeParse({
        ...state,
        notes: [
          { id: a, text: "One" },
          { id: a, text: "Two" },
        ],
      }).success,
    ).toBe(false);
  });
  it("orders encounters, advances round and validates bounds", () => {
    const p = [
      { id: a, name: "A", initiative: 3, health: 100, square: 0 },
      { id: b, name: "B", initiative: 9, health: 80, square: 1 },
    ];
    let state = startEncounter(defaultGameplayTools(), p);
    expect(state.encounter.participants[0].id).toBe(b);
    state = nextTurn(state);
    expect(state.encounter.turn).toBe(1);
    state = nextTurn(state);
    expect(state.encounter).toMatchObject({ turn: 0, round: 2 });
    expect(() => nextTurn(defaultGameplayTools())).toThrow();
    expect(() => startEncounter(state, [...p, p[0]])).toThrow();
  });
  it("only accepts bounded structured action cards and typed mechanical intents", () => {
    const draft = {
      type: "mechanical",
      actorId: a,
      actorLabel: "Traveler",
      mechanic: "inspect",
      spans: [{ kind: "text", style: "bold", text: "<script>literal</script>" }],
    };
    const action = actionDraftSchema.parse(draft);
    expect(appendEntry([], { kind: "action", action })[0]).toEqual({ kind: "action", action });
    for (const bad of [
      { ...draft, mechanic: null },
      { ...draft, type: "voice" },
      { ...draft, spans: [{ kind: "html", html: "<script>" }] },
      {
        ...draft,
        spans: [{ kind: "reference", target: "url", id: "https://example.com", label: "link" }],
      },
    ])
      expect(actionDraftSchema.safeParse(bad).success).toBe(false);
    expect(entrySchema.safeParse({ kind: "dice", sides: 7, values: [1] }).success).toBe(false);
  });
  it("provides actual polyhedral face counts and deterministic projection independent of rolls", () => {
    for (const sides of [4, 6, 8, 10, 12, 20]) {
      expect(dieMesh(sides).faces).toHaveLength(sides);
      expect(projectDie(sides, 0)).toHaveLength(sides);
      expect(projectDie(sides, 1)).not.toEqual(projectDie(sides, 0));
      expect(projectDie(sides, 1).every((f) => !f.points.includes("NaN"))).toBe(true);
    }
    expect(dieMesh(100).faces).toHaveLength(10);
    expect(previewRoll({ count: 2, sides: 100 }, () => 0.999)).toEqual([100, 100]);
  });
});
