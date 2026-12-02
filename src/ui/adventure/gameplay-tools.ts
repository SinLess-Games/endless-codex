import { z } from "zod";

export const itemCatalog = {
  lantern: {
    name: "Traveler lantern",
    category: "gear",
    weight: 2,
    slot: "hand",
    description: "Original example light source.",
  },
  cloak: {
    name: "Travel cloak",
    category: "gear",
    weight: 1,
    slot: "body",
    description: "Original example outerwear.",
  },
  map: {
    name: "Blank map",
    category: "utility",
    weight: 1,
    slot: "none",
    description: "An unwritten map.",
  },
  ration: {
    name: "Trail ration",
    category: "supply",
    weight: 1,
    slot: "none",
    description: "Example consumable; no effect is executed.",
  },
  pouch: {
    name: "Supply pouch",
    category: "container",
    weight: 1,
    slot: "none",
    description: "Example container.",
  },
} as const;
export type ItemKey = keyof typeof itemCatalog;
export const itemKeys = Object.keys(itemCatalog) as ItemKey[];
const itemKey = z.enum(itemKeys as [ItemKey, ...ItemKey[]]);
export const inventoryLocations = ["pack", "container", "party", "hand", "body"] as const;
const location = z.enum(inventoryLocations);
export type InventoryLocation = z.infer<typeof location>;
const stackSchema = z.strictObject({
  id: z.string().uuid(),
  item: itemKey,
  quantity: z.number().int().min(1).max(99),
  location,
});
export type PreviewStack = z.infer<typeof stackSchema>;
const inventorySchema = z
  .array(stackSchema)
  .max(40)
  .superRefine((stacks, ctx) => {
    const ids = new Set<string>(),
      slots = new Set<string>();
    for (const stack of stacks) {
      if (ids.has(stack.id)) ctx.addIssue({ code: "custom", message: "Duplicate stack" });
      ids.add(stack.id);
      if (stack.location === "hand" || stack.location === "body") {
        if (
          slots.has(stack.location) ||
          stack.quantity !== 1 ||
          itemCatalog[stack.item].slot !== stack.location
        )
          ctx.addIssue({ code: "custom", message: "Invalid equipment slot" });
        slots.add(stack.location);
      }
    }
  });
export const questStatuses = ["open", "inProgress", "completed"] as const;
const questSchema = z.strictObject({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(80),
  status: z.enum(questStatuses),
  notes: z.string().max(500),
});
const noteSchema = z.strictObject({
  id: z.string().uuid(),
  text: z.string().trim().min(1).max(1000),
});
const encounterSchema = z
  .strictObject({
    participants: z
      .array(
        z.strictObject({
          id: z.string().uuid(),
          name: z.string().min(1).max(80),
          initiative: z.number().int().min(0).max(99),
          health: z.number().int().min(0).max(100),
          square: z.number().int().min(0).max(15),
        }),
      )
      .max(16),
    turn: z.number().int().min(0).max(15),
    round: z.number().int().min(1).max(999),
  })
  .superRefine((v, ctx) => {
    if (
      new Set(v.participants.map((p) => p.id)).size !== v.participants.length ||
      v.turn >= Math.max(1, v.participants.length)
    )
      ctx.addIssue({ code: "custom", message: "Invalid encounter turn" });
  });
export const gameplayToolsSchema = z
  .strictObject({
    inventory: inventorySchema,
    partyMode: z.enum(["solo", "party", "hybrid"]).nullable(),
    actorId: z.string().uuid().nullable(),
    delegated: z.array(z.string().uuid()).max(60),
    currency: z.number().int().min(0).max(99999),
    summary: z.string().max(2000),
    notes: z.array(noteSchema).max(30),
    quests: z.array(questSchema).max(30),
    bookmarks: z.array(z.string().uuid()).max(30),
    encounter: encounterSchema,
  })
  .superRefine((v, ctx) => {
    for (const rows of [v.notes, v.quests])
      if (new Set(rows.map((r) => r.id)).size !== rows.length)
        ctx.addIssue({ code: "custom", message: "Duplicate record" });
    if (new Set(v.bookmarks).size !== v.bookmarks.length)
      ctx.addIssue({ code: "custom", message: "Duplicate bookmark" });
  });
export type GameplayTools = z.infer<typeof gameplayToolsSchema>;
export const defaultGameplayTools = (): GameplayTools => ({
  inventory: [],
  partyMode: null,
  actorId: null,
  delegated: [],
  currency: 0,
  summary: "",
  notes: [],
  quests: [],
  bookmarks: [],
  encounter: { participants: [], turn: 0, round: 1 },
});
export function addStack(
  state: GameplayTools,
  id: string,
  item: ItemKey,
  quantity: number,
): GameplayTools {
  return gameplayToolsSchema.parse({
    ...state,
    inventory: [...state.inventory, { id, item, quantity, location: "pack" }],
  });
}
export function moveStack(
  state: GameplayTools,
  id: string,
  destination: InventoryLocation,
): GameplayTools {
  if (!state.inventory.some((s) => s.id === id)) throw Error("Unknown stack");
  return gameplayToolsSchema.parse({
    ...state,
    inventory: state.inventory.map((s) => (s.id === id ? { ...s, location: destination } : s)),
  });
}
export function splitStack(
  state: GameplayTools,
  id: string,
  newId: string,
  quantity: number,
): GameplayTools {
  const stack = state.inventory.find((s) => s.id === id);
  if (!stack || !Number.isInteger(quantity) || quantity < 1 || quantity >= stack.quantity)
    throw Error("Invalid split");
  return gameplayToolsSchema.parse({
    ...state,
    inventory: [
      ...state.inventory.map((s) => (s.id === id ? { ...s, quantity: s.quantity - quantity } : s)),
      { ...stack, id: newId, quantity },
    ],
  });
}
export function mergeStacks(state: GameplayTools, from: string, to: string): GameplayTools {
  const a = state.inventory.find((s) => s.id === from),
    b = state.inventory.find((s) => s.id === to);
  if (!a || !b || from === to || a.item !== b.item || a.location !== b.location)
    throw Error("Incompatible stacks");
  return gameplayToolsSchema.parse({
    ...state,
    inventory: state.inventory
      .filter((s) => s.id !== from)
      .map((s) => (s.id === to ? { ...s, quantity: a.quantity + b.quantity } : s)),
  });
}
export function inventoryWeight(state: GameplayTools) {
  return state.inventory.reduce((sum, s) => sum + s.quantity * itemCatalog[s.item].weight, 0);
}
export function startEncounter(
  state: GameplayTools,
  participants: GameplayTools["encounter"]["participants"],
): GameplayTools {
  if (!participants.length) throw Error("Choose participants");
  return gameplayToolsSchema.parse({
    ...state,
    encounter: {
      participants: [...participants].sort(
        (a, b) => b.initiative - a.initiative || a.name.localeCompare(b.name),
      ),
      turn: 0,
      round: 1,
    },
  });
}
export function nextTurn(state: GameplayTools): GameplayTools {
  const e = state.encounter;
  if (!e.participants.length) throw Error("No encounter");
  const turn = (e.turn + 1) % e.participants.length;
  return gameplayToolsSchema.parse({
    ...state,
    encounter: { ...e, turn, round: e.round + (turn === 0 ? 1 : 0) },
  });
}
