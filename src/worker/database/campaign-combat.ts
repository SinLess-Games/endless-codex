import {
  craftedConstructCombatTarget,
  persistCraftedConstructTarget,
} from "@/shared/rules-engine/dnd35-crafting";
import {
  combatArcherySafe,
  combatArcheryWeapon,
  recordConductivity,
} from "@/shared/rules-engine/dnd35-feat-fifth-sixth";
import { resolveActionReactions } from "@/shared/rules-engine/dnd35-movement-reactions";
import {
  reviewedWeaponProperties,
  cleaveAllowance,
  qualifyingCleave,
  resolveSunder,
  reviewedSunderDurability,
  isBrokenWeapon,
  type WeaponProperties,
} from "@/shared/rules-engine/dnd35-weapon-properties";
import { d20Fingerprint } from "./d20-catalog";
import { d20EntitySchema } from "@/shared/d20/entities";
import {
  isMindBlade,
  verifiedSoulknife,
  soulknifeAttackProfile,
} from "@/shared/rules-engine/dnd35-soulknife";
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
        (!!d.deepImpact &&
          (!d.encounterId ||
            !d.encounterVersion ||
            d.alignedAttack ||
            d.fullAttack ||
            d.rangerStyle ||
            d.monkStrike ||
            d.deflect ||
            d.cleaveFrom ||
            d.sunderTargetAttackId ||
            d.awesomeBlow ||
            d.coupDeGrace)) ||
        (!!d.targetConstructEntryId &&
          (!d.encounterId ||
            d.distanceFeet === undefined ||
            d.monkStrike ||
            d.paladinSmite ||
            d.sunderTargetAttackId ||
            d.cleaveFrom ||
            d.awesomeBlow ||
            d.coupDeGrace ||
            d.deflect ||
            d.alignedAttack)) ||
        (!!d.awesomeBlow &&
          (!d.encounterId ||
            !!d.fullAttack ||
            !!d.sunderTargetAttackId ||
            !!d.rangerStyle ||
            !!d.cleaveFrom ||
            !!d.alignedAttack ||
            !!d.monkStrike ||
            !!d.coupDeGrace ||
            !!d.paladinSmite ||
            !!d.deflect)) ||
        (!!d.alignedAttack &&
          (!!d.sunderTargetAttackId ||
            !!d.cleaveFrom ||
            !!d.fullAttack ||
            !!d.rangerStyle ||
            !!d.coupDeGrace ||
            !!d.monkStrike ||
            !!d.paladinSmite ||
            !!d.deflect)) ||
        (!!d.sunderTargetAttackId &&
          (!d.encounterId ||
            !d.encounterVersion ||
            !!d.cleaveFrom ||
            !!d.fullAttack ||
            !!d.coupDeGrace ||
            !!d.rangerStyle ||
            !!d.monkStrike ||
            !!d.deflect ||
            !!d.paladinSmite ||
            !!d.lucky ||
            d.defending !== undefined ||
            d.powerAttack !== undefined)) ||
        (!!d.cleaveFrom &&
          (!d.encounterId ||
            !d.encounterVersion ||
            !!d.fullAttack ||
            !!d.coupDeGrace ||
            !!d.rangerStyle ||
            !!d.monkStrike ||
            !!d.deflect ||
            !!d.paladinSmite ||
            !!d.lucky ||
            d.defending !== undefined)) ||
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
        ",'$.turn')||'].characterId')=attacker.id AND json_extract(" +
        encounter +
        ",'$.order') IS NOT NULL AND EXISTS (SELECT 1 FROM json_each(json_extract(" +
        encounter +
        ",'$.order')) j WHERE json_extract(j.value,'$.characterId')=target.id) AND NOT EXISTS (SELECT 1 FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?) AND NOT EXISTS (SELECT 1 FROM campaign_spell_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
        branch +
        " AND coalesce(json_extract(r.request,'$.quickened'),0)=0 AND coalesce(json_extract(r.request,'$.summonAction'),0)=0 AND coalesce(json_extract(r.request,'$.conditionAction'),0)=0 AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?)))";
      const turnGuard = d.cleaveFrom
        ? normalTurnGuard.replace(
            "AND NOT EXISTS (SELECT 1 FROM campaign_combat_receipts",
            "AND EXISTS (SELECT 1 FROM campaign_combat_receipts",
          )
        : normalTurnGuard;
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
      if (actor.success && actor.data.system === CampaignSystem.Dnd35) {
        const move = actor.data.details?.featContext?.tacticalMove;
        if (
          move?.encounterId === d.encounterId &&
          move?.version === d.encounterVersion &&
          move?.direChargeTargetId &&
          (!d.fullAttack ||
            move.direChargeTargetId !== d.targetId ||
            d.rangerStyle ||
            d.monkFlurryWeapons)
        )
          return null;
      }
      if (d.fullAttack && actor.success && actor.data.system === CampaignSystem.Dnd35) {
        if (
          actor.data.details?.featContext?.cloakDance?.encounterId === d.encounterId &&
          actor.data.details?.featContext?.cloakDance?.percent === 20
        )
          return null;
        const move = actor.data.details?.featContext?.tacticalMove;
        if (
          move?.encounterId === d.encounterId &&
          move?.version === d.encounterVersion &&
          !move?.fiveFootStep &&
          move?.direChargeTargetId !== d.targetId
        )
          return null;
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
      const weaponPropertiesByAttack: Record<string, WeaponProperties> = {};
      const verifiedWeaponIds: Record<string, string> = {};
      const weaponProofs: {
        characterId: string;
        entryId: string;
        itemId: string;
        revision: number;
        fingerprint: string;
        document: string;
      }[] = [];
      let constructTarget: unknown;
      if (d.targetConstructEntryId) {
        if (!victim.success || victim.data.system !== CampaignSystem.Dnd35 || smite) return null;
        const entry = d.targetConstructEntryId;
        const owned = await primary()
          .prepare(
            "SELECT i.item_id AS itemId,def.revision,def.fingerprint,def.document FROM character_inventory i JOIN d20_catalog_entities def ON def.entity_id=i.item_id AND def.system=? AND def.ruleset_version=? AND def.sheet_version=? AND def.kind='magic-item' WHERE i.id=? AND i.character_id=? AND i.quantity=1 AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision)",
          )
          .bind(row.system, row.rulesetVersion, row.sheetVersion, entry, d.targetId)
          .first<{ itemId: string; revision: number; fingerprint: string; document: string }>();
        if (!owned) return null;
        const exact = d20EntitySchema.safeParse(JSON.parse(owned.document));
        if (!exact.success || (await d20Fingerprint(exact.data)) !== owned.fingerprint) return null;
        constructTarget = craftedConstructCombatTarget(victim.data, exact.data, entry);
        if (!constructTarget) return null;
        weaponProofs.push({
          characterId: d.targetId,
          entryId: entry,
          itemId: owned.itemId,
          revision: owned.revision,
          fingerprint: owned.fingerprint,
          document: owned.document,
        });
      }
      if (actor.success && actor.data.system === CampaignSystem.Dnd35) {
        const profiles = actor.data.details?.combat?.attacks ?? [];
        for (const attackId of new Set(
          [d.attackId, d.rangerOffhandId].filter((x): x is string => !!x),
        )) {
          const profile = profiles.find((p) => p.id === attackId);
          if (!profile?.inventoryEntryId) continue;
          if (
            !actor.data.details?.equipment?.equipped?.some(
              (e) => e.inventoryEntryId === profile.inventoryEntryId,
            )
          )
            return null;
          const owned = await primary()
            .prepare(
              "SELECT i.item_id AS itemId,def.revision,def.fingerprint,def.document,def.kind FROM character_inventory i JOIN d20_catalog_entities def ON def.entity_id=i.item_id AND def.system=? AND def.ruleset_version=? AND def.sheet_version=? WHERE i.id=? AND i.character_id=? AND i.quantity>0 AND def.kind IN ('weapon','magic-item') AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision)",
            )
            .bind(
              row.system,
              row.rulesetVersion,
              row.sheetVersion,
              profile.inventoryEntryId,
              d.attackerId,
            )
            .first<{
              itemId: string;
              revision: number;
              fingerprint: string;
              document: string;
              kind: string;
            }>();
          if (!owned) return null;
          const exact = d20EntitySchema.safeParse(JSON.parse(owned.document));
          if (!exact.success || (await d20Fingerprint(exact.data)) !== owned.fingerprint)
            return null;
          if (exact.data.kind === "weapon") {
            // The inventory definition, not a user-supplied attack label, establishes bow identity.
            verifiedWeaponIds[attackId] = exact.data.id;
          }
          if (owned.kind === "magic-item") {
            if (!profile.weaponDefinitionId) return null;
            const props = reviewedWeaponProperties(
              exact.data,
              profile.weaponDefinitionId.startsWith("srd35-weapon-")
                ? profile.weaponDefinitionId
                : "srd35-weapon-" + profile.weaponDefinitionId,
            );
            if (!props || profile.enhancement !== props.enhancement) return null;
            weaponPropertiesByAttack[attackId] = { ...props, key: profile.inventoryEntryId };
            if (exact.data.kind === "magic-item" && exact.data.data.baseItem)
              verifiedWeaponIds[attackId] = exact.data.data.baseItem.id;
          }
          weaponProofs.push({
            characterId: d.attackerId,
            entryId: profile.inventoryEntryId,
            itemId: owned.itemId,
            revision: owned.revision,
            fingerprint: owned.fingerprint,
            document: owned.document,
          });
        }
      }
      if (
        (d.lucky || d.defending) &&
        (!clock || !d.encounterId || d.deflect || d.monkStrike || d.paladinSmite || smite)
      )
        return null;
      if (
        Object.keys(weaponPropertiesByAttack).length &&
        (d.deflect || d.monkStrike || d.paladinSmite || smite)
      )
        return null;
      let cleaveGuard = "",
        cleaveParams: (string | number)[] = [];
      if (d.combatExpertise !== undefined && (d.cleaveFrom || d.sunderTargetAttackId || d.deflect))
        return null;
      if (d.cleaveFrom) {
        if (!actor.success || actor.data.system !== CampaignSystem.Dnd35) return null;
        const sk = isMindBlade(d.attackId) ? verifiedSoulknife(actor.data) : null;
        const profile = sk
          ? soulknifeAttackProfile(actor.data, d.attackId)
          : actor.data.details?.combat?.attacks?.find((x) => x.id === d.attackId);
        const properties = sk
          ? {
              key: "mind-blade",
              properties: sk.properties,
              manifesterLevel: sk.level,
              enhancement: profile?.enhancement ?? 0,
            }
          : weaponPropertiesByAttack[d.attackId];
        const allowance = cleaveAllowance(actor.data, properties);
        if (!profile || profile.mode !== "melee" || !allowance) return null;
        const prior = await primary()
          .prepare(
            "SELECT request,result,target_id AS targetId FROM campaign_combat_receipts WHERE campaign_id=? AND branch=? AND operation_id=? AND attacker_id=?",
          )
          .bind(campaignId, d.expectedBranch, d.cleaveFrom, d.attackerId)
          .first<{ request: string; result: string; targetId: string }>();
        if (!prior || prior.targetId === d.targetId) return null;
        const previous = combatAttackSchema.safeParse(JSON.parse(prior.request)),
          result = combatAttackResultSchema.safeParse(JSON.parse(prior.result));
        if (
          !previous.success ||
          !result.success ||
          previous.data.encounterId !== d.encounterId ||
          previous.data.encounterVersion !== d.encounterVersion ||
          previous.data.attackId !== d.attackId ||
          previous.data.powerAttack !== d.powerAttack ||
          previous.data.fullAttack ||
          previous.data.sunderTargetAttackId ||
          previous.data.alignedAttack ||
          previous.data.coupDeGrace ||
          previous.data.rangerStyle ||
          previous.data.monkStrike ||
          previous.data.deflect ||
          previous.data.paladinSmite ||
          previous.data.defending !== undefined ||
          !qualifyingCleave(result.data)
        )
          return null;
        const base =
          " FROM campaign_combat_receipts r WHERE r.campaign_id=c.id AND r.branch=" +
          branch +
          " AND r.attacker_id=attacker.id AND json_extract(r.request,'$.encounterId')=? AND json_extract(r.request,'$.encounterVersion')=?";
        cleaveGuard =
          " AND (SELECT count(*)" +
          base +
          " AND json_extract(r.request,'$.cleaveFrom') IS NOT NULL)<? AND NOT EXISTS(SELECT 1" +
          base +
          " AND (json_extract(r.request,'$.cleaveFrom')=? OR r.target_id=target.id))";
        cleaveParams = [
          d.encounterId!,
          d.encounterVersion!,
          allowance,
          d.encounterId!,
          d.encounterVersion!,
          d.cleaveFrom,
        ];
      }
      if (
        !d.sunderTargetAttackId &&
        (Object.values(weaponPropertiesByAttack).some((x) =>
          x.properties.includes("soulbreaker"),
        ) ||
          (actor.success &&
            actor.data.system === CampaignSystem.Dnd35 &&
            isMindBlade(d.attackId) &&
            verifiedSoulknife(actor.data)?.properties.includes("soulbreaker"))) &&
        d.gameDay === undefined
      )
        return null;
      let sunder: ReturnType<typeof resolveSunder> = null;
      let destroyedEntry: string | undefined;
      if (d.sunderTargetAttackId) {
        if (
          !actor.success ||
          !victim.success ||
          actor.data.system !== CampaignSystem.Dnd35 ||
          victim.data.system !== CampaignSystem.Dnd35 ||
          smite
        )
          return null;
        const sk = isMindBlade(d.attackId) ? verifiedSoulknife(actor.data) : null;
        const attack = sk
          ? soulknifeAttackProfile(actor.data, d.attackId)
          : actor.data.details?.combat?.attacks?.find((x) => x.id === d.attackId);
        const defender = isMindBlade(d.sunderTargetAttackId)
          ? soulknifeAttackProfile(victim.data, d.sunderTargetAttackId)
          : victim.data.details?.combat?.attacks?.find((x) => x.id === d.sunderTargetAttackId);
        if (
          !attack ||
          !defender ||
          isBrokenWeapon(actor.data, attack) ||
          isBrokenWeapon(victim.data, defender)
        )
          return null;
        const props = sk
          ? {
              key: "mind-blade",
              properties: sk.properties,
              manifesterLevel: sk.level,
              enhancement: attack.enhancement ?? 0,
            }
          : weaponPropertiesByAttack[d.attackId];
        const mind = isMindBlade(d.sunderTargetAttackId);
        let object = { key: "mind-blade", hardness: 10, maximum: 10, mindBlade: true };
        if (!mind) {
          if (victim.data.details?.identity?.size && victim.data.details.identity.size !== "medium")
            return null;
          const entry = defender.inventoryEntryId;
          if (
            !entry ||
            !victim.data.details?.equipment?.equipped?.some((x) => x.inventoryEntryId === entry)
          )
            return null;
          const owned = await primary()
            .prepare(
              "SELECT i.item_id AS itemId,def.revision,def.fingerprint,def.document,def.kind FROM character_inventory i JOIN d20_catalog_entities def ON def.entity_id=i.item_id AND def.system=? AND def.ruleset_version=? AND def.sheet_version=? WHERE i.id=? AND i.character_id=? AND i.quantity=1 AND def.kind IN ('weapon','magic-item') AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision)",
            )
            .bind(row.system, row.rulesetVersion, row.sheetVersion, entry, d.targetId)
            .first<{
              itemId: string;
              revision: number;
              fingerprint: string;
              document: string;
              kind: string;
            }>();
          if (!owned) return null;
          const exact = d20EntitySchema.safeParse(JSON.parse(owned.document));
          if (!exact.success || (await d20Fingerprint(exact.data)) !== owned.fingerprint)
            return null;
          const base = owned.kind === "weapon" ? owned.itemId : defender.weaponDefinitionId;
          if (!base) return null;
          const magic =
            owned.kind === "magic-item" ? reviewedWeaponProperties(exact.data, base) : undefined;
          if (owned.kind === "magic-item" && !magic) return null;
          const dur = reviewedSunderDurability(base, magic?.enhancement ?? 0);
          if (!dur) return null;
          object = { ...dur, key: entry, mindBlade: false };
          weaponProofs.push({
            characterId: d.targetId,
            entryId: entry,
            itemId: owned.itemId,
            revision: owned.revision,
            fingerprint: owned.fingerprint,
            document: owned.document,
          });
        }
        sunder = resolveSunder(actor.data, victim.data, attack, defender, props, object, roll);
        if (!sunder) return null;
        if (sunder.sunder.destroyed && !mind) destroyedEntry = object.key;
      }
      const provoking =
        clock?.status === "active" &&
        actor.success &&
        actor.data.system === CampaignSystem.Dnd35 &&
        actor.data.details?.featContext?.tacticalPosition?.encounterId === clock.encounterId &&
        !!actor.data.details?.featContext?.tacticalPosition?.side &&
        actor.data.details?.combat?.attacks?.some(
          (x) =>
            x.id === d.attackId &&
            x.mode === "ranged" &&
            !combatArcherySafe(
              actor.data as Extract<typeof actor.data, { system: CampaignSystem.Dnd35 }>,
              x.rangeKind === "projectile" &&
                combatArcheryWeapon(
                  verifiedWeaponIds[x.id] ??
                    (!x.inventoryEntryId ? x.weaponDefinitionId : undefined),
                )
                ? "bow"
                : "other",
            ),
        );
      const reactionRows = provoking
        ? (
            await primary()
              .prepare(
                "SELECT ch.id AS characterId,a.revision,a.sheet FROM characters ch JOIN character_sheets a ON a.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=? AND ch.deleted_at IS NULL AND cm.joined_at<=? AND a.revision<2147483647 AND ch.id IN(SELECT value FROM json_each(?))",
              )
              .bind(
                campaignId,
                args[1],
                JSON.stringify(clock.order.map((x: { characterId: string }) => x.characterId)),
              )
              .all<{ characterId: string; revision: number; sheet: string }>()
          ).results
        : [];
      if (provoking && reactionRows.length !== clock.order.length) return null;
      const reaction = provoking
        ? resolveActionReactions(
            JSON.parse(row.attacker),
            d.attackerId,
            reactionRows.map((x) => ({ characterId: x.characterId, sheet: JSON.parse(x.sheet) })),
            clock,
            roll,
          )
        : null;
      if (provoking && !reaction) return null;
      const reactedTarget = reaction?.updates.find((x) => x.characterId === d.targetId)?.sheet;
      // Resolve an interrupted attack against the original sheet only to verify
      // admission; no hypothetical damage or resource use is persisted.
      const admittedActor =
        reaction && !reaction.stopped ? reaction.sheet : JSON.parse(row.attacker);
      const computed:
        | (NonNullable<ReturnType<typeof campaignCombatEngine.attack>> & {
            sunder?: NonNullable<typeof sunder>["sunder"];
          })
        | null =
        sunder ??
        campaignCombatEngine.attack(
          {
            system: row.system,
            rulesetVersion: row.rulesetVersion,
            sheetVersion: row.sheetVersion,
          },
          {
            attacker: admittedActor,
            weaponPropertiesByAttack,
            encounter:
              clock?.status === "active"
                ? {
                    id: clock.encounterId,
                    round: clock.round,
                    version: clock.version,
                    turnCount: clock.order.length,
                  }
                : undefined,
            lucky: d.lucky,
            gameDay: d.gameDay,
            awesomeBlow: d.awesomeBlow,
            awesomeDirection: d.awesomeDirection,
            alignedAttack: d.alignedAttack,
            deepImpact: d.deepImpact,
            sneakAttackConfirmed: d.sneakAttackConfirmed,
            defending: d.defending,
            target: constructTarget ?? reactedTarget ?? JSON.parse(row.target),
            attackId: d.attackId,
            attackIndex: d.attackIndex,
            distanceFeet: d.distanceFeet,
            fullAttack: d.fullAttack,
            monkFlurryWeapons: d.monkFlurryWeapons,
            powerAttack: d.powerAttack,
            combatExpertise: d.combatExpertise,
            direCharge:
              actor.success &&
              actor.data.system === CampaignSystem.Dnd35 &&
              actor.data.details?.featContext?.tacticalMove?.direChargeTargetId === d.targetId &&
              actor.data.details.featContext.tacticalMove.encounterId === d.encounterId &&
              actor.data.details.featContext.tacticalMove.version === d.encounterVersion
                ? true
                : undefined,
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
      let attackerSheet: unknown = computedActor ?? reaction?.sheet ?? ps?.sheet,
        strikeResult: unknown,
        deflected = false;
      if (
        ps &&
        computedActor?.system === CampaignSystem.Dnd35 &&
        ps.sheet.system === CampaignSystem.Dnd35
      )
        attackerSheet = characterSheetSchema.parse({
          ...computedActor,
          details: { ...computedActor.details, paladin: ps.sheet.details?.paladin },
        });
      if (smite && cleric && actor.success && actor.data.system === CampaignSystem.Dnd35) {
        const current = computedActor?.system === CampaignSystem.Dnd35 ? computedActor : actor.data;
        attackerSheet = characterSheetSchema.parse({
          ...current,
          details: {
            ...current.details,
            cleric: {
              ...cleric,
              destructionReady: false,
              domainUses: { ...cleric.domainUses, destruction: 1 },
            },
          },
        });
      }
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
          computedActor?.system === CampaignSystem.Dnd35 ? computedActor : actor.data,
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
        const result = monkDeflect(
          reactedTarget ?? victim.data,
          d.deflect,
          d.encounterId,
          clock.round,
        );
        if (result) {
          targetSheet = result;
          deflected = true;
          out = {
            ...out,
            damage: 0,
            critical: false,
            deathCriticalSaves: undefined,
            sneakAttackDamage: undefined,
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

      if (reaction?.stopped) {
        deflected = false;
        strikeResult = undefined;
        attackerSheet = reaction.sheet;
        targetSheet = reactedTarget ?? characterSheetSchema.parse(JSON.parse(row.target));
        const {
          fullAttack: _full,
          weaponImpact: _impact,
          psychicStrike: _psychic,
          concentrationCheck: _concentration,
          alignedAttack: _aligned,
          deathCriticalSaves: _deathCritical,
          sneakAttackDamage: _sneak,
          luckyRerolled: _lucky,
          ...unchanged
        } = out;
        out = {
          ...unchanged,
          hit: false,
          critical: false,
          confirmation: null,
          damage: 0,
          damageReduced: undefined,
          nonlethalDamage: undefined,
          remainingNonlethal: undefined,
          temporaryAbsorbed: 0,
          remainingHp: out.previousHp,
          remainingTemporary:
            targetSheet.system === CampaignSystem.Dnd35
              ? (targetSheet.details?.combat?.hitPoints?.temporary ?? 0)
              : 0,
        };
      }
      // Only actual, post-resistance electrical damage triggers Conductivity.
      // The most recent electrical strike in a full attack is the immediate trigger.
      if (clock?.status === "active" && !reaction?.stopped && !deflected && computed.hit) {
        const electric = (computed.fullAttack ?? [computed])
          .filter((strike) => strike.hit && !!strike.weaponImpact?.electricityDamage)
          .at(-1)?.weaponImpact?.electricityDamage;
        if (electric)
          targetSheet = characterSheetSchema.parse(
            recordConductivity(targetSheet, electric, "electricity", clock, d.operationId),
          );
      }
      // An attack by the creature who applied the charm ends it even on a miss.
      let charmBroken = false;
      if (
        !reaction?.stopped &&
        targetSheet.system === CampaignSystem.Dnd35 &&
        victim.success &&
        victim.data.system === CampaignSystem.Dnd35
      ) {
        const charm =
          targetSheet.details?.conditions?.filter(
            (x) => x.charmCasterId && x.charmCasterId === d.attackerId,
          ) ?? [];
        if (charm.length) {
          charmBroken = true;
          targetSheet = characterSheetSchema.parse({
            ...targetSheet,
            details: {
              ...targetSheet.details,
              conditions: targetSheet.details?.conditions?.filter((x) => !charm.includes(x)),
            },
          });
        }
      }
      if (d.targetConstructEntryId && !reaction?.stopped) {
        const saved = persistCraftedConstructTarget(
          reactedTarget ?? JSON.parse(row.target),
          d.targetConstructEntryId,
          targetSheet,
        );
        if (!saved) return null;
        targetSheet = saved;
      }
      const targetChanged =
        (!reaction?.stopped && (computed.hit || charmBroken)) || !!reactedTarget;
      if (destroyedEntry && targetSheet.system === CampaignSystem.Dnd35)
        targetSheet = characterSheetSchema.parse({
          ...targetSheet,
          details: {
            ...targetSheet.details,
            equipment: {
              ...targetSheet.details?.equipment,
              equipped: targetSheet.details?.equipment?.equipped?.filter(
                (x) => x.inventoryEntryId !== destroyedEntry,
              ),
            },
            combat: {
              ...targetSheet.details?.combat,
              attacks: targetSheet.details?.combat?.attacks?.filter(
                (x) => x.inventoryEntryId !== destroyedEntry,
              ),
            },
          },
        });
      const result = combatAttackResultSchema.parse({
        operationId: d.operationId,
        branch: d.expectedBranch,
        attackerId: d.attackerId,
        targetId: d.targetId,
        attackId: d.attackId,
        targetRevision: d.targetRevision + Number(targetChanged),
        ...(d.targetConstructEntryId ? { targetConstructEntryId: d.targetConstructEntryId } : {}),
        ...(reaction
          ? { provoked: reaction.reactions, ...(reaction.stopped ? { interrupted: true } : {}) }
          : {}),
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
        summary: sunder
          ? sunder.sunder.destroyed
            ? "An approved sunder destroyed the target weapon."
            : "An approved sunder was resolved."
          : reaction?.stopped
            ? "A provoked attack interrupted the action."
            : computed.hit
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
              cleaveGuard +
              " AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=ch.campaign_id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND sh.revision=json_extract(j.value,'$.revision') AND sh.sheet=json_extract(j.value,'$.sheet'))) AND a.sheet=? AND t.sheet=? AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM character_inventory wi JOIN d20_catalog_entities def ON def.entity_id=wi.item_id AND def.system=p.system AND def.ruleset_version=p.ruleset_version AND def.sheet_version=p.sheet_version WHERE wi.character_id=json_extract(j.value,'$.characterId') AND wi.id=json_extract(j.value,'$.entryId') AND wi.item_id=json_extract(j.value,'$.itemId') AND wi.quantity>0 AND def.revision=json_extract(j.value,'$.revision') AND def.fingerprint=json_extract(j.value,'$.fingerprint') AND def.document=json_extract(j.value,'$.document') AND NOT EXISTS(SELECT 1 FROM d20_catalog_entities n WHERE n.system=def.system AND n.ruleset_version=def.ruleset_version AND n.sheet_version=def.sheet_version AND n.kind=def.kind AND n.entity_id=def.entity_id AND n.revision>def.revision))) AND (SELECT count(*) FROM campaign_memories WHERE campaign_id=c.id)<5000 AND (SELECT count(*) FROM campaign_combat_receipts WHERE campaign_id=c.id)<5000 ON CONFLICT(campaign_id,operation_id) DO NOTHING",
          )
          .bind(
            d.operationId,
            d.expectedBranch,
            request,
            serialized,
            commitId,
            args[1],
            ...params,
            ...cleaveParams,
            JSON.stringify(reactionRows),
            args[1],
            row.attacker,
            row.target,
            JSON.stringify(weaponProofs),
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
            targetChanged ? 1 : 0,
            campaignId,
            d.operationId,
            commitId,
          ),
        ...(reaction?.updates ?? [])
          .filter((x) => x.characterId !== d.targetId)
          .map((x) =>
            p
              .prepare(
                "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND EXISTS(SELECT 1 FROM campaign_combat_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
              )
              .bind(
                JSON.stringify(x.sheet),
                args[1],
                x.characterId,
                reactionRows.find((y) => y.characterId === x.characterId)!.revision,
                campaignId,
                d.operationId,
                commitId,
              ),
          ),
        ...(destroyedEntry
          ? [
              p
                .prepare(
                  "DELETE FROM character_inventory WHERE id=? AND character_id=? AND quantity=1 AND EXISTS(SELECT 1 FROM campaign_combat_receipts WHERE campaign_id=? AND operation_id=? AND commit_id=?)",
                )
                .bind(destroyedEntry, d.targetId, campaignId, d.operationId, commitId),
            ]
          : []),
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
