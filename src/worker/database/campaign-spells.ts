import {
  recordConductivity,
  recordFifthSixthSpellExposure,
  combatCastingBonus,
} from "@/shared/rules-engine/dnd35-feat-fifth-sixth";
import { psionicContextBonus } from "@/shared/rules-engine/dnd35-psionic-feats";
import {
  resolveCharacterMovement,
  resolveActionReactions,
  resolveConstructMovementReactions,
} from "@/shared/rules-engine/dnd35-movement-reactions";
import {
  resolveAstralAttack,
  resolveAstralMultiAttack,
} from "@/shared/rules-engine/dnd35-astral-attack";
import {
  targetedPowerSchema,
  resolveTargetedPower,
  grappleManifestation,
} from "@/shared/rules-engine/dnd35-targeted-power";
import {
  alchemyUseSchema,
  resolveAlchemyUse,
  resolveAlchemySplash,
  alchemyResolveSchema,
  resolveAlchemyCondition,
} from "@/shared/rules-engine/dnd35-alchemy-use";
import { z } from "zod";
import {
  firstTenCommandSchema,
  updateFirstTen,
  psionicDispelCommandSchema,
  resolvePsionicDispel,
  specialAttackCommandSchema,
  resolveSpecialAttack,
} from "@/shared/rules-engine/dnd35-feat-first-ten";
import { wilderCommandSchema, updateWilder } from "@/shared/rules-engine/dnd35-wilder";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
import {
  bladewindSchema,
  verifiedSoulknife,
  soulknifeAttackProfile,
  soulknifeCommandSchema,
  updateSoulknife,
} from "@/shared/rules-engine/dnd35-soulknife";
import {
  psychicWarriorCommandSchema,
  updatePsychicWarrior,
} from "@/shared/rules-engine/dnd35-psychic-warrior";
import {
  crystalDeliverySchema,
  resolveCrystalDelivery,
  psionCommandSchema,
  updatePsion,
} from "@/shared/rules-engine/dnd35-psion";
import { wizardBookItemId } from "@/shared/rules-engine/dnd35-spellbooks";
import { sorcererCommandSchema, updateSorcerer } from "@/shared/rules-engine/dnd35-sorcerer";
import { fighterCommandSchema, updateFighter } from "@/shared/rules-engine/dnd35-fighter";
import { rangerCommandSchema, updateRanger } from "@/shared/rules-engine/dnd35-ranger";
import {
  paladinCommandSchema,
  updatePaladin,
  paladinPowerSchema,
  resolvePaladinPower,
  resolvePaladinScan,
} from "@/shared/rules-engine/dnd35-paladin";
import {
  monkCommandSchema,
  updateMonk,
  monkPalmReleaseSchema,
  releaseMonkPalm,
} from "@/shared/rules-engine/dnd35-monk";
import { druidCommandSchema, updateDruid } from "@/shared/rules-engine/dnd35-druid";
import {
  clericCommandSchema,
  updateCleric,
  clericTurningSchema,
  clericPowerSchema,
  resolveClericPower,
  consumeClericLuck,
  resolveClericTurning,
} from "@/shared/rules-engine/dnd35-cleric";
import {
  bardCommandSchema,
  updateBard,
  bardPerformanceSchema,
  performBard,
} from "@/shared/rules-engine/dnd35-bard";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { barbarianCommandSchema, updateBarbarian } from "@/shared/rules-engine/dnd35-barbarian";
import {
  advanceMagicCraft,
  advanceMundaneCraft,
  advancePsionicCraft,
  activateCraftedPsionicItem,
  repairCraftedConstruct,
  applyCraftedConstructInjury,
  reviewedWondrousEffects,
} from "@/shared/rules-engine/dnd35-crafting";
import {
  artificerWorkshopSchema,
  artificerWorkshop,
  artificerReagentId,
  isArtificerAlchemy,
  artificerAdvanceSchema,
  artificerSalvageSchema,
  advanceArtificer,
  availableArtificerCraftFeats,
  salvageArtificer,
} from "@/shared/rules-engine/original/artificer-runtime";
import { classicManeuverSchema, resolveClassicTrip } from "@/shared/rules-engine/dnd35-maneuvers";
import { classicAfflictionCommandSchema } from "@/shared/schemas/dnd35-afflictions";
import { updateClassicAffliction } from "@/shared/rules-engine/dnd35-afflictions";
import {
  classicConditionCommandSchema,
  updateClassicCondition,
} from "@/shared/rules-engine/dnd35-conditions";
import {
  applyClassicSkillEffect,
  skillEffectDifficulty,
} from "@/shared/rules-engine/dnd35-skill-effects";
import {
  classicSkillActionSchema,
  resolveClassicSkillAction,
} from "@/shared/rules-engine/dnd35-skill-actions";
import {
  skillAllocationRequestSchema,
  grantClassicSkillPoints,
  allocateClassicSkillPoints,
  purchaseClassicLanguages,
} from "@/shared/rules-engine/dnd35-skills";
import {
  preparationRequestSchema,
  prepareClassicSpells,
  learnWizardSpells,
} from "@/shared/rules-engine/dnd35-preparation";
import {
  characterSheetSchema,
  CampaignSystem,
  campaignProgressSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  concentrationCommandSchema,
  concentrationResultSchema,
  spellCastSchema,
  spellCastResultSchema,
  spellAreaCastSchema,
  spellAreaCastResultSchema,
} from "@/shared/schemas/spell-actions";
import {
  summonActionSchema,
  resolveSummonAttack,
  resolveArtificerConstructAttack,
  resolveCraftedConstructAttack,
  resolveConstructDispelTarget,
  resolveDruidCompanionAttack,
} from "@/shared/rules-engine/dnd35-summon-actions";
import {
  magicItemActivationSchema,
  activateEpicWardingItem,
  activateImmovableRod,
  resolveCharmingStaff,
  magicItemCraftSchema,
  craftClassicMagicItem,
  activateClassicMagicItem,
} from "@/shared/rules-engine/dnd35-magic-items";
import { planarAllySchema, negotiatePlanarAlly } from "@/shared/rules-engine/dnd35-planar-ally";
import { selectSummonOption } from "@/shared/rules-engine/dnd35-summon-options";
import { resolveClassicCounterspell } from "@/shared/rules-engine/dnd35-counterspell";
import {
  campaignSpellEngine,
  castSpellArea,
  grappleCasting,
} from "@/shared/rules-engine/spell-engine";
import { createD20CatalogStore, d20Fingerprint } from "./d20-catalog";
import { d20EntitySchema } from "@/shared/d20/entities";
import { authenticated, eligible, sessionArgs } from "./authorization";
import { characterRelease, inventoryRelease, requireReleaseFlags } from "./authorization-release";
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
const normalTurnGuard =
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
  " AND coalesce(json_extract(r.request,'$.summonAction'),0)=0 AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND coalesce(json_extract(r.request,'$.quickened'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)))";
// The receipt gate is selected from the requested action lane; the rules plugin
// subsequently verifies the saved preparation really has Quicken before commit.
const quickenedTurnGuard = normalTurnGuard
  .replace(
    "FROM campaign_combat_receipts r WHERE r.campaign_id",
    "FROM campaign_combat_receipts r WHERE 0=1 AND r.campaign_id",
  )
  .replace(
    "coalesce(json_extract(r.request,'$.quickened'),0)=0",
    "coalesce(json_extract(r.request,'$.quickened'),0)=1",
  );
const familiarTurnGuard = normalTurnGuard
  .replace(
    "FROM campaign_combat_receipts r WHERE r.campaign_id",
    "FROM campaign_combat_receipts r WHERE 0=1 AND r.campaign_id",
  )
  .replace(
    "coalesce(json_extract(r.request,'$.summonAction'),0)=0",
    "coalesce(json_extract(r.request,'$.summonAction'),0)=1",
  )
  .replace(
    "AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0",
    "AND json_extract(r.request,'$.familiarTouch.mode')='deliver'",
  );
const turnGuard = (quickened?: boolean, deliver?: boolean) =>
  deliver ? familiarTurnGuard : quickened ? quickenedTurnGuard : normalTurnGuard;
function requiredFocusIds(entity: unknown): string[] {
  const parsed = d20EntitySchema.safeParse(entity);
  if (!parsed.success || parsed.data.kind !== "spell") return [];
  return [
    ...new Set(
      (parsed.data.data.componentRequirements ?? []).flatMap((c) =>
        (c.kind === "focus" || c.kind === "divine-focus") && c.item ? [c.item.id] : [],
      ),
    ),
  ];
}
function materialCosts(entity: unknown): { id: string; amount: number }[] {
  const parsed = d20EntitySchema.safeParse(entity);
  if (!parsed.success || parsed.data.kind !== "spell") return [];
  const totals = new Map<string, number>();
  for (const cost of parsed.data.data.casting?.costs ?? [])
    if (cost.item && cost.consumed === true)
      totals.set(cost.item.id, (totals.get(cost.item.id) ?? 0) + cost.amount);
  return [...totals].map(([id, amount]) => ({ id, amount }));
}
// Single inventory stack per item keeps consumption bounded and atomic.
const materialGuard =
  " AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE (SELECT count(*) FROM character_inventory iv WHERE iv.character_id=caster.id AND iv.item_id=json_extract(j.value,'$.id'))<>1 OR NOT EXISTS(SELECT 1 FROM character_inventory iv WHERE iv.character_id=caster.id AND iv.item_id=json_extract(j.value,'$.id') AND iv.quantity>=json_extract(j.value,'$.amount')))";
const focusGuard =
  " AND NOT EXISTS(SELECT 1 FROM json_each(?) f WHERE NOT EXISTS(SELECT 1 FROM character_inventory iv WHERE iv.character_id=caster.id AND iv.item_id=f.value AND iv.quantity>0))";
export function createCampaignSpellStore(db: D1Database, roll = secureDie) {
  const primary = () => db.withSession("first-primary");
  // Capture all encounter participants so omitting a hostile creature cannot
  // silently bypass a movement reaction; compare the same snapshot at commit.
  const reactionRows = async (
    campaignId: string,
    clock: { order: { characterId: string }[] },
    now: number,
  ) => {
    const ids = clock.order.map((x) => x.characterId);
    const rows = (
      await primary()
        .prepare(
          "SELECT ch.id AS characterId,a.revision,a.sheet FROM characters ch JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=? AND ch.deleted_at IS NULL AND cm.joined_at<=? AND a.revision<2147483647 AND ch.id IN(SELECT value FROM json_each(?))",
        )
        .bind(campaignId, now, JSON.stringify(ids))
        .all<{ characterId: string; revision: number; sheet: string }>()
    ).results;
    return rows.length === ids.length ? rows : null;
  };
  const reactionGuard =
    " AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND sh.revision=json_extract(j.value,'$.revision') AND sh.sheet=json_extract(j.value,'$.sheet')))";
  return {
    async alchemyResolve(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = alchemyResolveSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ alchemyResolve: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + scope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const clock = row.clock ? JSON.parse(row.clock) : undefined;
      if (
        clock?.status === "active" &&
        (d.encounterId !== clock.encounterId ||
          d.encounterVersion !== clock.version ||
          !clock.order.some((x: { characterId: string }) => x.characterId === d.characterId))
      )
        return null;
      const evaluated = resolveAlchemyCondition(JSON.parse(row.sheet), d, clock, roll);
      if (!evaluated) return null;
      const updated = evaluated.sheet;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        ...evaluated.result,
      };
      const actionGate =
        d.action === "advance-time"
          ? ""
          : " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)";
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              actionGate +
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
            row.sheet,
            row.clock,
            ...(actionGate
              ? [
                  d.encounterId ?? null,
                  d.encounterVersion ?? null,
                  d.encounterId ?? null,
                  d.encounterVersion ?? null,
                ]
              : []),
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async firstTenFeat(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = firstTenCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          conditionAction: !(d.action === "cloak-dance" && d.fullConcealment),
          firstTenFeat: true,
          ...d,
        });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + scope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const clock = row.clock ? JSON.parse(row.clock) : undefined;
      if (
        clock?.status === "active" &&
        (d.encounterId !== clock.encounterId ||
          d.encounterVersion !== clock.version ||
          !clock.order.some((x: { characterId: string }) => x.characterId === d.characterId))
      )
        return null;
      const moving = d.action === "tactical-move";
      if (
        moving &&
        (clock?.status !== "active" || !d.path || d.tacticalPosition || d.tacticalObstacles)
      )
        return null;
      const rows = moving ? await reactionRows(campaignId, clock, args[1]) : [];
      if (!rows) return null;
      const move =
        moving && d.path
          ? resolveCharacterMovement(
              JSON.parse(row.sheet),
              d.characterId,
              rows.map((x) => ({ characterId: x.characterId, sheet: JSON.parse(x.sheet) })),
              d.path,
              clock,
              roll,
              d.fiveFootStep,
              false,
              d.direChargeTargetId,
            )
          : null;
      const evaluated = moving
        ? move && {
            sheet: move.sheet,
            result: {
              tacticalPosition: move.sheet.details?.featContext?.tacticalPosition,
              movementReactions: move.reactions,
              movementStopped: move.stopped,
            },
          }
        : updateFirstTen(JSON.parse(row.sheet), d, clock, roll);
      if (!evaluated) return null;
      const updated = evaluated.sheet;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        ...evaluated.result,
      };
      const usesAction = d.action === "cloak-dance" && !!d.fullConcealment;
      const actionGate = usesAction
        ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
          branch +
          " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
          branch +
          " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)"
        : d.action === "cloak-dance" ||
            d.action === "tactical-position" ||
            (moving && !d.fiveFootStep)
          ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=? AND json_extract(r.request,'$.fullAttack')=1)"
          : "";
      const actionArgs = usesAction
        ? [d.encounterId, d.encounterVersion, d.encounterId, d.encounterVersion]
        : actionGate
          ? [d.encounterId, d.encounterVersion]
          : [];
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              actionGate +
              reactionGuard +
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
            row.sheet,
            row.clock,
            ...actionArgs,
            JSON.stringify(rows),
            args[1],
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...(move?.updates ?? []).map((x) =>
          p
            .prepare(
              "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
            )
            .bind(
              JSON.stringify(x.sheet),
              args[1],
              x.characterId,
              rows.find((y) => y.characterId === x.characterId)!.revision,
              campaignId,
              d.operationId,
              commit,
            ),
        ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async condition(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = classicConditionCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ conditionAction: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + scope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const clock = row.clock ? JSON.parse(row.clock) : undefined;
      if (
        clock?.status === "active" &&
        (d.encounterId !== clock.encounterId ||
          d.encounterVersion !== clock.version ||
          !clock.order.some((x: { characterId: string }) => x.characterId === d.characterId))
      )
        return null;
      const updated = updateClassicCondition(JSON.parse(row.sheet), d, clock);
      if (!updated || updated.system !== CampaignSystem.Dnd35) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        conditions:
          updated.details?.conditions?.map((c) => ({
            conditionId: c.conditionId,
            sourceId: c.sourceId,
            roundsRemaining: c.roundsRemaining,
          })) ?? [],
      };
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async clericTurning(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = clericTurningSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ clericTurning: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      // GM confirms range, hearing, willingness, safety and the target set.
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=caster.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const symbolGuard =
        " AND EXISTS(SELECT 1 FROM character_inventory iv WHERE iv.character_id=caster.id AND iv.quantity>0 AND iv.item_id IN ('srd35-equipment-holy-symbol-wooden','srd35-equipment-holy-symbol-silver','srd35-item-holy-symbol-wooden','srd35-item-holy-symbol-silver'))";
      const clockQuery =
        "SELECT a.sheet," + encounter + " AS clock" + scope + joins + gate + symbolGuard;
      const row = await primary()
        .prepare(clockQuery)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const targets = (
        await primary()
          .prepare(
            "SELECT ch.id AS characterId,a.sheet,a.revision FROM characters ch JOIN character_sheets a ON ch.id=a.character_id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=? AND ch.deleted_at IS NULL AND cm.joined_at<=? AND a.revision<2147483647 AND ch.id IN(SELECT json_extract(value,'$.characterId') FROM json_each(?))",
          )
          .bind(campaignId, args[1], JSON.stringify(d.targets))
          .all<{ characterId: string; sheet: string; revision: number }>()
      ).results;
      if (
        targets.length !== d.targets.length ||
        targets.some(
          (t) =>
            !d.targets.some((x) => x.characterId === t.characterId && x.revision === t.revision),
        )
      )
        return null;
      const clock = row.clock ? JSON.parse(row.clock) : undefined;
      if (
        clock?.status === "active" &&
        targets.some(
          (t) => !clock.order.some((x: { characterId: string }) => x.characterId === t.characterId),
        )
      )
        return null;
      const next = resolveClericTurning(
        JSON.parse(row.sheet),
        d,
        targets.map((t) => ({ ...t, sheet: JSON.parse(t.sheet) })),
        clock,
        roll,
        true,
      );
      if (!next) return null;
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        results: next.results,
        targetRevisions: next.targets.map((t) => ({
          characterId: t.characterId,
          revision: (targets.find((x) => x.characterId === t.characterId)?.revision ?? 0) + 1,
        })),
      };
      const actionGate = d.encounterId
        ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
          branch +
          " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
          branch +
          " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)"
        : "";
      const actionArgs = actionGate
        ? [
            d.encounterId ?? null,
            d.encounterVersion ?? null,
            d.encounterId ?? null,
            d.encounterVersion ?? null,
          ]
        : [];
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,caster.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              symbolGuard +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND sh.revision=json_extract(j.value,'$.revision') AND sh.sheet=json_extract(j.value,'$.sheet'))) AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              actionGate +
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
            row.sheet,
            row.clock,
            JSON.stringify(targets),
            args[1],
            ...actionArgs,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(next.sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...next.targets.map((t) =>
          p
            .prepare(
              "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                proof,
            )
            .bind(
              JSON.stringify(t.sheet),
              args[1],
              t.characterId,
              targets.find((x) => x.characterId === t.characterId)?.revision ?? 0,
              campaignId,
              d.operationId,
              commit,
            ),
        ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async clericPower(
      token: string,
      campaignId: string,
      raw: unknown,
      now: Date,
      kind: "cleric" | "paladin" = "cleric",
    ) {
      const parsed = (kind === "paladin" ? paladinPowerSchema : clericPowerSchema).safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          [kind + "Power"]: true,
          ...([
            "luck",
            "strength",
            "travel",
            "dismiss-command",
            "destruction",
            "aura-of-courage",
          ].includes(d.power)
            ? { conditionAction: true }
            : {}),
          ...d,
        });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      // GM confirms range, hearing, willingness, safety and the target set.
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=caster.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const clockQuery = "SELECT a.sheet," + encounter + " AS clock" + scope + joins + gate;
      const row = await primary()
        .prepare(clockQuery)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const scan = kind === "paladin" && "scanTargets" in d ? d.scanTargets : undefined;
      const requested =
        scan ?? (d.targetId ? [{ characterId: d.targetId, revision: d.targetRevision }] : []);
      const targets = (
        await primary()
          .prepare(
            "SELECT ch.id AS characterId,a.sheet,a.revision FROM characters ch JOIN character_sheets a ON ch.id=a.character_id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=? AND ch.deleted_at IS NULL AND cm.joined_at<=? AND a.revision<2147483647 AND ch.id IN(SELECT json_extract(value,'$.characterId') FROM json_each(?))",
          )
          .bind(campaignId, args[1], JSON.stringify(requested))
          .all<{ characterId: string; sheet: string; revision: number }>()
      ).results;
      if (
        targets.length !== requested.length ||
        targets.some(
          (t) =>
            !requested.some((x) => x.characterId === t.characterId && x.revision === t.revision),
        )
      )
        return null;
      const clock = row.clock ? JSON.parse(row.clock) : undefined;
      if (
        clock?.status === "active" &&
        targets.some(
          (t) => !clock.order.some((x: { characterId: string }) => x.characterId === t.characterId),
        )
      )
        return null;
      const evaluate = (
        sheet: Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>,
        key: string,
      ) => {
        const stat = campaignRulesEngine
          .evaluate({ system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 }, sheet)
          ?.statistics.find((s) => s.key === key);
        return stat?.components.some((c) => c.key === "conditionCheckBlocked")
          ? undefined
          : stat?.value;
      };
      const next =
        kind === "paladin"
          ? scan
            ? resolvePaladinScan(
                JSON.parse(row.sheet),
                d,
                targets.map((t) => ({ ...t, sheet: JSON.parse(t.sheet) })),
                clock,
              )
            : resolvePaladinPower(
                JSON.parse(row.sheet),
                d,
                targets[0] ? JSON.parse(targets[0].sheet) : undefined,
                clock,
                roll,
                evaluate,
              )
          : resolveClericPower(
              JSON.parse(row.sheet),
              d,
              targets[0] ? JSON.parse(targets[0].sheet) : undefined,
              clock,
              roll,
              evaluate,
            );
      if (!next) return null;
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        results: next.results,
        targetRevisions: next.targets.map((t) => ({
          characterId: t.characterId,
          revision: (targets.find((x) => x.characterId === t.characterId)?.revision ?? 0) + 1,
        })),
      };
      const actionGate =
        d.encounterId &&
        ![
          "luck",
          "strength",
          "travel",
          "dismiss-command",
          "destruction",
          "aura-of-courage",
        ].includes(d.power)
          ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)"
          : "";
      const actionArgs = actionGate
        ? [
            d.encounterId ?? null,
            d.encounterVersion ?? null,
            d.encounterId ?? null,
            d.encounterVersion ?? null,
          ]
        : [];
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,caster.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND sh.revision=json_extract(j.value,'$.revision') AND sh.sheet=json_extract(j.value,'$.sheet'))) AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              actionGate +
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
            row.sheet,
            row.clock,
            JSON.stringify(targets),
            args[1],
            ...actionArgs,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(next.sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...next.targets.map((t) =>
          p
            .prepare(
              "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                proof,
            )
            .bind(
              JSON.stringify(t.sheet),
              args[1],
              t.characterId,
              targets.find((x) => x.characterId === t.characterId)?.revision ?? 0,
              campaignId,
              d.operationId,
              commit,
            ),
        ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async bardPerformance(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = bardPerformanceSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          bardPerformance: true,
          ...(d.action === "stop" || d.action === "interrupt" ? { conditionAction: true } : {}),
          ...d,
        });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      // GM confirms range, hearing, willingness, safety and the target set.
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=caster.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const clockQuery = "SELECT a.sheet," + encounter + " AS clock" + scope + joins + gate;
      const row = await primary()
        .prepare(clockQuery)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const targets = (
        await primary()
          .prepare(
            "SELECT ch.id AS characterId,a.sheet,a.revision FROM characters ch JOIN character_sheets a ON ch.id=a.character_id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=? AND ch.deleted_at IS NULL AND cm.joined_at<=? AND a.revision<2147483647 AND ch.id IN(SELECT json_extract(value,'$.characterId') FROM json_each(?))",
          )
          .bind(campaignId, args[1], JSON.stringify(d.targets))
          .all<{ characterId: string; sheet: string; revision: number }>()
      ).results;
      if (
        targets.length !== d.targets.length ||
        targets.some(
          (t) =>
            !d.targets.some((x) => x.characterId === t.characterId && x.revision === t.revision),
        )
      )
        return null;
      const clock = row.clock ? JSON.parse(row.clock) : undefined;
      if (
        clock?.status === "active" &&
        targets.some(
          (t) => !clock.order.some((x: { characterId: string }) => x.characterId === t.characterId),
        )
      )
        return null;
      const evaluate = (
        sheet: Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>,
        key: string,
      ) => {
        const stat = campaignRulesEngine
          .evaluate({ system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 }, sheet)
          ?.statistics.find((s) => s.key === key);
        return stat?.components.some((c) => c.key === "conditionCheckBlocked")
          ? undefined
          : stat?.value;
      };
      const next = performBard(
        JSON.parse(row.sheet),
        d,
        targets.map((t) => ({ ...t, sheet: JSON.parse(t.sheet) })),
        clock,
        roll,
        evaluate,
      );
      if (!next) return null;
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        results: next.results,
        targetRevisions: next.targets.map((t) => ({
          characterId: t.characterId,
          revision: (targets.find((x) => x.characterId === t.characterId)?.revision ?? 0) + 1,
        })),
      };
      const actionGate =
        d.encounterId && d.action !== "stop" && d.action !== "interrupt"
          ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)"
          : "";
      const actionArgs = actionGate
        ? [
            d.encounterId ?? null,
            d.encounterVersion ?? null,
            d.encounterId ?? null,
            d.encounterVersion ?? null,
          ]
        : [];
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,caster.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND sh.revision=json_extract(j.value,'$.revision') AND sh.sheet=json_extract(j.value,'$.sheet'))) AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              actionGate +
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
            row.sheet,
            row.clock,
            JSON.stringify(targets),
            args[1],
            ...actionArgs,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(next.sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...next.targets.map((t) =>
          p
            .prepare(
              "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                proof,
            )
            .bind(
              JSON.stringify(t.sheet),
              args[1],
              t.characterId,
              targets.find((x) => x.characterId === t.characterId)?.revision ?? 0,
              campaignId,
              d.operationId,
              commit,
            ),
        ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async bladewind(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = bladewindSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          bladewind: true,
          ...d,
        });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      // GM confirms range, hearing, willingness, safety and the target set.
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=caster.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const clockQuery = "SELECT a.sheet," + encounter + " AS clock" + scope + joins + gate;
      const row = await primary()
        .prepare(clockQuery)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const targets = (
        await primary()
          .prepare(
            "SELECT ch.id AS characterId,a.sheet,a.revision FROM characters ch JOIN character_sheets a ON ch.id=a.character_id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=? AND ch.deleted_at IS NULL AND cm.joined_at<=? AND a.revision<2147483647 AND ch.id IN(SELECT json_extract(value,'$.characterId') FROM json_each(?))",
          )
          .bind(campaignId, args[1], JSON.stringify(d.targets))
          .all<{ characterId: string; sheet: string; revision: number }>()
      ).results;
      if (
        targets.length !== d.targets.length ||
        targets.some(
          (t) =>
            !d.targets.some((x) => x.characterId === t.characterId && x.revision === t.revision),
        )
      )
        return null;
      const clock = row.clock ? JSON.parse(row.clock) : undefined;
      if (
        clock?.status === "active" &&
        targets.some(
          (t) => !clock.order.some((x: { characterId: string }) => x.characterId === t.characterId),
        )
      )
        return null;
      if (
        !clock ||
        clock.status !== "active" ||
        clock.encounterId !== d.encounterId ||
        clock.version !== d.encounterVersion ||
        clock.order[clock.turn]?.characterId !== d.characterId
      )
        return null;
      const actor = characterSheetSchema.safeParse(JSON.parse(row.sheet));
      if (!actor.success || actor.data.system !== CampaignSystem.Dnd35) return null;
      const state = verifiedSoulknife(actor.data);
      if (
        !state ||
        state.level < 9 ||
        !soulknifeAttackProfile(actor.data, "mind-blade") ||
        (state.lastMoveAction?.encounterId === clock.encounterId &&
          state.lastMoveAction?.version === clock.version)
      )
        return null;
      let sheet = actor.data;
      const hitResults = [];
      const updates = [];
      for (const t of d.targets) {
        const record = targets.find((x) => x.characterId === t.characterId);
        if (!record) return null;
        const r = campaignCombatEngine.attack(
          { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
          {
            attacker: sheet,
            target: JSON.parse(record.sheet),
            attackId: "mind-blade",
            attackIndex: 0,
            encounter: { id: clock.encounterId, round: clock.round },
          },
          roll,
        );
        if (!r) return null;
        if (r.attackerSheet?.system === CampaignSystem.Dnd35) sheet = r.attackerSheet;
        if (r.hit) updates.push({ characterId: t.characterId, sheet: r.targetSheet });
        hitResults.push({ characterId: t.characterId, hit: r.hit, damage: r.damage });
      }
      const next = { sheet, targets: updates };
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        targets: hitResults,
      };
      const actionGate =
        " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)";
      const actionArgs = actionGate
        ? [
            d.encounterId ?? null,
            d.encounterVersion ?? null,
            d.encounterId ?? null,
            d.encounterVersion ?? null,
          ]
        : [];
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,caster.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND sh.revision=json_extract(j.value,'$.revision') AND sh.sheet=json_extract(j.value,'$.sheet'))) AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              actionGate +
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
            row.sheet,
            row.clock,
            JSON.stringify(targets),
            args[1],
            ...actionArgs,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(next.sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...next.targets.map((t) =>
          p
            .prepare(
              "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                proof,
            )
            .bind(
              JSON.stringify(t.sheet),
              args[1],
              t.characterId,
              targets.find((x) => x.characterId === t.characterId)?.revision ?? 0,
              campaignId,
              d.operationId,
              commit,
            ),
        ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async monkPalmRelease(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = monkPalmReleaseSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ monkPalmRelease: true, conditionAction: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members am ON am.campaign_id=c.id AND am.user_id=caster.owner_id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND am.joined_at<=? AND tm.joined_at<=? AND a.revision=? AND t.revision=? AND a.revision<2147483647 AND t.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.targetId,
        ...args,
        ...characterRelease,
        args[1],
        args[1],
        d.expectedRevision,
        d.targetRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet AS caster,t.sheet AS target," +
            encounter +
            " AS clock" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{ caster: string; target: string; clock: string | null }>();
      if (!row) return null;
      const clock = row.clock ? JSON.parse(row.clock) : null;
      if (clock?.status === "active" && clock.order[clock.turn]?.characterId !== d.characterId)
        return null;
      const fortitude = campaignRulesEngine
        .evaluate({ system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 }, JSON.parse(row.target))
        ?.statistics.find((x) => x.key === "save.fortitude")?.value;
      const updated = releaseMonkPalm(
        JSON.parse(row.caster),
        JSON.parse(row.target),
        d,
        fortitude,
        roll,
      );
      if (!updated) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        targetRevision: d.targetRevision + (updated.save.success ? 0 : 1),
        save: updated.save,
      };
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND t.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(updated.attackerSheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...(!updated.save.success
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                    proof,
                )
                .bind(
                  JSON.stringify(updated.targetSheet),
                  args[1],
                  d.targetId,
                  d.targetRevision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async alchemyUse(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = alchemyUseSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          alchemyUse: true,
          ...d,
        });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              scope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(inventoryRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...inventoryRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members am ON am.campaign_id=c.id AND am.user_id=caster.owner_id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id JOIN character_inventory iv ON iv.character_id=caster.id AND iv.id=? AND iv.item_id=? JOIN d20_catalog_entities def ON def.system=p.system AND def.ruleset_version=p.ruleset_version AND def.sheet_version=p.sheet_version AND def.kind='equipment' AND def.entity_id=iv.item_id AND def.revision=?";
      const gate =
        eligible +
        requireReleaseFlags(inventoryRelease) +
        " AND am.joined_at<=? AND tm.joined_at<=? AND a.revision=? AND t.revision=? AND a.revision<2147483647 AND t.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.targetId,
        d.inventoryEntryId,
        d.itemId,
        d.itemRevision,
        ...args,
        ...inventoryRelease,
        args[1],
        args[1],
        d.expectedRevision,
        d.targetRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet AS caster,t.sheet AS target,iv.quantity,def.document,def.fingerprint," +
            encounter +
            " AS clock" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{
          caster: string;
          target: string;
          clock: string | null;
          quantity: number;
          document: string;
          fingerprint: string;
        }>();
      // A concurrent winner may have consumed the inventory between the first receipt
      // lookup and admission. Re-read before treating that race as a denial.
      const replay = async () => {
        const saved = await read();
        return saved?.request === request ? JSON.parse(saved.result) : null;
      };
      if (!row) return replay();
      const clock = row.clock ? JSON.parse(row.clock) : null;
      if (clock?.status === "active" && clock.order[clock.turn]?.characterId !== d.characterId)
        return null;
      if (!clock) return null;
      const target = JSON.parse(row.target);
      const definition = await createD20CatalogStore(db).resolveMatch(
        {
          kind: "equipment",
          id: d.itemId,
          revision: d.itemRevision,
          system: "dnd-3.5",
          rulesetVersion: 1,
          sheetVersion: 1,
          fingerprint: row.fingerprint,
          visibility: "catalog",
        },
        row.fingerprint,
        { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
      );
      if (!definition) return replay();
      const updated = resolveAlchemyUse(
        JSON.parse(row.caster),
        target,
        definition,
        d,
        clock,
        row.quantity,
        roll,
      );
      if (!updated) return replay();
      const splash = d.splashTargets ?? [];
      if (
        new Set(splash.map((x) => x.characterId)).size !== splash.length ||
        splash.some(
          (x) =>
            x.characterId === d.characterId ||
            x.characterId === d.targetId ||
            !clock.order.some((y: { characterId: string }) => y.characterId === x.characterId),
        )
      )
        return null;
      const splashRows = splash.length
        ? (
            await primary()
              .prepare(
                "SELECT ch.id AS characterId,a.revision,a.sheet FROM characters ch JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=? AND ch.deleted_at IS NULL AND cm.joined_at<=? AND a.revision<2147483647 AND ch.id IN(SELECT json_extract(value,'$.characterId') FROM json_each(?))",
              )
              .bind(campaignId, args[1], JSON.stringify(splash))
              .all<{ characterId: string; revision: number; sheet: string }>()
          ).results
        : [];
      if (
        splashRows.length !== splash.length ||
        splashRows.some(
          (x) => !splash.some((y) => y.characterId === x.characterId && y.revision === x.revision),
        )
      )
        return replay();
      const extra = splashRows.map((x) => ({
        ...x,
        next: resolveAlchemySplash(
          JSON.parse(x.sheet),
          definition,
          { ...d, splashTargets: splash.filter((y) => y.characterId === x.characterId) },
          clock,
          updated.hit,
          updated.augmented,
          roll,
        ),
      }));
      if (extra.some((x) => !x.next)) return replay();
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        targetRevision: d.targetRevision + (d.targetId === d.characterId || updated.hit ? 1 : 0),
        hit: updated.hit,
        damage: updated.damage,
        attack: updated.attack,
        save: updated.save,
        duration: updated.duration,
        augmented: updated.augmented,
        splashRevisions: extra.map((x) => ({
          characterId: x.characterId,
          revision: x.revision + 1,
        })),
      };
      const channelGate =
        " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)";
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND sh.revision=json_extract(j.value,'$.revision') AND sh.sheet=json_extract(j.value,'$.sheet'))) AND a.sheet=? AND t.sheet=? AND iv.quantity=? AND def.document=? AND def.fingerprint=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision) AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              channelGate +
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
            JSON.stringify(splashRows),
            args[1],
            row.caster,
            row.target,
            row.quantity,
            row.document,
            row.fingerprint,
            row.clock,
            d.encounterId,
            d.encounterVersion,
            d.encounterId,
            d.encounterVersion,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(updated.sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        row.quantity === 1
          ? p
              .prepare(
                "DELETE FROM character_inventory WHERE id=? AND character_id=? AND quantity=1" +
                  proof,
              )
              .bind(d.inventoryEntryId, d.characterId, campaignId, d.operationId, commit)
          : p
              .prepare(
                "UPDATE character_inventory SET quantity=quantity-1,updated_at=? WHERE id=? AND character_id=? AND quantity=?" +
                  proof,
              )
              .bind(
                args[1],
                d.inventoryEntryId,
                d.characterId,
                row.quantity,
                campaignId,
                d.operationId,
                commit,
              ),
        ...(d.targetId !== d.characterId && updated.hit
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                    proof,
                )
                .bind(
                  JSON.stringify(updated.targetSheet),
                  args[1],
                  d.targetId,
                  d.targetRevision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
        ...extra.map((x) =>
          p
            .prepare(
              "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                proof,
            )
            .bind(
              JSON.stringify(x.next),
              args[1],
              x.characterId,
              x.revision,
              campaignId,
              d.operationId,
              commit,
            ),
        ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async specialAttack(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = specialAttackCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          specialAttack: true,
          conditionAction: d.featureId === "conductivity",
          ...d,
        });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members am ON am.campaign_id=c.id AND am.user_id=caster.owner_id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND am.joined_at<=? AND tm.joined_at<=? AND a.revision=? AND t.revision=? AND a.revision<2147483647 AND t.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.targetId,
        ...args,
        ...characterRelease,
        args[1],
        args[1],
        d.expectedRevision,
        d.targetRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet AS caster,t.sheet AS target," +
            encounter +
            " AS clock" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{ caster: string; target: string; clock: string | null }>();
      if (!row) return null;
      const clock = row.clock ? JSON.parse(row.clock) : null;
      if (
        d.featureId !== "conductivity" &&
        clock?.status === "active" &&
        clock.order[clock.turn]?.characterId !== d.characterId
      )
        return null;
      if (!clock) return null;
      const target = JSON.parse(row.target);
      if ((d.featureId === "staff-of-charming") !== !!d.staffCharm) return null;
      const staff = d.staffCharm
        ? await primary()
            .prepare(
              "SELECT def.document,def.fingerprint FROM character_inventory i JOIN d20_catalog_entities def ON def.entity_id=i.item_id AND def.system='dnd-3.5' AND def.ruleset_version=1 AND def.sheet_version=1 AND def.kind='magic-item' WHERE i.character_id=? AND i.id=? AND i.quantity=1 AND i.item_id='srd35-staff-staff-of-charming' AND def.revision=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision)",
            )
            .bind(d.characterId, d.staffCharm.inventoryEntryId, d.staffCharm.itemRevision)
            .first<{ document: string; fingerprint: string }>()
        : undefined;
      if (d.staffCharm && !staff) return null;
      const staffDefinition =
        staff && d.staffCharm
          ? await createD20CatalogStore(db).resolveMatch(
              {
                kind: "magic-item",
                id: "srd35-staff-staff-of-charming",
                revision: d.staffCharm.itemRevision,
                system: "dnd-3.5",
                rulesetVersion: 1,
                sheetVersion: 1,
                fingerprint: staff.fingerprint,
                visibility: "catalog",
              },
              staff.fingerprint,
              { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
            )
          : undefined;
      if (d.staffCharm && !staffDefinition) return null;
      const updated = d.staffCharm
        ? resolveCharmingStaff(JSON.parse(row.caster), target, staffDefinition, d, clock, roll)
        : resolveSpecialAttack(
            JSON.parse(row.caster),
            target,
            d,
            clock,
            roll,
            (sheet, kind) =>
              campaignRulesEngine
                .evaluate({ system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 }, sheet)
                ?.statistics.find((x) => x.key === "save." + kind)?.value,
          );
      if (!updated) return null;
      const source = characterSheetSchema.safeParse(JSON.parse(row.caster));
      const damageType =
        source.success && source.data.system === CampaignSystem.Dnd35
          ? source.data.details?.features?.find((x) => x.featureId === d.featureId)?.specialSave
              ?.effect
          : undefined;
      const recordedTarget =
        updated.result.targetChanged &&
        (d.featureId === "conductivity" ||
          (damageType?.kind === "damage" && damageType.type === "electricity"))
          ? recordConductivity(
              updated.targetSheet,
              updated.result.damage,
              "electricity",
              clock,
              d.operationId,
            )
          : updated.targetSheet;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        targetRevision: d.targetRevision + (updated.result.targetChanged ? 1 : 0),
        ...updated.result,
      };
      const channelGate =
        d.featureId === "conductivity"
          ? ""
          : " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)";
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND t.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              channelGate +
              (staff && d.staffCharm
                ? " AND EXISTS(SELECT 1 FROM character_inventory i JOIN d20_catalog_entities def ON def.entity_id=i.item_id AND def.system=p.system AND def.ruleset_version=p.ruleset_version AND def.sheet_version=p.sheet_version AND def.kind='magic-item' WHERE i.id=? AND i.character_id=caster.id AND i.item_id='srd35-staff-staff-of-charming' AND i.quantity=1 AND def.revision=? AND def.fingerprint=? AND def.document=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision))"
                : "") +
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
            row.target,
            row.clock,
            ...(channelGate
              ? [d.encounterId, d.encounterVersion, d.encounterId, d.encounterVersion]
              : []),
            ...(staff && d.staffCharm
              ? [
                  d.staffCharm.inventoryEntryId,
                  d.staffCharm.itemRevision,
                  staff.fingerprint,
                  staff.document,
                ]
              : []),
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(updated.sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...(updated.result.targetChanged
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                    proof,
                )
                .bind(
                  JSON.stringify(recordedTarget),
                  args[1],
                  d.targetId,
                  d.targetRevision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async psionicDispel(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = psionicDispelCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          psionicDispel: true,
          ...d,
        });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members am ON am.campaign_id=c.id AND am.user_id=caster.owner_id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND am.joined_at<=? AND tm.joined_at<=? AND a.revision=? AND t.revision=? AND a.revision<2147483647 AND t.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.targetId,
        ...args,
        ...characterRelease,
        args[1],
        args[1],
        d.expectedRevision,
        d.targetRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet AS caster,t.sheet AS target," +
            encounter +
            " AS clock" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{ caster: string; target: string; clock: string | null }>();
      if (!row) return null;
      const clock = row.clock ? JSON.parse(row.clock) : null;
      if (clock?.status === "active" && clock.order[clock.turn]?.characterId !== d.characterId)
        return null;
      if (!clock) return null;
      const target = JSON.parse(row.target);
      const updated = resolvePsionicDispel(JSON.parse(row.caster), target, d, clock, roll);
      if (!updated) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        targetRevision: d.targetRevision + (updated.removed > 0 ? 1 : 0),
        checks: updated.checks,
        removed: updated.removed,
        points: updated.points,
      };
      const channelGate =
        " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)";
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND t.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              channelGate +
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
            row.target,
            row.clock,
            d.encounterId,
            d.encounterVersion,
            d.encounterId,
            d.encounterVersion,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(updated.sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...(updated.removed > 0
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                    proof,
                )
                .bind(
                  JSON.stringify(updated.targetSheet),
                  args[1],
                  d.targetId,
                  d.targetRevision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async targetedPower(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = targetedPowerSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          targetedPower: true,
          ...d,
        });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members am ON am.campaign_id=c.id AND am.user_id=caster.owner_id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND am.joined_at<=? AND tm.joined_at<=? AND a.revision=? AND t.revision=? AND a.revision<2147483647 AND t.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.targetId,
        ...args,
        ...characterRelease,
        args[1],
        args[1],
        d.expectedRevision,
        d.targetRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet AS caster,t.sheet AS target," +
            encounter +
            " AS clock" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{ caster: string; target: string; clock: string | null }>();
      if (!row) return null;
      const clock = row.clock ? JSON.parse(row.clock) : null;
      if (clock?.status === "active" && clock.order[clock.turn]?.characterId !== d.characterId)
        return null;
      if (!clock) return null;
      const stored = d.storedInventoryEntryId
        ? await primary()
            .prepare(
              "SELECT item_id AS itemId FROM character_inventory WHERE character_id=? AND id=? AND quantity=1",
            )
            .bind(d.characterId, d.storedInventoryEntryId)
            .first<{ itemId: string }>()
        : null;
      if (d.storedInventoryEntryId && !stored) return null;
      let storedDefinition: unknown;
      if (stored) {
        const parsed = characterSheetSchema.safeParse(JSON.parse(row.caster));
        if (
          !parsed.success ||
          parsed.data.system !== CampaignSystem.Dnd35 ||
          !parsed.data.details?.psionicItems?.some(
            (x) => x.inventoryEntryId === d.storedInventoryEntryId && x.itemId === stored.itemId,
          )
        )
          return null;
        const ledger = parsed.data.details?.psionicItems?.find(
          (x) => x.inventoryEntryId === d.storedInventoryEntryId,
        );
        if (ledger?.category === "dorje") {
          const found = await primary()
            .prepare(
              "SELECT revision,fingerprint FROM d20_catalog_entities WHERE system='dnd-3.5' AND ruleset_version=1 AND sheet_version=1 AND kind='magic-item' AND entity_id=? ORDER BY revision DESC LIMIT 1",
            )
            .bind(stored.itemId)
            .first<{ revision: number; fingerprint: string }>();
          if (!found) return null;
          const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
          storedDefinition = await createD20CatalogStore(db).resolveMatch(
            {
              kind: "magic-item",
              id: stored.itemId,
              revision: found.revision,
              ...pin,
              fingerprint: found.fingerprint,
              visibility: "catalog",
            },
            found.fingerprint,
            pin,
          );
          if (!storedDefinition) return null;
        }
      }
      const target = JSON.parse(row.target);
      const chain = d.chain ?? [];
      if (
        new Set(chain.map((x) => x.characterId)).size !== chain.length ||
        chain.some((x) => x.characterId === d.characterId || x.characterId === d.targetId)
      )
        return null;
      const chainRows = chain.length
        ? (
            await primary()
              .prepare(
                "SELECT ch.id AS characterId,a.revision,a.sheet FROM characters ch JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=? AND ch.deleted_at IS NULL AND cm.joined_at<=? AND a.revision<2147483647 AND ch.id IN(SELECT json_extract(value,'$.characterId') FROM json_each(?))",
              )
              .bind(campaignId, args[1], JSON.stringify(chain))
              .all<{ characterId: string; revision: number; sheet: string }>()
          ).results
        : [];
      if (
        chainRows.length !== chain.length ||
        chainRows.some(
          (x) => !chain.some((y) => y.characterId === x.characterId && y.revision === x.revision),
        )
      )
        return null;
      const casterOriginal = characterSheetSchema.safeParse(JSON.parse(row.caster));
      const grappling =
        casterOriginal.success && casterOriginal.data.system === CampaignSystem.Dnd35
          ? grappleManifestation(casterOriginal.data)
          : null;
      if (grappling && (d.defensively || storedDefinition)) return null;
      const mapped =
        casterOriginal.success &&
        casterOriginal.data.system === CampaignSystem.Dnd35 &&
        casterOriginal.data.details?.featContext?.tacticalPosition?.encounterId ===
          clock.encounterId &&
        !!casterOriginal.data.details?.featContext?.tacticalPosition?.side;
      const reactionsRows = mapped ? await reactionRows(campaignId, clock, args[1]) : [];
      if (!reactionsRows) return null;
      const reaction =
        mapped && !d.defensively && !storedDefinition && !grappling
          ? resolveActionReactions(
              JSON.parse(row.caster),
              d.characterId,
              reactionsRows.map((x) => ({
                characterId: x.characterId,
                sheet: JSON.parse(x.sheet),
              })),
              clock,
              roll,
            )
          : null;
      if (mapped && !d.defensively && !storedDefinition && !grappling && !reaction) return null;
      if (d.defensively && (!mapped || storedDefinition)) return null;

      const conMod = reaction
        ? campaignRulesEngine
            .evaluate({ system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 }, reaction.sheet)
            ?.statistics.find((x) => x.key === "skill.concentration")?.value
        : undefined;
      const concentration = (reaction?.reactions ?? [])
        .filter((x) => x.damage > 0)
        .map((x) => {
          const die = roll(20),
            dc = 11 + x.damage,
            modifier = conMod ?? 0;
          return { roll: die, dc, modifier, success: die + modifier >= dc };
        });
      if (
        d.defensively &&
        casterOriginal.success &&
        casterOriginal.data.system === CampaignSystem.Dnd35
      ) {
        const modifier =
          (campaignRulesEngine
            .evaluate(
              { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
              casterOriginal.data,
            )
            ?.statistics.find((x) => x.key === "skill.concentration")?.value ?? 0) +
          psionicContextBonus(casterOriginal.data, "manifest-defensively");
        const die = roll(20),
          dc = 16;
        concentration.push({ roll: die, dc, modifier, success: die + modifier >= dc });
      }
      if (grappling) {
        const die = roll(20);
        concentration.push({
          roll: die,
          dc: grappling.dc,
          modifier: grappling.modifier,
          success: die + grappling.modifier >= grappling.dc,
        });
      }
      const interrupted = !!reaction?.stopped || concentration.some((x) => !x.success);
      const changedTarget = reaction?.updates.find((x) => x.characterId === d.targetId)?.sheet;
      const changedChain = chainRows.map((x) => ({
        ...x,
        sheet:
          reaction?.updates.find((y) => y.characterId === x.characterId)?.sheet ??
          JSON.parse(x.sheet),
      }));
      const updated = resolveTargetedPower(
        reaction?.stopped ? JSON.parse(row.caster) : (reaction?.sheet ?? JSON.parse(row.caster)),
        changedTarget ?? target,
        d,
        clock,
        roll,
        changedChain,
        interrupted,
        storedDefinition,
        !!grappling,
      );
      if (!updated) return null;
      const { sheet: spentSheet, targetSheet: baseTarget, secondary, ...outcome } = updated;
      const targetSheet =
        d.energy === "electricity" && updated.damage
          ? recordConductivity(baseTarget, updated.damage, "electricity", clock, d.operationId)
          : baseTarget;
      const sheet =
        reaction?.stopped && spentSheet.system === CampaignSystem.Dnd35
          ? characterSheetSchema.parse({
              ...reaction.sheet,
              details: {
                ...reaction.sheet.details,
                psionics: spentSheet.details?.psionics,
                psionicItems: spentSheet.details?.psionicItems,
              },
            })
          : spentSheet;
      const targetChanged = updated.damage > 0 || !!changedTarget;
      const chainUpdates = changedChain.map((x) => ({
        characterId: x.characterId,
        sheet: secondary.find((y) => y.characterId === x.characterId)?.sheet ?? x.sheet,
        damage: secondary.find((y) => y.characterId === x.characterId)?.damage ?? 0,
        changed:
          !!reaction?.updates.find((y) => y.characterId === x.characterId) ||
          !!secondary.find((y) => y.characterId === x.characterId && y.damage > 0),
      }));

      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        targetRevision: d.targetRevision + Number(targetChanged),
        ...(reaction || d.defensively || grappling
          ? {
              provoked: reaction?.reactions ?? [],
              interrupted,
              concentration,
            }
          : {}),
        ...outcome,
        secondary: secondary.map((x) => ({
          characterId: x.characterId,
          damage: x.damage,
          revision:
            chainRows.find((y) => y.characterId === x.characterId)!.revision +
            Number(chainUpdates.find((y) => y.characterId === x.characterId)?.changed),
        })),
      };
      const channelGate =
        " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)";
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND sh.revision=json_extract(j.value,'$.revision') AND sh.sheet=json_extract(j.value,'$.sheet'))) AND a.sheet=? AND t.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              channelGate +
              reactionGuard +
              " AND (? IS NULL OR EXISTS(SELECT 1 FROM character_inventory vi WHERE vi.character_id=caster.id AND vi.id=? AND vi.item_id=? AND vi.quantity=1))" +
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
            JSON.stringify(chainRows),
            args[1],
            row.caster,
            row.target,
            row.clock,
            ...(channelGate
              ? [d.encounterId, d.encounterVersion, d.encounterId, d.encounterVersion]
              : []),
            JSON.stringify(reactionsRows),
            args[1],
            d.storedInventoryEntryId ?? null,
            d.storedInventoryEntryId ?? null,
            stored?.itemId ?? null,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...(targetChanged
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                    proof,
                )
                .bind(
                  JSON.stringify(targetSheet),
                  args[1],
                  d.targetId,
                  d.targetRevision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
        ...chainUpdates
          .filter((x) => x.changed)
          .map((x) =>
            p
              .prepare(
                "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                  proof,
              )
              .bind(
                JSON.stringify(
                  d.energy === "electricity" && x.damage
                    ? recordConductivity(x.sheet, x.damage, "electricity", clock, d.operationId)
                    : x.sheet,
                ),
                args[1],
                x.characterId,
                chainRows.find((y) => y.characterId === x.characterId)!.revision,
                campaignId,
                d.operationId,
                commit,
              ),
          ),
        ...(reaction?.updates ?? [])
          .filter(
            (x) =>
              x.characterId !== d.targetId &&
              !chainRows.some((y) => y.characterId === x.characterId),
          )
          .map((x) =>
            p
              .prepare(
                "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                  proof,
              )
              .bind(
                JSON.stringify(x.sheet),
                args[1],
                x.characterId,
                reactionsRows.find((y) => y.characterId === x.characterId)!.revision,
                campaignId,
                d.operationId,
                commit,
              ),
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async crystalDelivery(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = crystalDeliverySchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          crystalDelivery: true,
          conditionAction: d.mode === "touch",
          ...d,
        });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members am ON am.campaign_id=c.id AND am.user_id=caster.owner_id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND am.joined_at<=? AND tm.joined_at<=? AND a.revision=? AND t.revision=? AND a.revision<2147483647 AND t.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.targetId,
        ...args,
        ...characterRelease,
        args[1],
        args[1],
        d.expectedRevision,
        d.targetRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet AS caster,t.sheet AS target," +
            encounter +
            " AS clock" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{ caster: string; target: string; clock: string | null }>();
      if (!row) return null;
      const clock = row.clock ? JSON.parse(row.clock) : null;
      if (clock?.status === "active" && clock.order[clock.turn]?.characterId !== d.characterId)
        return null;
      if (!clock) return null;
      const target = JSON.parse(row.target);
      const targetEval = campaignRulesEngine.evaluate(
        { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
        target,
      );
      const touch = targetEval?.statistics.find((x) => x.key === "armorClass.touch")?.value;
      const updated = resolveCrystalDelivery(
        JSON.parse(row.caster),
        target,
        d,
        clock,
        touch,
        target.details?.combat?.spellResistance ?? 0,
        roll,
      );
      if (!updated) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        targetRevision: d.targetRevision + (updated.damage > 0 ? 1 : 0),
        hit: updated.hit,
        resisted: updated.resisted,
        damage: updated.damage,
        roll: updated.roll,
        modifier: updated.modifier,
      };
      const channelGate =
        d.mode === "channel"
          ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)"
          : "";
      const commit = crypto.randomUUID(),
        p = primary(),
        proof =
          " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND t.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              channelGate +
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
            row.target,
            row.clock,
            ...(channelGate
              ? [d.encounterId, d.encounterVersion, d.encounterId, d.encounterVersion]
              : []),
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(updated.sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...(updated.damage > 0
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                    proof,
                )
                .bind(
                  JSON.stringify(updated.targetSheet),
                  args[1],
                  d.targetId,
                  d.targetRevision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async soulknifeAction(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.monkAction(token, campaignId, raw, now, "soulknife");
    },
    async wilderAction(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.monkAction(token, campaignId, raw, now, "wilder");
    },
    async psychicWarriorAction(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.monkAction(token, campaignId, raw, now, "psychicWarrior");
    },
    async psionAction(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.monkAction(token, campaignId, raw, now, "psion");
    },
    async wizardAction(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.monkAction(token, campaignId, raw, now, "wizard");
    },
    async sorcererAction(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.monkAction(token, campaignId, raw, now, "sorcerer");
    },
    async fighterAction(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.monkAction(token, campaignId, raw, now, "fighter");
    },
    async rangerAction(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.monkAction(token, campaignId, raw, now, "ranger");
    },
    async paladinAction(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.monkAction(token, campaignId, raw, now, "paladin");
    },
    async paladinPower(token: string, campaignId: string, raw: unknown, now: Date) {
      return this.clericPower(token, campaignId, raw, now, "paladin");
    },
    async monkAction(
      token: string,
      campaignId: string,
      raw: unknown,
      now: Date,
      kind:
        | "monk"
        | "paladin"
        | "ranger"
        | "fighter"
        | "sorcerer"
        | "wizard"
        | "psion"
        | "wilder"
        | "psychicWarrior"
        | "soulknife" = "monk",
    ) {
      const parsed = (
          kind === "wilder"
            ? wilderCommandSchema
            : kind === "soulknife"
              ? soulknifeCommandSchema
              : kind === "psychicWarrior"
                ? psychicWarriorCommandSchema
                : kind === "psion"
                  ? psionCommandSchema
                  : kind === "sorcerer" || kind === "wizard"
                    ? sorcererCommandSchema
                    : kind === "fighter"
                      ? fighterCommandSchema
                      : kind === "ranger"
                        ? rangerCommandSchema
                        : kind === "paladin"
                          ? paladinCommandSchema
                          : monkCommandSchema
        ).safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        actionScope = scope,
        request = JSON.stringify({
          [kind + "Action"]: true,
          ...([
            "draw",
            "dismiss",
            "charge",
            "break-blade",
            "null-field",
            "astral-injury",
            "astral-position",
            "astral-move",
            "astral-slide",
            "crystal-save",
            "crystal-resistance",
            "crystal-injury",
            "crystal-communicate",
            "crystal-position",
            "crystal-move",
            "crystal-skill",
            "familiar-distance",
            "familiar-injury",
            "familiar-save",
            "familiar-communicate",
            "familiar-resistance",
            "familiar-skill",
            "familiar-location",
            "familiar-position",
            "familiar-move",
            "familiar-detach",
            "lose-familiar",
            "companion-distance",
            "companion-damage",
            "companion-save",
            "wilderness-move",
            "mount-distance",
            "mount-time",
            "mount-injury",
            "mount-save",
            "mount-move",
            "dismiss-mount",
          ].includes(d.action)
            ? { conditionAction: true }
            : {}),
          ...d,
        });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              actionScope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...characterRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND (c.owner_id=s.user_id OR ch.owner_id=s.user_id)";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + actionScope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const rawSheet = JSON.parse(row.sheet),
        clock = row.clock ? JSON.parse(row.clock) : undefined;
      const psionItemCommand = kind === "psion" ? psionCommandSchema.safeParse(d) : undefined;
      const crownId = psionItemCommand?.success
        ? psionItemCommand.data.storedInventoryEntryId
        : undefined;
      let crownItem: { itemId: string; revision: number; fingerprint: string } | null = null;
      let crownDefinition: unknown;
      if (crownId) {
        crownItem = await primary()
          .prepare(
            "SELECT iv.item_id AS itemId,def.revision,def.fingerprint FROM character_inventory iv JOIN d20_catalog_entities def ON def.entity_id=iv.item_id AND def.system='dnd-3.5' AND def.ruleset_version=1 AND def.sheet_version=1 AND def.kind='magic-item' WHERE iv.character_id=? AND iv.id=? AND iv.quantity=1 ORDER BY def.revision DESC LIMIT 1",
          )
          .bind(d.characterId, crownId)
          .first<{ itemId: string; revision: number; fingerprint: string }>();
        if (!crownItem) return null;
        const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
        crownDefinition = await createD20CatalogStore(db).resolveMatch(
          {
            kind: "magic-item",
            id: crownItem.itemId,
            revision: crownItem.revision,
            ...pin,
            fingerprint: crownItem.fingerprint,
            visibility: "catalog",
          },
          crownItem.fingerprint,
          pin,
        );
        if (!crownDefinition) return null;
      }
      const wizardCmd = sorcererCommandSchema.safeParse(d);
      const copy = kind === "wizard" && d.action === "copy-spell";
      const startingBook = kind === "wizard" && d.action === "advance" && !rawSheet.details?.wizard,
        buyBook = kind === "wizard" && d.action === "buy-spellbook",
        bookMutation =
          kind === "wizard" &&
          [
            "copy-spell",
            "register-spellbook",
            "duplicate-spell",
            "lose-spellbook",
            "buy-spellbook",
          ].includes(d.action),
        bookGate = startingBook || bookMutation;
      const purchase =
        ((kind === "sorcerer" || kind === "wizard") && d.action === "familiar") ||
        copy ||
        buyBook ||
        (kind === "wizard" && d.action === "duplicate-spell");
      let newBookId = startingBook || buyBook ? d.operationId : undefined;
      const bookRows = bookGate
        ? (
            await primary()
              .prepare(
                "SELECT id,quantity FROM character_inventory WHERE character_id=? AND item_id=? ORDER BY id",
              )
              .bind(d.characterId, wizardBookItemId)
              .all<{ id: string; quantity: number }>()
          ).results
        : [];
      const ownedIds = bookRows.filter((x) => x.quantity > 0).map((x) => x.id);
      const selectedBook = wizardCmd.success
        ? bookRows.find((x) => x.id === wizardCmd.data.bookId)
        : undefined;
      const splitBook =
        kind === "wizard" &&
        d.action === "register-spellbook" &&
        selectedBook &&
        selectedBook.quantity > 1;
      if (splitBook) newBookId = d.operationId;
      if (
        kind === "wizard" &&
        d.action === "register-spellbook" &&
        selectedBook?.quantity === 1 &&
        rawSheet.details?.wizard?.books?.some((b: { id: string }) => b.id === selectedBook.id)
      )
        return null;

      if (
        bookGate &&
        !startingBook &&
        !buyBook &&
        !rawSheet.details?.wizard?.books &&
        d.action !== "register-spellbook"
      )
        return null;
      const catalogGuard = bookGate
        ? " AND (SELECT enabled FROM feature_flag_changes WHERE key='inventory' ORDER BY revision DESC LIMIT 1)=1 AND EXISTS(SELECT 1 FROM ruleset_catalog_items i WHERE i.system=p.system AND i.ruleset_version=p.ruleset_version AND i.item_id=?) AND (SELECT count(*) FROM character_inventory WHERE character_id=ch.id)<500 AND (SELECT coalesce(json_group_array(json_object('id',id,'quantity',quantity)),'[]') FROM (SELECT id,quantity FROM character_inventory WHERE character_id=ch.id AND item_id=? ORDER BY id))=?"
        : "";
      const bookContext = bookGate
        ? { startingBookId: startingBook ? newBookId : undefined, newBookId, ownedIds }
        : undefined;
      let spellDef: unknown, spellFingerprint: string | undefined;
      if (copy) {
        if (!wizardCmd.success || !wizardCmd.data.copySpellId || !wizardCmd.data.copySpellRevision)
          return null;
        const match = await primary()
          .prepare(
            "SELECT fingerprint FROM d20_catalog_entities WHERE system='dnd-3.5' AND ruleset_version=1 AND sheet_version=1 AND kind='spell' AND entity_id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=d20_catalog_entities.system AND n.ruleset_version=d20_catalog_entities.ruleset_version AND n.sheet_version=d20_catalog_entities.sheet_version AND n.kind=d20_catalog_entities.kind AND n.entity_id=d20_catalog_entities.entity_id AND n.revision>d20_catalog_entities.revision)",
          )
          .bind(wizardCmd.data.copySpellId, wizardCmd.data.copySpellRevision)
          .first<{ fingerprint: string }>();
        if (!match) return null;
        spellFingerprint = match.fingerprint;
        spellDef = await createD20CatalogStore(db).resolveMatch(
          {
            kind: "spell",
            id: wizardCmd.data.copySpellId,
            revision: wizardCmd.data.copySpellRevision,
            system: "dnd-3.5",
            rulesetVersion: 1,
            sheetVersion: 1,
            fingerprint: match.fingerprint,
            visibility: "catalog",
          },
          match.fingerprint,
          { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
        );
        if (!spellDef) return null;
      }
      const coins = ["cp", "sp", "gp", "pp"] as const;
      const walletColumns = coins
        .map(
          (unit) =>
            "coalesce((SELECT balance FROM character_coin_balances WHERE character_id=? AND denomination='" +
            unit +
            "'),0) AS " +
            unit,
        )
        .join(",");
      const wallet = purchase
        ? await primary()
            .prepare("SELECT " + walletColumns)
            .bind(...coins.map(() => d.characterId))
            .first<{ cp: number; sp: number; gp: number; pp: number }>()
        : undefined;
      const fortitude =
        kind === "sorcerer" || kind === "wizard"
          ? campaignRulesEngine
              .evaluate({ system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 }, rawSheet)
              ?.statistics.find((x) => x.key === "save.fortitude")?.value
          : undefined;
      const sorcerer =
        kind === "sorcerer" || kind === "wizard"
          ? updateSorcerer(
              rawSheet,
              d,
              clock,
              roll,
              fortitude,
              wallet ?? undefined,
              kind,
              spellDef,
              bookContext,
            )
          : null;
      let deviceCheck: { roll: number; modifier: number; dc: number; success: boolean } | undefined;
      let updated =
        kind === "sorcerer" || kind === "wizard"
          ? sorcerer?.sheet
          : kind === "psion"
            ? updatePsion(rawSheet, d, clock, roll, crownDefinition, (check) => {
                deviceCheck = check;
              })
            : (kind === "wilder"
                ? updateWilder
                : kind === "soulknife"
                  ? updateSoulknife
                  : kind === "psychicWarrior"
                    ? updatePsychicWarrior
                    : kind === "fighter"
                      ? updateFighter
                      : kind === "ranger"
                        ? updateRanger
                        : kind === "paladin"
                          ? updatePaladin
                          : updateMonk)(rawSheet, d, clock, roll);
      if (!updated || updated.system !== CampaignSystem.Dnd35) return null;
      const psionMove = kind === "psion" ? psionCommandSchema.safeParse(d) : null;
      const movement =
        psionMove?.success && psionMove.data.action === "astral-move" ? psionMove.data : null;
      const rows = movement && clock ? await reactionRows(campaignId, clock, args[1]) : [];
      if (!rows) return null;
      const reaction =
        movement && clock && movement.astralId && movement.path
          ? resolveConstructMovementReactions(
              rawSheet,
              movement.astralId,
              movement.characterId,
              rows.map((x) => ({ characterId: x.characterId, sheet: JSON.parse(x.sheet) })),
              movement.path,
              clock,
              roll,
              { fiveFootStep: movement.astralFiveFootStep },
            )
          : undefined;
      if (movement && !reaction) return null;
      if (reaction?.mapped && movement) {
        const moved = reaction.sheet.details?.summonedCreatures?.find(
          (x) => x.summonId === movement.astralId,
        );
        if (!moved?.astral) return null;
        updated = characterSheetSchema.parse({
          ...updated,
          details: {
            ...updated.details,
            summonedCreatures: updated.details?.summonedCreatures?.map((x) =>
              x.summonId === movement.astralId
                ? {
                    ...x,
                    hitPoints: moved.hitPoints,
                    astral: {
                      ...x.astral,
                      position: moved.astral!.position,
                      automaticReactionVersion: clock.version,
                    },
                  }
                : x,
            ),
          },
        });
      }
      if (updated.system !== CampaignSystem.Dnd35) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        [kind]: updated.details?.[kind],
        ...(deviceCheck ? { deviceCheck } : {}),
        ...(reaction
          ? { movementReactions: reaction.reactions, movementStopped: reaction.stopped }
          : {}),
        ...(purchase && sorcerer?.wallet ? { wallet: sorcerer.wallet } : {}),
      };
      const moveGuard =
        (kind === "paladin" &&
          d.action === "mount-move" &&
          (updated.details?.paladin?.mount?.lastMove?.feet ?? 0) > 5) ||
        (kind === "ranger" &&
          d.action === "wilderness-move" &&
          (updated.details?.ranger?.lastMove?.feet ?? 0) > 5);
      const moveGate = moveGuard
        ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
          branch +
          " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=? AND json_extract(r.request,'$.fullAttack')=1)"
        : "";
      const walletGuard =
        purchase && wallet
          ? coins
              .map(
                (unit) =>
                  " AND coalesce((SELECT balance FROM character_coin_balances WHERE character_id=ch.id AND denomination='" +
                  unit +
                  "'),0)=?",
              )
              .join("")
          : "";
      const actionGate =
        d.encounterId &&
        ![
          "draw",
          "dismiss",
          "charge",
          "break-blade",
          "null-field",
          "astral-injury",
          "astral-position",
          "astral-move",
          "astral-slide",
          "crystal-save",
          "crystal-resistance",
          "crystal-injury",
          "crystal-communicate",
          "crystal-position",
          "crystal-move",
          "crystal-skill",
          "familiar-distance",
          "familiar-injury",
          "familiar-save",
          "familiar-communicate",
          "familiar-resistance",
          "familiar-skill",
          "familiar-location",
          "familiar-position",
          "familiar-move",
          "familiar-detach",
          "lose-familiar",
          "companion-distance",
          "companion-damage",
          "companion-save",
          "wilderness-move",
          "mount-distance",
          "mount-time",
          "mount-injury",
          "mount-save",
          "mount-move",
          "dismiss-mount",
        ].includes(d.action)
          ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)"
          : "";
      const actionArgs = actionGate
        ? [d.encounterId, d.encounterVersion, d.encounterId, d.encounterVersion]
        : [];
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              actionScope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              actionGate +
              reactionGuard +
              moveGate +
              walletGuard +
              catalogGuard +
              (crownItem
                ? " AND EXISTS(SELECT 1 FROM character_inventory vi JOIN d20_catalog_entities ve ON ve.entity_id=vi.item_id AND ve.system=p.system AND ve.ruleset_version=p.ruleset_version AND ve.sheet_version=p.sheet_version AND ve.kind='magic-item' WHERE vi.character_id=ch.id AND vi.id=? AND vi.item_id=? AND vi.quantity=1 AND ve.revision=? AND ve.fingerprint=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=ve.system AND n.ruleset_version=ve.ruleset_version AND n.sheet_version=ve.sheet_version AND n.kind=ve.kind AND n.entity_id=ve.entity_id AND n.revision>ve.revision))"
                : "") +
              (copy
                ? " AND EXISTS(SELECT 1 FROM d20_catalog_entities v WHERE v.system=p.system AND v.ruleset_version=p.ruleset_version AND v.sheet_version=p.sheet_version AND v.kind='spell' AND v.entity_id=? AND v.revision=? AND v.fingerprint=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=v.system AND n.ruleset_version=v.ruleset_version AND n.sheet_version=v.sheet_version AND n.kind=v.kind AND n.entity_id=v.entity_id AND n.revision>v.revision))"
                : "") +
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
            row.sheet,
            row.clock,
            ...actionArgs,
            JSON.stringify(rows),
            args[1],
            ...(moveGuard ? [d.encounterId, d.encounterVersion] : []),
            ...(walletGuard && wallet ? coins.map((unit) => wallet[unit]) : []),
            ...(bookGate ? [wizardBookItemId, wizardBookItemId, JSON.stringify(bookRows)] : []),
            ...(crownItem
              ? [crownId!, crownItem.itemId, crownItem.revision, crownItem.fingerprint]
              : []),
            ...(copy && wizardCmd.success
              ? [wizardCmd.data.copySpellId!, wizardCmd.data.copySpellRevision!, spellFingerprint!]
              : []),
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...(reaction?.updates ?? []).map((x) =>
          p
            .prepare(
              "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
            )
            .bind(
              JSON.stringify(x.sheet),
              args[1],
              x.characterId,
              rows.find((y) => y.characterId === x.characterId)!.revision,
              campaignId,
              d.operationId,
              commit,
            ),
        ),
        ...(splitBook
          ? [
              p
                .prepare(
                  "UPDATE character_inventory SET quantity=quantity-1,updated_at=? WHERE id=? AND character_id=? AND quantity=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
                )
                .bind(
                  args[1],
                  selectedBook.id,
                  d.characterId,
                  selectedBook.quantity,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
        ...(newBookId
          ? [
              p
                .prepare(
                  "INSERT INTO character_inventory(id,character_id,item_id,quantity,created_at,updated_at) SELECT ?,?,?,1,?,? WHERE EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
                )
                .bind(
                  newBookId,
                  d.characterId,
                  wizardBookItemId,
                  args[1],
                  args[1],
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
        ...(kind === "wizard" && d.action === "lose-spellbook" && selectedBook
          ? [
              selectedBook.quantity === 1
                ? p
                    .prepare(
                      "DELETE FROM character_inventory WHERE id=? AND character_id=? AND item_id=? AND quantity=1 AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
                    )
                    .bind(
                      selectedBook.id,
                      d.characterId,
                      wizardBookItemId,
                      campaignId,
                      d.operationId,
                      commit,
                    )
                : p
                    .prepare(
                      "UPDATE character_inventory SET quantity=quantity-1,updated_at=? WHERE id=? AND character_id=? AND quantity=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
                    )
                    .bind(
                      args[1],
                      selectedBook.id,
                      d.characterId,
                      selectedBook.quantity,
                      campaignId,
                      d.operationId,
                      commit,
                    ),
            ]
          : []),
        ...(purchase && sorcerer?.wallet
          ? Object.entries(sorcerer.wallet).map(([unit, balance]) =>
              p
                .prepare(
                  "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?) ON CONFLICT(character_id,denomination) DO UPDATE SET balance=excluded.balance,updated_at=excluded.updated_at",
                )
                .bind(d.characterId, unit, balance, args[1], campaignId, d.operationId, commit),
            )
          : []),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async druidAction(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = druidCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        actionScope = scope,
        request = JSON.stringify({
          druidAction: true,
          ...(d.action === "companion-distance" ? { conditionAction: true } : {}),
          ...d,
        });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              actionScope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...characterRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND (c.owner_id=s.user_id OR ch.owner_id=s.user_id)";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + actionScope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const updated = updateDruid(
        JSON.parse(row.sheet),
        d,
        row.clock ? JSON.parse(row.clock) : undefined,
      );
      if (!updated || updated.system !== CampaignSystem.Dnd35) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        druid: updated.details?.druid,
      };
      const actionGate =
        d.encounterId && d.action !== "companion-distance"
          ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)"
          : "";
      const actionArgs = actionGate
        ? [d.encounterId, d.encounterVersion, d.encounterId, d.encounterVersion]
        : [];
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              actionScope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              actionGate +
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
            row.sheet,
            row.clock,
            ...actionArgs,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async clericAction(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = clericCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        actionScope = scope,
        request = JSON.stringify({ clericAction: true, ...d });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              actionScope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...characterRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND (c.owner_id=s.user_id OR ch.owner_id=s.user_id)";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + actionScope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const updated = updateCleric(
        JSON.parse(row.sheet),
        d,
        !!row.clock && JSON.parse(row.clock).status === "active",
      );
      if (!updated || updated.system !== CampaignSystem.Dnd35) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        cleric: updated.details?.cleric,
      };
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              actionScope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async bardAction(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = bardCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        actionScope = scope,
        request = JSON.stringify({ bardAction: true, ...d });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              actionScope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...characterRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND (c.owner_id=s.user_id OR ch.owner_id=s.user_id)";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + actionScope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const updated = updateBard(
        JSON.parse(row.sheet),
        d,
        !!row.clock && JSON.parse(row.clock).status === "active",
      );
      if (!updated || updated.system !== CampaignSystem.Dnd35) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        bard: updated.details?.bard,
      };
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              actionScope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async barbarianAction(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = barbarianCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        actionScope = ["rage-start", "rage-end", "literacy"].includes(d.action)
          ? scope.replace(" AND c.owner_id=s.user_id", "")
          : scope,
        request = JSON.stringify({ barbarianAction: true, ...d });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              actionScope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(characterRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...characterRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND (c.owner_id=s.user_id OR ch.owner_id=s.user_id)";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + actionScope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const updated = updateBarbarian(
        JSON.parse(row.sheet),
        d,
        row.clock ? JSON.parse(row.clock) : undefined,
      );
      if (!updated || updated.system !== CampaignSystem.Dnd35) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        barbarian: updated.details?.barbarian,
      };
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              actionScope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async advanceArtificer(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = artificerAdvanceSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ artificerAdvance: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND coalesce(json_extract(" +
        encounter +
        ",'$.status'),'ended')<>'active'";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + scope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const updated = advanceArtificer(JSON.parse(row.sheet), d);
      if (!updated || updated.system !== CampaignSystem.Dnd35) return null;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        artificer: updated.details?.artificer,
        pendingCraftingFeats: availableArtificerCraftFeats(
          updated,
          updated.details?.artificer?.level ?? 0,
        ),
      };
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async artificerWorkshop(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = artificerWorkshopSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ artificerWorkshop: true, ...d });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              scope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(inventoryRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...inventoryRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(inventoryRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND coalesce(json_extract(" +
        encounter +
        ",'$.status'),'ended')<>'active'";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...inventoryRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet,(SELECT json_group_array(json_object('id',iv.id,'itemId',iv.item_id,'quantity',iv.quantity)) FROM character_inventory iv WHERE iv.character_id=ch.id ORDER BY iv.id) AS inventory," +
            encounter +
            " AS clock" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{ sheet: string; clock: string | null; inventory: string }>();
      if (!row) return null;
      const inventory = JSON.parse(row.inventory) as {
        id: string;
        itemId: string;
        quantity: number;
      }[];
      const item = inventory.find((x) => x.id === d.inventoryEntryId);
      let casterLevel: number | undefined;
      if (d.action === "appraise" && item) {
        const entity = await primary()
          .prepare(
            "SELECT document FROM d20_catalog_entities WHERE system='dnd-3.5' AND ruleset_version=1 AND sheet_version=1 AND kind IN ('magic-item','consumable') AND entity_id=? ORDER BY revision DESC LIMIT 1",
          )
          .bind(item.itemId)
          .first<{ document: string }>();
        if (entity) {
          const q = d20EntitySchema.safeParse(JSON.parse(entity.document));
          if (q.success && (q.data.kind === "magic-item" || q.data.kind === "consumable"))
            casterLevel = q.data.data.casterLevel;
        }
      }
      if (
        ["track-damage", "field-restoration", "relic-restoration"].includes(d.action) &&
        d.inventoryEntryId
      ) {
        if (!item) return null;
        const current = await primary()
          .prepare(
            "SELECT document FROM d20_catalog_entities WHERE system='dnd-3.5' AND ruleset_version=1 AND sheet_version=1 AND kind IN ('magic-item','armor','weapon') AND entity_id=? ORDER BY revision DESC LIMIT 1",
          )
          .bind(item.itemId)
          .first<{ document: string }>();
        if (!current) return null;
        const def = d20EntitySchema.safeParse(JSON.parse(current.document));
        if (
          !def.success ||
          (def.data.kind === "magic-item" &&
            (["artifact", "cursed", "legacy"].includes(def.data.data.category ?? "") ||
              def.data.data.unique))
        )
          return null;
      }
      // Sockets require exact owned equipment; prevent equipping a spell or potion.
      if (d.action === "socket" || d.action === "move-socket") {
        if (
          !item ||
          !(await primary()
            .prepare(
              "SELECT 1 AS ok FROM d20_catalog_entities WHERE system='dnd-3.5' AND ruleset_version=1 AND sheet_version=1 AND kind IN ('armor','equipment','magic-item','weapon') AND entity_id=? LIMIT 1",
            )
            .bind(item.itemId)
            .first())
        )
          return null;
      }
      const evaluated = artificerWorkshop(JSON.parse(row.sheet), d, inventory, casterLevel, roll);
      if (!evaluated) return null;
      const updated = evaluated.sheet,
        result = {
          operationId: d.operationId,
          revision: d.expectedRevision + 1,
          ...evaluated.result,
        };
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND (SELECT json_group_array(json_object('id',iv.id,'itemId',iv.item_id,'quantity',iv.quantity)) FROM character_inventory iv WHERE iv.character_id=ch.id ORDER BY iv.id)=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.inventory,
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...(evaluated.materialSpend > 0 && evaluated.materialEntryId
          ? [
              p
                .prepare(
                  "DELETE FROM character_inventory WHERE character_id=? AND id=? AND quantity=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
                )
                .bind(
                  d.characterId,
                  evaluated.materialEntryId,
                  evaluated.materialSpend,
                  campaignId,
                  d.operationId,
                  commit,
                ),
              p
                .prepare(
                  "UPDATE character_inventory SET quantity=quantity-?,updated_at=? WHERE character_id=? AND id=? AND quantity>? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
                )
                .bind(
                  evaluated.materialSpend,
                  args[1],
                  d.characterId,
                  evaluated.materialEntryId,
                  evaluated.materialSpend,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async salvageArtificer(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = artificerSalvageSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ artificerSalvage: true, ...d });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              scope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(inventoryRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...inventoryRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id JOIN character_inventory iv ON iv.character_id=ch.id AND iv.id=?";
      const gate =
        eligible +
        requireReleaseFlags(inventoryRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND coalesce(json_extract(" +
        encounter +
        ",'$.status'),'ended')<>'active'";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.inventoryEntryId,
        ...args,
        ...inventoryRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet,iv.item_id AS itemId,iv.quantity,iv.updated_at AS itemUpdated," +
            encounter +
            " AS clock" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{
          sheet: string;
          clock: string | null;
          itemId: string;
          quantity: number;
          itemUpdated: number;
        }>();
      if (!row) return null;
      const outcome = salvageArtificer(
        JSON.parse(row.sheet),
        d.inventoryEntryId,
        row.itemId,
        row.quantity,
      );
      if (!outcome) return null;
      const updated = outcome.sheet;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        recovered: outcome.recovered,
        reserve: outcome.reserve,
      };
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND iv.item_id=? AND iv.quantity=? AND iv.updated_at=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.itemId,
            row.quantity,
            row.itemUpdated,
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        p
          .prepare(
            "DELETE FROM character_inventory WHERE id=? AND character_id=? AND quantity=1 AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(d.inventoryEntryId, d.characterId, campaignId, d.operationId, commit),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async maneuver(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = classicManeuverSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ maneuverAction: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=caster.owner_id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND t.revision=? AND t.revision<2147483647 AND tm.joined_at<=?" +
        normalTurnGuard;
      if (d.characterId === d.targetId) return null;
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.targetId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
        d.targetRevision,
        args[1],
        d.encounterId,
        d.encounterVersion,
        d.encounterId,
        d.encounterVersion,
        d.encounterId,
        d.encounterVersion,
        d.encounterId,
        d.encounterVersion,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet,t.sheet AS targetSheet," + encounter + " AS clock" + scope + joins + gate,
        )
        .bind(...params)
        .first<{ sheet: string; targetSheet: string; clock: string | null }>();
      if (!row) return null;
      const evaluated = resolveClassicTrip(
        JSON.parse(row.sheet),
        JSON.parse(row.targetSheet),
        roll,
        d.followUpAttackId,
      );
      if (!evaluated) return null;
      const { targetSheet: updated, ...out } = evaluated;
      const result = {
        operationId: d.operationId,
        targetRevision: d.targetRevision + (out.success ? 1 : 0),
        ...out,
      };
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND t.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.targetSheet,
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND ?=1 AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.targetId,
            d.targetRevision,
            out.success ? 1 : 0,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async affliction(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = classicAfflictionCommandSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ conditionAction: true, afflictionAction: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet," + encounter + " AS clock" + scope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; clock: string | null }>();
      if (!row) return null;
      const clock = row.clock ? JSON.parse(row.clock) : undefined;
      if (
        clock?.status === "active" &&
        (d.encounterId !== clock.encounterId ||
          d.encounterVersion !== clock.version ||
          !clock.order.some((x: { characterId: string }) => x.characterId === d.characterId))
      )
        return null;
      const evaluated = updateClassicAffliction(JSON.parse(row.sheet), d, clock, roll);
      if (!evaluated) return null;
      const updated = evaluated.sheet;
      const result = {
        operationId: d.operationId,
        revision: d.expectedRevision + 1,
        save: evaluated.save,
        outcome: evaluated.outcome,
        ...("losses" in evaluated
          ? {
              losses: evaluated.losses,
              saves: evaluated.saves,
              permanentLevelLoss: updated.details?.combat?.permanentLevelLoss,
            }
          : {}),
        afflictions: updated.details?.combat?.afflictions ?? [],
      };
      const commit = crypto.randomUUID(),
        p = primary();
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,ch.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND " +
              encounter +
              " IS ? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT DO NOTHING",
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
            row.clock,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(updated),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async skillAction(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = classicSkillActionSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ skillAction: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND coalesce(json_extract(" +
        encounter +
        ",'$.status'),'ended')<>'active'";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet" + scope + joins + gate)
        .bind(...params)
        .first<{ sheet: string }>();
      if (!row) return null;
      const opponent = d.opponent
        ? await primary()
            .prepare(
              "SELECT t.sheet FROM characters opp JOIN character_sheets t ON t.character_id=opp.id JOIN campaign_members om ON om.campaign_id=opp.campaign_id AND om.user_id=opp.owner_id WHERE opp.campaign_id=? AND opp.id=? AND opp.deleted_at IS NULL AND t.revision=? AND om.joined_at<=?",
            )
            .bind(campaignId, d.opponent.characterId, d.opponent.revision, args[1])
            .first<{ sheet: string }>()
        : null;
      if (d.opponent && !opponent) return null;
      const effectTarget = d.effectTarget;
      if (effectTarget && d.opponent) return null;
      const patient =
        effectTarget?.kind === "patient"
          ? await primary()
              .prepare(
                "SELECT t.sheet FROM characters opp JOIN character_sheets t ON t.character_id=opp.id JOIN campaign_members om ON om.campaign_id=opp.campaign_id AND om.user_id=opp.owner_id WHERE opp.campaign_id=? AND opp.id=? AND opp.deleted_at IS NULL AND t.revision=? AND t.revision<2147483647 AND om.joined_at<=?",
              )
              .bind(campaignId, effectTarget.characterId, effectTarget.revision, args[1])
              .first<{ sheet: string }>()
          : null;
      if (effectTarget?.kind === "patient" && !patient) return null;
      const progress =
        effectTarget?.kind === "world"
          ? await primary()
              .prepare(
                "SELECT revision,document FROM campaign_progress WHERE campaign_id=? AND revision=? AND revision<2147483647",
              )
              .bind(campaignId, effectTarget.progressRevision)
              .first<{ revision: number; document: string }>()
          : null;
      if (effectTarget?.kind === "world" && !progress) return null;
      const progressDoc = progress
        ? campaignProgressSchema.safeParse({
            revision: progress.revision,
            document: JSON.parse(progress.document),
          })
        : null;
      if (progressDoc && !progressDoc.success) return null;
      const world =
        progressDoc?.success && effectTarget?.kind === "world"
          ? progressDoc.data.document.skillWorld?.find((r) => r.id === effectTarget.recordId)
          : undefined;
      if (effectTarget?.kind === "world" && !world) return null;
      const actor = characterSheetSchema.safeParse(JSON.parse(row.sheet));
      if (!actor.success || actor.data.system !== CampaignSystem.Dnd35) return null;
      const trusted = effectTarget
        ? skillEffectDifficulty(effectTarget, world, d.skillId.replace(/^srd35-skill-/, ""), d.task)
        : undefined;
      const luck = d.luckReroll ? consumeClericLuck(actor.data) : null;
      if (d.luckReroll && (!luck || d.mode !== "roll" || d.opponent)) return null;
      let dice = 0;
      const completed = resolveClassicSkillAction(
        JSON.parse(row.sheet),
        d,
        opponent ? JSON.parse(opponent.sheet) : null,
        () => {
          const original = roll(20);
          return luck && dice++ === 0 ? roll(20) : original;
        },
        trusted,
      );
      if (!completed) return null;
      const impact = effectTarget
        ? applyClassicSkillEffect({
            check: completed,
            target: effectTarget,
            actor: actor.data,
            actorId: d.characterId,
            patient: patient ? JSON.parse(patient.sheet) : undefined,
            progress: progressDoc?.success ? progressDoc.data.document : undefined,
            record: world,
          })
        : undefined;
      if (effectTarget && !impact) return null;
      // Completed craft output must reference a reviewed mundane catalog record
      // and registered inventory item. Do not mint a client-supplied item.
      const finishedCraft =
        world?.kind === "craft" &&
        impact?.effect.kind === "craft-progress" &&
        impact.effect.status === "completed"
          ? world
          : undefined;
      const craft = finishedCraft
        ? await primary()
            .prepare(
              "SELECT def.kind,def.fingerprint,def.document FROM d20_catalog_entities def JOIN ruleset_catalog_items ci ON ci.system=def.system AND ci.ruleset_version=def.ruleset_version AND ci.item_id=def.entity_id WHERE def.system='dnd-3.5' AND def.ruleset_version=1 AND def.sheet_version=1 AND def.kind IN ('equipment','weapon','armor') AND def.entity_id=? AND def.revision=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision)",
            )
            .bind(finishedCraft.itemId, finishedCraft.itemRevision)
            .first<{
              kind: "equipment" | "weapon" | "armor";
              fingerprint: string;
              document: string;
            }>()
        : null;
      if (finishedCraft) {
        if (!craft) return null;
        const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
        const item = await createD20CatalogStore(db).resolveMatch(
          {
            kind: craft.kind,
            id: finishedCraft.itemId,
            revision: finishedCraft.itemRevision,
            ...pin,
            visibility: "catalog",
            fingerprint: craft.fingerprint,
          },
          craft.fingerprint,
          pin,
        );
        if (
          !item ||
          !(item.kind === "equipment" || item.kind === "weapon" || item.kind === "armor") ||
          !item.data.price
        )
          return null;
        const unit = { cp: 1, sp: 10, gp: 100, pp: 1000 }[
          item.data.price.denomination as "cp" | "sp" | "gp" | "pp"
        ];
        if (!unit || unit * item.data.price.amount !== finishedCraft.priceCopper) return null;
      }
      const focusGained =
        completed.skillId === "concentration" &&
        completed.task === "gain-psionic-focus" &&
        completed.success;
      const focusChanged = focusGained || d.usePsionicFocus === true;
      if (focusChanged && (effectTarget || d.opponent || d.expectedRevision >= 2147483647))
        return null;
      const actorUpdate = focusChanged
        ? characterSheetSchema.parse({
            ...(luck ?? actor.data),
            details: {
              ...(luck?.system === CampaignSystem.Dnd35 ? luck.details : actor.data.details),
              psionics: { ...actor.data.details?.psionics, psionicFocus: focusGained },
            },
          })
        : luck;
      const result = {
        ...(actorUpdate ? { characterRevision: d.expectedRevision + 1 } : {}),
        ...(focusChanged ? { psionicFocus: focusGained } : {}),
        operationId: d.operationId,
        branch: d.expectedBranch,
        characterId: d.characterId,
        sheetRevision: d.expectedRevision,
        ...completed,
        ...(impact ? { effect: impact.effect } : {}),
        ...(impact?.patient && effectTarget?.kind === "patient"
          ? { patientRevision: effectTarget.revision + 1 }
          : {}),
        ...(impact?.progress && progress ? { progressRevision: progress.revision + 1 } : {}),
      };
      const commit = crypto.randomUUID(),
        p = primary();
      const memory = campaignMemoryDraftSchema.parse({
        operationId: d.operationId,
        expectedBranch: d.expectedBranch,
        key: "skill-" + d.operationId,
        kind: "story-event",
        audience: "party",
        title: "Confirmed skill attempt",
        summary:
          "A skill attempt was resolved: " +
          completed.skillId +
          " / " +
          completed.task +
          " — " +
          (completed.success ? "success" : "failure"),
        characterId: d.characterId,
      });
      const document = JSON.stringify(memory),
        fingerprint = await memoryFingerprint(campaignId, document);
      const proof =
        " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      const updatePatient =
        impact?.patient && effectTarget?.kind === "patient"
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                    proof,
                )
                .bind(
                  JSON.stringify(impact.patient),
                  args[1],
                  effectTarget.characterId,
                  effectTarget.revision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : [];
      const updateProgress =
        impact?.progress && progress
          ? [
              p
                .prepare(
                  "UPDATE campaign_progress SET document=?,revision=revision+1 WHERE campaign_id=? AND revision=?" +
                    proof,
                )
                .bind(
                  JSON.stringify(impact.progress),
                  campaignId,
                  progress.revision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : [];
      const grantCraft = finishedCraft
        ? [
            p
              .prepare(
                "INSERT INTO character_inventory(id,character_id,item_id,quantity,created_at,updated_at) SELECT ?,?,?,1,?,? WHERE 1=1" +
                  proof,
              )
              .bind(
                crypto.randomUUID(),
                d.characterId,
                finishedCraft.itemId,
                args[1],
                args[1],
                campaignId,
                d.operationId,
                commit,
              ),
          ]
        : [];
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,ch.id,coalesce(?,ch.id),?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 AND (SELECT count(*) FROM campaign_memories WHERE campaign_id=c.id)<5000 AND NOT EXISTS(SELECT 1 FROM campaign_memories WHERE campaign_id=c.id AND operation_id=?) AND (? IS NULL OR EXISTS(SELECT 1 FROM characters opp JOIN character_sheets t ON t.character_id=opp.id JOIN campaign_members om ON om.campaign_id=opp.campaign_id AND om.user_id=opp.owner_id WHERE opp.campaign_id=c.id AND opp.id=? AND opp.deleted_at IS NULL AND t.revision=? AND t.sheet=? AND om.joined_at<=?)) AND (? IS NULL OR EXISTS(SELECT 1 FROM characters pat JOIN character_sheets ps ON ps.character_id=pat.id JOIN campaign_members pm ON pm.campaign_id=pat.campaign_id AND pm.user_id=pat.owner_id WHERE pat.campaign_id=c.id AND pat.id=? AND pat.deleted_at IS NULL AND ps.revision=? AND ps.sheet=? AND pm.joined_at<=?)) AND (? IS NULL OR EXISTS(SELECT 1 FROM campaign_progress g WHERE g.campaign_id=c.id AND g.revision=? AND g.document=?)) AND (? IS NULL OR (EXISTS(SELECT 1 FROM d20_catalog_entities def JOIN ruleset_catalog_items ci ON ci.system=def.system AND ci.ruleset_version=def.ruleset_version AND ci.item_id=def.entity_id WHERE def.system=p.system AND def.ruleset_version=p.ruleset_version AND def.sheet_version=p.sheet_version AND def.kind=? AND def.entity_id=? AND def.revision=? AND def.fingerprint=? AND def.document=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision)) AND (SELECT enabled FROM feature_flag_changes WHERE key='inventory' ORDER BY revision DESC LIMIT 1)=1 AND (SELECT count(*) FROM character_inventory WHERE character_id=ch.id)<500)) ON CONFLICT DO NOTHING",
          )
          .bind(
            d.operationId,
            d.opponent?.characterId ?? null,
            d.expectedBranch,
            request,
            JSON.stringify(result),
            commit,
            args[1],
            ...params,
            row.sheet,
            d.operationId,
            d.opponent?.characterId ?? null,
            d.opponent?.characterId ?? null,
            d.opponent?.revision ?? null,
            opponent?.sheet ?? null,
            args[1],
            effectTarget?.kind === "patient" ? effectTarget.characterId : null,
            effectTarget?.kind === "patient" ? effectTarget.characterId : null,
            effectTarget?.kind === "patient" ? effectTarget.revision : null,
            patient?.sheet ?? null,
            args[1],
            progress?.revision ?? null,
            progress?.revision ?? null,
            progress?.document ?? null,
            finishedCraft?.itemId ?? null,
            craft?.kind ?? null,
            finishedCraft?.itemId ?? null,
            finishedCraft?.itemRevision ?? null,
            craft?.fingerprint ?? null,
            craft?.document ?? null,
          ),
        ...(actorUpdate
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
                    proof,
                )
                .bind(
                  JSON.stringify(actorUpdate),
                  args[1],
                  d.characterId,
                  d.expectedRevision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
        ...updatePatient,
        ...updateProgress,
        ...grantCraft,
        p
          .prepare(
            "INSERT INTO campaign_memories(campaign_id,operation_id,sequence,branch,memory_key,character_id,audience,fingerprint,document,recorded_at,next_attempt_at) SELECT r.campaign_id,r.operation_id,(SELECT coalesce(max(sequence),0)+1 FROM campaign_memories WHERE campaign_id=r.campaign_id),r.branch,?,r.caster_id,'party',?,?,?,? FROM campaign_spell_receipts r WHERE r.campaign_id=? AND r.operation_id=? AND r.commit_id=?",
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
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async skillAllocation(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = skillAllocationRequestSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data;
      const member =
        authenticated +
        " JOIN campaigns c ON c.id=? AND c.deleted_at IS NULL JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?";
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND coalesce(json_extract(" +
        encounter +
        ",'$.status'),'ended')<>'active'" +
        (d.command.action === "grant"
          ? " AND c.owner_id=s.user_id"
          : " AND (c.owner_id=s.user_id OR ch.owner_id=s.user_id)");
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
        d.expectedBranch,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet" + member + joins + gate)
        .bind(...params)
        .first<{ sheet: string }>();
      if (!row) return null;
      const { action, ...command } = d.command;
      const updated =
        action === "grant"
          ? grantClassicSkillPoints(JSON.parse(row.sheet), command)
          : action === "language"
            ? purchaseClassicLanguages(JSON.parse(row.sheet), command)
            : allocateClassicSkillPoints(JSON.parse(row.sheet), command);
      if (!updated || updated.system !== CampaignSystem.Dnd35) return null;
      const result = await primary()
        .prepare(
          "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND sheet=? AND EXISTS(SELECT 1" +
            member +
            joins +
            gate +
            ")",
        )
        .bind(
          JSON.stringify(updated),
          args[1],
          d.characterId,
          d.expectedRevision,
          row.sheet,
          ...params,
        )
        .run();
      return result.meta.changes === 1
        ? {
            revision: d.expectedRevision + 1,
            unspentSkillPoints: updated.details?.advancement?.unspentSkillPoints ?? 0,
          }
        : null;
    },
    async craftItem(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = magicItemCraftSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ craftMagicItem: true, ...d });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              scope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(inventoryRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...inventoryRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=caster.owner_id JOIN character_sheets a ON a.character_id=caster.id LEFT JOIN character_coin_balances gold ON gold.character_id=caster.id AND gold.denomination='gp' JOIN d20_catalog_entities def ON def.system=p.system AND def.ruleset_version=p.ruleset_version AND def.sheet_version=p.sheet_version AND def.kind IN ('magic-item','consumable','equipment','weapon','armor') AND def.entity_id=? AND def.revision=? JOIN ruleset_catalog_items ci ON ci.system=p.system AND ci.ruleset_version=p.ruleset_version AND ci.item_id=def.entity_id";
      const gate =
        eligible +
        requireReleaseFlags(inventoryRelease) +
        " AND a.revision=? AND a.revision<2147483647 AND cm.joined_at<=? AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND coalesce(json_extract(" +
        encounter +
        ",'$.status'),'ended')<>'active' AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision)";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.itemId,
        d.itemRevision,
        ...args,
        ...inventoryRelease,
        d.expectedRevision,
        args[1],
        d.expectedBranch,
      ] as const;
      const denominations = ["cp", "sp", "pp"] as const;
      const balanceColumn = (unit: string) =>
        "coalesce((SELECT balance FROM character_coin_balances WHERE character_id=caster.id AND denomination='" +
        unit +
        "'),0)";
      const walletColumns = denominations
        .map((unit) => balanceColumn(unit) + " AS " + unit)
        .join(",");
      const walletGuard = denominations
        .map((unit) => " AND " + balanceColumn(unit) + "=?")
        .join("");
      const row = await primary()
        .prepare(
          "SELECT a.sheet,coalesce(gold.balance,0) AS balance,def.kind,def.fingerprint,def.document," +
            walletColumns +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{
          sheet: string;
          balance: number;
          cp: number;
          sp: number;
          pp: number;
          kind: "consumable" | "magic-item" | "equipment" | "weapon" | "armor";
          fingerprint: string;
          document: string;
        }>();
      if (!row) return null;
      const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
      const def = await createD20CatalogStore(db).resolveMatch(
        {
          kind: row.kind,
          id: d.itemId,
          revision: d.itemRevision,
          ...pin,
          fingerprint: row.fingerprint,
          visibility: "catalog",
        },
        row.fingerprint,
        pin,
      );
      if (!def) return null;
      const wallet = { cp: row.cp, sp: row.sp, gp: row.balance, pp: row.pp };
      const upgrade =
        d.stage !== "cancel" && d.upgradeEntryId
          ? await primary()
              .prepare(
                "SELECT inv.item_id AS itemId, def.kind,def.revision,def.document,def.fingerprint FROM character_inventory inv JOIN d20_catalog_entities def ON def.system='dnd-3.5' AND def.ruleset_version=1 AND def.sheet_version=1 AND def.entity_id=inv.item_id AND def.kind IN ('weapon','armor','magic-item') WHERE inv.id=? AND inv.character_id=? AND inv.quantity=1 AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision)",
              )
              .bind(d.upgradeEntryId, d.characterId)
              .first<{
                itemId: string;
                kind: "weapon" | "armor" | "magic-item";
                revision: number;
                document: string;
                fingerprint: string;
              }>()
          : null;
      const upgradeDefinition = upgrade
        ? await createD20CatalogStore(db).resolveMatch(
            {
              kind: upgrade.kind,
              id: upgrade.itemId,
              revision: upgrade.revision,
              ...pin,
              fingerprint: upgrade.fingerprint,
              visibility: "catalog",
            },
            upgrade.fingerprint,
            pin,
          )
        : null;
      if (d.upgradeEntryId && d.stage !== "cancel" && (!upgradeDefinition || d.mundane))
        return null;
      if (d.addEnchantment && (!d.stage || !d.upgradeEntryId || d.mundane)) return null;

      const next =
        d.stage && d.workDay
          ? d.mundane
            ? advanceMundaneCraft(
                JSON.parse(row.sheet),
                def,
                { ...d, stage: d.stage, workDay: d.workDay, mundane: d.mundane },
                wallet,
                () => roll(20),
              )
            : def.extension?.dnd35PsionicCraftRecipe
              ? advancePsionicCraft(
                  JSON.parse(row.sheet),
                  def,
                  { ...d, stage: d.stage, workDay: d.workDay },
                  wallet,
                  d.upgradeEntryId && upgradeDefinition
                    ? { id: d.upgradeEntryId, definition: upgradeDefinition }
                    : undefined,
                  () => roll(20),
                )
              : advanceMagicCraft(
                  JSON.parse(row.sheet),
                  def,
                  { ...d, stage: d.stage, workDay: d.workDay },
                  wallet,
                  d.upgradeEntryId && upgradeDefinition
                    ? { id: d.upgradeEntryId, definition: upgradeDefinition }
                    : undefined,
                  () => roll(20),
                )
          : craftClassicMagicItem(JSON.parse(row.sheet), def, d, row.balance);
      const updatedWallet = next && "wallet" in next ? next.wallet : null;
      if (!next) return null;
      const { sheet: baseSheet, ...paid } = next,
        inventoryEntryId = d.upgradeEntryId ?? crypto.randomUUID(),
        commit = crypto.randomUUID();
      const craftedSheet =
        baseSheet.system === CampaignSystem.Dnd35 &&
        baseSheet.details?.artificer &&
        !d.addEnchantment &&
        paid.verifiedCraftExperience !== undefined &&
        paid.maximumCharges !== undefined
          ? characterSheetSchema.parse({
              ...baseSheet,
              details: {
                ...baseSheet.details,
                artificer: {
                  ...baseSheet.details.artificer,
                  crafted: [
                    ...baseSheet.details.artificer.crafted.filter(
                      (x) => x.inventoryEntryId !== d.upgradeEntryId,
                    ),
                    {
                      inventoryEntryId,
                      itemId: d.itemId,
                      craftExperience: paid.verifiedCraftExperience,
                      maximumCharges: paid.maximumCharges,
                    },
                  ],
                },
              },
            })
          : baseSheet;
      const alchemyInstance =
        "augmentedAlchemy" in paid
          ? z
              .object({
                damage: z.number().optional(),
                durationRounds: z.number().optional(),
                areaFeet: z.number().optional(),
              })
              .safeParse(paid.augmentedAlchemy)
          : undefined;
      let sheet =
        alchemyInstance?.success &&
        paid.quantity === 1 &&
        craftedSheet.system === CampaignSystem.Dnd35
          ? characterSheetSchema.parse({
              ...craftedSheet,
              details: {
                ...craftedSheet.details,
                augmentedAlchemyItems: [
                  ...(craftedSheet.details?.augmentedAlchemyItems ?? []),
                  {
                    inventoryEntryId,
                    itemId: d.itemId,
                    ...alchemyInstance.data,
                  },
                ],
              },
            })
          : craftedSheet;
      const psiItem = z
        .object({
          category: z.enum([
            "cognizance-crystal",
            "dorje",
            "psicrown",
            "arms-and-armor",
            "construct",
            "universal",
          ]),
          capacity: z.number().int().positive(),
          remaining: z.number().int().nonnegative(),
          constructHp: z.number().int().positive().optional(),
        })
        .safeParse("psionicItem" in paid ? paid.psionicItem : undefined);
      if (psiItem.success && paid.quantity === 1 && sheet.system === CampaignSystem.Dnd35) {
        const { category, capacity, remaining } = psiItem.data;
        sheet = characterSheetSchema.parse({
          ...sheet,
          details: {
            ...sheet.details,
            psionicItems: [
              ...(sheet.details?.psionicItems ?? []).filter(
                (x) => x.inventoryEntryId !== inventoryEntryId,
              ),
              { inventoryEntryId, itemId: d.itemId, category, capacity, remaining },
            ],
          },
        });
      }
      if (
        paid.quantity === 1 &&
        sheet.system === CampaignSystem.Dnd35 &&
        def.kind === "magic-item" &&
        def.data.category === "wondrous"
      ) {
        const effects = reviewedWondrousEffects(def.id);
        if (effects.length)
          sheet = characterSheetSchema.parse({
            ...sheet,
            details: {
              ...sheet.details,
              wondrousEnchantments: [
                ...(sheet.details?.wondrousEnchantments ?? []),
                {
                  id: d.operationId,
                  inventoryEntryId,
                  baseItemId: def.id,
                  recipeId: def.id,
                  recipeRevision: def.revision,
                  priceCopper: def.data.price!.amount * 100,
                  craftExperience: 0,
                  effects,
                },
              ],
            },
          });
      }
      if (paid.quantity === 1 && sheet.system === CampaignSystem.Dnd35) {
        const magic = z
          .object({ maximumHp: z.number().int().positive() })
          .safeParse("craftedConstruct" in paid ? paid.craftedConstruct : undefined);
        const hp = magic.success
          ? magic.data.maximumHp
          : psiItem.success
            ? psiItem.data.constructHp
            : undefined;
        if (hp)
          sheet = characterSheetSchema.parse({
            ...sheet,
            details: {
              ...sheet.details,
              craftedConstructs: [
                ...(sheet.details?.craftedConstructs ?? []),
                { inventoryEntryId, itemId: d.itemId, currentHp: hp, maximumHp: hp },
              ],
            },
          });
      }
      const result = {
          ...paid,
          ...(paid.quantity === 1 ? { inventoryEntryId } : {}),
          revision: d.expectedRevision + 1,
          operationId: d.operationId,
        },
        p = primary();
      const proof =
        " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,caster.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND coalesce(gold.balance,0)=? AND def.fingerprint=? AND def.document=?" +
              walletGuard +
              " AND (? IS NULL OR EXISTS(SELECT 1 FROM character_inventory i JOIN d20_catalog_entities u ON u.system=p.system AND u.ruleset_version=p.ruleset_version AND u.sheet_version=p.sheet_version AND u.entity_id=i.item_id AND u.kind=? AND u.revision=? AND u.document=? AND u.fingerprint=? WHERE i.id=? AND i.character_id=caster.id AND i.quantity=1 AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=u.system AND n.ruleset_version=u.ruleset_version AND n.sheet_version=u.sheet_version AND n.kind=u.kind AND n.entity_id=u.entity_id AND n.revision>u.revision)))" +
              " AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 AND (SELECT count(*) FROM character_inventory WHERE character_id=caster.id)<500 ON CONFLICT DO NOTHING",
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
            row.balance,
            row.fingerprint,
            row.document,
            ...denominations.map((unit) => row[unit]),
            upgrade ? (d.upgradeEntryId ?? null) : null,
            upgrade?.kind ?? null,
            upgrade?.revision ?? null,
            upgrade?.document ?? null,
            upgrade?.fingerprint ?? null,
            d.upgradeEntryId ?? null,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...Object.entries(updatedWallet ?? { gp: next.goldRemaining }).map(([unit, balance]) =>
          p
            .prepare(
              "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) SELECT ?,?,?,? WHERE 1=1" +
                proof +
                " ON CONFLICT(character_id,denomination) DO UPDATE SET balance=excluded.balance,updated_at=excluded.updated_at",
            )
            .bind(d.characterId, unit, balance, args[1], campaignId, d.operationId, commit),
        ),
        ...(paid.quantity === 1 && upgrade
          ? [
              p
                .prepare(
                  "UPDATE character_inventory SET item_id=?,updated_at=? WHERE id=? AND character_id=? AND item_id=? AND quantity=1" +
                    proof,
                )
                .bind(
                  d.itemId,
                  args[1],
                  inventoryEntryId,
                  d.characterId,
                  upgrade.itemId,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : paid.quantity === 1
            ? [
                p
                  .prepare(
                    "INSERT INTO character_inventory(id,character_id,item_id,quantity,created_at,updated_at) SELECT ?,?,?,1,?,? WHERE 1=1" +
                      proof,
                  )
                  .bind(
                    inventoryEntryId,
                    d.characterId,
                    d.itemId,
                    args[1],
                    args[1],
                    campaignId,
                    d.operationId,
                    commit,
                  ),
              ]
            : []),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async activateItem(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = magicItemActivationSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({
          magicItem: true,
          ...(d.constructInjury || d.immovableRod ? { conditionAction: true } : {}),
          ...d,
        });
      const read = () =>
        primary()
          .prepare(
            "SELECT r.request,r.result" +
              scope +
              " JOIN campaign_spell_receipts r ON r.campaign_id=c.id AND r.operation_id=?" +
              eligible +
              requireReleaseFlags(inventoryRelease) +
              " AND r.actor_id=s.user_id AND r.branch=" +
              branch,
          )
          .bind(campaignId, args[1], d.operationId, ...args, ...inventoryRelease)
          .first<{ request: string; result: string }>();
      const existing = await read();
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      if ((d.encounterId !== undefined) !== (d.encounterVersion !== undefined)) return null;
      const inCombat = !!d.encounterId;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=caster.owner_id JOIN character_sheets a ON a.character_id=caster.id JOIN character_inventory iv ON iv.character_id=caster.id AND iv.id=? AND iv.item_id=? JOIN d20_catalog_entities def ON def.system=p.system AND def.ruleset_version=p.ruleset_version AND def.sheet_version=p.sheet_version AND def.kind IN ('magic-item','consumable') AND def.entity_id=iv.item_id AND def.revision=?";
      const gate =
        eligible +
        requireReleaseFlags(inventoryRelease) +
        " AND a.revision=? AND a.revision<2147483647 AND cm.joined_at<=? AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1" +
        (inCombat
          ? " AND json_extract(" +
            encounter +
            ",'$.status')='active' AND json_extract(" +
            encounter +
            ",'$.encounterId')=? AND json_extract(" +
            encounter +
            ",'$.version')=?"
          : " AND coalesce(json_extract(" + encounter + ",'$.status'),'ended')<>'active'") +
        " AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision)";
      const params = [
        campaignId,
        args[1],
        d.characterId,
        d.inventoryEntryId,
        d.itemId,
        d.itemRevision,
        ...args,
        ...inventoryRelease,
        d.expectedRevision,
        args[1],
        d.expectedBranch,
        ...(inCombat ? [d.encounterId, d.encounterVersion] : []),
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet,iv.quantity,def.kind,def.document,def.fingerprint," +
            encounter +
            " AS clock" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{
          sheet: string;
          clock: string | null;
          quantity: number;
          kind: "magic-item" | "consumable";
          document: string;
          fingerprint: string;
        }>();
      if (!row) return null;
      const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
      const def = await createD20CatalogStore(db).resolveMatch(
        {
          kind: row.kind,
          id: d.itemId,
          revision: d.itemRevision,
          ...pin,
          fingerprint: row.fingerprint,
          visibility: "catalog",
        },
        row.fingerprint,
        pin,
      );
      if (!def) return null;
      const walletRows =
        d.repairHp !== undefined
          ? await primary()
              .prepare(
                "SELECT denomination,balance FROM character_coin_balances WHERE character_id=?",
              )
              .bind(d.characterId)
              .all<{ denomination: string; balance: number }>()
          : null;
      const wallet = {
        cp: 0,
        sp: 0,
        gp: 0,
        pp: 0,
        ...Object.fromEntries((walletRows?.results ?? []).map((x) => [x.denomination, x.balance])),
      };
      if ((d.repairHp !== undefined) !== (d.repairDay !== undefined)) return null;
      if (d.constructInjury && !inCombat) return null;
      const next = d.constructInjury
        ? applyCraftedConstructInjury(
            JSON.parse(row.sheet),
            def,
            d.inventoryEntryId,
            d.constructInjury,
            roll,
          )
        : d.immovableRod && inCombat && row.clock
          ? activateImmovableRod(
              JSON.parse(row.sheet),
              def,
              d,
              row.quantity,
              JSON.parse(row.clock),
              roll,
            )
          : inCombat && row.clock
            ? activateEpicWardingItem(
                JSON.parse(row.sheet),
                def,
                d,
                row.quantity,
                JSON.parse(row.clock),
              )
            : d.repairHp !== undefined && d.repairDay !== undefined
              ? repairCraftedConstruct(
                  JSON.parse(row.sheet),
                  def,
                  {
                    inventoryEntryId: d.inventoryEntryId,
                    repairHp: d.repairHp,
                    workDay: d.repairDay,
                  },
                  wallet,
                )
              : def.extension?.dnd35PsionicCraftRecipe
                ? activateCraftedPsionicItem(JSON.parse(row.sheet), def, d, row.quantity, roll)
                : activateClassicMagicItem(
                    JSON.parse(row.sheet),
                    def,
                    d.inventoryEntryId,
                    row.quantity,
                    roll,
                  );
      if (!next) return null;
      const { sheet, ...effect } = next;
      const repairWallet = "wallet" in next ? next.wallet : null;
      const result = { ...effect, revision: d.expectedRevision + 1, operationId: d.operationId };
      const commit = crypto.randomUUID(),
        p = primary();
      const proof =
        " AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)";
      const actionGuard =
        inCombat && !d.constructInjury && !d.immovableRod
          ? " AND NOT EXISTS(SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS(SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
            branch +
            " AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)"
          : "";
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,caster.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND iv.quantity=? AND def.fingerprint=? AND def.document=? AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE coalesce((SELECT balance FROM character_coin_balances WHERE character_id=caster.id AND denomination=j.key),0)<>j.value) AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000" +
              actionGuard +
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
            row.sheet,
            row.quantity,
            row.fingerprint,
            row.document,
            JSON.stringify(repairWallet ? wallet : {}),
            ...(actionGuard
              ? [d.encounterId, d.encounterVersion, d.encounterId, d.encounterVersion]
              : []),
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=?" +
              proof,
          )
          .bind(
            JSON.stringify(sheet),
            args[1],
            d.characterId,
            d.expectedRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        ...Object.entries(repairWallet ?? {}).map(([unit, balance]) =>
          p
            .prepare(
              "INSERT INTO character_coin_balances(character_id,denomination,balance,updated_at) SELECT ?,?,?,? WHERE 1=1" +
                proof +
                " ON CONFLICT(character_id,denomination) DO UPDATE SET balance=excluded.balance,updated_at=excluded.updated_at",
            )
            .bind(d.characterId, unit, balance, args[1], campaignId, d.operationId, commit),
        ),
        ...(effect.consumed
          ? [
              row.quantity === 1
                ? p
                    .prepare(
                      "DELETE FROM character_inventory WHERE id=? AND character_id=? AND quantity=1" +
                        proof,
                    )
                    .bind(d.inventoryEntryId, d.characterId, campaignId, d.operationId, commit)
                : p
                    .prepare(
                      "UPDATE character_inventory SET quantity=quantity-1,updated_at=? WHERE id=? AND character_id=? AND quantity=?" +
                        proof,
                    )
                    .bind(
                      args[1],
                      d.inventoryEntryId,
                      d.characterId,
                      row.quantity,
                      campaignId,
                      d.operationId,
                      commit,
                    ),
            ]
          : []),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async planarAlly(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = planarAllySchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ planarAlly: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=caster.owner_id JOIN character_coin_balances gold ON gold.character_id=caster.id AND gold.denomination='gp'";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND a.revision=? AND a.revision<2147483647 AND cm.joined_at<=? AND " +
        branch +
        "=? AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND coalesce(json_extract(" +
        encounter +
        ",'$.status'),'ended')<>'active' AND EXISTS(SELECT 1 FROM character_inventory iv WHERE iv.character_id=caster.id AND iv.item_id=? AND iv.quantity>0)";
      const params = [
        campaignId,
        args[1],
        d.casterId,
        ...args,
        ...characterRelease,
        d.casterRevision,
        args[1],
        d.expectedBranch,
        d.focusId,
      ] as const;
      const row = await primary()
        .prepare("SELECT a.sheet,gold.balance" + scope + joins + gate)
        .bind(...params)
        .first<{ sheet: string; balance: number }>();
      if (!row) return null;
      const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
      const catalog = async (kind: "spell" | "creature", id: string, revision: number) => {
        const f = await primary()
          .prepare(
            "SELECT fingerprint FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind=? AND entity_id=? AND revision=?",
          )
          .bind(pin.system, kind, id, revision)
          .first<{ fingerprint: string }>();
        return f
          ? createD20CatalogStore(db).resolveMatch(
              { kind, id, revision, ...pin, fingerprint: f.fingerprint, visibility: "catalog" },
              f.fingerprint,
              pin,
            )
          : null;
      };
      const [spell, creature] = await Promise.all([
        catalog("spell", d.spellId, d.spellRevision),
        catalog("creature", d.creatureId, d.creatureRevision),
      ]);
      if (!spell || !creature) return null;
      const next = negotiatePlanarAlly(JSON.parse(row.sheet), spell, creature, d, row.balance);
      if (!next) return null;
      const p = primary(),
        commit = crypto.randomUUID(),
        result = {
          contract: next.contract,
          goldRemaining: next.goldRemaining,
          revision: d.casterRevision + 1,
        };
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,caster.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              " AND a.sheet=? AND gold.balance=? ON CONFLICT DO NOTHING",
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
            row.balance,
          ),
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            JSON.stringify(next.sheet),
            args[1],
            d.casterId,
            d.casterRevision,
            campaignId,
            d.operationId,
            commit,
          ),
        p
          .prepare(
            "UPDATE character_coin_balances SET balance=?,updated_at=? WHERE character_id=? AND denomination='gp' AND balance=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
          )
          .bind(
            next.goldRemaining,
            args[1],
            d.casterId,
            row.balance,
            campaignId,
            d.operationId,
            commit,
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async summonAttack(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = summonActionSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data,
        request = JSON.stringify({ summonAction: true, ...d });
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
      if (existing) return existing.request === request ? JSON.parse(existing.result) : null;
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters caster ON caster.campaign_id=c.id AND caster.id=? AND caster.deleted_at IS NULL JOIN character_sheets a ON a.character_id=caster.id JOIN campaign_members am ON am.campaign_id=c.id AND am.user_id=caster.owner_id JOIN characters target ON target.campaign_id=c.id AND target.id=? AND target.deleted_at IS NULL JOIN character_sheets t ON t.character_id=target.id JOIN campaign_members tm ON tm.campaign_id=c.id AND tm.user_id=target.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND a.revision=? AND t.revision=? AND am.joined_at<=? AND tm.joined_at<=? AND " +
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
        ",'$.turn')||'].characterId')=" +
        (d.astralGrapple === "escape" ? "target.id" : "caster.id") +
        " AND EXISTS(SELECT 1 FROM json_each(json_extract(" +
        encounter +
        ",'$.order')) j WHERE json_extract(j.value,'$.characterId')=target.id)";
      const params = [
        campaignId,
        args[1],
        d.casterId,
        d.targetId,
        ...args,
        ...characterRelease,
        d.casterRevision,
        d.targetRevision,
        args[1],
        args[1],
        d.expectedBranch,
        d.encounterId,
        d.encounterVersion,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet caster,t.sheet target," +
            encounter +
            " AS clock,p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion" +
            scope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{
          caster: string;
          target: string;
          clock: string;
          system: string;
          rulesetVersion: number;
          sheetVersion: number;
        }>();
      if (!row) return null;
      const caster = characterSheetSchema.safeParse(JSON.parse(row.caster));
      if (!caster.success || caster.data.system !== CampaignSystem.Dnd35) return null;
      const summon = caster.data.details?.summonedCreatures?.find((x) => x.summonId === d.summonId);
      const permanent = d.craftedCommand
        ? caster.data.details?.craftedConstructs?.find((x) => x.inventoryEntryId === d.summonId)
        : undefined;
      if (d.craftedCommand && (!permanent || summon)) return null;
      let permanentDefinition: unknown;
      let permanentRow: { itemId: string; revision: number; fingerprint: string } | null = null;
      if (permanent) {
        permanentRow = await primary()
          .prepare(
            "SELECT iv.item_id AS itemId,def.revision,def.fingerprint FROM character_inventory iv JOIN d20_catalog_entities def ON def.entity_id=iv.item_id AND def.system='dnd-3.5' AND def.ruleset_version=1 AND def.sheet_version=1 AND def.kind='magic-item' WHERE iv.character_id=? AND iv.id=? AND iv.quantity=1 ORDER BY def.revision DESC LIMIT 1",
          )
          .bind(d.casterId, d.summonId)
          .first<{ itemId: string; revision: number; fingerprint: string }>();
        if (!permanentRow || permanentRow.itemId !== permanent.itemId) return null;
        const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
        permanentDefinition = await createD20CatalogStore(db).resolveMatch(
          {
            kind: "magic-item",
            id: permanentRow.itemId,
            revision: permanentRow.revision,
            ...pin,
            fingerprint: permanentRow.fingerprint,
            visibility: "catalog",
          },
          permanentRow.fingerprint,
          pin,
        );
        if (!permanentDefinition) return null;
      }
      if (
        (d.astralSmite ||
          d.astralTrip ||
          d.astralGrab ||
          d.astralBullRush ||
          d.astralGrapple ||
          d.astralTrample ||
          d.astralTrampleReactionAttackId ||
          d.astralSpring ||
          d.astralPowerAttack ||
          d.astralCharge ||
          d.astralConcussion ||
          d.astralEnergyBolt ||
          d.astralMultiMode ||
          d.astralAdditionalTargets) &&
        !summon?.astral
      )
        return null;
      if (
        d.fullNaturalAttack &&
        !permanent &&
        ((summon && !summon.astral) ||
          (!summon?.astral &&
            !caster.data.details?.ranger?.companion &&
            !caster.data.details?.druid?.companion &&
            !caster.data.details?.sorcerer?.familiar &&
            !caster.data.details?.wizard?.familiar))
      )
        return null;
      const areaDispel = !!(
        permanent &&
        d.craftedCommand?.dispel &&
        d.craftedCommand.dispelTargets?.length
      );
      if (d.craftedCommand?.dispelTargets && (!d.craftedCommand.dispel || !permanent)) return null;
      const additional = areaDispel
        ? d.craftedCommand!.dispelTargets!
        : (d.astralAdditionalTargets ?? []);
      if (
        (!d.astralMultiMode && !areaDispel && !!additional.length) ||
        (!!d.astralMultiMode && d.astralMultiMode === "cleave" && additional.length !== 1) ||
        new Set(additional.map((x) => x.characterId)).size !== additional.length ||
        additional.some((x) => x.characterId === d.casterId || x.characterId === d.targetId)
      )
        return null;
      const clock = JSON.parse(row.clock);
      if (
        additional.some(
          (x) => !clock.order.some((y: { characterId: string }) => y.characterId === x.characterId),
        )
      )
        return null;
      const secondaryRows = additional.length
        ? (
            await primary()
              .prepare(
                "SELECT ch.id AS characterId,a.revision,a.sheet FROM characters ch JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=? AND ch.deleted_at IS NULL AND cm.joined_at<=? AND a.revision<2147483647 AND ch.id IN(SELECT json_extract(value,'$.characterId') FROM json_each(?))",
              )
              .bind(campaignId, args[1], JSON.stringify(additional))
              .all<{ characterId: string; revision: number; sheet: string }>()
          ).results
        : [];
      if (
        secondaryRows.length !== additional.length ||
        secondaryRows.some(
          (x) =>
            !additional.some((y) => x.characterId === y.characterId && x.revision === y.revision),
        )
      )
        return null;
      const springRows = d.astralSpring ? await reactionRows(campaignId, clock, args[1]) : [];
      if (!springRows) return null;
      let movementUpdates: NonNullable<
        ReturnType<typeof resolveConstructMovementReactions>
      >["updates"] = [];
      let movementResults: NonNullable<
        ReturnType<typeof resolveConstructMovementReactions>
      >["reactions"] = [];
      let secondary: NonNullable<ReturnType<typeof resolveAstralMultiAttack>>["secondary"] = [];
      let resolved;
      if (summon?.astral && d.astralMultiMode) {
        const multi = resolveAstralMultiAttack(
          caster.data,
          [
            { characterId: d.targetId, revision: d.targetRevision, sheet: JSON.parse(row.target) },
            ...additional.map((x) => ({
              ...x,
              sheet: JSON.parse(secondaryRows.find((y) => y.characterId === x.characterId)!.sheet),
            })),
          ],
          { ...d, astralMultiMode: d.astralMultiMode },
          clock.round,
          roll,
        );
        if (!multi) return null;
        const { secondary: changes, ...primaryResult } = multi;
        secondary = changes;
        resolved = primaryResult;
      } else if (summon?.astral) {
        const rawTarget = JSON.parse(row.target);
        if (!d.astralSpring)
          resolved = resolveAstralAttack(caster.data, rawTarget, d, clock.round, roll);
        else {
          const actors = springRows.map((x) => ({
            characterId: x.characterId,
            sheet: JSON.parse(x.sheet),
          }));
          const approach = resolveConstructMovementReactions(
            caster.data,
            d.summonId,
            d.casterId,
            actors,
            d.astralSpring.approach,
            clock,
            roll,
            { springTarget: d.targetId },
          );
          if (!approach) return null;
          if (!approach.mapped)
            resolved = resolveAstralAttack(caster.data, rawTarget, d, clock.round, roll);
          else {
            // Validate the entire maneuver with the pre-move position, but
            // roll the actual strike after the approach reactions.
            const legal = resolveAstralAttack(caster.data, rawTarget, d, clock.round, () => 1);
            if (!legal) return null;
            movementUpdates = approach.updates;
            movementResults = approach.reactions;
            const before = approach.sheet.details?.summonedCreatures?.find(
              (x) => x.summonId === d.summonId,
            );
            if (!before?.astral) return null;
            if (approach.stopped) {
              const stopped = characterSheetSchema.parse({
                ...approach.sheet,
                details: {
                  ...approach.sheet.details,
                  summonedCreatures: approach.sheet.details?.summonedCreatures?.map((x) =>
                    x.summonId === d.summonId
                      ? {
                          ...x,
                          lastActedVersion: d.encounterVersion,
                          astral: {
                            ...x.astral!,
                            moveVersion: d.encounterVersion,
                            automaticReactionVersion: d.encounterVersion,
                          },
                        }
                      : x,
                  ),
                },
              });
              resolved = {
                ...legal,
                casterSheet: stopped,
                targetSheet: characterSheetSchema.parse(rawTarget),
                hit: false,
                critical: false,
                damage: 0,
                remainingHp: rawTarget.details?.combat?.hitPoints?.current ?? 0,
              };
            } else {
              const strike = resolveAstralAttack(caster.data, rawTarget, d, clock.round, roll);
              if (!strike || strike.casterSheet.system !== CampaignSystem.Dnd35) return null;
              const atAttack = characterSheetSchema.parse({
                ...strike.casterSheet,
                details: {
                  ...strike.casterSheet.details,
                  summonedCreatures: strike.casterSheet.details?.summonedCreatures?.map((x) =>
                    x.summonId === d.summonId
                      ? {
                          ...x,
                          hitPoints: before.hitPoints,
                          astral: {
                            ...x.astral!,
                            position: before.astral!.position,
                            automaticReactionVersion: d.encounterVersion,
                          },
                        }
                      : x,
                  ),
                },
              });
              const retreat = resolveConstructMovementReactions(
                atAttack,
                d.summonId,
                d.casterId,
                actors.map((x) => ({
                  characterId: x.characterId,
                  sheet:
                    movementUpdates.find((y) => y.characterId === x.characterId)?.sheet ??
                    (x.characterId === d.targetId ? strike.targetSheet : x.sheet),
                })),
                d.astralSpring.retreat,
                clock,
                roll,
                {
                  springTarget: d.targetId,
                  alreadyReacted: movementUpdates.map((x) => x.characterId),
                },
              );
              if (!retreat) return null;
              movementUpdates.push(...retreat.updates);
              movementResults.push(...retreat.reactions);
              resolved = { ...strike, casterSheet: retreat.sheet };
            }
          }
        }
      } else if (permanent) {
        resolved = resolveCraftedConstructAttack(
          caster.data,
          JSON.parse(row.target),
          permanentDefinition,
          d,
          roll,
          clock,
        );
        if (resolved && areaDispel) {
          for (const row of secondaryRows) {
            const outcome = resolveConstructDispelTarget(
              JSON.parse(row.sheet),
              d.encounterId,
              roll,
            );
            if (!outcome) return null;
            secondary.push({
              characterId: row.characterId,
              sheet: outcome.sheet,
              hit: outcome.hit,
              damage: 0,
              remainingHp: outcome.remainingHp,
            });
          }
        }
      } else if (!summon) {
        if (row.system !== "dnd-3.5" || row.rulesetVersion !== 1 || row.sheetVersion !== 1)
          return null;
        resolved =
          resolveArtificerConstructAttack(caster.data, JSON.parse(row.target), d, roll) ??
          resolveDruidCompanionAttack(
            caster.data,
            JSON.parse(row.target),
            d,
            roll,
            JSON.parse(row.clock).round,
          );
      } else {
        const pin = {
          system: row.system,
          rulesetVersion: row.rulesetVersion,
          sheetVersion: row.sheetVersion,
        };
        const f = await primary()
          .prepare(
            "SELECT fingerprint FROM d20_catalog_entities WHERE system=? AND ruleset_version=? AND sheet_version=? AND kind='creature' AND entity_id=? AND revision=?",
          )
          .bind(
            pin.system,
            pin.rulesetVersion,
            pin.sheetVersion,
            summon.creatureId,
            summon.creatureRevision,
          )
          .first<{ fingerprint: string }>();
        if (!f) return null;
        const creature = await createD20CatalogStore(db).resolveMatch(
          {
            kind: "creature",
            id: summon.creatureId,
            revision: summon.creatureRevision,
            ...pin,
            fingerprint: f.fingerprint,
            visibility: "catalog",
          },
          f.fingerprint,
          pin,
        );
        if (!creature) return null;
        resolved = resolveSummonAttack(
          caster.data,
          JSON.parse(row.target),
          creature,
          d,
          JSON.parse(row.clock).round,
          roll,
        );
      }
      if (!resolved) return null;
      const { casterSheet, targetSheet, ...out } = resolved,
        commit = crypto.randomUUID(),
        p = primary();
      const result = {
        ...out,
        casterRevision: d.casterRevision + 1,
        targetRevision: d.targetRevision + (out.hit ? 1 : 0),
        summonId: d.summonId,
        ...(d.astralSpring ? { movementReactions: movementResults } : {}),
        ...(d.astralMultiMode || areaDispel
          ? {
              secondary: secondary.map((x) => ({
                characterId: x.characterId,
                hit: x.hit,
                damage: x.damage,
                remainingHp: x.remainingHp,
                revision:
                  secondaryRows.find((y) => y.characterId === x.characterId)!.revision +
                  Number(x.hit),
              })),
            }
          : {}),
      };
      await p.batch([
        p
          .prepare(
            "INSERT INTO campaign_spell_receipts(campaign_id,operation_id,actor_id,caster_id,target_id,branch,request,result,commit_id,created_at) SELECT c.id,?,s.user_id,caster.id,target.id,?,?,?,?,?" +
              scope +
              joins +
              gate +
              reactionGuard +
              " AND a.sheet=? AND t.sheet=? AND a.revision<2147483647 AND t.revision<2147483647 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND sh.revision=json_extract(j.value,'$.revision') AND sh.sheet=json_extract(j.value,'$.sheet')))" +
              (permanentRow
                ? " AND EXISTS(SELECT 1 FROM character_inventory vi JOIN d20_catalog_entities ve ON ve.entity_id=vi.item_id AND ve.system=p.system AND ve.ruleset_version=p.ruleset_version AND ve.sheet_version=p.sheet_version AND ve.kind='magic-item' WHERE vi.character_id=caster.id AND vi.id=? AND vi.item_id=? AND vi.quantity=1 AND ve.revision=? AND ve.fingerprint=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=ve.system AND n.ruleset_version=ve.ruleset_version AND n.sheet_version=ve.sheet_version AND n.kind=ve.kind AND n.entity_id=ve.entity_id AND n.revision>ve.revision))"
                : "") +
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
            JSON.stringify(springRows),
            args[1],
            row.caster,
            row.target,
            JSON.stringify(secondaryRows),
            args[1],
            ...(permanentRow
              ? [d.summonId, permanentRow.itemId, permanentRow.revision, permanentRow.fingerprint]
              : []),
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
            out.hit ? 1 : 0,
            campaignId,
            d.operationId,
            commit,
          ),
        ...movementUpdates.map((x) =>
          p
            .prepare(
              "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
            )
            .bind(
              JSON.stringify(x.sheet),
              args[1],
              x.characterId,
              springRows.find((y) => y.characterId === x.characterId)!.revision,
              campaignId,
              d.operationId,
              commit,
            ),
        ),
        ...secondary
          .filter((x) => x.hit)
          .map((x) =>
            p
              .prepare(
                "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
              )
              .bind(
                JSON.stringify(x.sheet),
                args[1],
                x.characterId,
                secondaryRows.find((y) => y.characterId === x.characterId)!.revision,
                campaignId,
                d.operationId,
                commit,
              ),
          ),
      ]);
      const saved = await read();
      return saved?.request === request ? JSON.parse(saved.result) : null;
    },
    async prepare(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = preparationRequestSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data;
      const prepareScope =
        authenticated +
        " JOIN campaigns c ON c.id=? AND c.deleted_at IS NULL JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?";
      const joins =
        " JOIN campaign_rulesets p ON p.campaign_id=c.id JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id";
      const gate =
        eligible +
        requireReleaseFlags(characterRelease) +
        " AND cm.joined_at<=? AND a.revision=? AND a.revision<2147483647 AND p.system='dnd-3.5' AND p.ruleset_version=1 AND p.sheet_version=1 AND coalesce(json_extract(" +
        encounter +
        ",'$.status'),'ended')<>'active'" +
        (d.authorizeOnly || d.learnOnly
          ? " AND c.owner_id=s.user_id"
          : " AND (c.owner_id=s.user_id OR ch.owner_id=s.user_id)");
      const params = [
        campaignId,
        args[1],
        d.characterId,
        ...args,
        ...characterRelease,
        args[1],
        d.expectedRevision,
      ] as const;
      const row = await primary()
        .prepare(
          "SELECT a.sheet," +
            branch +
            " AS branch,c.owner_id=s.user_id AS isDM" +
            prepareScope +
            joins +
            gate,
        )
        .bind(...params)
        .first<{ sheet: string; branch: number; isDM: number }>();
      if (!row) return null;
      const rawSheet = characterSheetSchema.safeParse(JSON.parse(row.sheet));
      if (
        !rawSheet.success ||
        rawSheet.data.system !== CampaignSystem.Dnd35 ||
        rawSheet.data.details?.spellRulesMode !== "core-class"
      )
        return null;
      const oldSheet = rawSheet.data,
        details = oldSheet.details;
      const source = details?.spellcasting?.filter((s) => s.sourceId === d.sourceId);
      if (!source || source.length !== 1) return null;
      if (d.authorizeOnly) {
        if (d.learnOnly) return null;
        if (
          !row.isDM ||
          d.preparations.length ||
          (source[0].lastPreparationDay ?? 0) >= d.day ||
          (source[0].preparationAuthorizedDay ?? 0) >= d.day
        )
          return null;
        const next = characterSheetSchema.parse({
          ...oldSheet,
          details: {
            ...details,
            spellcasting: details?.spellcasting?.map((s) =>
              s === source[0] ? { ...s, preparationAuthorizedDay: d.day } : s,
            ),
          },
        });
        const updated = await primary()
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND sheet=? AND EXISTS(SELECT 1" +
              prepareScope +
              joins +
              gate +
              " AND " +
              branch +
              "=?)",
          )
          .bind(
            JSON.stringify(next),
            args[1],
            d.characterId,
            d.expectedRevision,
            row.sheet,
            ...params,
            row.branch,
          )
          .run();
        return updated.meta.changes === 1
          ? { revision: d.expectedRevision + 1, day: d.day, authorized: true }
          : null;
      }
      if (!row.isDM && source[0].preparationAuthorizedDay !== d.day) return null;
      if (d.learnOnly && !row.isDM) return null;
      const physical = d.sourceId === "wizard" && !!oldSheet.details?.wizard;
      if (physical && !oldSheet.details?.wizard?.books && (d.learnOnly || !d.withoutSpellbook))
        return null;
      const bookRows = physical
        ? (
            await primary()
              .prepare(
                "SELECT id,quantity FROM character_inventory WHERE character_id=? AND item_id=? ORDER BY id",
              )
              .bind(d.characterId, wizardBookItemId)
              .all<{ id: string; quantity: number }>()
          ).results
        : [];
      const ownedBookIds = physical
        ? bookRows.filter((x) => x.quantity > 0).map((x) => x.id)
        : undefined;
      const wanted = [...new Set(d.preparations.map((x) => x.spellId))];
      const rows = (
        await primary()
          .prepare(
            "SELECT entity_id AS id,revision,fingerprint,document FROM d20_catalog_entities AS current WHERE system='dnd-3.5' AND ruleset_version=1 AND sheet_version=1 AND kind='spell' AND entity_id IN (SELECT value FROM json_each(?)) AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities newer WHERE newer.system=current.system AND newer.ruleset_version=current.ruleset_version AND newer.sheet_version=current.sheet_version AND newer.kind=current.kind AND newer.entity_id=current.entity_id AND newer.revision>current.revision)",
          )
          .bind(JSON.stringify(wanted))
          .all<{ id: string; revision: number; fingerprint: string; document: string }>()
      ).results;
      if (rows.length !== wanted.length) return null;
      const definitions = await Promise.all(
        rows.map(async (r) => {
          const parsed = d20EntitySchema.safeParse(JSON.parse(r.document));
          if (
            !parsed.success ||
            parsed.data.id !== r.id ||
            parsed.data.revision !== r.revision ||
            parsed.data.kind !== "spell" ||
            (await d20Fingerprint(parsed.data)) !== r.fingerprint
          )
            return null;
          return parsed.data;
        }),
      );
      if (definitions.some((x) => x === null)) return null;
      const sheet = d.learnOnly
        ? learnWizardSpells(JSON.parse(row.sheet), d, definitions, ownedBookIds)
        : prepareClassicSpells(JSON.parse(row.sheet), d, definitions, ownedBookIds);
      if (!sheet) return null;
      const updated = await primary()
        .prepare(
          "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND sheet=? AND EXISTS(SELECT 1" +
            prepareScope +
            joins +
            gate +
            " AND " +
            branch +
            "=?) AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM d20_catalog_entities v WHERE v.system='dnd-3.5' AND v.ruleset_version=1 AND v.sheet_version=1 AND v.kind='spell' AND v.entity_id=json_extract(j.value,'$.id') AND v.revision=json_extract(j.value,'$.revision') AND v.fingerprint=json_extract(j.value,'$.fingerprint') AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities newer WHERE newer.system=v.system AND newer.ruleset_version=v.ruleset_version AND newer.sheet_version=v.sheet_version AND newer.kind=v.kind AND newer.entity_id=v.entity_id AND newer.revision>v.revision)))" +
            (physical
              ? " AND (SELECT enabled FROM feature_flag_changes WHERE key='inventory' ORDER BY revision DESC LIMIT 1)=1 AND (SELECT coalesce(json_group_array(json_object('id',id,'quantity',quantity)),'[]') FROM (SELECT id,quantity FROM character_inventory WHERE character_id=? AND item_id=? ORDER BY id))=?"
              : ""),
        )
        .bind(
          JSON.stringify(sheet),
          args[1],
          d.characterId,
          d.expectedRevision,
          row.sheet,
          ...params,
          row.branch,
          JSON.stringify(
            rows.map(({ id, revision, fingerprint }) => ({ id, revision, fingerprint })),
          ),
          ...(physical ? [d.characterId, wizardBookItemId, JSON.stringify(bookRows)] : []),
        )
        .run();
      return updated.meta.changes === 1 ? { revision: d.expectedRevision + 1, day: d.day } : null;
    },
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
        " AND coalesce(json_extract(r.request,'$.quickened'),0)=0 AND coalesce(json_extract(r.request,'$.summonAction'),0)=0 AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)";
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
      const ready = d.action === "ready-counterspell";
      if (
        ready &&
        (!d.counterTargetId ||
          d.counterTargetId === d.characterId ||
          !clock.order.some((x: { characterId: string }) => x.characterId === d.counterTargetId) ||
          c ||
          !combat ||
          (combat.hitPoints?.current ?? 0) <= 0 ||
          sheet.details?.conditions?.length)
      )
        return null;
      if (
        !ready &&
        (!combat ||
          !c ||
          c.encounterId !== d.encounterId ||
          clock.round >= c.maximumRound ||
          clock.round > c.lastMaintainedRound + 1 ||
          (combat.hitPoints?.current ?? 0) <= 0 ||
          sheet.details?.conditions?.length ||
          (d.action === "maintain" && clock.round <= c.lastMaintainedRound))
      )
        return null;
      const next = characterSheetSchema.parse({
        ...sheet,
        details: {
          ...sheet.details,
          combat: {
            ...combat,
            ...(ready
              ? {
                  readiedCounterspell: {
                    encounterId: d.encounterId,
                    targetId: d.counterTargetId,
                    readiedVersion: d.encounterVersion,
                    round: clock.round,
                  },
                }
              : d.action === "maintain"
                ? { concentration: { ...c, lastMaintainedRound: clock.round } }
                : {
                    concentration: undefined,
                    temporarySpellHp: undefined,
                    hitPoints: { ...combat?.hitPoints, temporary: 0 },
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
        ...(ready ? { counterspellReadied: true } : {}),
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
        !!d.counterspell ||
        !!d.summonChoice ||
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
            turnGuard(d.quickened),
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
      const verifiedFocusIds = requiredFocusIds(definition);
      const materials = materialCosts(definition);
      if (isArtificerAlchemy(JSON.parse(row.caster), d.sourceId)) {
        const reagent = materials.find((m) => m.id === artificerReagentId);
        if (reagent) reagent.amount++;
        else materials.push({ id: artificerReagentId, amount: 1 });
      }
      const verifiedMaterialIds = materials.map((m) => m.id);
      const original = characterSheetSchema.safeParse(JSON.parse(row.caster));
      const grapple =
        original.success && original.data.system === CampaignSystem.Dnd35
          ? grappleCasting(original.data, d.level)
          : null;
      if (grapple && (d.defensively || !d.encounterId)) return null;
      const mapped =
        !d.quickened &&
        original.success &&
        original.data.system === CampaignSystem.Dnd35 &&
        original.data.details?.featContext?.tacticalPosition?.encounterId === clock.encounterId &&
        !!original.data.details?.featContext?.tacticalPosition?.side;
      const rows = mapped ? await reactionRows(campaignId, clock, args[1]) : [];
      if (!rows) return null;
      const reaction =
        mapped && !d.defensively && !grapple
          ? resolveActionReactions(
              JSON.parse(row.caster),
              d.casterId,
              rows.map((x) => ({ characterId: x.characterId, sheet: JSON.parse(x.sheet) })),
              clock,
              roll,
            )
          : null;
      if (mapped && !d.defensively && !grapple && !reaction) return null;
      if (d.defensively && !mapped) return null;
      const modifier = reaction
        ? (campaignRulesEngine
            .evaluate(pin, reaction.sheet)
            ?.statistics.find((x) => x.key === "skill.concentration")?.value ?? 0)
        : 0;
      const castingConcentration = (reaction?.reactions ?? [])
        .filter((x) => x.damage > 0)
        .map((x) => {
          const die = roll(20),
            dc = 10 + x.damage + d.level;
          return { roll: die, dc, modifier, success: die + modifier >= dc };
        });
      if (d.defensively && original.success && original.data.system === CampaignSystem.Dnd35) {
        const modifier =
          (campaignRulesEngine
            .evaluate(pin, original.data)
            ?.statistics.find((x) => x.key === "skill.concentration")?.value ?? 0) +
          combatCastingBonus(original.data, "cast-defensively");
        const die = roll(20),
          dc = 15 + d.level;
        castingConcentration.push({ roll: die, dc, modifier, success: die + modifier >= dc });
      }
      if (grapple) {
        const die = roll(20);
        castingConcentration.push({
          roll: die,
          dc: grapple.dc,
          modifier: grapple.modifier,
          success: die + grapple.modifier >= grapple.dc,
        });
      }
      const interrupted = !!reaction?.stopped || castingConcentration.some((x) => !x.success);
      const reacted = (id: string) => reaction?.updates.find((x) => x.characterId === id)?.sheet;
      const currentTarget = (id: string) =>
        id === d.casterId && reaction && !interrupted
          ? reaction.sheet
          : (reacted(id) ??
            JSON.parse(targetRows.find((r) => r.characterId === id)?.sheet ?? "null"));
      const computed = castSpellArea(
        pin,
        {
          ...d,
          verifiedGrappleCheck: !!grapple,
          caster: interrupted
            ? JSON.parse(row.caster)
            : (reaction?.sheet ?? JSON.parse(row.caster)),
          definition,
          encounterRound: clock.round,
          verifiedFocusIds,
          verifiedMaterialIds,
        },
        d.targets.map((t) => ({
          id: t.targetId,
          sheet: currentTarget(t.targetId),
          self: t.targetId === d.casterId,
          dexterousSave: t.dexterousSave,
        })),
        roll,
      );
      if (!computed) return null;
      const spent = computed.casterSheet;
      let casterSheet =
        interrupted && (reaction || original.success) && spent.system === CampaignSystem.Dnd35
          ? characterSheetSchema.parse({
              ...(reaction?.sheet ?? original.data),
              details: {
                ...(reaction?.sheet?.details ??
                  (original.success && original.data.system === CampaignSystem.Dnd35
                    ? original.data.details
                    : undefined)),
                spellcasting: spent.details?.spellcasting,
                resources: spent.details?.resources,
              },
            })
          : spent;
      const updated = computed.targets.map((t) => {
        const {
          casterSheet: unused,
          targetSheet: computedTarget,
          slotsUsed: unusedSlots,
          rawMagnitude: unusedMagnitude,
          ...computedOut
        } = t.result;
        void unused;
        void unusedSlots;
        void unusedMagnitude;
        let targetSheet = interrupted
          ? t.self
            ? casterSheet
            : characterSheetSchema.parse(currentTarget(t.id))
          : computedTarget;
        const hp =
          targetSheet.system === CampaignSystem.Dnd35
            ? (targetSheet.details?.combat?.hitPoints?.current ?? computedOut.previousHp)
            : computedOut.previousHp;
        const out = interrupted
          ? { healing: 0, damage: 0, previousHp: hp, remainingHp: hp }
          : computedOut;
        const effect =
          definition.kind === "spell" ? definition.data.resolution?.effects[0] : undefined;
        if (
          !interrupted &&
          effect?.kind === "damage" &&
          effect.damageType === "electricity" &&
          out.damage
        )
          targetSheet = characterSheetSchema.parse(
            recordConductivity(targetSheet, out.damage, "electricity", clock, d.operationId),
          );
        if (!interrupted && definition.kind === "spell")
          targetSheet = characterSheetSchema.parse(
            recordFifthSixthSpellExposure(
              targetSheet,
              d.spellId,
              computedOut,
              !!definition.data.resolution?.save,
            ),
          );
        const revision = d.targets.find((x) => x.targetId === t.id)?.targetRevision ?? 0;
        const changed =
          !!reacted(t.id) ||
          (targetSheet.system === CampaignSystem.Dnd35 &&
            JSON.stringify(targetSheet.details?.featContext) !==
              JSON.stringify(currentTarget(t.id)?.details?.featContext)) ||
          (targetSheet.system === CampaignSystem.Dnd35 &&
            JSON.parse(targetRows.find((r) => r.characterId === t.id)?.sheet ?? "{}").details
              ?.divineWard !== undefined &&
            targetSheet.details?.divineWard === undefined) ||
          out.healing > 0 ||
          (out.nonlethalHealed ?? 0) > 0 ||
          (out.damage ?? 0) > 0 ||
          (out.temporaryGranted ?? 0) > 0 ||
          !!out.appliedConditions?.length ||
          !!out.dispelledConditions?.length;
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
      const selfResult = updated.find((t) => t.self);
      if (selfResult) casterSheet = characterSheetSchema.parse(JSON.parse(selfResult.sheet));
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
        ...(reaction || d.defensively || grapple
          ? { provoked: reaction?.reactions ?? [], interrupted, castingConcentration }
          : {}),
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
              turnGuard(d.quickened) +
              " AND a.sheet=? AND def.fingerprint=? AND def.document=? AND (SELECT count(*) FROM campaign_memories WHERE campaign_id=c.id)<5000 AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 AND NOT EXISTS(SELECT 1 FROM campaign_memories WHERE campaign_id=c.id AND operation_id=?)" +
              allGuard +
              reactionGuard +
              focusGuard +
              materialGuard +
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
            JSON.stringify(rows),
            args[1],
            JSON.stringify(verifiedFocusIds),
            JSON.stringify(materials),
          ),
        ...(reaction?.updates ?? [])
          .filter((x) => !d.targets.some((t) => t.targetId === x.characterId))
          .map((x) =>
            p
              .prepare(
                "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
              )
              .bind(
                JSON.stringify(x.sheet),
                args[1],
                x.characterId,
                rows.find((y) => y.characterId === x.characterId)!.revision,
                campaignId,
                d.operationId,
                commit,
              ),
          ),
        ...materials.flatMap((m) => [
          p
            .prepare(
              "DELETE FROM character_inventory WHERE character_id=? AND item_id=? AND quantity=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
            )
            .bind(d.casterId, m.id, m.amount, campaignId, d.operationId, commit),
          p
            .prepare(
              "UPDATE character_inventory SET quantity=quantity-?,updated_at=? WHERE character_id=? AND item_id=? AND quantity>? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
            )
            .bind(m.amount, args[1], d.casterId, m.id, m.amount, campaignId, d.operationId, commit),
        ]),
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
        delivery = d.familiarTouch?.mode === "deliver",
        request = JSON.stringify(delivery ? { summonAction: true, ...d } : d),
        self = d.casterId === d.targetId;
      if (d.familiarTouch && (d.counterspell || d.summonChoice)) return null;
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
            turnGuard(d.quickened, delivery),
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
      let definition = await createD20CatalogStore(db).resolveMatch(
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
      if (definition.kind === "spell" && definition.extension?.summonOptions) {
        if (!d.summonChoice) return null;
        const caster = characterSheetSchema.safeParse(JSON.parse(row.caster));
        if (!caster.success || caster.data.system !== CampaignSystem.Dnd35) return null;
        const source = caster.data.details?.spellcasting?.find((s) => s.sourceId === d.sourceId);
        if (!source) return null;
        definition = selectSummonOption(definition, d.summonChoice, source.tradition, roll);
        if (!definition) return null;
      } else if (d.summonChoice) return null;
      const verifiedFocusIds = delivery ? [] : requiredFocusIds(definition);
      const materials = delivery ? [] : materialCosts(definition);
      if (isArtificerAlchemy(JSON.parse(row.caster), d.sourceId)) {
        const reagent = materials.find((m) => m.id === artificerReagentId);
        if (reagent) reagent.amount++;
        else materials.push({ id: artificerReagentId, amount: 1 });
      }
      const verifiedMaterialIds = materials.map((m) => m.id);
      const clock = row.encounterState ? JSON.parse(row.encounterState) : null;
      let verifiedSummon:
        | {
            id: string;
            revision: number;
            fingerprint: string;
            hitPoints?: number;
            hitDice?: number;
            str?: number;
            con?: number;
          }
        | undefined;
      if (definition.kind === "spell") {
        const summons =
          definition.data.resolution?.effects.filter((e) => e.kind === "summon") ?? [];
        if (summons.length) {
          if (summons.length !== 1 || !self || !d.encounterId || clock?.status !== "active")
            return null;
          const ref = summons[0].creature;
          const row = await primary()
            .prepare(
              "SELECT fingerprint FROM d20_catalog_entities WHERE system=? AND ruleset_version=? AND sheet_version=? AND kind='creature' AND entity_id=? AND revision=?",
            )
            .bind(pin.system, pin.rulesetVersion, pin.sheetVersion, ref.id, ref.revision)
            .first<{ fingerprint: string }>();
          const summonEntity = row
            ? await createD20CatalogStore(db).resolveMatch(
                {
                  kind: "creature",
                  id: ref.id,
                  revision: ref.revision,
                  ...pin,
                  fingerprint: row.fingerprint,
                  visibility: "catalog",
                },
                row.fingerprint,
                pin,
              )
            : null;
          if (
            !row ||
            !summonEntity ||
            summonEntity.kind !== "creature" ||
            !summonEntity.data.hitPoints
          )
            return null;
          verifiedSummon = {
            id: ref.id,
            revision: ref.revision,
            fingerprint: row.fingerprint,
            hitPoints: summonEntity.data.hitPoints,
            hitDice:
              typeof summonEntity.extension?.srd35Source === "object" &&
              summonEntity.extension.srd35Source !== null &&
              "hitDice" in summonEntity.extension.srd35Source &&
              typeof summonEntity.extension.srd35Source.hitDice === "number"
                ? summonEntity.extension.srd35Source.hitDice
                : summonEntity.data.level,
            str: summonEntity.data.abilities?.str?.score,
            con: summonEntity.data.abilities?.con?.score,
          };
        }
      }
      const casterOriginal = characterSheetSchema.safeParse(JSON.parse(row.caster));
      const grapple =
        casterOriginal.success && casterOriginal.data.system === CampaignSystem.Dnd35
          ? grappleCasting(casterOriginal.data, d.level)
          : null;
      if (grapple && (d.defensively || !d.encounterId)) return null;
      const provoking =
        clock?.status === "active" &&
        !d.quickened &&
        !delivery &&
        casterOriginal.success &&
        casterOriginal.data.system === CampaignSystem.Dnd35 &&
        casterOriginal.data.details?.featContext?.tacticalPosition?.encounterId ===
          clock.encounterId &&
        !!casterOriginal.data.details?.featContext?.tacticalPosition?.side;
      const rows = provoking ? await reactionRows(campaignId, clock, args[1]) : [];
      if (!rows) return null;
      const reaction =
        provoking && !d.defensively && !grapple
          ? resolveActionReactions(
              JSON.parse(row.caster),
              d.casterId,
              rows.map((x) => ({ characterId: x.characterId, sheet: JSON.parse(x.sheet) })),
              clock,
              roll,
            )
          : null;
      if (provoking && !d.defensively && !grapple && !reaction) return null;
      if (d.defensively && !provoking) return null;
      const reactedTarget = reaction?.updates.find((x) => x.characterId === d.targetId)?.sheet;
      const modifier = reaction
        ? (campaignRulesEngine
            .evaluate(pin, reaction.sheet)
            ?.statistics.find((x) => x.key === "skill.concentration")?.value ?? 0)
        : 0;
      const castingConcentration = (reaction?.reactions ?? [])
        .filter((x) => x.damage > 0)
        .map((x) => {
          const die = roll(20),
            dc = 10 + x.damage + d.level;
          return { roll: die, dc, modifier, success: die + modifier >= dc };
        });
      if (
        d.defensively &&
        casterOriginal.success &&
        casterOriginal.data.system === CampaignSystem.Dnd35
      ) {
        const modifier =
          (campaignRulesEngine
            .evaluate(pin, casterOriginal.data)
            ?.statistics.find((x) => x.key === "skill.concentration")?.value ?? 0) +
          combatCastingBonus(casterOriginal.data, "cast-defensively");
        const die = roll(20),
          dc = 15 + d.level;
        castingConcentration.push({ roll: die, dc, modifier, success: die + modifier >= dc });
      }
      if (grapple) {
        const die = roll(20);
        castingConcentration.push({
          roll: die,
          dc: grapple.dc,
          modifier: grapple.modifier,
          success: die + grapple.modifier >= grapple.dc,
        });
      }
      const interrupted = !!reaction?.stopped || castingConcentration.some((x) => !x.success);
      // For a lost spell, validate the declared spell and calculate its actual
      // expenditure using the pre-injury caster, but discard its effects.
      const computed = campaignSpellEngine.cast(
        pin,
        {
          ...d,
          verifiedGrappleCheck: !!grapple,
          caster: interrupted
            ? JSON.parse(row.caster)
            : (reaction?.sheet ?? JSON.parse(row.caster)),
          target:
            self && reaction && !interrupted
              ? reaction.sheet
              : (reactedTarget ?? JSON.parse(row.target)),
          definition,
          verifiedFocusIds,
          verifiedMaterialIds,
          verifiedSummon,
          summonId: d.operationId,
          ...(verifiedSummon &&
          clock?.status === "active" &&
          definition.kind === "spell" &&
          definition.data.casting?.action === "full-round"
            ? { summonReadyVersion: clock.version + clock.order.length }
            : {}),
          self,
          encounterRound: clock?.status === "active" ? clock.round : undefined,
        },
        roll,
      );
      if (!computed) return null;
      let { casterSheet, targetSheet, ...out } = computed;
      let counterUpdate:
        | {
            id: string;
            revision: number;
            old: string;
            next: string;
            definitionFingerprint: string;
            result: {
              characterId: string;
              revision: number;
              success: boolean;
              spent: boolean;
              identification?: { roll: number; dc: number; modifier: number; success: boolean };
              check?: { roll: number; dc: number; modifier: number; success: boolean };
            };
          }
        | undefined;
      if (d.counterspell && !interrupted) {
        if (reaction?.updates.some((x) => x.characterId === d.counterspell?.characterId))
          return null;
        const v = d.counterspell;
        if (
          !d.encounterId ||
          !d.encounterVersion ||
          clock?.status !== "active" ||
          d.casterId === v.characterId ||
          !clock.order.some((x: { characterId: string }) => x.characterId === v.characterId)
        )
          return null;
        const counter = await primary()
          .prepare(
            "SELECT cs.sheet,def.fingerprint FROM characters ch JOIN character_sheets cs ON cs.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id JOIN d20_catalog_entities def ON def.system=? AND def.ruleset_version=? AND def.sheet_version=? AND def.kind='spell' AND def.entity_id=? AND def.revision=? WHERE ch.campaign_id=? AND ch.id=? AND ch.deleted_at IS NULL AND cs.revision=? AND cm.joined_at<=?",
          )
          .bind(
            pin.system,
            pin.rulesetVersion,
            pin.sheetVersion,
            v.spellId,
            v.spellRevision,
            campaignId,
            v.characterId,
            v.revision,
            args[1],
          )
          .first<{ sheet: string; fingerprint: string }>();
        if (!counter || definition.kind !== "spell") return null;
        const readySheet = characterSheetSchema.safeParse(JSON.parse(counter.sheet));
        if (!readySheet.success || readySheet.data.system !== CampaignSystem.Dnd35) return null;
        const ready = readySheet.data.details?.combat?.readiedCounterspell;
        if (!ready || d.encounterVersion - ready.readiedVersion >= clock.order.length) return null;
        const counterDefinition = await createD20CatalogStore(db).resolveMatch(
          {
            kind: "spell",
            id: v.spellId,
            revision: v.spellRevision,
            ...pin,
            fingerprint: counter.fingerprint,
            visibility: "catalog",
          },
          counter.fingerprint,
          pin,
        );
        const incoming = characterSheetSchema.safeParse(JSON.parse(row.caster));
        if (
          !counterDefinition ||
          !incoming.success ||
          incoming.data.system !== CampaignSystem.Dnd35
        )
          return null;
        const incomingLevel = incoming.data.details?.spellcasting?.find(
          (s) => s.sourceId === d.sourceId,
        )?.casterLevel;
        if (!incomingLevel) return null;
        const resolved = resolveClassicCounterspell(
          {
            counter: JSON.parse(counter.sheet),
            incoming: definition,
            counterDefinition,
            sourceId: v.sourceId,
            level: v.level,
            incomingLevel: d.level,
            incomingCasterLevel: incomingLevel,
            incomingDisguised: out.disguised,
            encounterId: d.encounterId,
            encounterVersion: d.encounterVersion,
            round: clock.round,
            casterId: d.casterId,
          },
          roll,
        );
        if (!resolved) return null;
        const { sheet, ...response } = resolved;
        counterUpdate = {
          id: v.characterId,
          revision: v.revision,
          old: counter.sheet,
          next: JSON.stringify(sheet),
          definitionFingerprint: counter.fingerprint,
          result: { characterId: v.characterId, revision: v.revision + 1, ...response },
        };
        if (v.characterId === d.targetId && !resolved.success) {
          if (
            targetSheet.system !== CampaignSystem.Dnd35 ||
            sheet.system !== CampaignSystem.Dnd35 ||
            v.revision !== d.targetRevision
          )
            return null;
          const next = characterSheetSchema.parse({
            ...targetSheet,
            details: {
              ...targetSheet.details,
              spellcasting: sheet.details?.spellcasting,
              combat: { ...targetSheet.details?.combat, readiedCounterspell: undefined },
            },
          });
          counterUpdate.next = JSON.stringify(next);
        }
        if (resolved.success) {
          // Rebuild caster from original sheet with only spent casting resources.
          if (casterSheet.system !== CampaignSystem.Dnd35) return null;
          casterSheet = characterSheetSchema.parse({
            ...incoming.data,
            details: {
              ...incoming.data.details,
              spellcasting: casterSheet.details?.spellcasting,
              resources: casterSheet.details?.resources,
              sorcerer: casterSheet.details?.sorcerer,
              wizard: casterSheet.details?.wizard,
            },
          });
          targetSheet = characterSheetSchema.parse(JSON.parse(row.target));
          out = {
            slotsUsed: out.slotsUsed,
            slotLevel: out.slotLevel,
            domainSlotUsed: out.domainSlotUsed,
            specialistSlotUsed: out.specialistSlotUsed,
            healing: 0,
            damage: 0,
            previousHp: out.previousHp,
            remainingHp: out.previousHp,
          };
        }
      }
      if (interrupted) {
        if ((!reaction && !casterOriginal.success) || casterSheet.system !== CampaignSystem.Dnd35)
          return null;
        casterSheet = characterSheetSchema.parse({
          ...(reaction?.sheet ?? casterOriginal.data),
          details: {
            ...(reaction?.sheet?.details ??
              (casterOriginal.success && casterOriginal.data.system === CampaignSystem.Dnd35
                ? casterOriginal.data.details
                : undefined)),
            spellcasting: casterSheet.details?.spellcasting,
            resources: casterSheet.details?.resources,
          },
        });
        targetSheet = self
          ? casterSheet
          : (reactedTarget ?? characterSheetSchema.parse(JSON.parse(row.target)));
        const hp =
          targetSheet.system === CampaignSystem.Dnd35
            ? (targetSheet.details?.combat?.hitPoints?.current ?? out.previousHp)
            : out.previousHp;
        out = {
          slotsUsed: out.slotsUsed,
          slotLevel: out.slotLevel,
          domainSlotUsed: out.domainSlotUsed,
          specialistSlotUsed: out.specialistSlotUsed,
          healing: 0,
          damage: 0,
          previousHp: hp,
          remainingHp: hp,
        };
      }
      const damageEffect =
        definition.kind === "spell" ? definition.data.resolution?.effects[0] : undefined;
      if (
        clock?.status === "active" &&
        !interrupted &&
        out.damage &&
        damageEffect?.kind === "damage" &&
        damageEffect.damageType === "electricity"
      ) {
        targetSheet = characterSheetSchema.parse(
          recordConductivity(targetSheet, out.damage, "electricity", clock, d.operationId),
        );
        if (self) casterSheet = targetSheet;
      }
      if (
        !interrupted &&
        !counterUpdate?.result.success &&
        !d.familiarTouch &&
        !d.shareCompanion &&
        definition.kind === "spell"
      ) {
        targetSheet = characterSheetSchema.parse(
          recordFifthSixthSpellExposure(
            targetSheet,
            d.spellId,
            out,
            !!definition.data.resolution?.save,
          ),
        );
        if (self) casterSheet = targetSheet;
      }
      const targetChanged =
        !!reactedTarget ||
        (targetSheet.system === CampaignSystem.Dnd35 &&
          JSON.stringify(targetSheet.details?.featContext) !==
            JSON.stringify(JSON.parse(row.target).details?.featContext)) ||
        (targetSheet.system === CampaignSystem.Dnd35 &&
          JSON.parse(row.target).details?.divineWard !== undefined &&
          targetSheet.details?.divineWard === undefined) ||
        out.healing > 0 ||
        (out.nonlethalHealed ?? 0) > 0 ||
        (out.damage ?? 0) > 0 ||
        (out.temporaryGranted ?? 0) > 0 ||
        !!out.appliedConditions?.length ||
        !!out.dispelledConditions?.length;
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
        targetRevision:
          d.targetRevision + (self || targetChanged || counterUpdate?.id === d.targetId ? 1 : 0),
        ...out,
        ...(reaction || d.defensively || grapple
          ? { provoked: reaction?.reactions ?? [], interrupted, castingConcentration }
          : {}),
        ...(counterUpdate ? { counterspell: counterUpdate.result } : {}),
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
              turnGuard(d.quickened, delivery) +
              " AND a.sheet=? AND t.sheet=? AND def.fingerprint=? AND def.document=? AND (SELECT count(*) FROM campaign_memories WHERE campaign_id=c.id)<5000 AND (SELECT count(*) FROM campaign_spell_receipts WHERE campaign_id=c.id)<5000 AND NOT EXISTS(SELECT 1 FROM campaign_memories WHERE campaign_id=c.id AND operation_id=?)" +
              focusGuard +
              materialGuard +
              reactionGuard +
              " AND (? IS NULL OR EXISTS(SELECT 1 FROM characters cc JOIN character_sheets ss ON ss.character_id=cc.id JOIN campaign_members cm ON cm.campaign_id=cc.campaign_id AND cm.user_id=cc.owner_id WHERE cc.campaign_id=c.id AND cc.id=? AND cc.deleted_at IS NULL AND ss.revision=? AND ss.sheet=? AND cm.joined_at<=?)) AND (? IS NULL OR EXISTS(SELECT 1 FROM d20_catalog_entities cd WHERE cd.system=p.system AND cd.ruleset_version=p.ruleset_version AND cd.sheet_version=p.sheet_version AND cd.kind='spell' AND cd.entity_id=? AND cd.revision=? AND cd.fingerprint=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=cd.system AND n.ruleset_version=cd.ruleset_version AND n.sheet_version=cd.sheet_version AND n.kind=cd.kind AND n.entity_id=cd.entity_id AND n.revision>cd.revision)))" +
              " AND (? IS NULL OR EXISTS(SELECT 1 FROM d20_catalog_entities sd WHERE sd.system=p.system AND sd.ruleset_version=p.ruleset_version AND sd.sheet_version=p.sheet_version AND sd.kind='creature' AND sd.entity_id=? AND sd.revision=? AND sd.fingerprint=? AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=sd.system AND n.ruleset_version=sd.ruleset_version AND n.sheet_version=sd.sheet_version AND n.kind=sd.kind AND n.entity_id=sd.entity_id AND n.revision>sd.revision))) ON CONFLICT DO NOTHING",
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
            JSON.stringify(verifiedFocusIds),
            JSON.stringify(materials),
            JSON.stringify(rows),
            args[1],
            counterUpdate?.id ?? null,
            counterUpdate?.id ?? null,
            counterUpdate?.revision ?? null,
            counterUpdate?.old ?? null,
            args[1],
            counterUpdate?.id ?? null,
            d.counterspell?.spellId ?? null,
            d.counterspell?.spellRevision ?? null,
            counterUpdate?.definitionFingerprint ?? null,
            verifiedSummon?.id ?? null,
            verifiedSummon?.id ?? null,
            verifiedSummon?.revision ?? null,
            verifiedSummon?.fingerprint ?? null,
          ),
        ...(counterUpdate
          ? [
              p
                .prepare(
                  "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
                )
                .bind(
                  counterUpdate.next,
                  args[1],
                  counterUpdate.id,
                  counterUpdate.revision,
                  campaignId,
                  d.operationId,
                  commit,
                ),
            ]
          : []),
        ...(reaction?.updates ?? [])
          .filter((x) => x.characterId !== d.targetId && x.characterId !== counterUpdate?.id)
          .map((x) =>
            p
              .prepare(
                "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
              )
              .bind(
                JSON.stringify(x.sheet),
                args[1],
                x.characterId,
                rows.find((y) => y.characterId === x.characterId)!.revision,
                campaignId,
                d.operationId,
                commit,
              ),
          ),
        ...materials.flatMap((m) => [
          p
            .prepare(
              "DELETE FROM character_inventory WHERE character_id=? AND item_id=? AND quantity=? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
            )
            .bind(d.casterId, m.id, m.amount, campaignId, d.operationId, commit),
          p
            .prepare(
              "UPDATE character_inventory SET quantity=quantity-?,updated_at=? WHERE character_id=? AND item_id=? AND quantity>? AND EXISTS(SELECT 1 FROM campaign_spell_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
            )
            .bind(m.amount, args[1], d.casterId, m.id, m.amount, campaignId, d.operationId, commit),
        ]),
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
            !self && targetChanged && counterUpdate?.id !== d.targetId ? 1 : 0,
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
