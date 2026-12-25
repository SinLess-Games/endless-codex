// Explicitly reviewed single-target subset, never infer mechanics from spell prose.
export function reviewedSpellEffects(records) {
  const reviewed = {
    "acid-splash": { damageType: "acid", resistance: false },
    "ray-of-frost": { damageType: "cold", resistance: true },
  };
  return records
    .filter((r) => Object.hasOwn(reviewed, r.id))
    .map((r) => {
      const effect = reviewed[r.id];
      if (
        r.data.level !== 0 ||
        r.data.components?.join(",") !== "verbal,somatic" ||
        r.data.savingThrow !== "none" ||
        r.data.duration?.toLowerCase() !== "instantaneous"
      )
        throw Error("Reviewed source changed");
      return {
        ...r,
        revision: 2,
        data: {
          ...r.data,
          targeting: { mode: "creature", maximumTargets: 1 },
          casting: { action: "standard" },
          persistence: { mode: "instantaneous" },
          resolution: {
            attack: "ranged-touch",
            resistance: effect.resistance,
            effects: [
              {
                kind: "damage",
                damageType: effect.damageType,
                amount: { kind: "dice", dice: { count: 1, sides: 3 } },
              },
            ],
          },
        },
        extension: {
          srd35Source: { ...r.extension.srd35Source, mechanicsStatus: "reviewed-single-target" },
        },
      };
    });
}
