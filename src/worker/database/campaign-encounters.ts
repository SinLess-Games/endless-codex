import { releaseDelayedPersonal } from "@/shared/rules-engine/dnd35-feat-seventh-eighth";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { tickAlchemy, attachAlchemy } from "@/shared/rules-engine/dnd35-alchemy-use";
import { expireDruidSharedEffects } from "@/shared/rules-engine/dnd35-druid";
import { expireClericPowers } from "@/shared/rules-engine/dnd35-cleric";
import { expireMonk } from "@/shared/rules-engine/dnd35-monk";
import { expireBardMusic } from "@/shared/rules-engine/dnd35-bard";
import { expireBarbarianRage } from "@/shared/rules-engine/dnd35-barbarian";
import {
  attachClassicPoison,
  carryClassicPoison,
  tickClassicPoison,
} from "@/shared/rules-engine/dnd35-afflictions";
import { classicDyingTick } from "@/shared/rules-engine/dnd35-conditions";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
import {
  encounterStartSchema,
  encounterTransitionSchema,
  encounterStateSchema,
  type EncounterState,
} from "@/shared/schemas/combat-encounter";
import { campaignInitiativeEngine } from "@/shared/rules-engine/initiative-engine";
import { authenticated, eligible, sessionArgs } from "./authorization";
import { characterRelease, requireReleaseFlags } from "./authorization-release";
import { secureDie } from "./campaign-combat";
const branch =
  "coalesce((SELECT max(branch) FROM campaign_memory_restores WHERE campaign_id=c.id),0)";
const scope =
  authenticated +
  " JOIN campaigns c ON c.id=? AND c.owner_id=s.user_id AND c.deleted_at IS NULL JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?";
const memberScope = scope.replace(" AND c.owner_id=s.user_id", "");
const guard = eligible + requireReleaseFlags(characterRelease);
const latest =
  "coalesce((SELECT max(version) FROM campaign_combat_encounters WHERE campaign_id=c.id AND branch=" +
  branch +
  "),0)";
export function createCampaignEncounterStore(db: D1Database, roll = secureDie) {
  const primary = () => db.withSession("first-primary");
  async function mutate(
    token: string,
    campaignId: string,
    raw: unknown,
    now: Date,
    kind: "start" | "transition",
  ) {
    const args = await sessionArgs(token, now);
    const parsed =
      kind === "start"
        ? encounterStartSchema.safeParse(raw)
        : encounterTransitionSchema.safeParse(raw);
    if (!args || !parsed.success) return null;
    const d = parsed.data,
      request = JSON.stringify({ kind, ...d });
    const params = [campaignId, args[1], ...args, ...characterRelease] as const;
    const read = () =>
      primary()
        .prepare(
          "SELECT e.request,e.state" +
            scope +
            " JOIN campaign_combat_encounters e ON e.campaign_id=c.id AND e.operation_id=?" +
            guard +
            " AND e.branch=" +
            branch +
            " AND e.actor_id=s.user_id",
        )
        .bind(campaignId, args[1], d.operationId, ...args, ...characterRelease)
        .first<{ request: string; state: string }>();
    const existing = await read();
    if (existing)
      return existing.request === request
        ? encounterStateSchema.parse(JSON.parse(existing.state))
        : null;
    const current = await primary()
      .prepare(
        "SELECT " +
          branch +
          " AS branch," +
          latest +
          " AS version,p.system,p.ruleset_version AS rulesetVersion,p.sheet_version AS sheetVersion,(SELECT state FROM campaign_combat_encounters WHERE campaign_id=c.id AND branch=" +
          branch +
          " ORDER BY version DESC LIMIT 1) AS state" +
          scope +
          " JOIN campaign_rulesets p ON p.campaign_id=c.id" +
          guard,
      )
      .bind(...params)
      .first<{
        branch: number;
        version: number;
        system: string;
        rulesetVersion: number;
        sheetVersion: number;
        state: string | null;
      }>();
    if (
      !current ||
      current.branch !== d.expectedBranch ||
      current.version !== d.expectedVersion ||
      current.version >= 2147483645
    )
      return null;
    const previous = current.state ? encounterStateSchema.parse(JSON.parse(current.state)) : null;
    let state: EncounterState;
    let snapshot: string | null = null;
    let expiryUpdates: {
      characterId: string;
      sheetRevision: number;
      sheet: string;
      next: string;
    }[] = [];
    if ("participants" in d) {
      if (
        previous?.status === "active" ||
        new Set(d.participants.map((x) => x.characterId)).size !== d.participants.length
      )
        return null;
      const rows = (
        await primary()
          .prepare(
            "SELECT ch.id AS characterId,cs.revision AS sheetRevision,cs.sheet" +
              scope +
              " JOIN characters ch ON ch.campaign_id=c.id AND ch.deleted_at IS NULL JOIN character_sheets cs ON cs.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id" +
              guard +
              " AND cm.joined_at<=? AND ch.id IN (SELECT json_extract(value,'$.characterId') FROM json_each(?))",
          )
          .bind(...params, args[1], JSON.stringify(d.participants))
          .all<{ characterId: string; sheetRevision: number; sheet: string }>()
      ).results;
      if (
        rows.length !== d.participants.length ||
        !d.participants.every((p) =>
          rows.some((r) => r.characterId === p.characterId && r.sheetRevision === p.sheetRevision),
        )
      )
        return null;
      const order = campaignInitiativeEngine.order(
        current,
        rows.map((r) => ({
          ...r,
          sheet:
            expireEncounterSpellEffects(JSON.parse(r.sheet), null, 0, true) ?? JSON.parse(r.sheet),
        })),
        roll,
      );
      if (!order) return null;
      snapshot = JSON.stringify(rows);
      expiryUpdates = rows.flatMap((r) => {
        const expired = expireEncounterSpellEffects(JSON.parse(r.sheet), null, 0, true);
        const rage = expireBarbarianRage(expired ?? JSON.parse(r.sheet), null, 0, true);
        const music = expireBardMusic(rage ?? expired ?? JSON.parse(r.sheet), null, 0, true);
        const monk = expireMonk(music ?? rage ?? expired ?? JSON.parse(r.sheet), null, 0, true);
        const cleric = expireClericPowers(
          monk ?? music ?? rage ?? expired ?? JSON.parse(r.sheet),
          null,
          0,
          true,
        );
        const druid = expireDruidSharedEffects(
          cleric ?? monk ?? music ?? rage ?? expired ?? JSON.parse(r.sheet),
          null,
          0,
          true,
        );
        const reattached = attachAlchemy(
          druid ?? cleric ?? monk ?? music ?? rage ?? expired ?? JSON.parse(r.sheet),
          d.operationId,
        );
        const next =
          attachClassicPoison(
            reattached ??
              druid ??
              cleric ??
              monk ??
              music ??
              rage ??
              expired ??
              JSON.parse(r.sheet),
            d.operationId,
          ) ??
          reattached ??
          druid ??
          cleric ??
          monk ??
          music ??
          rage ??
          expired;
        return next ? [{ ...r, next: JSON.stringify(next) }] : [];
      });
      if (expiryUpdates.some((r) => r.sheetRevision >= 2147483647)) return null;
      state = {
        operationId: d.operationId,
        encounterId: d.operationId,
        branch: d.expectedBranch,
        version: d.expectedVersion + 1,
        round: 1,
        turn: 0,
        status: "active",
        order,
      };
    } else {
      if (!previous || previous.status !== "active") return null;
      const next = (previous.turn + 1) % previous.order.length;
      state = {
        ...previous,
        operationId: d.operationId,
        version: d.expectedVersion + 1,
        ...(d.action === "end"
          ? { status: "ended" as const }
          : { turn: next, round: previous.round + (next === 0 ? 1 : 0) }),
      };
      if (state.round > 10000) return null;
      if (state.version !== previous.version || state.status === "ended") {
        const ids = previous.order.map((x) => x.characterId);
        const rows = (
          await primary()
            .prepare(
              "SELECT ch.id AS characterId,cs.revision AS sheetRevision,cs.sheet" +
                scope +
                " JOIN characters ch ON ch.campaign_id=c.id AND ch.deleted_at IS NULL JOIN character_sheets cs ON cs.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id" +
                guard +
                " AND cm.joined_at<=? AND ch.id IN (SELECT value FROM json_each(?))",
            )
            .bind(...params, args[1], JSON.stringify(ids))
            .all<{ characterId: string; sheetRevision: number; sheet: string }>()
        ).results;
        // CAS all current participants: a cast racing the round change must
        // either finish first and be included on retry, or lose its turn CAS.
        snapshot = JSON.stringify(rows);
        const liveGrabs = new Set(
          rows.flatMap((r) => {
            const parsed = characterSheetSchema.safeParse(JSON.parse(r.sheet));
            return parsed.success && parsed.data.system === CampaignSystem.Dnd35
              ? (parsed.data.details?.summonedCreatures ?? [])
                  .filter(
                    (x) =>
                      x.encounterId === previous.encounterId &&
                      x.hitPoints &&
                      x.astral?.grappleTargetId &&
                      x.expiresRound > state.round &&
                      state.status === "active",
                  )
                  .map((x) => "astral-grapple-" + x.summonId)
              : [];
          }),
        );
        expiryUpdates = rows.flatMap((r) => {
          const alchemy =
            state.status === "active" && state.round > previous.round
              ? tickAlchemy(JSON.parse(r.sheet), previous.encounterId, state.round, roll)
              : null;
          const next = expireEncounterSpellEffects(
            alchemy ?? JSON.parse(r.sheet),
            previous.encounterId,
            state.round,
            state.status === "ended",
            state.version,
          );
          const rage = expireBarbarianRage(
            next ?? alchemy ?? JSON.parse(r.sheet),
            previous.encounterId,
            state.round,
            state.status === "ended",
            state.order[state.turn]?.characterId,
            r.characterId,
          );
          const bard = expireBardMusic(
            rage ?? next ?? alchemy ?? JSON.parse(r.sheet),
            previous.encounterId,
            state.round,
            state.status === "ended",
            state.order[state.turn]?.characterId,
            r.characterId,
          );
          const monk = expireMonk(
            bard ?? rage ?? next ?? alchemy ?? JSON.parse(r.sheet),
            previous.encounterId,
            state.round,
            state.status === "ended",
          );
          const cleric = expireClericPowers(
            monk ?? bard ?? rage ?? next ?? alchemy ?? JSON.parse(r.sheet),
            previous.encounterId,
            state.round,
            state.status === "ended",
          );
          const druid = expireDruidSharedEffects(
            cleric ?? monk ?? bard ?? rage ?? next ?? alchemy ?? JSON.parse(r.sheet),
            previous.encounterId,
            state.round,
            state.status === "ended",
          );
          const tick =
            state.status === "active" && state.round > previous.round
              ? classicDyingTick(
                  druid ?? cleric ?? monk ?? bard ?? rage ?? next ?? alchemy ?? JSON.parse(r.sheet),
                  () => roll(100),
                )
              : null;
          const poison =
            state.status === "active" && state.round > previous.round
              ? tickClassicPoison(
                  tick ??
                    druid ??
                    cleric ??
                    monk ??
                    bard ??
                    rage ??
                    next ??
                    alchemy ??
                    JSON.parse(r.sheet),
                  previous.encounterId,
                  state.round,
                  roll,
                )
              : null;
          const carried =
            state.status === "ended"
              ? carryClassicPoison(
                  cleric ?? monk ?? bard ?? rage ?? next ?? alchemy ?? JSON.parse(r.sheet),
                  previous.encounterId,
                  state.round,
                )
              : null;
          let changed =
            carried ?? poison ?? tick ?? druid ?? cleric ?? monk ?? bard ?? rage ?? next ?? alchemy;
          const delayed =
            state.status === "ended" || state.round > previous.round
              ? releaseDelayedPersonal(
                  changed ?? JSON.parse(r.sheet),
                  previous.encounterId,
                  state.round,
                  undefined,
                  state.status === "ended",
                )
              : null;
          if (delayed) changed = delayed;
          const parsed = characterSheetSchema.safeParse(changed ?? JSON.parse(r.sheet));
          if (parsed.success && parsed.data.system === CampaignSystem.Dnd35) {
            const sheet = parsed.data,
              conditions = sheet.details?.conditions;
            const filtered = conditions?.filter(
              (x) => !x.sourceId?.startsWith("astral-grapple-") || liveGrabs.has(x.sourceId),
            );
            if (filtered?.length !== conditions?.length)
              changed = characterSheetSchema.parse({
                ...sheet,
                details: { ...sheet.details, conditions: filtered },
              });
          }
          return changed ? [{ ...r, next: JSON.stringify(changed) }] : [];
        });
        if (expiryUpdates.some((r) => r.sheetRevision >= 2147483647)) return null;
      }
    }
    // Recheck each participant's exact saved sheet inside the insert. A concurrent start,
    // advance, restore, membership change or revocation cannot commit a stale transition.
    const cas =
      " AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM characters ch JOIN character_sheets cs ON cs.character_id=ch.id JOIN campaign_members cm ON cm.campaign_id=c.id AND cm.user_id=ch.owner_id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND cm.joined_at<=? AND ch.id=json_extract(j.value,'$.characterId') AND cs.revision=json_extract(j.value,'$.sheetRevision') AND cs.sheet=json_extract(j.value,'$.sheet'))))";
    const p = primary();
    state = { ...state, transitionNonce: crypto.randomUUID() };
    const insert = p
      .prepare(
        "INSERT INTO campaign_combat_encounters(campaign_id,operation_id,actor_id,branch,version,request,state,created_at) SELECT c.id,?,s.user_id,?,?,?,?,?" +
          scope +
          guard +
          " AND " +
          branch +
          "=? AND " +
          latest +
          "=? AND (SELECT count(*) FROM campaign_combat_encounters WHERE campaign_id=c.id)<5000" +
          cas +
          " ON CONFLICT DO NOTHING",
      )
      .bind(
        d.operationId,
        d.expectedBranch,
        state.version,
        request,
        JSON.stringify(state),
        args[1],
        ...params,
        d.expectedBranch,
        d.expectedVersion,
        snapshot,
        snapshot,
        args[1],
      );
    // Each sheet update is contingent on this transition actually winning.
    // A duplicate operation cannot decrement a timed effect again.
    const priorInsert = insert;
    // No updates for unchanged rows. Guard against replay using the exact old sheet/revision.
    await p.batch([
      priorInsert,
      ...expiryUpdates.map((r) =>
        p
          .prepare(
            "UPDATE character_sheets SET sheet=?,revision=revision+1,saved_at=? WHERE character_id=? AND revision=? AND sheet=? AND EXISTS(SELECT 1 FROM campaign_combat_encounters WHERE campaign_id=? AND operation_id=? AND version=? AND request=? AND json_extract(state,'$.transitionNonce')=?)",
          )
          .bind(
            r.next,
            args[1],
            r.characterId,
            r.sheetRevision,
            r.sheet,
            campaignId,
            d.operationId,
            state.version,
            request,
            state.transitionNonce,
          ),
      ),
    ]);
    const saved = await read();
    return saved?.request === request ? encounterStateSchema.parse(JSON.parse(saved.state)) : null;
  }
  return {
    start: (token: string, campaignId: string, raw: unknown, now: Date) =>
      mutate(token, campaignId, raw, now, "start"),
    transition: (token: string, campaignId: string, raw: unknown, now: Date) =>
      mutate(token, campaignId, raw, now, "transition"),
    async current(token: string, campaignId: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const row = await primary()
        .prepare(
          "SELECT " +
            branch +
            " AS branch," +
            latest +
            " AS version,(SELECT state FROM campaign_combat_encounters WHERE campaign_id=c.id AND branch=" +
            branch +
            " ORDER BY version DESC LIMIT 1) AS state" +
            memberScope +
            guard,
        )
        .bind(campaignId, args[1], ...args, ...characterRelease)
        .first<{ branch: number; version: number; state: string | null }>();
      return row
        ? {
            branch: row.branch,
            version: row.version,
            encounter: row.state ? encounterStateSchema.parse(JSON.parse(row.state)) : null,
          }
        : null;
    },
  };
}
