import { spellCastSchema, spellCastResultSchema } from "@/shared/schemas/spell-actions";
import { campaignSpellEngine } from "@/shared/rules-engine/spell-engine";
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
