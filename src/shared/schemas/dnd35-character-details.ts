import { soulknifeStateSchema } from "./dnd35-soulknife";
import { wilderStateSchema } from "./dnd35-wilder";
import { psychicWarriorStateSchema } from "./dnd35-psychic-warrior";
import { psionStateSchema } from "./dnd35-psion";
import { wizardStateSchema } from "./dnd35-wizard";
import { sorcererStateSchema } from "./dnd35-sorcerer";
import { fighterStateSchema } from "./dnd35-fighter";
import { rangerStateSchema } from "./dnd35-ranger";
import { paladinStateSchema } from "./dnd35-paladin";
import { monkStateSchema } from "./dnd35-monk";
import { druidStateSchema } from "./dnd35-druid";
import { clericStateSchema } from "./dnd35-cleric";
import { bardStateSchema, bardEffectSchema } from "./dnd35-bard";
import { barbarianStateSchema } from "./dnd35-barbarian";
import {
  magicCraftProjectSchema,
  mundaneCraftProjectSchema,
  wondrousEnchantmentSchema,
} from "./dnd35-crafting";
import { z } from "zod";
import { artificerStateSchema } from "./artificer-state";
import { afflictionStateSchema } from "./dnd35-afflictions";

// These are original record-field definitions, not a reproduced character sheet,
// rules text, catalog or automatic rules adjudicator.
const ref = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/);
const label = z.string().trim().min(1).max(120);
const text = z.string().max(500);
const whole = z.number().int().min(0).max(99_999_999);
const signed = z.number().int().min(-99_999).max(99_999);
const ability = z.enum(["str", "dex", "con", "int", "wis", "cha"]);
const alignment = z.enum(["lg", "ng", "cg", "ln", "n", "cn", "le", "ne", "ce"]);
const size = z.enum([
  "fine",
  "diminutive",
  "tiny",
  "small",
  "medium",
  "large",
  "huge",
  "gargantuan",
  "colossal",
]);
const breakdown = z.strictObject({
  base: signed.optional(),
  ability: signed.optional(),
  racial: signed.optional(),
  equipment: signed.optional(),
  resistance: signed.optional(),
  miscellaneous: signed.optional(),
  temporary: signed.optional(),
});
const limitedUse = z.strictObject({
  id: ref,
  label: label.optional(),
  maximum: whole.optional(),
  used: whole.optional(),
  reset: z.enum(["round", "encounter", "day", "rest", "manual", "other"]).optional(),
  notes: text.optional(),
});
const attack = z.strictObject({
  id: ref,
  label,
  inventoryEntryId: ref.optional(),
  weaponDefinitionId: ref.optional(),
  mode: z.enum(["melee", "ranged", "natural", "touch", "other"]),
  attackBonuses: z.array(signed).max(20).optional(),
  damage: z.string().max(96).optional(),
  damageType: z.array(label).max(8).optional(),
  criticalThreatMinimum: z.number().int().min(2).max(20).optional(),
  criticalMultiplier: z.number().int().min(1).max(20).optional(),
  rangeIncrementFeet: whole.optional(),
  rangeKind: z.enum(["projectile", "thrown"]).optional(),
  nonlethal: z.boolean().optional(),
  damageBypassTags: z.array(ref).max(16).optional(),
  reachFeet: whole.optional(),
  enhancement: signed.optional(),
  wielding: z.enum(["light", "one-handed", "two-handed"]).optional(),
  ammunition: whole.optional(),
  notes: text.optional(),
});
const spell = z.strictObject({
  spellId: ref,
  level: z.number().int().min(0).max(100),
  known: z.boolean().optional(),
  slotLevel: z.number().int().min(0).max(9).optional(),
  prepared: whole.optional(),
  expended: whole.optional(),
  metamagicFeatIds: z.array(ref).max(12).optional(),
  domainId: ref.optional(),
  specialistSlot: z.boolean().optional(),
  notes: text.optional(),
});
const casting = z.strictObject({
  sourceId: ref,
  tradition: z.enum(["arcane", "divine", "other"]),
  castingMode: z.enum(["prepared", "spontaneous"]).optional(),
  ability: ability.optional(),
  casterLevel: whole.optional(),
  concentrationModifier: signed.optional(),
  spellResistanceCheck: signed.optional(),
  spellSaveDcMisc: signed.optional(),
  arcaneSpellFailurePercent: z.number().int().min(0).max(100).optional(),
  domains: z.array(ref).max(32).optional(),
  specialization: ref.optional(),
  conversion: z.enum(["cure", "inflict", "summon-nature-ally"]).optional(),
  lastPreparationDay: whole.optional(),
  preparationAuthorizedDay: whole.optional(),
  prohibitedSchools: z.array(ref).max(12).optional(),
  slots: z
    .array(
      z.strictObject({
        level: z.number().int().min(0).max(100),
        base: whole.optional(),
        bonus: whole.optional(),
        domain: whole.optional(),
        domainUsed: whole.optional(),
        specialist: whole.optional(),
        specialistUsed: whole.optional(),
        used: whole.optional(),
      }),
    )
    .max(101)
    .optional(),
  spells: z.array(spell).max(512).optional(),
});
export const dnd35CharacterDetailsSchema = z.strictObject({
  artificer: artificerStateSchema.optional(),
  barbarian: barbarianStateSchema.optional(),
  bard: bardStateSchema.optional(),
  cleric: clericStateSchema.optional(),
  clericBolster: z
    .strictObject({ effectiveHd: whole, encounterId: z.uuid(), expiresRound: whole })
    .optional(),
  divineWard: z
    .strictObject({ id: z.uuid(), sourceCharacterId: ref, amount: whole, expiresMinute: whole })
    .optional(),
  druid: druidStateSchema.optional(),
  monk: monkStateSchema.optional(),
  paladin: paladinStateSchema.optional(),
  ranger: rangerStateSchema.optional(),
  fighter: fighterStateSchema.optional(),
  psion: psionStateSchema.optional(),
  psychicWarrior: psychicWarriorStateSchema.optional(),
  wilder: wilderStateSchema.optional(),
  soulknife: soulknifeStateSchema.optional(),
  weaponPropertyUses: z
    .array(z.strictObject({ key: ref, luckyDay: whole }))
    .max(128)
    .optional(),
  weaponDamage: z
    .array(z.strictObject({ key: ref, damage: whole }))
    .max(128)
    .optional(),
  defendingWeapon: z
    .strictObject({ key: ref, amount: whole, encounterId: z.uuid(), round: whole })
    .optional(),
  sorcerer: sorcererStateSchema.optional(),
  wizard: wizardStateSchema.optional(),
  paladinMountCommand: z
    .strictObject({
      command: z.enum(["approach", "drop", "fall", "flee", "halt"]),
      sourceId: ref,
      encounterId: z.uuid(),
      expiresRound: whole,
    })
    .optional(),
  paladinCourage: z
    .array(z.strictObject({ sourceId: ref, encounterId: z.uuid(), expiresRound: whole }))
    .max(32)
    .optional(),
  bardEffects: z.array(bardEffectSchema).max(64).optional(),
  bardFascinationImmunity: z
    .array(z.strictObject({ sourceCharacterId: ref, throughDay: whole }))
    .max(64)
    .optional(),
  magicCraftProjects: z.array(magicCraftProjectSchema).max(2).optional(),
  magicCraftLastDay: whole.optional(),
  mundaneCraftProjects: z.array(mundaneCraftProjectSchema).max(2).optional(),
  alchemicalEffects: z
    .array(
      z.strictObject({
        kind: z.enum(["antitoxin", "sunrod", "smoke", "burning", "entangle", "deafened"]),
        encounterId: z.uuid().optional(),
        expiresRound: whole,
        amount: whole.optional(),
        areaFeet: whole.optional(),
        sourceId: ref.optional(),
      }),
    )
    .max(64)
    .optional(),
  augmentedAlchemyItems: z
    .array(
      z.strictObject({
        inventoryEntryId: ref,
        itemId: ref,
        damage: whole.optional(),
        durationRounds: whole.optional(),
        areaFeet: whole.optional(),
      }),
    )
    .max(128)
    .optional(),
  wondrousEnchantments: z.array(wondrousEnchantmentSchema).optional(),
  identity: z
    .strictObject({
      raceId: ref.optional(),
      creatureTypeId: ref.optional(),
      subtypeIds: z.array(ref).max(32).optional(),
      templateIds: z.array(ref).max(32).optional(),
      alignment: alignment.optional(),
      deity: label.optional(),
      ageYears: whole.optional(),
      gender: label.optional(),
      heightInches: whole.optional(),
      weightPounds: whole.optional(),
      size: size.optional(),
      eyes: label.optional(),
      hair: label.optional(),
      skin: label.optional(),
      description: text.optional(),
      background: text.optional(),
      languages: z.array(ref).max(128).optional(),
    })
    .optional(),
  advancement: z
    .strictObject({
      classLevels: z
        .array(
          z.strictObject({
            classId: ref,
            level: z.number().int().min(1).max(1000),
            hitDie: z.number().int().min(1).max(100).optional(),
            notes: text.optional(),
          }),
        )
        .max(64)
        .optional(),
      racialHitDice: whole.optional(),
      levelAdjustment: signed.optional(),
      effectiveCharacterLevel: whole.optional(),
      experienceAdjustment: signed.optional(),
      unspentSkillPoints: whole.optional(),
      skillAllocationLevel: whole.optional(),
      skillAllocationClassId: ref.optional(),
      unspentFeatChoices: whole.optional(),
      unspentAbilityIncreases: whole.optional(),
    })
    .optional(),
  abilities: z
    .strictObject({
      inherent: z.partialRecord(ability, signed).optional(),
      temporary: z.partialRecord(ability, signed).optional(),
      damage: z.partialRecord(ability, whole).optional(),
      burn: z.partialRecord(ability, whole).optional(),
      drain: z.partialRecord(ability, whole).optional(),
    })
    .optional(),
  combat: z
    .strictObject({
      negativeLevels: whole.optional(),
      soulbreakerDrains: z
        .array(z.strictObject({ dueDay: whole, count: z.number().int().min(1).max(200) }))
        .max(200)
        .optional(),
      soulbreakerDay: whole.optional(),
      permanentLevelLoss: whole.optional(),
      afflictions: z.array(afflictionStateSchema).max(64).optional(),
      afflictionDay: whole.optional(),
      hitPoints: z
        .strictObject({
          maximum: whole.optional(),
          current: signed.optional(),
          temporary: whole.optional(),
          nonlethal: whole.optional(),
          stable: z.boolean().optional(),
          lastCareDay: whole.optional(),
          cursedWound: whole.optional(),
        })
        .optional(),
      readiedCounterspell: z
        .strictObject({ encounterId: z.uuid(), targetId: ref, readiedVersion: whole, round: whole })
        .optional(),
      concentration: z
        .strictObject({
          encounterId: z.uuid(),
          sourceId: ref,
          spellId: ref,
          level: z.number().int().min(0).max(9),
          lastMaintainedRound: whole,
          maximumRound: whole,
          modifier: signed,
        })
        .optional(),
      temporarySpellHp: z.strictObject({ encounterId: z.uuid(), expiresRound: whole }).optional(),
      hitDice: z.string().max(96).optional(),
      initiative: breakdown.optional(),
      armorClass: z
        .strictObject({
          armor: signed.optional(),
          shield: signed.optional(),
          dexterity: signed.optional(),
          size: signed.optional(),
          natural: signed.optional(),
          deflection: signed.optional(),
          dodge: signed.optional(),
          miscellaneous: signed.optional(),
          temporary: signed.optional(),
          touchOverride: signed.optional(),
          flatFootedOverride: signed.optional(),
        })
        .optional(),
      savingThrows: z
        .strictObject({
          fortitude: breakdown.optional(),
          reflex: breakdown.optional(),
          will: breakdown.optional(),
        })
        .optional(),
      armorCategory: z.enum(["none", "light", "medium", "heavy"]).optional(),
      baseAttackBonus: signed.optional(),
      grappleModifier: signed.optional(),
      meleeMisc: signed.optional(),
      rangedMisc: signed.optional(),
      attacks: z.array(attack).max(64).optional(),
      speed: z
        .strictObject({
          land: whole.optional(),
          fly: whole.optional(),
          swim: whole.optional(),
          climb: whole.optional(),
          burrow: whole.optional(),
          armored: whole.optional(),
          maneuverability: z.enum(["clumsy", "poor", "average", "good", "perfect"]).optional(),
        })
        .optional(),
      spaceFeet: z.number().min(0).max(10000).optional(),
      reachFeet: z.number().min(0).max(10000).optional(),
      damageReduction: z.array(text).max(32).optional(),
      physicalDamageReduction: z
        .array(
          z.strictObject({
            amount: whole,
            bypass: z.array(ref).max(8),
            match: z.enum(["any", "all"]),
          }),
        )
        .max(32)
        .optional(),
      energyResistance: z
        .array(z.strictObject({ typeId: ref, amount: whole }))
        .max(32)
        .optional(),
      spellResistance: whole.optional(),
      powerResistance: whole.optional(),
      immunities: z.array(ref).max(64).optional(),
      vulnerabilities: z.array(ref).max(64).optional(),
      senses: z
        .array(z.strictObject({ senseId: ref, rangeFeet: whole.optional() }))
        .max(32)
        .optional(),
    })
    .optional(),
  skillRulesMode: z.enum(["recorded", "core-class"]).optional(),
  skills: z
    .strictObject({
      modifiers: z
        .array(
          z.strictObject({
            skillId: ref,
            ability: ability.optional(),
            miscellaneous: signed.optional(),
            temporary: signed.optional(),
            armorCheckPenalty: signed.optional(),
            classSkill: z.boolean().optional(),
            trainedOnly: z.boolean().optional(),
            notes: text.optional(),
          }),
        )
        .max(128)
        .optional(),
      armorCheckPenalty: signed.optional(),
    })
    .optional(),
  // Absent or recorded preserves existing sheet totals; derived excludes feat bonuses from recorded modifiers.
  featContext: z
    .strictObject({
      spelltouchedEnabled: z.boolean().optional(),
      travel: z
        .strictObject({
          operationId: z.uuid(),
          spell: ref,
          familiarity: z.enum(["very", "studied", "casual", "once"]).optional(),
          rolls: z.array(whole).min(1).max(2),
          preferred: whole,
          outcomes: z
            .array(z.enum(["on-target", "off-target", "similar-area", "mishap"]))
            .max(2)
            .optional(),
          outcome: z.enum(["on-target", "off-target", "similar-area", "mishap"]).optional(),
          destination: ref.optional(),
        })
        .optional(),
      locationId: ref.optional(),
      tacticalObstacles: z
        .array(
          z.strictObject({
            id: ref,
            x: z.number().int().min(-10000).max(10000),
            y: z.number().int().min(-10000).max(10000),
            hardness: whole,
            hitPoints: whole,
          }),
        )
        .max(32)
        .optional(),
      tacticalPosition: z
        .strictObject({
          encounterId: z.uuid(),
          side: ref.optional(),
          x: z.number().int().min(-10000).max(10000),
          y: z.number().int().min(-10000).max(10000),
        })
        .optional(),
      tacticalMove: z
        .strictObject({
          encounterId: z.uuid(),
          version: whole,
          feet: whole,
          fiveFootStep: z.boolean(),
          direChargeTargetId: ref.optional(),
        })
        .optional(),
      diehardConscious: z.boolean().optional(),
      diehardAction: z.strictObject({ encounterId: z.uuid(), version: whole }).optional(),
      chargeDefense: z.strictObject({ encounterId: z.uuid(), expiresVersion: whole }).optional(),
      dexterousSaves: z
        .strictObject({
          encounterId: z.uuid(),
          round: whole,
          fortitude: z.boolean().optional(),
          will: z.boolean().optional(),
        })
        .optional(),
      arrowDeflection: z.strictObject({ encounterId: z.uuid(), round: whole }).optional(),
      movementReactions: z
        .strictObject({ encounterId: z.uuid(), round: whole, used: whole })
        .optional(),
      expertise: z
        .strictObject({ encounterId: z.uuid(), expiresVersion: whole, amount: whole })
        .optional(),
      immolation: z.strictObject({ encounterId: z.uuid(), expiresVersion: whole }).optional(),
      conductivity: z
        .strictObject({
          encounterId: z.uuid(),
          version: whole,
          damage: whole,
          operationId: z.uuid(),
        })
        .optional(),
      cloakDance: z
        .strictObject({
          encounterId: z.uuid(),
          expiresVersion: whole,
          percent: z.union([z.literal(20), z.literal(50)]),
        })
        .optional(),
      defensiveStanceActive: z
        .strictObject({ encounterId: z.uuid(), expiresVersion: whole, hpBonus: whole.optional() })
        .optional(),
      defensiveStanceDay: whole.optional(),
      bodyFuelRecoveryDay: whole.optional(),
      defensiveStanceUsed: whole.optional(),
      blindingSpeed: z
        .strictObject({
          day: whole,
          used: whole,
          active: z.strictObject({ encounterId: z.uuid(), expiresVersion: whole }).optional(),
        })
        .optional(),
      spellExposure: z.array(ref).max(64).optional(),
    })
    .optional(),
  featRulesMode: z.enum(["recorded", "derived"]).optional(),
  feats: z
    .array(
      z.strictObject({
        featId: ref,
        choice: label.optional(),
        sourceId: ref.optional(),
        notes: text.optional(),
      }),
    )
    .max(256)
    .optional(),
  features: z
    .array(
      z.strictObject({
        featureId: ref,
        specialAttack: z.boolean().optional(),
        specialSave: z
          .strictObject({
            dc: whole,
            kind: z.enum(["fortitude", "reflex", "will"]),
            effect: z
              .discriminatedUnion("kind", [
                z.strictObject({
                  kind: z.literal("damage"),
                  type: z.enum([
                    "acid",
                    "cold",
                    "electricity",
                    "fire",
                    "sonic",
                    "physical",
                    "untyped",
                  ]),
                  count: z.number().int().min(1).max(40),
                  sides: z.number().int().min(2).max(100),
                  halfOnSave: z.boolean(),
                }),
                z.strictObject({
                  kind: z.literal("condition"),
                  condition: z.enum([
                    "shaken",
                    "frightened",
                    "stunned",
                    "dazed",
                    "blinded",
                    "deafened",
                    "sickened",
                    "entangled",
                    "paralyzed",
                    "prone",
                  ]),
                  rounds: z.number().int().min(1).max(100),
                }),
              ])
              .optional(),
          })
          .optional(),
        sourceId: ref.optional(),
        category: z.enum([
          "racial",
          "class",
          "extraordinary",
          "supernatural",
          "spell-like",
          "psionic",
          "other",
        ]),
        uses: limitedUse.optional(),
        notes: text.optional(),
      }),
    )
    .max(256)
    .optional(),
  proficiencies: z
    .strictObject({
      weaponIds: z.array(ref).max(128).optional(),
      armorIds: z.array(ref).max(32).optional(),
      shieldIds: z.array(ref).max(32).optional(),
    })
    .optional(),
  equipment: z
    .strictObject({
      // Inventory quantities and coin balances are authoritative separate tables.
      equipped: z
        .array(z.strictObject({ slot: label, inventoryEntryId: ref }))
        .max(64)
        .optional(),
      carrying: z
        .strictObject({
          lightPounds: whole.optional(),
          mediumPounds: whole.optional(),
          heavyPounds: whole.optional(),
          liftPounds: whole.optional(),
          dragPounds: whole.optional(),
          carriedPounds: z.number().min(0).max(99_999_999).optional(),
          load: z.enum(["light", "medium", "heavy", "overloaded"]).optional(),
        })
        .optional(),
      itemUses: z
        .array(
          z.strictObject({
            inventoryEntryId: ref,
            charges: whole.optional(),
            maximumCharges: whole.optional(),
            notes: text.optional(),
            immovableRod: z
              .strictObject({
                encounterId: z.uuid(),
                x: z.number().int().min(-10000).max(10000),
                y: z.number().int().min(-10000).max(10000),
                heightFeet: whole,
                loadPounds: whole,
              })
              .optional(),
          }),
        )
        .max(128)
        .optional(),
    })
    .optional(),
  spellRulesMode: z.enum(["recorded", "core-class"]).optional(),
  spellcasting: z.array(casting).max(32).optional(),
  craftedConstructs: z
    .array(
      z.strictObject({
        inventoryEntryId: ref,
        itemId: ref,
        currentHp: whole,
        maximumHp: whole,
        lastEncounterId: z.uuid().optional(),
        lastActedVersion: whole.optional(),
        berserk: z.boolean().optional(),
        combatRounds: whole.optional(),
        hasteDay: whole.optional(),
        hasteUntilVersion: whole.optional(),
        dispelEncounterId: z.uuid().optional(),
        dispelRound: whole.optional(),
        slowedRounds: whole.optional(),
        immobilizedRounds: whole.optional(),
        temporaryHp: whole.optional(),
      }),
    )
    .max(128)
    .optional(),
  psionicItems: z
    .array(
      z.strictObject({
        inventoryEntryId: ref,
        itemId: ref,
        category: z.enum([
          "cognizance-crystal",
          "dorje",
          "psicrown",
          "arms-and-armor",
          "construct",
          "universal",
        ]),
        capacity: whole,
        remaining: whole,
        attunedMinute: whole.optional(),
        deviceLockedUntilMinute: whole.optional(),
      }),
    )
    .max(500)
    .optional(),
  psionics: z
    .strictObject({
      manifesterLevel: whole.optional(),
      ability: ability.optional(),
      maximumPowerPoints: whole.optional(),
      currentPowerPoints: whole.optional(),
      bonusPowerPoints: whole.optional(),
      psionicFocus: z.boolean().optional(),
      delayedPowers: z
        .array(
          z.strictObject({
            id: z.uuid(),
            powerId: ref,
            encounterId: z.uuid().optional(),
            releaseRound: whole,
            trigger: z.enum(["manual", "automatic"]),
            manifesterLevel: whole,
            points: whole,
            amount: whole,
            ability: ability.optional(),
          }),
        )
        .max(16)
        .optional(),
      temporaryPowerPoints: whole.optional(),
      temporaryPowerExpiry: z
        .strictObject({ encounterId: z.uuid(), expiresRound: whole })
        .optional(),
      disciplines: z.array(ref).max(32).optional(),
      powers: z
        .array(
          z.strictObject({
            powerId: ref,
            level: z.number().int().min(0).max(100),
            sourceId: ref.optional(),
            notes: text.optional(),
          }),
        )
        .max(512)
        .optional(),
    })
    .optional(),
  epic: z
    .strictObject({
      epicAttackBonus: signed.optional(),
      epicSaveBonus: signed.optional(),
      epicSpellSlots: whole.optional(),
      epicSpellIds: z.array(ref).max(128).optional(),
    })
    .optional(),
  divine: z
    .strictObject({
      rank: whole.optional(),
      salientAbilityIds: z.array(ref).max(128).optional(),
      domainIds: z.array(ref).max(32).optional(),
      portfolio: text.optional(),
    })
    .optional(),
  conditions: z
    .array(
      z.strictObject({
        conditionId: ref,
        managedCondition: z.boolean().optional(),
        sourceId: ref.optional(),
        roundsRemaining: whole.optional(),
        spellEncounterId: z.uuid().optional(),
        spellExpiresRound: whole.optional(),
        spellCasterLevel: whole.optional(),
        antipsionicDispel: z.literal(true).optional(),
        charmCasterId: ref.optional(),
        charmRemainingRounds: whole.optional(),
        spellModifier: z
          .strictObject({
            statistic: z.union([
              z.enum([
                "armorClass.normal",
                "armorClass.touch",
                "armorClass.flatFooted",
                "save.fortitude",
                "save.reflex",
                "save.will",
                "initiative",
                "attack.melee",
                "attack.ranged",
              ]),
              z.string().regex(/^skill\.[a-z][a-z0-9-]{0,95}$/),
            ]),
            type: z.enum([
              "armor",
              "shield",
              "natural",
              "deflection",
              "dodge",
              "resistance",
              "morale",
              "luck",
              "competence",
              "insight",
              "sacred",
              "profane",
              "untyped",
              "circumstance",
            ]),
            amount: signed,
          })
          .optional(),
        permanent: z.boolean().optional(),
        notes: text.optional(),
      }),
    )
    .max(64)
    .optional(),
  resources: z.array(limitedUse).max(128).optional(),
  planarAllies: z
    .array(
      z.strictObject({
        contractId: z.uuid(),
        creatureId: ref,
        creatureRevision: whole,
        quantity: z.number().int().min(1).max(3),
        task: z.string().max(240),
        term: z.enum(["minutes", "hours", "days"]),
        maximumDuration: whole,
        paymentGp: whole,
        experienceCost: whole,
        status: z.enum(["agreed", "completed", "departed", "died"]),
      }),
    )
    .max(20)
    .optional(),
  summonedCreatures: z
    .array(
      z.strictObject({
        summonId: z.uuid(),
        astral: z
          .strictObject({
            level: z.number().int().min(1).max(9),
            choices: z
              .array(z.strictObject({ menu: z.enum(["a", "b", "c"]), ability: ref }))
              .min(1)
              .max(9),
            boosted: z.boolean(),
            lastHealingRound: whole.optional(),
            position: z
              .strictObject({
                x: z.number().int().min(-10000).max(10000),
                y: z.number().int().min(-10000).max(10000),
              })
              .optional(),
            moveVersion: whole.optional(),
            automaticReactionVersion: whole.optional(),
            fullAttackVersion: whole.optional(),
            fiveFootStepVersion: whole.optional(),
            chargeVersion: whole.optional(),
            lastConcussionVersion: whole.optional(),
            smiteUsed: z.boolean().optional(),
            grappleTargetId: ref.optional(),
            lastEscapeVersion: whole.optional(),
          })
          .optional(),
        creatureId: ref,
        creatureRevision: whole,
        augmentation: z
          .strictObject({
            strength: whole,
            constitution: whole,
            bonusHp: whole,
            attackBonus: whole,
            damageBonus: whole,
          })
          .optional(),
        spellId: ref,
        encounterId: z.uuid(),
        expiresRound: whole,
        readyVersion: whole.optional(),
        spellLevel: whole.optional(),
        concentrationModifier: signed.optional(),
        hitPoints: whole.optional(),
        maximumHitPoints: whole.optional(),
        lastActedVersion: whole.optional(),
        quantity: z.number().int().min(1).max(10),
      }),
    )
    .max(20)
    .optional(),
  companions: z
    .array(
      z.strictObject({
        kind: z.enum([
          "animal-companion",
          "familiar",
          "special-mount",
          "cohort",
          "follower",
          "other",
        ]),
        name: label,
        characterId: ref.optional(),
        creatureId: ref.optional(),
        notes: text.optional(),
      }),
    )
    .max(128)
    .optional(),
  notes: text.optional(),
});
export type Dnd35CharacterDetails = z.infer<typeof dnd35CharacterDetailsSchema>;
