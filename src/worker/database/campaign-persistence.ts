import { validWearableSlots } from "@/shared/rules-engine/dnd35-feat-first-ten";
import { campaignSyncStateSchema, type CampaignSyncScope } from "@/shared/schemas/campaign-sync";
import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import {
  builtInRulesets,
  campaignSystemSchema,
  campaignWorldSchema,
  campaignWorldRecordSchema,
  characterSheetSchema,
  newBuiltInSheet,
  newCampaignSchema,
  newCharacterSchema,
  type CampaignSystem,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";
import {
  campaignRelease,
  characterRelease,
  requireReleaseFlags,
} from "@/worker/database/authorization-release";

const campaignMembership =
  " JOIN campaigns c ON c.id=? AND c.deleted_at IS NULL" +
  " JOIN campaign_members member ON member.campaign_id=c.id AND member.user_id=s.user_id AND member.joined_at<=?";
const memberScope = campaignMembership + " JOIN campaign_rulesets p ON p.campaign_id=c.id";
const ownerScope =
  memberScope +
  " JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.owner_id=s.user_id AND ch.deleted_at IS NULL";

type Pin = { system: CampaignSystem; rulesetVersion: number; sheetVersion: number };
type StoredSheet = Pin & {
  sheet: string;
  revision: number;
  savedAt: number;
  characterName: string;
};

export function createCampaignPersistenceStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");

  async function readSheet(
    token: string,
    campaignId: string,
    characterId: string,
    now: Date,
    includeName = false,
  ) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const row = await primary()
      .prepare(
        `SELECT p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion,
      sh.sheet,sh.revision,sh.saved_at AS savedAt,ch.name AS characterName` +
          authenticated +
          ownerScope +
          " JOIN character_sheets sh ON sh.character_id=ch.id" +
          eligible +
          requireReleaseFlags(characterRelease),
      )
      .bind(campaignId, args[1], characterId, ...args, ...characterRelease)
      .first<StoredSheet>();
    if (!row) return null;
    const { sheet, characterName, ...metadata } = row;
    return {
      ...metadata,
      ...(includeName ? { characterName } : {}),
      sheet: characterSheetSchema.parse(JSON.parse(sheet)),
    };
  }

  async function readSyncMarkerByHash(tokenHash: string, requested: CampaignSyncScope, now: Date) {
    const at = now.getTime();
    if (!/^[0-9a-f]{64}$/.test(tokenHash) || !Number.isSafeInteger(at) || at <= 0) return null;
    const args = [tokenHash, at, at, at] as const;
    const db = primary();
    // Never let a campaign member infer someone else's character changes.
    const row =
      requested.kind === "character"
        ? await db
            .prepare(
              "SELECT s.user_id AS viewer,sh.revision,sh.saved_at AS savedAt" +
                authenticated +
                ownerScope +
                " JOIN character_sheets sh ON sh.character_id=ch.id" +
                eligible +
                requireReleaseFlags(characterRelease),
            )
            .bind(requested.campaignId, at, requested.characterId, ...args, ...characterRelease)
            .first()
        : await db
            .prepare(
              "SELECT s.user_id AS viewer,c.updated_at AS updatedAt,c.owner_id=s.user_id AS owner," +
                " coalesce(w.revision,0) AS worldRevision,p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion" +
                authenticated +
                memberScope +
                " LEFT JOIN campaign_worlds w ON w.campaign_id=c.id" +
                eligible +
                requireReleaseFlags(campaignRelease),
            )
            .bind(requested.campaignId, at, ...args, ...campaignRelease)
            .first();
    if (!row) return null;
    const marker = await hashOpaqueAuthToken(JSON.stringify([1, requested, row]));
    return campaignSyncStateSchema.parse({ version: 1, marker });
  }

  return {
    async readSyncMarker(token: string, requested: CampaignSyncScope, now: Date) {
      const args = await sessionArgs(token, now);
      return args ? readSyncMarkerByHash(args[0], requested, now) : null;
    },
    readSyncMarkerByHash,

    async createCampaign(token: string, draft: unknown, now: Date) {
      const input = newCampaignSchema.safeParse(draft);
      const args = await sessionArgs(token, now);
      if (!input.success || !args) return null;
      const db = primary();
      const id = crypto.randomUUID();
      const { name, system, world } = input.data;
      const { rulesetVersion, sheetVersion } = builtInRulesets[system];
      const at = args[1];
      const [created] = await db.batch([
        db
          .prepare(
            "INSERT INTO campaigns(id,owner_id,name,created_at,updated_at) SELECT ?,s.user_id,?,?,?" +
              authenticated +
              eligible +
              requireReleaseFlags(campaignRelease),
          )
          .bind(id, name, at, at, ...args, ...campaignRelease),
        db
          .prepare(
            "INSERT INTO campaign_members(campaign_id,user_id,joined_at) SELECT id,owner_id,? FROM campaigns WHERE id=?",
          )
          .bind(at, id),
        db
          .prepare(
            "INSERT INTO campaign_rulesets(campaign_id,system,ruleset_version,sheet_version) SELECT id,?,?,? FROM campaigns WHERE id=?",
          )
          .bind(system, rulesetVersion, sheetVersion, id),
        ...(world
          ? [
              db
                .prepare(
                  "INSERT INTO campaign_worlds(campaign_id,name,premise,starting_location,updated_at) " +
                    "SELECT id,?,?,?,? FROM campaigns WHERE id=?",
                )
                .bind(world.name, world.premise, world.startingLocation, at, id),
            ]
          : []),
      ]);
      return created?.meta.changes === 1
        ? { id, name, system, rulesetVersion, sheetVersion }
        : null;
    },

    async readWorld(token: string, campaignId: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const row = await primary()
        .prepare(
          "SELECT w.name,w.premise,w.starting_location AS startingLocation,w.revision,c.owner_id=s.user_id AS canEdit" +
            authenticated +
            campaignMembership +
            " LEFT JOIN campaign_worlds w ON w.campaign_id=c.id" +
            eligible +
            requireReleaseFlags(campaignRelease),
        )
        .bind(campaignId, args[1], ...args, ...campaignRelease)
        .first<{
          name: string | null;
          premise: string | null;
          startingLocation: string | null;
          revision: number | null;
          canEdit: number;
        }>();
      if (!row) return null;
      const { canEdit, ...world } = row;
      return {
        canEdit: canEdit === 1,
        world: world.name !== null ? campaignWorldRecordSchema.parse(world) : null,
      };
    },

    async saveWorld(token: string, campaignId: string, revision: number, raw: unknown, now: Date) {
      const input = campaignWorldSchema.safeParse(raw);
      const args = await sessionArgs(token, now);
      if (
        !args ||
        !input.success ||
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        revision >= 2147483647
      )
        return null;
      const data = input.data;
      const saved = await primary()
        .prepare(
          "INSERT INTO campaign_worlds(campaign_id,name,premise,starting_location,revision,updated_at)" +
            " SELECT c.id,?,?,?,1,?" +
            authenticated +
            campaignMembership +
            eligible +
            requireReleaseFlags(campaignRelease) +
            " AND c.owner_id=s.user_id AND (?=0 OR EXISTS(SELECT 1 FROM campaign_worlds w WHERE w.campaign_id=c.id AND w.revision=?))" +
            " ON CONFLICT(campaign_id) DO UPDATE SET name=excluded.name,premise=excluded.premise,starting_location=excluded.starting_location," +
            " revision=campaign_worlds.revision+1,updated_at=excluded.updated_at WHERE campaign_worlds.revision=?" +
            " RETURNING name,premise,starting_location AS startingLocation,revision",
        )
        .bind(
          data.name,
          data.premise,
          data.startingLocation,
          args[1],
          campaignId,
          args[1],
          ...args,
          ...campaignRelease,
          revision,
          revision,
          revision,
        )
        .first();
      return saved ? campaignWorldRecordSchema.parse(saved) : null;
    },

    async ruleset(token: string, campaignId: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      return primary()
        .prepare(
          "SELECT p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion" +
            authenticated +
            memberScope +
            eligible +
            requireReleaseFlags(campaignRelease),
        )
        .bind(campaignId, args[1], ...args, ...campaignRelease)
        .first<Pin>();
    },

    async createCharacter(token: string, campaignId: string, draft: unknown, now: Date) {
      const input = newCharacterSchema.safeParse(draft);
      const args = await sessionArgs(token, now);
      if (!input.success || !args) return null;
      const { name } = input.data;
      const at = args[1];
      const db = primary();
      const pin = await db
        .prepare(
          "SELECT p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion" +
            authenticated +
            memberScope +
            eligible +
            requireReleaseFlags(characterRelease),
        )
        .bind(campaignId, at, ...args, ...characterRelease)
        .first<Pin>();
      if (!pin || !campaignSystemSchema.safeParse(pin.system).success) return null;
      const sheet = newBuiltInSheet(pin.system);
      if (
        sheet.sheetVersion !== pin.sheetVersion ||
        builtInRulesets[pin.system].rulesetVersion !== pin.rulesetVersion
      )
        return null;
      const id = crypto.randomUUID();
      const [created] = await db.batch([
        db
          .prepare(
            "INSERT INTO characters(id,campaign_id,owner_id,name,created_at,updated_at)" +
              " SELECT ?,c.id,s.user_id,?,?,?" +
              authenticated +
              memberScope +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND p.system=? AND p.ruleset_version=? AND p.sheet_version=?",
          )
          .bind(
            id,
            name,
            at,
            at,
            campaignId,
            at,
            ...args,
            ...characterRelease,
            pin.system,
            pin.rulesetVersion,
            pin.sheetVersion,
          ),
        db
          .prepare(
            "INSERT INTO character_sheets(character_id,sheet,revision,saved_at) SELECT id,?,1,? FROM characters WHERE id=?",
          )
          .bind(JSON.stringify(sheet), at, id),
      ]);
      return created?.meta.changes === 1
        ? { id, name, campaignId, ...pin, sheet, revision: 1, savedAt: at }
        : null;
    },

    readSheet,

    async saveSheet(
      token: string,
      campaignId: string,
      characterId: string,
      revision: number,
      raw: unknown,
      now: Date,
    ) {
      const parsed = characterSheetSchema.safeParse(raw);
      const args = await sessionArgs(token, now);
      if (!parsed.success || !Number.isSafeInteger(revision) || revision < 1)
        return { state: "invalid" } as const;
      if (!args) return { state: "missing" } as const;
      let sheet: CharacterSheet = parsed.data;
      // Legacy version-1 clients may omit the additive record fields. Preserve
      // them only from the same authorized revision; the UPDATE below still
      // performs its own atomic ownership and revision comparison.
      if (sheet.system === "dnd-3.5" && sheet.details === undefined) {
        const previous = await readSheet(token, campaignId, characterId, now);
        if (!previous) return { state: "missing" } as const;
        if (previous.revision !== revision) return { state: "conflict" } as const;
        if (previous.sheet.system === "dnd-3.5" && previous.sheet.details !== undefined) {
          const merged = characterSheetSchema.safeParse({
            ...sheet,
            details: previous.sheet.details,
          });
          if (!merged.success) return { state: "invalid" } as const;
          sheet = merged.data;
        }
      }
      // In strict casting mode, ordinary sheet edits cannot forge a recovery
      // grant, change the last reset day, or replenish allocated/expended slots.
      if (sheet.system === "dnd-3.5") {
        const previous = await readSheet(token, campaignId, characterId, now);
        if (!previous) return { state: "missing" } as const;
        if (previous.revision !== revision) return { state: "conflict" } as const;
        if (previous.sheet.system === "dnd-3.5") {
          const old = previous.sheet.details,
            next = sheet.details;
          if (
            !validWearableSlots(sheet) ||
            JSON.stringify(
              old?.features?.filter((x) => x.sourceId === "dm-confirmed-special-attack") ?? [],
            ) !==
              JSON.stringify(
                next?.features?.filter((x) => x.sourceId === "dm-confirmed-special-attack") ?? [],
              ) ||
            JSON.stringify(old?.abilities?.burn) !== JSON.stringify(next?.abilities?.burn) ||
            JSON.stringify(old?.alchemicalEffects) !== JSON.stringify(next?.alchemicalEffects) ||
            JSON.stringify(old?.augmentedAlchemyItems) !==
              JSON.stringify(next?.augmentedAlchemyItems) ||
            JSON.stringify(old?.feats?.filter((x) => x.sourceId === "dm-confirmed-feat") ?? []) !==
              JSON.stringify(
                next?.feats?.filter((x) => x.sourceId === "dm-confirmed-feat") ?? [],
              ) ||
            JSON.stringify(old?.featContext) !== JSON.stringify(next?.featContext)
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.druid) !== JSON.stringify(next?.druid) ||
            (old?.druid &&
              JSON.stringify(old.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels)) ||
            (old?.druid &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.identity?.deity !== next?.identity?.deity ||
                (old.druid.shape &&
                  (JSON.stringify(previous.sheet.abilityScores) !==
                    JSON.stringify(sheet.abilityScores) ||
                    JSON.stringify(old.combat?.armorClass) !==
                      JSON.stringify(next?.combat?.armorClass) ||
                    JSON.stringify(old.combat?.attacks) !== JSON.stringify(next?.combat?.attacks) ||
                    old.identity?.size !== next?.identity?.size ||
                    JSON.stringify(old.combat?.speed) !== JSON.stringify(next?.combat?.speed))) ||
                JSON.stringify(
                  old.feats?.filter(
                    (f) =>
                      f.sourceId === "druid" ||
                      ["natural-spell", "srd35-feat-natural-spell"].includes(f.featId),
                  ),
                ) !==
                  JSON.stringify(
                    next?.feats?.filter(
                      (f) =>
                        f.sourceId === "druid" ||
                        ["natural-spell", "srd35-feat-natural-spell"].includes(f.featId),
                    ),
                  ) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows) ||
                JSON.stringify(old.spellcasting) !== JSON.stringify(next?.spellcasting)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.paladin) !== JSON.stringify(next?.paladin) ||
            JSON.stringify(old?.paladinMountCommand) !==
              JSON.stringify(next?.paladinMountCommand) ||
            JSON.stringify(old?.paladinCourage) !== JSON.stringify(next?.paladinCourage) ||
            (old?.paladin &&
              JSON.stringify(old.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels)) ||
            (old?.paladin &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.identity?.creatureTypeId !== next?.identity?.creatureTypeId ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "paladin")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "paladin")) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows) ||
                JSON.stringify(old.spellcasting) !== JSON.stringify(next?.spellcasting)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.sorcerer) !== JSON.stringify(next?.sorcerer) ||
            (old?.sorcerer &&
              JSON.stringify(old.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels)) ||
            (old?.sorcerer &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.identity?.creatureTypeId !== next?.identity?.creatureTypeId ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "sorcerer")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "sorcerer")) ||
                JSON.stringify(old.proficiencies) !== JSON.stringify(next?.proficiencies) ||
                JSON.stringify(old.combat?.attacks) !== JSON.stringify(next?.combat?.attacks) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows) ||
                JSON.stringify(old.spellcasting) !== JSON.stringify(next?.spellcasting)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.wizard) !== JSON.stringify(next?.wizard) ||
            (old?.wizard &&
              JSON.stringify(old.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels)) ||
            (old?.wizard &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.identity?.creatureTypeId !== next?.identity?.creatureTypeId ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "wizard")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "wizard")) ||
                JSON.stringify(old.proficiencies) !== JSON.stringify(next?.proficiencies) ||
                JSON.stringify(old.combat?.attacks) !== JSON.stringify(next?.combat?.attacks) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows) ||
                JSON.stringify(old.spellcasting) !== JSON.stringify(next?.spellcasting)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.soulknife) !== JSON.stringify(next?.soulknife) ||
            (old?.soulknife &&
              (JSON.stringify(old.psionics) !== JSON.stringify(next?.psionics) ||
                previous.sheet.experience !== sheet.experience ||
                JSON.stringify(old.advancement?.classLevels) !==
                  JSON.stringify(next?.advancement?.classLevels) ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "soulknife")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "soulknife")) ||
                JSON.stringify(old.proficiencies) !== JSON.stringify(next?.proficiencies) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.wilder) !== JSON.stringify(next?.wilder) ||
            (old?.wilder &&
              (JSON.stringify(old.psionics) !== JSON.stringify(next?.psionics) ||
                previous.sheet.experience !== sheet.experience ||
                JSON.stringify(old.advancement?.classLevels) !==
                  JSON.stringify(next?.advancement?.classLevels) ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "wilder")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "wilder")) ||
                JSON.stringify(old.proficiencies) !== JSON.stringify(next?.proficiencies) ||
                JSON.stringify(old.combat?.attacks) !== JSON.stringify(next?.combat?.attacks) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.psychicWarrior) !== JSON.stringify(next?.psychicWarrior) ||
            (old?.psychicWarrior &&
              (JSON.stringify(old.psionics) !== JSON.stringify(next?.psionics) ||
                previous.sheet.experience !== sheet.experience ||
                JSON.stringify(old.advancement?.classLevels) !==
                  JSON.stringify(next?.advancement?.classLevels) ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "psychic-warrior")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "psychic-warrior")) ||
                JSON.stringify(old.proficiencies) !== JSON.stringify(next?.proficiencies) ||
                JSON.stringify(old.combat?.attacks) !== JSON.stringify(next?.combat?.attacks) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.psion) !== JSON.stringify(next?.psion) ||
            (old?.psion &&
              (JSON.stringify(old.psionics) !== JSON.stringify(next?.psionics) ||
                previous.sheet.experience !== sheet.experience ||
                JSON.stringify(old.advancement?.classLevels) !==
                  JSON.stringify(next?.advancement?.classLevels) ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "psion")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "psion")) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.fighter) !== JSON.stringify(next?.fighter) ||
            (old?.fighter &&
              JSON.stringify(old.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels)) ||
            (old?.fighter &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.identity?.creatureTypeId !== next?.identity?.creatureTypeId ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "fighter")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "fighter")) ||
                JSON.stringify(old.proficiencies) !== JSON.stringify(next?.proficiencies) ||
                JSON.stringify(old.combat?.attacks) !== JSON.stringify(next?.combat?.attacks) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows) ||
                JSON.stringify(old.spellcasting) !== JSON.stringify(next?.spellcasting)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.ranger) !== JSON.stringify(next?.ranger) ||
            (old?.ranger &&
              JSON.stringify(old.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels)) ||
            (old?.ranger &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.identity?.creatureTypeId !== next?.identity?.creatureTypeId ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "ranger")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "ranger")) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows) ||
                JSON.stringify(old.spellcasting) !== JSON.stringify(next?.spellcasting)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.monk) !== JSON.stringify(next?.monk) ||
            (old?.monk &&
              JSON.stringify(old.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels)) ||
            (old?.monk &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.identity?.creatureTypeId !== next?.identity?.creatureTypeId ||
                JSON.stringify(old.feats?.filter((f) => f.sourceId === "monk")) !==
                  JSON.stringify(next?.feats?.filter((f) => f.sourceId === "monk")) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows) ||
                JSON.stringify(old.spellcasting) !== JSON.stringify(next?.spellcasting)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.cleric) !== JSON.stringify(next?.cleric) ||
            JSON.stringify(old?.divineWard) !== JSON.stringify(next?.divineWard) ||
            JSON.stringify(old?.clericBolster) !== JSON.stringify(next?.clericBolster) ||
            (old?.cleric &&
              JSON.stringify(old.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels)) ||
            (old?.cleric &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.identity?.deity !== next?.identity?.deity ||
                JSON.stringify(
                  old.feats?.filter(
                    (f) =>
                      f.sourceId === "cleric" ||
                      ["extra-turning", "srd35-feat-extra-turning"].includes(f.featId),
                  ),
                ) !==
                  JSON.stringify(
                    next?.feats?.filter(
                      (f) =>
                        f.sourceId === "cleric" ||
                        ["extra-turning", "srd35-feat-extra-turning"].includes(f.featId),
                    ),
                  ) ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows) ||
                JSON.stringify(old.spellcasting) !== JSON.stringify(next?.spellcasting)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.bard) !== JSON.stringify(next?.bard) ||
            JSON.stringify(old?.bardEffects ?? []) !== JSON.stringify(next?.bardEffects ?? []) ||
            JSON.stringify(old?.bardFascinationImmunity ?? []) !==
              JSON.stringify(next?.bardFascinationImmunity ?? []) ||
            JSON.stringify(
              old?.advancement?.classLevels?.filter((c) => c.classId === "bard") ?? [],
            ) !==
              JSON.stringify(
                next?.advancement?.classLevels?.filter((c) => c.classId === "bard") ?? [],
              ) ||
            (old?.bard &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows) ||
                JSON.stringify(old.spellcasting) !== JSON.stringify(next?.spellcasting)))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.barbarian) !== JSON.stringify(next?.barbarian) ||
            JSON.stringify(
              old?.advancement?.classLevels?.filter((c) => c.classId === "barbarian") ?? [],
            ) !==
              JSON.stringify(
                next?.advancement?.classLevels?.filter((c) => c.classId === "barbarian") ?? [],
              ) ||
            (old?.barbarian &&
              (previous.sheet.experience !== sheet.experience ||
                old.identity?.alignment !== next?.identity?.alignment ||
                old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
                old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
                JSON.stringify(old.combat?.savingThrows) !==
                  JSON.stringify(next?.combat?.savingThrows)))
          )
            return { state: "invalid" } as const;
          if (
            old?.artificer &&
            (previous.sheet.experience !== sheet.experience ||
              old.combat?.hitPoints?.maximum !== next?.combat?.hitPoints?.maximum ||
              old.combat?.baseAttackBonus !== next?.combat?.baseAttackBonus ||
              ((old.artificer.sockets?.length ?? 0) > 0 &&
                JSON.stringify(old.equipment?.equipped ?? []) !==
                  JSON.stringify(next?.equipment?.equipped ?? [])) ||
              JSON.stringify(old.features?.filter((f) => f.sourceId === "ec-artificer") ?? []) !==
                JSON.stringify(
                  next?.features?.filter((f) => f.sourceId === "ec-artificer") ?? [],
                ) ||
              JSON.stringify(old.feats?.filter((f) => f.sourceId === "ec-artificer") ?? []) !==
                JSON.stringify(next?.feats?.filter((f) => f.sourceId === "ec-artificer") ?? []) ||
              JSON.stringify(old.combat?.savingThrows) !==
                JSON.stringify(next?.combat?.savingThrows) ||
              JSON.stringify(old.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels))
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.artificer) !== JSON.stringify(next?.artificer) ||
            JSON.stringify(old?.feats?.filter((f) => f.sourceId === "ec-artificer") ?? []) !==
              JSON.stringify(next?.feats?.filter((f) => f.sourceId === "ec-artificer") ?? []) ||
            JSON.stringify(
              old?.advancement?.classLevels?.filter((c) => c.classId === "ec-artificer") ?? [],
            ) !==
              JSON.stringify(
                next?.advancement?.classLevels?.filter((c) => c.classId === "ec-artificer") ?? [],
              ) ||
            JSON.stringify(
              old?.spellcasting?.filter((s) => s.sourceId === "ec-artificer") ?? [],
            ) !==
              JSON.stringify(next?.spellcasting?.filter((s) => s.sourceId === "ec-artificer") ?? [])
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.magicCraftProjects) !== JSON.stringify(next?.magicCraftProjects) ||
            JSON.stringify(old?.psionicItems) !== JSON.stringify(next?.psionicItems) ||
            JSON.stringify(old?.craftedConstructs) !== JSON.stringify(next?.craftedConstructs) ||
            old?.magicCraftLastDay !== next?.magicCraftLastDay ||
            JSON.stringify(old?.wondrousEnchantments ?? []) !==
              JSON.stringify(next?.wondrousEnchantments ?? []) ||
            JSON.stringify(old?.mundaneCraftProjects) !== JSON.stringify(next?.mundaneCraftProjects)
          )
            return { state: "invalid" } as const;
          if (JSON.stringify(old?.planarAllies) !== JSON.stringify(next?.planarAllies))
            return { state: "invalid" } as const;
          if (JSON.stringify(old?.summonedCreatures) !== JSON.stringify(next?.summonedCreatures))
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.combat?.readiedCounterspell) !==
            JSON.stringify(next?.combat?.readiedCounterspell)
          )
            return { state: "invalid" } as const;
          if (JSON.stringify(old?.conditions ?? []) !== JSON.stringify(next?.conditions ?? []))
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.equipment?.itemUses ?? []) !==
            JSON.stringify(next?.equipment?.itemUses ?? [])
          )
            return { state: "invalid" } as const;
          if (
            JSON.stringify(old?.weaponDamage) !== JSON.stringify(next?.weaponDamage) ||
            old?.combat?.hitPoints?.cursedWound !== next?.combat?.hitPoints?.cursedWound ||
            JSON.stringify(old?.weaponPropertyUses) !== JSON.stringify(next?.weaponPropertyUses) ||
            JSON.stringify(old?.defendingWeapon) !== JSON.stringify(next?.defendingWeapon) ||
            JSON.stringify(old?.psionics?.delayedPowers) !==
              JSON.stringify(next?.psionics?.delayedPowers) ||
            old?.psionics?.temporaryPowerPoints !== next?.psionics?.temporaryPowerPoints ||
            JSON.stringify(old?.psionics?.temporaryPowerExpiry) !==
              JSON.stringify(next?.psionics?.temporaryPowerExpiry)
          )
            return { state: "invalid" } as const;
          if (old?.psionics?.psionicFocus !== next?.psionics?.psionicFocus)
            return { state: "invalid" } as const;
          if (old?.skillRulesMode === "core-class" || next?.skillRulesMode === "core-class") {
            if (JSON.stringify(old?.psionics) !== JSON.stringify(next?.psionics))
              return { state: "invalid" } as const;
            if (
              old?.skillRulesMode !== next?.skillRulesMode ||
              JSON.stringify(previous.sheet.skillRankHalves) !==
                JSON.stringify(sheet.skillRankHalves) ||
              old?.advancement?.unspentSkillPoints !== next?.advancement?.unspentSkillPoints ||
              old?.advancement?.skillAllocationLevel !== next?.advancement?.skillAllocationLevel ||
              old?.advancement?.skillAllocationClassId !==
                next?.advancement?.skillAllocationClassId ||
              JSON.stringify(old?.identity?.languages ?? []) !==
                JSON.stringify(next?.identity?.languages ?? []) ||
              JSON.stringify(old?.advancement?.classLevels) !==
                JSON.stringify(next?.advancement?.classLevels)
            )
              return { state: "invalid" } as const;
          }
          if (
            JSON.stringify(old?.combat?.afflictions ?? []) !==
              JSON.stringify(next?.combat?.afflictions ?? []) ||
            old?.combat?.afflictionDay !== next?.combat?.afflictionDay ||
            (old?.combat?.afflictions !== undefined &&
              JSON.stringify(old?.abilities?.damage ?? {}) !==
                JSON.stringify(next?.abilities?.damage ?? {})) ||
            old?.combat?.hitPoints?.stable !== next?.combat?.hitPoints?.stable ||
            old?.combat?.hitPoints?.lastCareDay !== next?.combat?.hitPoints?.lastCareDay ||
            JSON.stringify(old?.combat?.soulbreakerDrains) !==
              JSON.stringify(next?.combat?.soulbreakerDrains) ||
            old?.combat?.soulbreakerDay !== next?.combat?.soulbreakerDay ||
            old?.combat?.permanentLevelLoss !== next?.combat?.permanentLevelLoss ||
            old?.combat?.negativeLevels !== next?.combat?.negativeLevels
          )
            return { state: "invalid" } as const;
          const oldCore = old?.spellRulesMode === "core-class",
            nextCore = next?.spellRulesMode === "core-class";
          if (oldCore || nextCore) {
            const shape = (d: typeof next) =>
              (d?.spellcasting ?? []).map((s) => ({
                sourceId: s.sourceId,
                specialization: s.specialization,
                conversion: s.conversion,
                prohibitedSchools: s.prohibitedSchools ?? [],
                wizardKnown:
                  s.sourceId === "wizard"
                    ? Array.from(
                        new Set(
                          (s.spells ?? [])
                            .filter((x) => x.known)
                            .map((x) => x.spellId + "@" + x.level),
                        ),
                      ).sort()
                    : [],
                lastPreparationDay: s.lastPreparationDay,
                preparationAuthorizedDay: s.preparationAuthorizedDay,
                slots: s.slots ?? [],
                spells: (s.spells ?? []).filter(
                  (x) =>
                    x.prepared !== undefined ||
                    x.expended !== undefined ||
                    x.slotLevel !== undefined,
                ),
              }));
            const trusted = shape(oldCore ? old : undefined),
              desired = shape(next);
            if (oldCore && !nextCore) return { state: "invalid" } as const;
            for (const source of desired) {
              const prior = trusted.find((x) => x.sourceId === source.sourceId);
              if (
                prior
                  ? JSON.stringify(prior) !== JSON.stringify(source)
                  : source.lastPreparationDay !== undefined ||
                    source.preparationAuthorizedDay !== undefined ||
                    source.slots.length ||
                    source.spells.length ||
                    source.wizardKnown.length
              )
                return { state: "invalid" } as const;
            }
            if (trusted.some((x) => !desired.some((y) => y.sourceId === x.sourceId)))
              return { state: "invalid" } as const;
          }
        }
      }
      const db = primary();
      const [saved] = await db.batch([
        db
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(" +
              "SELECT 1" +
              authenticated +
              ownerScope +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND p.system=? AND p.sheet_version=? AND p.ruleset_version=?)",
          )
          .bind(
            JSON.stringify(sheet),
            args[1],
            characterId,
            revision,
            campaignId,
            args[1],
            characterId,
            ...args,
            ...characterRelease,
            sheet.system,
            sheet.sheetVersion,
            builtInRulesets[sheet.system].rulesetVersion,
          ),
      ]);
      if (saved?.meta.changes === 1)
        return { state: "saved", sheet, revision: revision + 1, savedAt: args[1] } as const;
      const current = await readSheet(token, campaignId, characterId, now);
      if (!current) return { state: "missing" } as const;
      return {
        state:
          current.system !== sheet.system || current.sheetVersion !== sheet.sheetVersion
            ? "invalid"
            : "conflict",
      } as const;
    },
  };
}
