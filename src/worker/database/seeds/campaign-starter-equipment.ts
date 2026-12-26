// Inventory labels only. No publisher descriptions, prices, rules text or statistics.
const gear = [
  ["backpack", "Backpack"],
  ["bedroll", "Bedroll"],
  ["chalk", "Chalk"],
  ["rope", "Rope"],
] as const;

export const starterEquipment = [
  ["dnd-3.5", "dnd35"],
  ["pathfinder-2e-remaster", "pf2remaster"],
].flatMap(([system, prefix]) =>
  gear.map(([slug, name]) => ({
    system,
    rulesetVersion: 1,
    id: `${prefix}-starter-${slug}`,
    name,
    sourceKey: "endless-codex-generic-equipment-v1",
  })),
);

/** The checked-in migration seed is emitted from the typed data, not a bulk import. */
export function starterEquipmentSql(): string {
  const literal = (value: string) => "'" + value.replaceAll("'", "''") + "'";
  const rows = (format: (row: (typeof starterEquipment)[number]) => string) =>
    starterEquipment.map(format).join(",\n");
  return (
    [
      "INSERT INTO items(id,name) VALUES\n" +
        rows((row) => `(${literal(row.id)},${literal(row.name)})`),
      "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES\n" +
        rows((row) => `(${literal(row.system)},${row.rulesetVersion},${literal(row.id)})`),
      "INSERT INTO ruleset_catalog_item_sources(system,ruleset_version,item_id,source_key) VALUES\n" +
        rows(
          (row) =>
            `(${literal(row.system)},${row.rulesetVersion},${literal(row.id)},${literal(row.sourceKey)})`,
        ),
    ].join(";\n--> statement-breakpoint\n") + ";\n"
  );
}
