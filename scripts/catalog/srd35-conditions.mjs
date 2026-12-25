import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gitBlobHash, pin, sourceCommit } from "./srd35-spells.mjs";
const md = "c45436ff45ed32213df7fa917a916294cd1e6e6a",
  rtf = "c39ca63ec9ff9cbf44bbbef1aa09b0d20cd83966";
export function conditionRecords(dir) {
  const bytes = readFileSync(join(dir, "AbilitiesandConditions.md")),
    original = readFileSync(join(dir, "AbilitiesandConditions.rtf"));
  if (
    gitBlobHash(bytes) !== md ||
    gitBlobHash(original) !== rtf ||
    !bytes.toString().includes("Open Game Content")
  )
    throw Error("Condition source mismatch");
  const section = bytes.toString().split("## Conditions")[1];
  const names = [...section.matchAll(/^\*\*\*?([^*\n:]+):\*+/gm)].map((m) => m[1].trim());
  if (names.length !== 38) throw Error("Incomplete condition list " + names.length);
  return names.map((name) => {
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return {
      schemaVersion: 1,
      kind: "condition",
      id: "srd35-condition-" + id,
      revision: 1,
      ruleset: pin,
      name,
      summary:
        "Core D&D 3.5 status condition; consult reviewed rules and the condition engine for supported mechanics.",
      metadata: {
        visibility: "catalog",
        tags: ["condition", "srd35"],
        source: {
          key: "revised-srd-35-conditions",
          locator:
            "https://github.com/katekorsaro/dnd3.5e-srd/blob/" +
            sourceCommit +
            "/04.done/AbilitiesandConditions.md",
          license: "ogl-1.0a",
          attributionKey: "revised-srd-35-core",
        },
      },
      data: {},
      extension: {
        srd35Source: { sourceBlob: md, mechanicsStatus: "condition-engine-reviewed-subset" },
      },
    };
  });
}
