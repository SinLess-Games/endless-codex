import { z } from "zod";
import { d20EntitySchema, d20EntityReferenceSchema } from "@/shared/d20/entities";
const optionsSchema = z.strictObject({
  family: z.enum(["monster", "nature"]),
  rank: z.number().int().min(1).max(9),
  options: z
    .array(
      z.strictObject({
        creature: d20EntityReferenceSchema,
        aquatic: z.boolean(),
        rank: z.number().int().min(1).max(9),
        reviewed: z.boolean(),
        alignment: z.string().optional(),
      }),
    )
    .max(200),
});
export function selectSummonOption(
  raw: unknown,
  choice: {
    creatureId: string;
    quantity: "one" | "lower-d3" | "lower-d4-plus-one";
    aquaticConfirmed?: boolean;
    focusId?: string;
  },
  tradition: string,
  roll: (sides: number) => number,
) {
  const a = d20EntitySchema.safeParse(raw);
  if (!a.success || a.data.kind !== "spell") return null;
  const entity = a.data,
    spec = optionsSchema.safeParse(entity.extension?.summonOptions);
  if (!spec.success || (spec.data.family === "nature" && tradition !== "divine")) return null;
  const rank = spec.data.rank,
    selected = spec.data.options.filter(
      (x) =>
        x.creature.id === choice.creatureId &&
        (choice.quantity === "one"
          ? rank === x.rank
          : choice.quantity === "lower-d3"
            ? rank - x.rank === 1
            : rank - x.rank >= 2),
    );
  if (selected.length !== 1) return null;
  const option = selected[0];
  if (
    !option.reviewed ||
    (option.aquatic && !choice.aquaticConfirmed) ||
    option.creature.kind !== "creature"
  )
    return null;
  const diff = rank - option.rank;
  if (
    choice.quantity === "one" ? diff !== 0 : choice.quantity === "lower-d3" ? diff !== 1 : diff < 2
  )
    return null;
  let quantity = 1;
  if (choice.quantity !== "one") {
    const sides = choice.quantity === "lower-d3" ? 3 : 4,
      n = roll(sides);
    if (!Number.isInteger(n) || n < 1 || n > sides) return null;
    quantity = n + (sides === 4 ? 1 : 0);
  }
  // Focus exact IDs, sourced from inventory; arcane focus remains explicitly reviewed custom fixture until material is cataloged.
  const allowed =
    spec.data.family === "nature"
      ? ["srd35-equipment-holly-and-mistletoe"]
      : tradition === "divine"
        ? ["srd35-equipment-holy-symbol-wooden", "srd35-equipment-holy-symbol-silver"]
        : ["srd35-equipment-spell-component-pouch"];
  if (!choice.focusId || !allowed.includes(choice.focusId)) return null;
  const data = {
    ...entity.data,
    components: ["verbal", "somatic", "focus"],
    componentRequirements: [
      { kind: "verbal" },
      { kind: "somatic" },
      {
        kind: "focus",
        item: { kind: "equipment", id: choice.focusId, revision: 1, ruleset: entity.ruleset },
      },
    ],
    resolution: {
      resistance: false,
      effects: [{ kind: "summon", creature: option.creature, quantity }],
    },
  };
  const resolved = d20EntitySchema.safeParse({ ...entity, data });
  return resolved.success ? resolved.data : null;
}
