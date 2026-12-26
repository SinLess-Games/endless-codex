import { createHash } from "node:crypto";
import { pin } from "./srd35-spells.mjs";

// Reviewed title-only manifest; source-specific OGL declaration and attribution.
// The source's direct HTML download returned 403; browser-rendered headings
// were reviewed on 2026-12-25 UTC. The digest pins this manifest, not source bytes.
const groups = [
  {
    page: "spelltouchedFeats",
    category: "spelltouched",
    names: [
      "Accurate Jaunt",
      "Bladeproof Skin",
      "Breadth of Knowledge",
      "Conductivity",
      "Controlled Immolation",
      "Eyes to the Sky",
      "False Pretenses",
      "Ineluctable Echo",
      "Life Leech",
      "Live My Nightmare",
      "Momentary Alteration",
      "Naturalized Denizen",
      "Omniscient Whispers",
      "Photosynthetic Skin",
      "Polar Chill",
      "Residual Rebound",
      "Stench of the Dead",
    ],
  },
  {
    page: "weaponGroupFeats",
    category: "weapon-group",
    names: [
      "Axes",
      "Basic Weapons",
      "Bows",
      "Claw Weapons",
      "Crossbows",
      "Druid Weapons",
      "Exotic Double Weapons",
      "Exotic Weapons",
      "Flails and Chains",
      "Heavy Blades",
      "Light Blades",
      "Maces and Clubs",
      "Monk Weapons",
      "Picks and Hammers",
      "Polearms",
      "Slings and Thrown Weapons",
      "Spears and Lances",
    ].map((name) => "Weapon Group (" + name + ")"),
  },
];
const slug = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-$/, "");
export function variantFeats() {
  return groups.flatMap(({ page, category, names }) => {
    const locator = "https://www.d20srd.org/srd/variant/buildingCharacters/" + page + ".htm";
    const manifestDigest = createHash("sha256")
      .update(JSON.stringify({ locator, category, names }))
      .digest("hex");
    return names.map((name) => ({
      schemaVersion: 1,
      kind: "feat",
      id: "srd35-variant-feat-" + slug(name),
      revision: 1,
      ruleset: pin,
      name,
      summary:
        "Optional " +
        category +
        " feat reference. Campaign variant opt-in and prerequisite/effect adjudication required.",
      metadata: {
        visibility: "catalog",
        tags: ["variant", category, "unearthed-arcana"],
        source: {
          key: "hypertext-d20-srd-variant-feats",
          locator,
          license: "ogl-1.0a",
          attributionKey: "hypertext-d20-srd-nine-entry",
        },
      },
      data: {
        categories: ["variant", category],
        ...(name === "Momentary Alteration" ? { repeatable: true } : {}),
        requirements: name.startsWith("Weapon Group (Exotic ")
          ? [{ kind: "base-attack", minimum: 1 }]
          : [],
      },
      extension: {
        srd35Source: {
          entry: name,
          manifestDigest,
          reviewedOn: "2026-12-25",
          mechanicsStatus: "reference-only",
          fullPrerequisiteReview: false,
          campaignVariantRequired: category,
        },
      },
    }));
  });
}
