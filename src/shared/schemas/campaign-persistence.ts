import { z } from "zod";
import { dnd35CharacterDetailsSchema } from "./dnd35-character-details";

export enum CampaignSystem {
  Dnd35 = "dnd-3.5",
  Pathfinder2eRemaster = "pathfinder-2e-remaster",
}

export const campaignSystemSchema = z.enum(CampaignSystem);
export const builtInRulesets = {
  [CampaignSystem.Dnd35]: { label: "D&D 3.5", rulesetVersion: 1, sheetVersion: 1 },
  [CampaignSystem.Pathfinder2eRemaster]: {
    label: "Pathfinder 2e Remaster",
    rulesetVersion: 1,
    sheetVersion: 1,
  },
} as const;

const abilityKeys = z.enum(["str", "dex", "con", "int", "wis", "cha"]);
const entryId = z
  .string()
  .max(96)
  .regex(/^[a-z0-9][a-z0-9._-]*$/);
const nonnegative = z.number().int().min(0).max(99_999_999);
const title = z.string().trim().min(1).max(100);
export const campaignWorldSchema = z.strictObject({
  name: title,
  premise: z.string().trim().max(2000),
  startingLocation: z.string().trim().max(160),
});
export type CampaignWorldDraft = z.infer<typeof campaignWorldSchema>;
export const campaignWorldRecordSchema = campaignWorldSchema.extend({
  revision: z.number().int().min(1).max(2147483647),
});
export const campaignWorldViewSchema = z.strictObject({
  canEdit: z.boolean(),
  world: campaignWorldRecordSchema.nullable(),
});
export const newCampaignSchema = z.strictObject({
  name: title,
  system: campaignSystemSchema,
  world: campaignWorldSchema.optional(),
});
export const newCharacterSchema = z.strictObject({ name: title });

const dnd35 = z.strictObject({
  system: z.literal(CampaignSystem.Dnd35),
  sheetVersion: z.literal(1),
  abilityScores: z.record(abilityKeys, z.number().int().min(0).max(100)),
  experience: nonnegative,
  details: dnd35CharacterDetailsSchema.optional(),
  // Integer half-rank units avoid fractional drift.
  skillRankHalves: z
    .array(z.strictObject({ skillId: entryId, halves: z.number().int().min(0).max(500) }))
    .max(128),
});
const pathfinder2e = z.strictObject({
  system: z.literal(CampaignSystem.Pathfinder2eRemaster),
  sheetVersion: z.literal(1),
  abilityModifiers: z.record(abilityKeys, z.number().int().min(-20).max(50)),
  experience: nonnegative,
  ancestryId: entryId.nullable(),
  heritageId: entryId.nullable(),
  proficiencies: z
    .array(
      z.strictObject({
        skillId: entryId,
        rank: z.enum(["untrained", "trained", "expert", "master", "legendary"]),
      }),
    )
    .max(128),
});

export const characterSheetSchema = z
  .discriminatedUnion("system", [dnd35, pathfinder2e])
  .superRefine((sheet, context) => {
    const skills =
      sheet.system === CampaignSystem.Dnd35 ? sheet.skillRankHalves : sheet.proficiencies;
    if (Array.from(JSON.stringify(sheet)).length > 24000) {
      context.addIssue({ code: "custom", message: "Character record exceeds the storage limit" });
    }
    if (new Set(skills.map((entry) => entry.skillId)).size !== skills.length) {
      context.addIssue({ code: "custom", message: "Duplicate skill entry" });
    }
  });
export type CharacterSheet = z.infer<typeof characterSheetSchema>;

export function newBuiltInSheet(system: CampaignSystem): CharacterSheet {
  const scores = (value: number) => ({
    str: value,
    dex: value,
    con: value,
    int: value,
    wis: value,
    cha: value,
  });
  switch (system) {
    case CampaignSystem.Dnd35:
      return {
        system,
        sheetVersion: 1,
        abilityScores: scores(10),
        experience: 0,
        skillRankHalves: [],
      };
    case CampaignSystem.Pathfinder2eRemaster:
      return {
        system,
        sheetVersion: 1,
        abilityModifiers: scores(0),
        experience: 0,
        ancestryId: null,
        heritageId: null,
        proficiencies: [],
      };
  }
}

export const grantCampaignExperienceSchema = z.strictObject({
  operationId: z.uuid(),
  characterId: z
    .string()
    .max(128)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  amount: z.number().int().min(1).max(99_999_999),
});

export const campaignCoinSchema = z.enum(["cp", "sp", "gp", "pp"]);
const rewardTarget = grantCampaignExperienceSchema.omit({ amount: true });
export const grantCampaignItemSchema = rewardTarget.extend({
  itemId: z
    .string()
    .max(128)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  amount: z.number().int().min(1).max(10_000),
});
export const grantCampaignCurrencySchema = rewardTarget.extend({
  denomination: campaignCoinSchema,
  amount: z.number().int().min(1).max(1_000_000),
});

const progressTitle = z.string().trim().min(1).max(100);
const progressRevision = z.number().int().nonnegative();
export const questStatusSchema = z.enum(["open", "in-progress", "completed", "failed"]);
export const encounterStatusSchema = z.enum(["planned", "active", "completed"]);
export const npcAttitudeSchema = z.enum([
  "hostile",
  "unfriendly",
  "indifferent",
  "friendly",
  "helpful",
]);
export const skillWorldRecordSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("npc"),
    id: z.uuid(),
    title: progressTitle,
    attitude: npcAttitudeSchema,
  }),
  z.strictObject({
    kind: z.literal("obstacle"),
    id: z.uuid(),
    title: progressTitle,
    obstacle: z.enum(["lock", "trap", "secret-door"]),
    difficulty: z.number().int().min(0).max(100),
    state: z.enum(["hidden", "found", "open", "disabled", "triggered"]),
  }),
  z.strictObject({
    kind: z.literal("craft"),
    id: z.uuid(),
    title: progressTitle,
    characterId: z.string().min(1).max(128),
    skillId: z.string().min(1).max(96),
    itemId: z.string().min(1).max(128),
    itemRevision: z.number().int().positive(),
    priceCopper: z.number().int().min(1).max(99_999_999),
    difficulty: z.number().int().min(1).max(100),
    progressCopper: z.number().int().nonnegative(),
    materialsPaid: z.boolean(),
    lastWorkedDay: z.number().int().nonnegative().optional(),
    status: z.enum(["active", "completed"]),
  }),
  z.strictObject({
    kind: z.literal("journey"),
    id: z.uuid(),
    title: progressTitle,
    characterId: z.string().min(1).max(128),
    distanceFeet: z.number().int().min(0).max(99_999_999),
    status: z.enum(["active", "completed"]),
  }),
]);
export const campaignProgressDocumentSchema = z.strictObject({
  skillWorld: z
    .array(skillWorldRecordSchema)
    .max(100)
    .refine(
      (rows) => new Set(rows.map((r) => r.id)).size === rows.length,
      "Duplicate skill world record",
    )
    .optional(),
  quests: z
    .array(z.strictObject({ id: z.uuid(), title: progressTitle, status: questStatusSchema }))
    .max(50)
    .refine(
      (rows) => new Set(rows.map((row) => row.id)).size === rows.length,
      "Duplicate quest ID",
    ),
  encounters: z
    .array(
      z.strictObject({
        id: z.uuid(),
        title: progressTitle,
        status: encounterStatusSchema,
        round: z.number().int().min(1).max(999),
      }),
    )
    .max(50)
    .refine(
      (rows) => new Set(rows.map((row) => row.id)).size === rows.length,
      "Duplicate encounter ID",
    ),
});
export const campaignProgressSchema = z.strictObject({
  revision: progressRevision,
  document: campaignProgressDocumentSchema,
});

export const campaignCheckpointKindSchema = z.enum(["manual", "automatic", "safety"]);
export const newCampaignCheckpointSchema = z.strictObject({
  checkpointId: z.uuid(),
  name: z.string().trim().min(1).max(100),
});
export const campaignCheckpointSummarySchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  kind: campaignCheckpointKindSchema,
  pinned: z.boolean(),
  eventSequence: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
});

export const campaignCheckpointPreviewSchema = z.strictObject({
  checkpoint: campaignCheckpointSummarySchema,
  stateFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  changes: z.strictObject({
    characterSheets: z.number().int().nonnegative(),
    inventories: z.number().int().nonnegative(),
    coinPurses: z.number().int().nonnegative(),
    quests: z.number().int().nonnegative().nullable(),
    encounters: z.number().int().nonnegative().nullable(),
    checkpointOnlyCharacters: z.number().int().nonnegative(),
    currentOnlyCharacters: z.number().int().nonnegative(),
    laterJournalEntries: z.number().int().nonnegative(),
  }),
});

export const campaignEquipmentPageSchema = z.strictObject({
  system: campaignSystemSchema,
  rulesetVersion: z.number().int().positive(),
  items: z
    .array(
      z.strictObject({
        id: z.string(),
        name: z.string(),
        sourceKey: z.string(),
      }),
    )
    .max(50),
  next: z.string().nullable(),
});

export const campaignRewardTargetsSchema = z.strictObject({
  items: z.array(z.strictObject({ id: z.string(), name: z.string() })).max(50),
  next: z.string().nullable(),
});
export const campaignJournalPageSchema = z.object({
  events: z
    .array(
      z.object({
        operationId: z.uuid(),
        sequence: z.number().int().positive(),
        kind: z.enum(["grant-experience", "grant-item", "grant-currency"]),
        recipientName: z.string().nullable(),
        itemName: z.string().nullable(),
        amount: z.number().int().positive(),
        denomination: campaignCoinSchema.nullable(),
        onCurrentTimeline: z.boolean(),
        recordedAt: z.number().int().nonnegative(),
      }),
    )
    .max(50),
  next: z.number().int().positive().nullable(),
});
