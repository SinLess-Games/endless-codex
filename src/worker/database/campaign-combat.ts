import { isMindBlade, verifiedSoulknife } from "@/shared/rules-engine/dnd35-soulknife";
import { verifiedRanger } from "@/shared/rules-engine/dnd35-ranger";
import { paladinSmite, paladinMountActive } from "@/shared/rules-engine/dnd35-paladin";
import { verifiedCleric } from "@/shared/rules-engine/dnd35-cleric";
import {
  applyMonkStrike,
  monkStrikeAdmission,
  monkDeflect,
} from "@/shared/rules-engine/dnd35-monk";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { combatAttackSchema, combatAttackResultSchema } from "@/shared/schemas/combat-actions";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
import { authenticated, eligible, sessionArgs } from "./authorization";
import { characterRelease, requireReleaseFlags } from "./authorization-release";
import { campaignMemoryDraftSchema } from "@/shared/schemas/campaign-memory";
import { memoryFingerprint } from "./campaign-memory";
const branch =
  "coalesce((SELECT max(branch) FROM campaign_memory_restores WHERE campaign_id=c.id),0)";
const scope =
  authenticated +
  " JOIN campaigns c ON c.id=? AND c.owner_id=s.user_id AND c.deleted_at IS NULL JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?";
const pair =
  " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters attacker ON attacker.campaign_id=c.id AND attacker.id=? AND attacker.deleted_at IS NULL JOIN character_sheets a ON a.character_id=attacker.id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members am ON am.campaign_id=c.id AND am.user_id=attacker.owner_id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id";
export function secureDie(sides: number) {
  if (!Number.isInteger(sides) || sides < 2 || sides > 100) throw new RangeError("Invalid die");
  const word = new Uint32Array(1),
    limit = Math.floor(4294967296 / sides) * sides;
  do {
    crypto.getRandomValues(word);
  } while (word[0] >= limit);
  return (word[0] % sides) + 1;
}
export function createCampaignCombatStore(db: D1Database, roll = secureDie) {
  const primary = () => db.withSession("first-primary");
  return {
    async attack(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = combatAttackSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify(d);
      if (
        d.attackIndex !== 0 ||
        ((d.fullAttack || d.coupDeGrace || d.monkStrike || d.deflect || d.rangerStyle) &&
          (!d.encounterId || !d.encounterVersion)) ||
        (!!d.monkStrike && (d.fullAttack || d.coupDeGrace || d.deflect)) ||
        (!!d.deflect && (d.fullAttack || d.coupDeGrace))
      )
        return null;
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              scope +
              " JOIN campaign_combat_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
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
          ? combatAttackResultSchema.parse(JSON.parse(existing.result))
          : null;
      // Active encounters require the exact current turn and permit one attack per turn.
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
        ",'$.turn')||'].characterId')=attacker.id AND json_extract(" +
        encounter +
        ",'$.order') IS NOT NULL AND EXISTS (SELECT 1 FROM json_each(json_extract(" +
        encounter +
        ",'$.order')) j WHERE json_extract(j.value,'$.characterId')=target.id) AND NOT EXISTS (SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS (SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND coalesce(json_extract(r.request,'$.quickened'),0)=0 AND coalesce(json_extract(r.request,'$.summonAction'),0)=0 AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)))";
      const turnParams = [
        d.encounterId ?? null,
        d.encounterVersion ?? null,
        d.encounterId ?? null,
        d.encounterVersion ?? null,
        d.encounterId ?? null,
        d.encounterVersion ?? null,
        d.encounterId ?? null,
        d.encounterVersion ?? null,
      ] as const;
      const guard =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND a.revision=? AND t.revision=? AND a.revision<2147483647 AND t.revision<2147483647 AND " +
        branch +
        "=? AND am.joined_at<=? AND tm.joined_at<=?" +
        turnGuard;
      const params = [
        campaignId,
        args[1],
        d.attackerId,
        d.targetId,
        ...args,
        ...characterRelease,
        d.attackerRevision,
        d.targetRevision,
        d.expectedBranch,
        args[1],
        args[1],
        ...turnParams,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion,a.sheet AS attacker,t.sheet AS target," +
            encounter +
            " AS clock" +
            scope +
            pair +
            guard,
        )
        .bind(...params)
        .first<{
          system: string;
          rulesetVersion: number;
          sheetVersion: number;
          attacker: string;
          target: string;
          clock: string | null;
        }>();
      if (!row) return null;
      const actor = characterSheetSchema.safeParse(JSON.parse(row.attacker)),
        victim = characterSheetSchema.safeParse(JSON.parse(row.target));
      const clock = row.clock ? JSON.parse(row.clock) : null;
      if (
        d.monkStrike &&
        (!actor.success ||
          actor.data.system !== CampaignSystem.Dnd35 ||
          !victim.success ||
          victim.data.system !== CampaignSystem.Dnd35 ||
          !d.encounterId ||
          !clock ||
          !monkStrikeAdmission(
            actor.data,
            victim.data,
            d.attackId,
            d.monkStrike,
            d.encounterId,
            clock.round,
          ))
      )
        return null;
      if (isMindBlade(d.attackId)) {
        if (
          !d.encounterId ||
          !clock ||
          !actor.success ||
          actor.data.system !== CampaignSystem.Dnd35 ||
          !verifiedSoulknife(actor.data) ||
          d.deflect ||
          d.monkStrike ||
          (d.rangerStyle && d.rangerStyle !== "two-weapon") ||
          d.coupDeGrace ||
          d.paladinSmite
        )
          return null;
        const sk = verifiedSoulknife(actor.data);
        if (
          sk?.nullField?.encounterId === clock.encounterId &&
          (!sk?.nullField?.success || sk?.nullField.expiresRound <= clock.round)
        )
          return null;
        if (
          d.fullAttack &&
          sk?.lastMoveAction?.encounterId === clock.encounterId &&
          sk?.lastMoveAction?.version === clock.version
        )
          return null;
      }
      if (d.fullAttack && actor.success && actor.data.system === CampaignSystem.Dnd35) {
        const m = paladinMountActive(actor.data);
        const r = verifiedRanger(actor.data)?.lastMove;
        if (
          r?.encounterId === d.encounterId &&
          r?.version === d.encounterVersion &&
          (r?.feet ?? 0) > 5
        )
          return null;
        if (
          m?.mounted &&
          m.lastMove?.encounterId === d.encounterId &&
          m.lastMove?.version === d.encounterVersion &&
          (m.lastMove?.feet ?? 0) > 5
        )
          return null;
      }
      const cleric =
        actor.success && actor.data.system === CampaignSystem.Dnd35
          ? verifiedCleric(actor.data)
          : null;
      const smite =
        !!cleric?.destructionReady &&
        !cleric.exCleric &&
        !d.fullAttack &&
        !d.monkStrike &&
        actor.success &&
        actor.data.system === CampaignSystem.Dnd35 &&
        actor.data.details?.combat?.attacks?.some((x) => x.id === d.attackId && x.mode === "melee");
      const ps =
        d.paladinSmite &&
        actor.success &&
        victim.success &&
        actor.data.system === CampaignSystem.Dnd35 &&
        victim.data.system === CampaignSystem.Dnd35 &&
        !d.fullAttack &&
        !d.monkStrike &&
        !d.coupDeGrace &&
        !smite
          ? paladinSmite(actor.data, victim.data, d.attackId)
          : null;
      if (d.paladinSmite && !ps) return null;
      const computed = campaignCombatEngine.attack(
        { system: row.system, rulesetVersion: row.rulesetVersion, sheetVersion: row.sheetVersion },
        {
          attacker: JSON.parse(row.attacker),
          target: JSON.parse(row.target),
          attackId: d.attackId,
          attackIndex: d.attackIndex,
          distanceFeet: d.distanceFeet,
          fullAttack: d.fullAttack,
          monkFlurryWeapons: d.monkFlurryWeapons,
          powerAttack: d.powerAttack,
          coupDeGrace: d.coupDeGrace,
          clericSmite: smite ? cleric?.level : undefined,
          paladinSmite: ps ? { attack: ps.attack, damage: ps.damage } : undefined,
          rangerStyle: d.rangerStyle,
          rangerOffhandId: d.rangerOffhandId,
          rangerArrowCount: d.rangerArrowCount,
          coverBonus: d.coverBonus,
          targetEngagedInMelee: d.targetEngagedInMelee,
          concealmentPercent: d.concealmentPercent,
        },
        roll,
      );
      if (!computed) return null;
      const { attackerSheet: computedActor, ...computedOutcome } = computed;
      let { targetSheet, ...out } = computedOutcome;
      let attackerSheet: unknown = computedActor ?? ps?.sheet,
        strikeResult: unknown,
        deflected = false;
      if (smite && cleric && actor.success && actor.data.system === CampaignSystem.Dnd35)
        attackerSheet = characterSheetSchema.parse({
          ...actor.data,
          details: {
            ...actor.data.details,
            cleric: {
              ...cleric,
              destructionReady: false,
              domainUses: { ...cleric.domainUses, destruction: 1 },
            },
          },
        });
      if (
        d.monkStrike &&
        actor.success &&
        actor.data.system === CampaignSystem.Dnd35 &&
        targetSheet.system === CampaignSystem.Dnd35 &&
        d.encounterId
      ) {
        const fortitude = campaignRulesEngine
          .evaluate(
            {
              system: row.system,
              rulesetVersion: row.rulesetVersion,
              sheetVersion: row.sheetVersion,
            },
            targetSheet,
          )
          ?.statistics.find((x) => x.key === "save.fortitude")?.value;
        const effect = applyMonkStrike(
          actor.data,
          targetSheet,
          d.targetId,
          d.attackId,
          d.monkStrike,
          d.encounterId,
          clock.round,
          computed.hit,
          computed.damage,
          fortitude,
          roll,
        );
        if (!effect) return null;
        attackerSheet = effect.attackerSheet;
        targetSheet = effect.targetSheet;
        strikeResult = { marked: effect.marked, save: effect.save };
      }
      if (
        d.deflect &&
        computed.hit &&
        actor.success &&
        actor.data.system === CampaignSystem.Dnd35 &&
        victim.success &&
        victim.data.system === CampaignSystem.Dnd35 &&
        d.encounterId &&
        actor.data.details?.combat?.attacks?.find((x) => x.id === d.attackId)?.mode === "ranged"
      ) {
        const result = monkDeflect(victim.data, d.deflect, d.encounterId, clock.round);
        if (result) {
          targetSheet = result;
          deflected = true;
          out = {
            ...out,
            damage: 0,
            critical: false,
            damageReduced: undefined,
            concentrationCheck: undefined,
            nonlethalDamage: undefined,
            remainingNonlethal: undefined,
            temporaryAbsorbed: 0,
            remainingHp: out.previousHp,
            remainingTemporary: victim.data.details?.combat?.hitPoints?.temporary ?? 0,
          };
        }
      }

      const result = combatAttackResultSchema.parse({
        operationId: d.operationId,
        branch: d.expectedBranch,
        attackerId: d.attackerId,
        targetId: d.targetId,
        attackId: d.attackId,
        targetRevision: d.targetRevision + (computed.hit ? 1 : 0),
        ...out,
        ...(attackerSheet
          ? {
              attackerRevision: d.attackerRevision + 1,
              ...(strikeResult ? { monkStrike: strikeResult } : {}),
            }
          : {}),
        ...(deflected ? { deflected: true } : {}),
      });
      const serialized = JSON.stringify(result),
        commitId = crypto.randomUUID();
      const memory = campaignMemoryDraftSchema.parse({
        operationId: d.operationId,
        expectedBranch: d.expectedBranch,
        key: "combat-" + d.operationId,
        kind: "story-event",
        audience: "party",
        title: "Confirmed combat roll",
        summary: computed.hit
          ? "An approved attack hit its target."
          : "An approved attack missed its target.",
        characterId: d.targetId,
      });
      const document = JSON.stringify(memory),
        fingerprint = await memoryFingerprint(campaignId, document);
      const p = primary();
      // The receipt is inserted only if the same exact sheet revisions and DM
      // authority remain. All writes share one atomic transaction and winner ID.
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_combat_receipts(campaign_id,operation_id,actor_id,attacker_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,attacker.id,target.id,?,?,?,?,?" +
              scope +
              pair +
              guard +
              " AND a.sheet=? AND t.sheet=? AND (SELECT count(*) FROM campaign_memories WHERE campaign_id=c.id)<5000 AND (SELECT count(*) FROM campaign_combat_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT(campaign_id,operation_id) DO NOTHING",
          )
          .bind(
            d.operationId,
            d.expectedBranch,
            request,
            serialized,
            commitId,
            args[1],
            ...params,
            row.attacker,
            row.target,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND ?=1 AND EXISTS(SELECT 1 FROM campaign_combat_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(targetSheet),
            args[1],
            d.targetId,
            d.targetRevision,
            computed.hit ? 1 : 0,
            campaignId,
            d.operationId,
            commitId,
          ),
        ...(attackerSheet
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_combat_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
                )
                .bind(
                  JSON.stringify(attackerSheet),
                  args[1],
                  d.attackerId,
                  d.attackerRevision,
                  campaignId,
                  d.operationId,
                  commitId,
                ),
            ]
          : []),
        p
          .prepare(
            "INSERT INTO campaign_memories(campaign_id,operation_id,sequence,branch,memory_key,character_id,audience,fingerprint,document,recorded_at,next_attempt_at) SELECT r.campaign_id,r.operation_id,(SELECT coalesce(max(sequence),0)+1 FROM campaign_memories WHERE campaign_id=r.campaign_id),r.branch,?,r.target_id,'party',?,?,?,? FROM campaign_combat_receipts r WHERE r.campaign_id=? AND r.operation_id=? AND r.commit_id=?",
          )
          .bind(
            memory.key,
            fingerprint,
            document,
            args[1],
            args[1],
            campaignId,
            d.operationId,
            commitId,
          ),
      ]);
      const stored = await read();
      return stored?.request === request
        ? combatAttackResultSchema.parse(JSON.parse(stored.result))
        : null;
    },
  };
}
