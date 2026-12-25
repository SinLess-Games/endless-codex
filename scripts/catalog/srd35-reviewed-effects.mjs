// Explicitly reviewed single-target subset, never infer mechanics from spell prose.
export function reviewedSpellEffects(records) {
  const reviewed = {
    "acid-splash": { damageType: "acid", resistance: false },
    "ray-of-frost": { damageType: "cold", resistance: true },
    fireball: { damageType: "fire", resistance: true, area: true },
  };
  return records
    .filter((r) => Object.hasOwn(reviewed, r.id))
    .map((r) => {
      const effect = reviewed[r.id];
      if (effect.area) {
        if (
          r.data.level !== 3 ||
          r.data.components?.join(",") !== "verbal,somatic,material" ||
          r.data.savingThrow !== "reflex-half" ||
          r.data.duration?.toLowerCase() !== "instantaneous"
        )
          throw Error("Reviewed source changed");
        return {
          ...r,
          revision: 2,
          data: {
            ...r.data,
            componentRequirements: [
              { kind: "verbal" },
              { kind: "somatic" },
              {
                kind: "material",
                quantity: 1,
                consumed: true,
                description: "Prepared bat guano and sulfur component",
              },
            ],
            targeting: {
              mode: "area",
              maximumTargets: 20,
              area: { shape: "spread", size: { value: 20, unit: "feet" } },
            },
            casting: {
              action: "standard",
              costs: [{ resource: "material-fireball", amount: 1, consumed: true }],
            },
            persistence: { mode: "instantaneous" },
            resolution: {
              resistance: true,
              save: {
                statistic: "save.reflex",
                outcomes: [
                  { degree: "success", result: "half" },
                  { degree: "failure", result: "full" },
                ],
              },
              effects: [
                {
                  kind: "damage",
                  damageType: "fire",
                  amount: {
                    kind: "dice",
                    dice: { count: 1, sides: 6 },
                    scaling: {
                      basis: "caster-level-minus-one",
                      step: 1,
                      maximum: 9,
                      dicePerStep: 1,
                    },
                  },
                },
              ],
            },
          },
          extension: {
            srd35Source: {
              ...r.extension.srd35Source,
              mechanicsStatus: "reviewed-area-dm-targets-material-pool",
            },
          },
        };
      }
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
