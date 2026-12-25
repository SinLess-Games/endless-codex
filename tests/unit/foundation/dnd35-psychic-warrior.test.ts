import { expect, it } from "vitest";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import {
  psychicWarriorProfile,
  psychicWarriorPowerLevel,
  psychicWarriorFeatEligibility,
  updatePsychicWarrior,
  verifiedPsychicWarrior,
  psychicWarriorCatalog,
} from "@/shared/rules-engine/dnd35-psychic-warrior";
import { classicMinimumExperience } from "@/shared/rules-engine/dnd35-progression";
import { fighterWeaponBonuses } from "@/shared/rules-engine/dnd35-fighter";
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 14, con: 14, int: 12, wis: 18, cha: 10 },
  details: { identity: { raceId: "human" } },
};
const cmd = {
  operationId: "00000000-0000-4000-8000-000000000001",
  expectedBranch: 0,
  characterId: "one",
  expectedRevision: 1,
};
const run = (
  s: unknown,
  action: string,
  extra: Record<string, unknown> = {},
  clock?: { status: string },
) => updatePsychicWarrior(s, { ...cmd, action, ...extra }, clock);
const level = (n: number) => {
  let s: unknown = base;
  for (let i = 1; i <= n; i++) {
    s = run({ ...(s as object), experience: classicMinimumExperience(i) }, "advance");
    if (!s) throw Error("advance " + i);
  }
  return s as Extract<
    NonNullable<ReturnType<typeof updatePsychicWarrior>>,
    { system: CampaignSystem.Dnd35 }
  >;
};
it("matches all twenty progression rows and first-level zero base points", () => {
  expect(psychicWarriorCatalog).toHaveLength(2);
  expect(psychicWarriorProfile(1, 10)).toMatchObject({
    basePoints: 0,
    maximumPoints: 0,
    powersKnown: 1,
    maximumPowerLevel: 1,
    bonusFeats: [1],
  });
  expect(psychicWarriorProfile(1, 18)).toMatchObject({ maximumPoints: 2 });
  expect(psychicWarriorProfile(20, 18)).toMatchObject({
    basePoints: 127,
    maximumPoints: 167,
    powersKnown: 20,
    maximumPowerLevel: 6,
    baseAttack: 15,
    fortitude: 12,
    bonusFeats: [1, 2, 5, 8, 11, 14, 17, 20],
  });
  for (const n of [0, 21, 1.5]) expect(psychicWarriorProfile(n, 18)).toBeNull();
  const s = level(20);
  expect(verifiedPsychicWarrior(s)?.level).toBe(20);
  expect(s.details?.psionics).toMatchObject({
    ability: "wis",
    manifesterLevel: 20,
    currentPowerPoints: 167,
  });
  expect(s.details?.proficiencies).toMatchObject({
    weaponIds: ["simple", "martial"],
    armorIds: ["light", "medium", "heavy"],
    shieldIds: ["buckler", "light-shield", "heavy-shield"],
  });
  expect(run(s, "advance")).toBeNull();
  expect(run(base, "advance", {}, { status: "active" })).toBeNull();
});
it("enforces Wisdom, class list, rank caps, known count and rest", () => {
  const s = level(1);
  expect(psychicWarriorPowerLevel("srd35-power-body-adjustment")).toBe(2);
  expect(psychicWarriorPowerLevel("srd35-power-anchored-navigation")).toBeNull();
  expect(run(s, "learn", { powerIds: ["srd35-power-body-adjustment"] })).toBeNull();
  expect(
    run(s, "learn", { powerIds: ["srd35-power-vigor", "srd35-power-dissipating-touch"] }),
  ).toBeNull();
  const learned = run(s, "learn", { powerIds: ["srd35-power-vigor"] });
  expect(learned).toMatchObject({
    details: { psionics: { powers: [{ powerId: "srd35-power-vigor", level: 1 }] } },
  });
  expect(run(learned, "learn", { powerIds: ["srd35-power-vigor"] })).toBeNull();
  expect(
    run({ ...s, abilityScores: { ...s.abilityScores, wis: 10 } }, "learn", {
      powerIds: ["srd35-power-vigor"],
    }),
  ).toBeNull();
  const recovered = run(
    {
      ...s,
      details: {
        ...s.details,
        psionics: { ...s.details?.psionics, currentPowerPoints: 0, psionicFocus: true },
      },
    },
    "recover",
    { gameDay: 1, confirmed: true },
  );
  expect(recovered).toMatchObject({
    details: { psionics: { currentPowerPoints: 2, psionicFocus: false } },
  });
  expect(run(recovered, "recover", { gameDay: 1, confirmed: true })).toBeNull();
});
it("restricts bonus feats to reviewed fighter or psionic choices and validates class-specific prerequisites", () => {
  const s = level(5);
  expect(psychicWarriorFeatEligibility(s, "weapon-specialization", "longsword").status).toBe(
    "unmet",
  );
  expect(psychicWarriorFeatEligibility(s, "empower-power").status).toBe("unknown");
  expect(psychicWarriorFeatEligibility(s, "psionic-shot").status).toBe("unmet");
  const f = run(s, "choose-feat", {
    bonusLevel: 1,
    featId: "weapon-focus",
    choice: "longsword",
  }) as typeof s;
  expect(f?.details?.feats).toContainEqual({
    featId: "weapon-focus",
    choice: "longsword",
    sourceId: "psychic-warrior",
  });
  expect(fighterWeaponBonuses(f, "longsword", "one").attack).toBe(1);
  expect(run(f, "choose-feat", { bonusLevel: 1, featId: "psionic-body" })).toBeNull();
  const g = run(f, "choose-feat", { bonusLevel: 2, featId: "psionic-talent" }) as typeof s;
  expect(g.details?.psionics?.maximumPowerPoints).toBe(19);
  const e = run(g, "choose-feat", {
    bonusLevel: 5,
    featId: "expanded-knowledge",
    choice: "srd35-power-energy-ray",
  });
  expect(e).toMatchObject({
    details: {
      psionics: { powers: [{ powerId: "srd35-power-energy-ray", sourceId: "expanded-knowledge" }] },
    },
  });
  expect(
    run(g, "choose-feat", {
      bonusLevel: 5,
      featId: "expanded-knowledge",
      choice: "srd35-power-anchored-navigation",
    }),
  ).toBeNull();
  const zero = run(
    { ...base, abilityScores: { ...base.abilityScores, wis: 10 } },
    "advance",
  ) as typeof s;
  expect(run(zero, "choose-feat", { bonusLevel: 1, featId: "psionic-talent" })).toBeNull();
});
it("checks psionic prerequisites, weapon profiles and defensive denial paths", () => {
  const s = level(12);
  const eligible = (f: string, c?: string) => psychicWarriorFeatEligibility(s, f, c);
  expect(eligible("aligned-attack").status).toBe("unmet");
  const good = { ...s, details: { ...s.details, identity: { alignment: "lg" as const } } };
  expect(psychicWarriorFeatEligibility(good, "aligned-attack", "good").status).toBe("met");
  expect(psychicWarriorFeatEligibility(good, "aligned-attack", "evil").status).toBe("unmet");
  expect(eligible("power-specialization").missing).toContain("feat:weapon-focus-ray");
  expect(eligible("psionic-meditation").missing).toContain("skill:concentration");
  expect(
    psychicWarriorFeatEligibility(
      { ...s, skillRankHalves: [{ skillId: "srd35-skill-concentration", halves: 14 }] },
      "psionic-meditation",
    ).status,
  ).toBe("met");
  expect(psychicWarriorFeatEligibility(level(1), "deep-impact").missing).toContain("bab:5");
  expect(psychicWarriorFeatEligibility(level(1), "expanded-knowledge").missing).toContain(
    "manifester:3",
  );
  expect(
    psychicWarriorFeatEligibility(
      { ...s, abilityScores: { ...s.abilityScores, str: 10 } },
      "psionic-weapon",
    ).missing,
  ).toContain("str:13");
  expect(eligible("psionic-body", "invalid").status).toBe("unmet");
  const body = run(s, "choose-feat", { bonusLevel: 1, featId: "psionic-body" }) as typeof s;
  expect(body.details?.combat?.hitPoints?.maximum).toBe(
    (s.details?.combat?.hitPoints?.maximum ?? 0) + 2,
  );
  const combat = run(body, "choose-feat", {
    bonusLevel: 2,
    featId: "combat-manifestation",
  }) as typeof s;
  expect(combat.details?.combat?.hitPoints?.maximum).toBe(
    (s.details?.combat?.hitPoints?.maximum ?? 0) + 4,
  );
  const weapon = run(combat, "choose-feat", {
    bonusLevel: 5,
    featId: "exotic-weapon-proficiency",
    choice: "chain-spiked",
  }) as typeof s;
  expect(weapon.details?.proficiencies?.weaponIds).toContain("chain-spiked");
  const armed = {
    ...weapon,
    details: {
      ...weapon.details,
      combat: {
        ...weapon.details?.combat,
        attacks: [
          {
            id: "blade",
            label: "Blade",
            mode: "melee",
            damage: "1d8",
            damageType: ["slashing"],
          },
        ],
      },
    },
  };
  expect(
    run(armed, "set-weapon-profile", { attackId: "blade", weaponDefinitionId: "longsword" }),
  ).toBeNull();
  expect(
    run(armed, "set-weapon-profile", {
      attackId: "absent",
      weaponDefinitionId: "longsword",
      confirmed: true,
    }),
  ).toBeNull();
  expect(
    run(armed, "set-weapon-profile", {
      attackId: "blade",
      weaponDefinitionId: "unknown",
      confirmed: true,
    }),
  ).toBeNull();
  expect(
    run(armed, "set-weapon-profile", {
      attackId: "blade",
      weaponDefinitionId: "longsword",
      confirmed: true,
    }),
  ).toMatchObject({
    details: { combat: { attacks: [{ weaponDefinitionId: "srd35-weapon-longsword" }] } },
  });
  expect(
    run(armed, "set-weapon-profile", {
      attackId: "blade",
      weaponDefinitionId: "chain-spiked",
      confirmed: true,
    }),
  ).toMatchObject({
    details: { combat: { attacks: [{ weaponDefinitionId: "srd35-weapon-chain-spiked" }] } },
  });
  expect(
    run(armed, "set-weapon-profile", {
      attackId: "blade",
      weaponDefinitionId: "whip",
      confirmed: true,
    }),
  ).toBeNull();
  expect(run(armed, "recover", { gameDay: 1 })).toBeNull();
  expect(run(s, "learn", { powerIds: ["srd35-power-vigor", "srd35-power-vigor"] })).toBeNull();
  expect(run(s, "choose-feat", { bonusLevel: 8, featId: "expanded-knowledge" })).toBeNull();
  expect(
    run(
      { ...s, details: { ...s.details, psionics: { ...s.details?.psionics, ability: "int" } } },
      "learn",
      { powerIds: ["srd35-power-vigor"] },
    ),
  ).toBeNull();
  expect(run(base, "recover", { gameDay: 1, confirmed: true })).toBeNull();
  expect(run({}, "advance")).toBeNull();
});
