import { importSummonOptions } from "./srd35-summon-options.mjs";
import { importCreatureTables, summonCreatureRecord } from "./srd35-summon-creatures.mjs";
const ref = (pin, kind, id, revision = 1) => ({ kind, id, revision, ruleset: pin });
export function summonFamilyRecords(dir) {
  const { options, spells, pin, sourceCommit, romans } = importSummonOptions(dir);
  const table = importCreatureTables(dir),
    creatures = new Map(),
    eligible = new Map();
  for (const [family, rows] of Object.entries(options))
    for (const entry of rows) {
      const resolved = summonCreatureRecord(entry, table),
        id = entry.id;
      if (resolved) creatures.set(id, resolved);
      else if (!creatures.has(id))
        creatures.set(id, {
          schemaVersion: 1,
          kind: "creature",
          id,
          revision: 1,
          ruleset: pin,
          name: entry.name,
          summary:
            "Summon-list eligible creature reference; complete stat block and template review pending.",
          metadata: {
            visibility: "catalog",
            tags: ["summon", "reference-only"],
            source: {
              key: "revised-srd-35-summon-lists",
              locator:
                "https://github.com/katekorsaro/dnd3.5e-srd/blob/" +
                sourceCommit +
                "/04.done/SpellsS.md",
              license: "ogl-1.0a",
              attributionKey: "revised-srd-35-core",
            },
          },
          data: {},
          extension: { srd35Source: { mechanicsStatus: "reference-only" } },
        });
      const name = family + ":" + entry.rank;
      const list = eligible.get(name) ?? [];
      list.push({
        creature: ref(pin, "creature", id),
        aquatic: entry.aquatic,
        rank: entry.rank,
        reviewed: !!resolved,
        ...(entry.alignment ? { alignment: entry.alignment.toLowerCase() } : {}),
      });
      eligible.set(name, list);
    }
  const updated = spells.map((r) => {
    if (r.id.startsWith("planar-ally")) {
      const cap = r.id.endsWith("lesser") ? 6 : r.id.endsWith("greater") ? 18 : 12;
      return {
        ...r,
        revision: 2,
        extension: {
          ...r.extension,
          planarAlly: {
            maximumHitDice: cap,
            maximumCreatures: cap / 6,
            experienceCost: cap === 6 ? 100 : cap === 12 ? 250 : 500,
            baseGoldPerHitDie: [100, 500, 1000],
            requiresNegotiation: true,
          },
          srd35Source: {
            ...r.extension.srd35Source,
            mechanicsStatus: "calling-contract-reference-only",
          },
        },
      };
    }
    const family = r.id.startsWith("summon-monster") ? "monster" : "nature",
      rank = romans.indexOf(r.id.split("-").pop()) + 1;
    if (rank < 1) throw Error("unknown summon rank");
    const opts = [];
    for (let i = Math.max(1, rank - 2); i <= rank; i++)
      opts.push(...(eligible.get(family + ":" + i) ?? []));
    return {
      ...r,
      revision: r.id === "summon-nature-s-ally-i" ? 3 : 2,
      data: {
        ...r.data,
        components: ["verbal", "somatic"],
        componentRequirements: [{ kind: "verbal" }, { kind: "somatic" }],
        targeting: { mode: "self", maximumTargets: 1 },
        casting: { action: "full-round" },
        persistence: { mode: "timed", duration: { value: 100, unit: "round" } },
        resolution: {
          resistance: false,
          effects: [{ kind: "special", mechanic: "summon-option" }],
        },
      },
      extension: {
        ...r.extension,
        summonOptions: { family, rank, options: opts },
        srd35Source: {
          ...r.extension.srd35Source,
          mechanicsStatus: "reviewed-list-verified-basic-creatures-only",
        },
      },
    };
  });
  return {
    records: [...creatures.values(), ...updated],
    options,
    executable: [...creatures.values()].filter(
      (r) => r.extension.srd35Source.mechanicsStatus === "summon-basic-statblock",
    ).length,
  };
}
