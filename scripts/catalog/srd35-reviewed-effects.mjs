// Explicitly reviewed single-target subset, never infer mechanics from spell prose.
export function reviewedSpellEffects(records) {
  const cure = {
    "cure-light-wounds": 1,
    "cure-moderate-wounds": 2,
    "cure-serious-wounds": 3,
    "cure-critical-wounds": 4,
  };
  const reviewed = {
    "acid-splash": { damageType: "acid", resistance: false },
    "ray-of-frost": { damageType: "cold", resistance: true },
    fireball: { damageType: "fire", resistance: true, area: true },
  };
  return records
    .filter((r) => Object.hasOwn(reviewed, r.id) || Object.hasOwn(cure, r.id))
    .map((r) => {
      if (Object.hasOwn(cure, r.id)) {
        const level = cure[r.id];
        if (
          r.data.school !== "conjuration" ||
          r.data.subschool !== "healing" ||
          !r.data.spellLists?.some(
            (x) => x.source.kind === "class" && x.source.id === "cleric" && x.level === level,
          )
        )
          throw Error("Reviewed cure source changed");
        return {
          ...r,
          revision: 2,
          data: {
            ...r.data,
            components: ["verbal", "somatic"],
            componentRequirements: [{ kind: "verbal" }, { kind: "somatic" }],
            targeting: {
              mode: "touch",
              willing: true,
              maximumTargets: 1,
              eligibleCreatureTypes: ["humanoid"],
            },
            casting: { action: "standard" },
            persistence: { mode: "instantaneous" },
            resolution: {
              resistance: false,
              effects: [
                {
                  kind: "healing",
                  amount: {
                    kind: "dice",
                    dice: { count: level, sides: 8 },
                    scaling: {
                      basis: "caster-level",
                      step: 1,
                      maximum: level * 5,
                      modifierPerStep: 1,
                    },
                  },
                },
              ],
            },
          },
          extension: {
            srd35Source: {
              ...r.extension.srd35Source,
              mechanicsStatus: "reviewed-willing-living-cure",
            },
          },
        };
      }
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
