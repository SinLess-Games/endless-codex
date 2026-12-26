import {
  characterSheetSchema,
  CampaignSystem as System,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";

import { classicRecordedLevel } from "./dnd35-progression";
import { psionicFeatEligibility } from "./dnd35-psionic-feats";
type Classic = Extract<CharacterSheet, { system: System.Dnd35 }>;
const norm = (id: string) => id.replace(/^srd35-feat-/, "");
const weapon = (id: string) => id.replace(/^srd35-weapon-/, "");
const has = (s: Classic, id: string, choice?: string) =>
  !!s.details?.feats?.some(
    (x) =>
      norm(x.featId) === id && (choice === undefined || weapon(x.choice ?? "") === weapon(choice)),
  );
const ability = (s: Classic, a: keyof Classic["abilityScores"]) =>
  s.abilityScores[a] +
  (s.details?.abilities?.inherent?.[a] ?? 0) -
  (s.details?.abilities?.drain?.[a] ?? 0);
const skill = (s: Classic, id: string) =>
  Math.max(
    0,
    ...s.skillRankHalves
      .filter((x) => {
        const k = x.skillId.replace(/^srd35-skill-/, "");
        return k === id || (id === "perform" && k.startsWith("perform-"));
      })
      .map((x) => x.halves / 2),
  );
export const seventhEighthIds = [
  "craft-universal-item",
  "craft-wand",
  "craft-wondrous-item",
  "damage-reduction",
  "deadly-precision",
  "deafening-song",
  "death-of-enemies",
  "deceitful",
  "deep-impact",
  "deflect-arrows",
  "deft-hands",
  "delay-power",
  "devastating-critical",
  "dexterous-fortitude",
  "dexterous-will",
  "diehard",
  "diligent",
  "diminutive-wild-shape",
  "dire-charge",
  "disguise-spell",
] as const;
const epic = [
  "damage-reduction",
  "deafening-song",
  "death-of-enemies",
  "devastating-critical",
  "dexterous-fortitude",
  "dexterous-will",
  "diminutive-wild-shape",
  "dire-charge",
];
export function seventhEighthEligibility(s: Classic, raw: string, choice?: string) {
  const id = norm(raw),
    d = s.details,
    missing: string[] = [];
  if (!seventhEighthIds.some((x) => x === id)) return null;
  if (["craft-universal-item", "deadly-precision", "deep-impact", "delay-power"].includes(id))
    return psionicFeatEligibility(s, id);
  if (epic.includes(id) && (classicRecordedLevel(s)?.characterLevel ?? 0) < 21)
    missing.push("epic-level:21");
  const needAbility = (a: keyof Classic["abilityScores"], n: number) => {
    if (ability(s, a) < n) missing.push(a + ":" + n);
  };
  const needFeat = (f: string, c?: string) => {
    if (!has(s, f, c)) missing.push("feat:" + f);
  };
  const needSkill = (k: string, n: number) => {
    if (skill(s, k) < n) missing.push("skill:" + k + ":" + n);
  };
  if (id === "craft-wand" || id === "craft-wondrous-item") {
    const n = id === "craft-wand" ? 5 : 3;
    if (!d?.spellcasting?.some((x) => (x.casterLevel ?? 0) >= n)) missing.push("caster-level:" + n);
  }
  if (id === "damage-reduction") needAbility("con", 21);
  if (id === "deafening-song" || id === "disguise-spell") {
    needSkill("perform", id === "deafening-song" ? 24 : 12);
    if (!d?.bard?.level && !d?.features?.some((x) => x.featureId === "bardic-music"))
      missing.push("bardic-music");
  }
  if (id === "death-of-enemies") {
    needFeat("bane-of-enemies");
    needSkill("survival", 30);
    if ((d?.ranger?.enemies?.length ?? 0) < 5) missing.push("favored-enemies:5");
  }
  if (
    id === "deflect-arrows" &&
    !(
      d?.monk?.bonusChoices.includes(2) &&
      d.feats?.some((x) => norm(x.featId) === "deflect-arrows" && x.sourceId === "monk")
    )
  ) {
    needAbility("dex", 13);
    needFeat("improved-unarmed-strike");
  }
  if (id === "devastating-critical") {
    needAbility("str", 25);
    for (const f of ["cleave", "great-cleave", "power-attack"]) needFeat(f);
    if (!choice) missing.push("weapon-choice");
    else
      for (const f of ["improved-critical", "overwhelming-critical", "weapon-focus"])
        needFeat(f, choice);
  }
  if (id === "dexterous-fortitude" || id === "dexterous-will") {
    needAbility("dex", 25);
    if (!d?.features?.some((x) => x.featureId === "slippery-mind")) missing.push("slippery-mind");
  }
  if (id === "diehard") needFeat("endurance");
  if (id === "diminutive-wild-shape" && (d?.druid?.level ?? 0) < 15)
    missing.push("huge-wild-shape");
  if (id === "dire-charge") needFeat("improved-initiative");
  return { status: missing.length ? ("unmet" as const) : ("met" as const), missing };
}
export function activeSeventhEighth(s: Classic, id: string, choice?: string) {
  return has(s, id, choice) && seventhEighthEligibility(s, id, choice)?.status === "met";
}
export function epicDamageReduction(s: Classic) {
  return activeSeventhEighth(s, "damage-reduction")
    ? 3 * (s.details?.feats?.filter((x) => norm(x.featId) === "damage-reduction").length ?? 0)
    : 0;
}
export function deepImpactEligible(s: Classic) {
  return activeSeventhEighth(s, "deep-impact") && s.details?.psionics?.psionicFocus === true;
}

export function deathCriticalDc(
  s: Classic,
  t: Classic,
  weaponId: string | undefined,
  favored: boolean,
) {
  const out: { feat: string; dc: number }[] = [];
  const modifier = (a: keyof Classic["abilityScores"]) =>
    Math.floor(
      (ability(s, a) +
        (s.details?.abilities?.temporary?.[a] ?? 0) -
        (s.details?.abilities?.damage?.[a] ?? 0) -
        (s.details?.abilities?.burn?.[a] ?? 0) -
        10) /
        2,
    );
  if (favored && activeSeventhEighth(s, "death-of-enemies"))
    out.push({
      feat: "death-of-enemies",
      dc: 10 + Math.floor((s.details?.ranger?.level ?? 0) / 2) + modifier("wis"),
    });
  if (weaponId && activeSeventhEighth(s, "devastating-critical", weaponId))
    out.push({
      feat: "devastating-critical",
      dc: 10 + Math.floor((classicRecordedLevel(s)?.characterLevel ?? 0) / 2) + modifier("str"),
    });
  if (t.details?.combat?.immunities?.some((x) => ["death", "death-effects"].includes(x))) return [];
  return out;
}

export function dexterousSaveState(
  s: Classic,
  kind: "fortitude" | "will",
  encounterId: string,
  round: number,
) {
  if (!activeSeventhEighth(s, "dexterous-" + kind) || !Number.isInteger(round) || round < 1)
    return null;
  const previous = s.details?.featContext?.dexterousSaves;
  const same = previous?.encounterId === encounterId && previous.round === round;
  if (same && previous[kind]) return null;
  return { ...(same ? previous : { encounterId, round }), [kind]: true };
}

export function sneakAttackDamage(s: Classic, dice: number, roll: (sides: number) => number) {
  if (!Number.isSafeInteger(dice) || dice < 0 || dice > 100) return null;
  let amount = 0;
  const precision = activeSeventhEighth(s, "deadly-precision");
  for (let n = 0; n < dice; n++) {
    let die = roll(6);
    if (!Number.isInteger(die) || die < 1 || die > 6) return null;
    if (die === 1 && precision) {
      die = roll(6);
      if (!Number.isInteger(die) || die < 1 || die > 6) return null;
    }
    amount += die;
  }
  return amount;
}
export function diehardConscious(s: Classic) {
  const hp = s.details?.combat?.hitPoints;
  return (
    activeSeventhEighth(s, "diehard") &&
    s.details?.featContext?.diehardConscious === true &&
    hp?.current !== undefined &&
    hp.current < 0 &&
    hp.current > -10
  );
}

// Personal delayed powers have their manifestation choices fixed at payment; release never charges again.
export function releaseDelayedPersonal(
  raw: unknown,
  encounterId: string | undefined,
  round: number,
  operationId?: string,
  ended = false,
) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== System.Dnd35) return null;
  const s = a.data,
    d = s.details,
    psi = d?.psionics,
    records = psi?.delayedPowers ?? [];
  if (!d || !psi) return null;
  const due = records.filter(
    (x) =>
      x.encounterId === encounterId &&
      (operationId ? x.id === operationId && x.trigger === "manual" : x.releaseRound <= round),
  );
  const carry = ended || encounterId === undefined;
  if (!due.length && !carry) return null;
  if (!records.some((x) => x.encounterId === encounterId)) return null;
  let hp = d.combat?.hitPoints;
  const damage = { ...d.abilities?.damage };
  for (const x of due) {
    if ((hp?.current ?? 0) <= -10) continue;
    if (
      x.powerId === "srd35-power-body-adjustment" &&
      hp?.current !== undefined &&
      hp.maximum !== undefined
    ) {
      hp = {
        ...hp,
        current: Math.min(hp.maximum, hp.current + x.amount),
        nonlethal: Math.max(0, (hp.nonlethal ?? 0) - x.amount),
        stable: hp.current + x.amount >= 0 ? undefined : hp.stable,
      };
    } else if (x.powerId === "srd35-power-body-purification" && x.ability) {
      damage[x.ability] = Math.max(0, (damage[x.ability] ?? 0) - x.amount);
    }
  }
  return characterSheetSchema.parse({
    ...s,
    details: {
      ...d,
      combat: { ...d.combat, hitPoints: hp },
      abilities: { ...d.abilities, damage },
      psionics: {
        ...psi,
        delayedPowers: records
          .filter((x) => !due.includes(x))
          .map((x) =>
            carry && x.encounterId === encounterId
              ? { ...x, encounterId: undefined, releaseRound: Math.max(0, x.releaseRound - round) }
              : x,
          ),
      },
    },
  });
}
