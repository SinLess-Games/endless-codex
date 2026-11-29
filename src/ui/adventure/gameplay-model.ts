import { z } from "zod";

export const diceSchema = z.strictObject({
  count: z.number().int().min(1).max(10),
  sides: z.union([
    z.literal(4),
    z.literal(6),
    z.literal(8),
    z.literal(10),
    z.literal(12),
    z.literal(20),
    z.literal(100),
  ]),
});
export type DiceInput = z.infer<typeof diceSchema>;
export function previewRoll(input: unknown, random: () => number): number[] {
  const { count, sides } = diceSchema.parse(input);
  return Array.from({ length: count }, () => {
    const value = random();
    if (!Number.isFinite(value) || value < 0 || value >= 1)
      throw new Error("Invalid random source");
    return Math.floor(value * sides) + 1;
  });
}
export const entrySchema = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("text"), text: z.string().trim().min(1).max(1000) }),
    z.strictObject({
      kind: z.literal("dice"),
      sides: z.number().int().min(4).max(100),
      values: z.array(z.number().int().min(1).max(100)).min(1).max(10),
    }),
  ])
  .refine((entry) => entry.kind !== "dice" || entry.values.every((v) => v <= entry.sides));
export type PreviewEntry = z.infer<typeof entrySchema>;
export function appendEntry(entries: PreviewEntry[], entry: unknown): PreviewEntry[] {
  return [...entries, entrySchema.parse(entry)].slice(-30);
}
export const demoScenes = [
  {
    title: "The Lantern Gate",
    text: "A lantern burns beside a sealed stone arch. A silver bell hangs from a weathered post.",
    choices: [
      { label: "Ring the bell", next: 1 },
      { label: "Inspect the arch", next: 2 },
    ],
  },
  {
    title: "A quiet answer",
    text: "The bell rings, and the lantern glows brighter. An old keeper opens the gate and invites you to enter.",
    choices: [{ label: "Enter the courtyard", next: 3 }],
  },
  {
    title: "A hidden inscription",
    text: "You notice an inscription: welcome those who travel with curiosity. A hidden latch opens the arch.",
    choices: [{ label: "Enter the courtyard", next: 3 }],
  },
  {
    title: "The courtyard",
    text: "You find a peaceful garden and a map to adventures yet unwritten. This scripted preview is complete.",
    choices: [],
  },
] as const;
export function chooseDemo(scene: number, index: number): number {
  if (!Number.isInteger(scene) || !Number.isInteger(index)) throw new Error("Invalid demo choice");
  const current = demoScenes[scene];
  const choice = current?.choices[index];
  if (!choice) throw new Error("Unknown demo choice");
  return choice.next;
}
