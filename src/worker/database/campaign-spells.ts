import { characterSheetSchema, CampaignSystem } from "@/shared/schemas/campaign-persistence";
import {
  concentrationCommandSchema,
  concentrationResultSchema,
  spellCastSchema,
  spellCastResultSchema,
  spellAreaCastSchema,
  spellAreaCastResultSchema,
} from "@/shared/schemas/spell-actions";
import { campaignSpellEngine, castSpellArea } from "@/shared/rules-engine/spell-engine";
import { createD20CatalogStore } from "./d20-catalog";
import { authenticated, eligible, sessionArgs } from "./authorization";
import { characterRelease, requireReleaseFlags } from "./authorization-release";
import { secureDie } from "./campaign-combat";
import { campaignMemoryDraftSchema } from "@/shared/schemas/campaign-memory";
import { memoryFingerprint } from "./campaign-memory";
const branch =
  "coalesce((SELECT max(branch) FROM campaign_memory_restores WHERE campaign_id=c.id),0)";
const scope =
  authenticated +
  " JOIN campaigns c ON c.id=? AND c.owner_id=s.user_id AND c.deleted_at IS NULL JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?";
const pair =
  " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members am ON am.campaign_id=c.id AND am.user_id=caster.owner_id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id JOIN d20_catalog_entities def ON def.system=p.system AND def.ruleset_version=p.ruleset_version AND def.sheet_version=p.sheet_version AND def.kind='spell' AND def.entity_id=? AND def.revision=?";
const guard =
  eligible +
  requireReleaseFlags(characterRelease) +
  " AND a.revision=? AND t.revision=? AND a.revision<2147483647 AND t.revision<2147483647 AND " +
  branch +
  "=? AND am.joined_at<=? AND tm.joined_at<=? AND NOT EXISTS (SELECT 1 FROM d20_catalog_entities newer WHERE newer.system=def.system AND newer.ruleset_version=def.ruleset_version AND newer.sheet_version=def.sheet_version AND newer.kind=def.kind AND newer.entity_id=def.entity_id AND newer.revision>def.revision)";
const encounter =
  "(SELECT state FROM campaign_combat_encounters WHERE campaign_id=c.id AND branch=" +
  branch +
  " ORDER BY version DESC LIMIT 1)";
const turnGuard =
  " AND ((coalesce(json_extract(" +
  encounter +
  ",'$.status'),'ended')<>'active' AND ? IS NULL AND ? IS NULL) OR (json_extract(" +
  encounter +
  ",'$.status')='active' AND json_extract(" +
  encounter +
  ",'$.encounterId')=? AND json_extract(" +
  encounter +
  ",'$.version')=? AND json_extract(" +
  encounter +
  ",'$.order['||json_extract(" +
  encounter +
  ",'$.turn')||'].characterId')=caster.id AND EXISTS (SELECT 1 FROM json_each(json_extract(" +
  encounter +
  ",'$.order')) j WHERE json_extract(j.value,'$.characterId')=target.id) AND NOT EXISTS (SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
  branch +
  " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS (SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
  branch +
  " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)))";
export function createCampaignSpellStore(db: D1Database, roll = secureDie) {
  const primary = () => db.withSession("first-primary");
  return {
    async concentration(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = concentrationCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify(d);
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              scope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...characterRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing)
        return existing.request === request
          ? concentrationResultSchema.parse(JSON.parse(existing.result))
          : null;
      const joins =
        " JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const clockGuard =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND json_extract(" +
        encounter +
        ",'$.status')='active' AND json_extract(" +
        encounter +
        ",'$.encounterId')=? AND json_extract(" +
        encounter +
        ",'$.version')=? AND json_extract(" +
        encounter +
        ",'$.order['||json_extract(" +
        encounter +
        ",'$.turn')||'].characterId')=ch.id AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)";
      const turn = [d.encounterId, d.encounterVersion] as const;
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
        ...turn,
        ...turn,
        ...turn,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + scope + joins + clockGuard)
        .bind(...params)
        .first<{ sheet: string; clock: string }>();
      if (!row) return null;
      const parsedSheet = characterSheetSchema.safeParse(JSON.parse(row.sheet)),
        clock = JSON.parse(row.clock);
      if (!parsedSheet.success || parsedSheet.data.system !== CampaignSystem.Dnd35) return null;
      const sheet = parsedSheet.data,
        combat = sheet.details?.combat,
        c = combat?.concentration;
      if (
        !combat ||
        !c ||
        c.encounterId !== d.encounterId ||
        clock.round >= c.maximumRound ||
        clock.round > c.lastMaintainedRound + 1 ||
        (combat.hitPoints?.current ?? 0) <= 0 ||
        sheet.details?.conditions?.length ||
        (d.action === "maintain" && clock.round <= c.lastMaintainedRound)
      )
        return null;
      const next = characterSheetSchema.parse({
        ...sheet,
        details: {
          ...sheet.details,
          combat: {
            ...combat,
            ...(d.action === "maintain"
              ? { concentration: { ...c, lastMaintainedRound: clock.round } }
              : {
                  concentration: undefined,
                  temporarySpellHp: undefined,
                  hitPoints: { ...combat.hitPoints, temporary: 0 },
                }),
          },
        },
      });
      const result = concentrationResultSchema.parse({
        operationId: d.operationId,
        branch: d.expectedBranch,
        characterId: d.characterId,
        revision: d.expectedRevision + 1,
        maintained: d.action === "maintain",
        round: clock.round,
      });
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              scope +
              joins +
              clockGuard +
              " AND a.sheet=? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
          )
          .bind(
            d.operationId,
            d.expectedBranch,
            request,
            JSON.stringify(result),
            commit,
            args[1],
            ...params,
            row.sheet,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(next),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request
        ? concentrationResultSchema.parse(JSON.parse(saved.result))
        : null;
    },
    async castArea(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = spellAreaCastSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data;
      if (
        new Set(d.targets.map((t) => t.targetId)).size !== d.targets.length ||
        !d.encounterId ||
        !d.encounterVersion
      )
        return null;
      const request = JSON.stringify(d);
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              scope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...characterRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing)
        return existing.request === request
          ? spellAreaCastResultSchema.parse(JSON.parse(existing.result))
          : null;
      const turn = [d.encounterId, d.encounterVersion] as const;
      const first = d.targets[0];
      const params = [
        campaignId,
        args[1],
        d.casterId,
        first.targetId,
        d.spellId,
        d.spellRevision,
        ...args,
        ...characterRelease,
        d.casterRevision,
        first.targetRevision,
        d.expectedBranch,
        args[1],
        args[1],
        ...turn,
        ...turn,
        ...turn,
        ...turn,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion,a.sheet AS caster,def.fingerprint,def.document," +
            encounter +
            " AS encounterState" +
            scope +
            pair +
            guard +
            turnGuard,
        )
        .bind(...params)
        .first<{
          system: string;
          rulesetVersion: number;
          sheetVersion: number;
          caster: string;
          fingerprint: string;
          document: string;
          encounterState: string;
        }>();
      if (!row) return null;
      const clock = JSON.parse(row.encounterState);
      if (
        clock.status !== "active" ||
        !d.targets.every((t) =>
          clock.order.some((x: { characterId: string }) => x.characterId === t.targetId),
        )
      )
        return null;
      const targetRows = (
        await primary()
          .prepare(
            "SELECT ch.id AS characterId,cs.revision,cs.sheet" +
              scope +
              " JOIN characters ch ON ch.campaign_id=c.id AND ch.deleted_at IS NULL JOIN character_sheets cs ON cs.character_id=ch.id JOIN campaign_members m2 ON m2.campaign_id=c.id AND m2.user_id=ch.owner_id" +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND m2.joined_at<=? AND ch.id IN (SELECT json_extract(value,'$.targetId') FROM json_each(?))",
          )
          .bind(
            campaignId,
            args[1],
            ...args,
            ...characterRelease,
            args[1],
            JSON.stringify(d.targets),
          )
          .all<{ characterId: string; revision: number; sheet: string }>()
      ).results;
      if (
        targetRows.length !== d.targets.length ||
        !d.targets.every((t) =>
          targetRows.some(
            (r) =>
              r.characterId === t.targetId &&
              r.revision === t.targetRevision &&
              r.revision < 2147483647,
          ),
        )
      )
        return null;
      const pin = {
        system: row.system,
        rulesetVersion: row.rulesetVersion,
        sheetVersion: row.sheetVersion,
      };
      const definition = await createD20CatalogStore(db).resolveMatch(
        {
          kind: "spell",
          id: d.spellId,
          revision: d.spellRevision,
          ...pin,
          fingerprint: row.fingerprint,
          visibility: "catalog",
        },
        row.fingerprint,
        pin,
      );
      if (!definition) return null;
      const computed = castSpellArea(
        pin,
        { ...d, caster: JSON.parse(row.caster), definition, encounterRound: clock.round },
        d.targets.map((t) => ({
          id: t.targetId,
          sheet: JSON.parse(targetRows.find((r) => r.characterId === t.targetId)?.sheet ?? "null"),
          self: t.targetId === d.casterId,
        })),
        roll,
      );
      if (!computed) return null;
      const updated = computed.targets.map((t) => {
        const {
          casterSheet: unused,
          targetSheet,
          slotsUsed: unusedSlots,
          rawMagnitude: unusedMagnitude,
          ...out
        } = t.result;
        void unused;
        void unusedSlots;
        void unusedMagnitude;
        const revision = d.targets.find((x) => x.targetId === t.id)?.targetRevision ?? 0;
        const changed =
          out.healing > 0 ||
          (out.damage ?? 0) > 0 ||
          (out.temporaryGranted ?? 0) > 0 ||
          !!out.appliedConditions?.length;
        return {
          id: t.id,
          revision,
          changed,
          self: t.self,
          sheet: JSON.stringify(targetSheet),
          result: {
            targetId: t.id,
            targetRevision: revision + (changed || t.self ? 1 : 0),
            ...out,
          },
        };
      });
      const result = spellAreaCastResultSchema.parse({
        operationId: d.operationId,
        branch: d.expectedBranch,
        casterId: d.casterId,
        casterRevision: d.casterRevision + 1,
        sourceId: d.sourceId,
        spellId: d.spellId,
        spellRevision: d.spellRevision,
        level: d.level,
        slotsUsed: computed.slotsUsed,
        targets: updated.map((t) => t.result),
      });
      if (JSON.stringify(result).length >= 4000 || request.length >= 4000) return null;
      const commit = crypto.randomUUID(),
        memory = campaignMemoryDraftSchema.parse({
          operationId: d.operationId,
          expectedBranch: d.expectedBranch,
          key: "spell-" + d.operationId,
          kind: "story-event",
          audience: "party",
          title: "Confirmed area spell",
          summary: "An approved spell affected the encounter.",
          characterId: first.targetId,
        });
      const document = JSON.stringify(memory),
        fingerprint = await memoryFingerprint(campaignId, document);
      const p = primary();
      const allGuard =
        " AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets cs ON cs.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND cs.revision=json_extract(j.value,'$.revision') AND cs.sheet=json_extract(j.value,'$.sheet')))";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              pair +
              guard +
              turnGuard +
              " AND a.sheet=? AND def.fingerprint=? AND def.document=? AND (SELECT count(*) FROM campaign_memories WHERE campaign_id=c.id)<5000 AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 AND NOT EXISTS(SELECT 1 FROM campaign_memories WHERE campaign_id=c.id AND operation_id=?)" +
              allGuard +
              " ON CONFLICT DO NOTHING",
          )
          .bind(
            d.operationId,
            d.expectedBranch,
            request,
            JSON.stringify(result),
            commit,
            args[1],
            ...params,
            row.caster,
            row.fingerprint,
            row.document,
            d.operationId,
            JSON.stringify(targetRows),
            args[1],
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(computed.casterSheet),
            args[1],
            d.casterId,
            d.casterRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...updated
          .filter((t) => !t.self && t.changed)
          .map((t) =>
            p
              .prepare(
                "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
              )
              .bind(t.sheet, args[1], t.id, t.revision, campaignId, d.operationId, commit),
          ),
        p
          .prepare(
            "INSERT INTO campaign_memories(campaign_id,operation_id,sequence,branch,memory_key,character_id,audience,fingerprint,document,recorded_at,next_attempt_at) SELECT r.campaign_id,r.operation_id,(SELECT coalesce(max(sequence),0)+1 FROM campaign_memories WHERE campaign_id=r.campaign_id),r.branch,?,r.target_id,'party',?,?,?,? FROM campaign_spell_receipts r WHERE r.campaign_id=? AND r.operation_id=? AND r.commit_id=?",
          )
          .bind(
            memory.key,
            fingerprint,
            document,
            args[1],
            args[1],
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const stored = await read();
      return stored?.request === request
        ? spellAreaCastResultSchema.parse(JSON.parse(stored.result))
        : null;
    },
    async cast(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = spellCastSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify(d),
        self = d.casterId === d.targetId;
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              scope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...characterRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing)
        return existing.request === request
          ? spellCastResultSchema.parse(JSON.parse(existing.result))
          : null;
      const turn = [d.encounterId ?? null, d.encounterVersion ?? null] as const;
      const params = [
        campaignId,
        args[1],
        d.casterId,
        d.targetId,
        d.spellId,
        d.spellRevision,
        ...args,
        ...characterRelease,
        d.casterRevision,
        d.targetRevision,
        d.expectedBranch,
        args[1],
        args[1],
        ...turn,
        ...turn,
        ...turn,
        ...turn,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion,a.sheet AS caster,t.sheet AS target,def.fingerprint,def.document," +
            encounter +
            " AS encounterState" +
            scope +
            pair +
            guard +
            turnGuard,
        )
        .bind(...params)
        .first<{
          system: string;
          rulesetVersion: number;
          sheetVersion: number;
          caster: string;
          target: string;
          fingerprint: string;
          document: string;
          encounterState: string | null;
        }>();
      if (!row) return null;
      const pin = {
        system: row.system,
        rulesetVersion: row.rulesetVersion,
        sheetVersion: row.sheetVersion,
      };
      const definition = await createD20CatalogStore(db).resolveMatch(
        {
          kind: "spell",
          id: d.spellId,
          revision: d.spellRevision,
          ...pin,
          fingerprint: row.fingerprint,
          visibility: "catalog",
        },
        row.fingerprint,
        pin,
      );
      if (!definition) return null;
      const clock = row.encounterState ? JSON.parse(row.encounterState) : null;
      const computed = campaignSpellEngine.cast(
        pin,
        {
          ...d,
          caster: JSON.parse(row.caster),
          target: JSON.parse(row.target),
          definition,
          self,
          encounterRound: clock?.status === "active" ? clock.round : undefined,
        },
        roll,
      );
      if (!computed) return null;
      const { casterSheet, targetSheet, ...out } = computed;
      const targetChanged =
        out.healing > 0 ||
        (out.damage ?? 0) > 0 ||
        (out.temporaryGranted ?? 0) > 0 ||
        !!out.appliedConditions?.length;
      const result = spellCastResultSchema.parse({
        operationId: d.operationId,
        branch: d.expectedBranch,
        casterId: d.casterId,
        targetId: d.targetId,
        sourceId: d.sourceId,
        spellId: d.spellId,
        spellRevision: d.spellRevision,
        level: d.level,
        casterRevision: d.casterRevision + 1,
        targetRevision: d.targetRevision + (self || targetChanged ? 1 : 0),
        ...out,
      });
      const commit = crypto.randomUUID(),
        memory = campaignMemoryDraftSchema.parse({
          operationId: d.operationId,
          expectedBranch: d.expectedBranch,
          key: "spell-" + d.operationId,
          kind: "story-event",
          audience: "party",
          title: "Confirmed spell cast",
          summary: "An approved spell was cast.",
          characterId: d.targetId,
        });
      const document = JSON.stringify(memory),
        fingerprint = await memoryFingerprint(campaignId, document);
      const p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              pair +
              guard +
              turnGuard +
              " AND a.sheet=? AND t.sheet=? AND def.fingerprint=? AND def.document=? AND (SELECT count(*) FROM campaign_memories WHERE campaign_id=c.id)<5000 AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 AND NOT EXISTS(SELECT 1 FROM campaign_memories WHERE campaign_id=c.id AND operation_id=?) ON CONFLICT DO NOTHING",
          )
          .bind(
            d.operationId,
            d.expectedBranch,
            request,
            JSON.stringify(result),
            commit,
            args[1],
            ...params,
            row.caster,
            row.target,
            row.fingerprint,
            row.document,
            d.operationId,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(casterSheet),
            args[1],
            d.casterId,
            d.casterRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND ?=1 AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(targetSheet),
            args[1],
            d.targetId,
            d.targetRevision,
            !self && targetChanged ? 1 : 0,
            campaignId,
            d.operationId,
            commit,
          ),
        p
          .prepare(
            "INSERT INTO campaign_memories(campaign_id,operation_id,sequence,branch,memory_key,character_id,audience,fingerprint,document,recorded_at,next_attempt_at) SELECT r.campaign_id,r.operation_id,(SELECT coalesce(max(sequence),0)+1 FROM campaign_memories WHERE campaign_id=r.campaign_id),r.branch,?,r.target_id,'party',?,?,?,? FROM campaign_spell_receipts r WHERE r.campaign_id=? AND r.operation_id=? AND r.commit_id=?",
          )
          .bind(
            memory.key,
            fingerprint,
            document,
            args[1],
            args[1],
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const stored = await read();
      return stored?.request === request
        ? spellCastResultSchema.parse(JSON.parse(stored.result))
        : null;
    },
  };
}
