import { z } from "zod";
import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import {
  campaignCheckpointSummarySchema,
  campaignProgressSchema,
  campaignCheckpointPreviewSchema,
  campaignSystemSchema,
  campaignCoinSchema,
  characterSheetSchema,
  newCampaignCheckpointSchema,
} from "@/shared/schemas/campaign-persistence";
import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";
import {
  campaignRelease,
  inventoryRelease,
  requireReleaseFlags,
} from "@/worker/database/authorization-release";

const scope =
  " JOIN campaigns c ON c.id=? AND c.owner_id=s.user_id AND c.deleted_at IS NULL" +
  " JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?" +
  " JOIN campaign_rulesets p ON p.campaign_id=c.id";
const release = requireReleaseFlags(campaignRelease);
const items = (row: "cp" | "k") =>
  row +
  ".id," +
  row +
  ".name," +
  row +
  ".kind," +
  row +
  ".pinned," +
  row +
  ".event_sequence AS eventSequence," +
  row +
  ".created_at AS createdAt";
const capacity = `((SELECT count(*) FROM campaign_checkpoints cp WHERE cp.campaign_id=c.id AND cp.kind<>'safety')<4
  OR EXISTS(SELECT 1 FROM campaign_checkpoints cp WHERE cp.campaign_id=c.id AND cp.kind<>'safety' AND cp.pinned=0))`;

type SummaryRow = {
  id: string | null;
  name: string | null;
  kind: string | null;
  pinned: number | null;
  eventSequence: number | null;
  createdAt: number | null;
};
const summary = (row: SummaryRow) =>
  campaignCheckpointSummarySchema.parse({ ...row, pinned: row.pinned === 1 });

// The gameplay projection is captured in a single statement. It intentionally
// excludes campaign descriptions, character labels/owners, chat, roles, and
// private notes. JSON is not exposed by the list API.
const emptyProgress = `'{"quests":[],"encounters":[]}'`;
const capture = `json_object(
  'formatVersion',1,'system',p.system,'rulesetVersion',p.ruleset_version,'sheetVersion',p.sheet_version,
  'lifecycleRevision',(SELECT coalesce((SELECT revision FROM campaign_lifecycle_revisions WHERE campaign_id=c.id),0)),
  'restoreSequence',(SELECT coalesce(max(sequence),0) FROM campaign_restore_runs WHERE campaign_id=c.id),
  'journalSequence',(SELECT coalesce(max(sequence),0) FROM campaign_gameplay_events WHERE campaign_id=c.id),
  'memorySequence',(SELECT coalesce(max(sequence),0) FROM campaign_memories WHERE campaign_id=c.id),

  'progress',json_object('revision',coalesce((SELECT revision FROM campaign_progress WHERE campaign_id=c.id),0),
    'document',json(coalesce((SELECT document FROM campaign_progress WHERE campaign_id=c.id),${emptyProgress}))),
  'characters',json((SELECT json_group_array(json_object(
    'id',ch.id,'sheet',json(sh.sheet),'sheetRevision',sh.revision,
    'inventory',json((SELECT json_group_array(json_object('id',inv.id,'itemId',inv.item_id,'quantity',inv.quantity))
      FROM character_inventory inv WHERE inv.character_id=ch.id)),
    'coins',json((SELECT json_group_array(json_object('denomination',coins.denomination,'balance',coins.balance))
      FROM character_coin_balances coins WHERE coins.character_id=ch.id))
  )) FROM characters ch JOIN character_sheets sh ON sh.character_id=ch.id
    WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL))
)`;
const bounded = `
  AND (SELECT count(*) FROM characters ch WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL)<=200
  AND NOT EXISTS(SELECT 1 FROM characters ch LEFT JOIN character_sheets sh ON sh.character_id=ch.id
    WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL AND sh.character_id IS NULL)
  AND (SELECT coalesce(sum(length(CAST(sh.sheet AS BLOB))),0) FROM characters ch JOIN character_sheets sh
    ON sh.character_id=ch.id WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL)<=600000
  AND (SELECT count(*) FROM characters ch JOIN character_inventory inv ON inv.character_id=ch.id
    WHERE ch.campaign_id=c.id AND ch.deleted_at IS NULL)<=2000
`;

function changedProgress<T extends { id: string }>(saved: T[] | undefined, live: T[]) {
  if (!saved) return null;
  const old = new Map(saved.map((row) => [row.id, JSON.stringify(row)]));
  let count = 0;
  for (const row of live) {
    if (old.get(row.id) !== JSON.stringify(row)) count++;
    old.delete(row.id);
  }
  return count + old.size;
}

const storedSnapshot = z.strictObject({
  formatVersion: z.literal(1),
  progress: campaignProgressSchema.optional(),
  system: campaignSystemSchema,
  rulesetVersion: z.number().int().positive(),
  sheetVersion: z.number().int().positive(),
  lifecycleRevision: z.number().int().nonnegative().default(0),
  restoreSequence: z.number().int().nonnegative().default(0),
  journalSequence: z.number().int().nonnegative(),
  memorySequence: z.number().int().nonnegative().default(0),
  characters: z
    .array(
      z.strictObject({
        id: z.string().max(128),
        sheet: characterSheetSchema,
        sheetRevision: z.number().int().positive(),
        inventory: z
          .array(
            z.strictObject({
              id: z.string().max(128),
              itemId: z.string().max(128),
              quantity: z.number().int().positive(),
            }),
          )
          .max(2000),
        coins: z
          .array(
            z.strictObject({
              denomination: campaignCoinSchema,
              balance: z.number().int().nonnegative(),
            }),
          )
          .max(4),
      }),
    )
    .max(200),
});
type Snapshot = z.infer<typeof storedSnapshot>;
function canonical(snapshot: Snapshot) {
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    ...snapshot,
    characters: snapshot.characters
      .map((ch) => ({
        ...ch,
        inventory: [...ch.inventory].sort((a, b) => compare(a.id, b.id)),
        coins: [...ch.coins].sort((a, b) => compare(a.denomination, b.denomination)),
      }))
      .sort((a, b) => compare(a.id, b.id)),
  };
}

export function createCampaignCheckpointStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");

  async function build(
    token: string,
    campaignId: string,
    raw: unknown,
    now: Date,
    kind: "manual" | "automatic",
  ) {
    const input = newCampaignCheckpointSchema.safeParse(raw);
    const args = await sessionArgs(token, now);
    if (!input.success || !args) return { state: "missing" } as const;
    const { checkpointId, name } = input.data;
    const db = primary();
    const at = args[1];
    const [added, found, room] = await db.batch<SummaryRow & { available: number }>([
      db
        .prepare(
          "WITH candidate AS (SELECT c.id AS campaign_id," +
            capture +
            " AS snap" +
            authenticated +
            scope +
            eligible +
            release +
            " AND " +
            capacity +
            bounded +
            " AND NOT EXISTS(SELECT 1 FROM campaign_checkpoints cp WHERE cp.id=?))" +
            " INSERT INTO campaign_checkpoints(id,campaign_id,name,kind,pinned,snapshot,event_sequence,created_at)" +
            " SELECT ?,campaign_id,?,?,0,snap,json_extract(snap,'$.journalSequence'),? FROM candidate" +
            " WHERE length(CAST(snap AS BLOB))<=900000 RETURNING id",
        )
        .bind(
          campaignId,
          at,
          ...args,
          ...campaignRelease,
          checkpointId,
          checkpointId,
          name,
          kind,
          at,
        ),
      db
        .prepare(
          "SELECT " +
            items("cp") +
            authenticated +
            scope +
            " JOIN campaign_checkpoints cp ON cp.campaign_id=c.id AND cp.id=?" +
            eligible +
            release,
        )
        .bind(campaignId, at, checkpointId, ...args, ...campaignRelease),
      db
        .prepare(
          "SELECT " + capacity + " AS available" + authenticated + scope + eligible + release,
        )
        .bind(campaignId, at, ...args, ...campaignRelease),
    ]);
    const row = found?.results[0];
    if (!row) {
      if (!room?.results.length) return { state: "missing" } as const;
      if (!room.results[0]?.available) return { state: "slots-pinned" } as const;
      return { state: "unavailable" } as const;
    }
    if (row.name !== name || row.kind !== kind) return { state: "conflict" } as const;
    return {
      state: added?.results.length ? "created" : "existing",
      checkpoint: summary(row),
    } as const;
  }

  async function compare(token: string, campaignId: string, checkpointId: string, now: Date) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const row = await primary()
      .prepare(
        "SELECT " +
          items("cp") +
          ",cp.snapshot AS saved," +
          capture +
          " AS current" +
          ",(SELECT count(*) FROM campaign_gameplay_events e WHERE e.campaign_id=c.id AND e.sequence>cp.event_sequence) AS later" +
          authenticated +
          scope +
          " JOIN campaign_checkpoints cp ON cp.campaign_id=c.id AND cp.id=?" +
          eligible +
          release +
          bounded,
      )
      .bind(campaignId, args[1], checkpointId, ...args, ...campaignRelease)
      .first<SummaryRow & { saved: string; current: string; later: number }>();
    if (!row || new TextEncoder().encode(row.current).length > 900000) return null;
    const { saved, current, later, ...metadata } = row;
    const chosen = canonical(storedSnapshot.parse(JSON.parse(saved)));
    const live = canonical(storedSnapshot.parse(JSON.parse(current)));
    if (
      chosen.system !== live.system ||
      chosen.rulesetVersion !== live.rulesetVersion ||
      chosen.sheetVersion !== live.sheetVersion
    )
      return null;
    const chosenById = new Map(chosen.characters.map((ch) => [ch.id, ch]));
    const currentIds = new Set(live.characters.map((ch) => ch.id));
    const changes = {
      characterSheets: 0,
      inventories: 0,
      coinPurses: 0,
      quests: changedProgress(
        chosen.progress?.document.quests,
        live.progress?.document.quests ?? [],
      ),
      encounters: changedProgress(
        chosen.progress?.document.encounters,
        live.progress?.document.encounters ?? [],
      ),
      checkpointOnlyCharacters: 0,
      currentOnlyCharacters: 0,
      laterJournalEntries: later,
    };
    for (const ch of chosen.characters)
      if (!currentIds.has(ch.id)) changes.checkpointOnlyCharacters++;
    for (const ch of live.characters) {
      const before = chosenById.get(ch.id);
      if (!before) {
        changes.currentOnlyCharacters++;
        continue;
      }
      if (JSON.stringify(before.sheet) !== JSON.stringify(ch.sheet)) changes.characterSheets++;
      if (JSON.stringify(before.inventory) !== JSON.stringify(ch.inventory)) changes.inventories++;
      if (JSON.stringify(before.coins) !== JSON.stringify(ch.coins)) changes.coinPurses++;
    }
    // Preview fingerprints identify reviewed state; they are not credentials
    // or approval. No restore mutation accepts them in this phase slice.
    const stateFingerprint = await hashOpaqueAuthToken(
      JSON.stringify({ campaignId, checkpointId, chosen, live }),
    );
    const preview = campaignCheckpointPreviewSchema.parse({
      checkpoint: summary(metadata),
      stateFingerprint,
      changes,
    });
    return { preview, saved, current };
  }

  async function appoint(token: string, campaignId: string, userId: string, now: Date) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    return primary()
      .prepare(
        "INSERT INTO campaign_restore_delegates(campaign_id,user_id,appointment_id)" +
          " SELECT c.id, target.user_id, ?" +
          authenticated +
          scope +
          " JOIN campaign_members target ON target.campaign_id=c.id AND target.user_id=? AND target.joined_at<=?" +
          eligible +
          release +
          " AND target.user_id<>c.owner_id" +
          " ON CONFLICT(campaign_id) DO UPDATE SET user_id=excluded.user_id,appointment_id=excluded.appointment_id" +
          " RETURNING user_id AS userId",
      )
      .bind(crypto.randomUUID(), campaignId, args[1], userId, args[1], ...args, ...campaignRelease)
      .first<{ userId: string }>();
  }
  const memberScope = scope.replace(" AND c.owner_id=s.user_id", "");
  const delegate = " JOIN campaign_restore_delegates d ON d.campaign_id=c.id";
  const requester = " AND d.user_id=s.user_id AND c.owner_id<>s.user_id";
  const receipt =
    "id, checkpoint_id AS checkpointId, requested_by AS requestedBy," +
    " requested_at AS requestedAt, approved_by AS approvedBy, approved_at AS approvedAt";
  type Receipt = {
    id: string;
    checkpointId: string;
    requestedBy: string;
    requestedAt: number;
    approvedBy: string | null;
    approvedAt: number | null;
  };

  async function revoke(token: string, campaignId: string, now: Date) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    return primary()
      .prepare(
        "DELETE FROM campaign_restore_delegates WHERE campaign_id=? AND EXISTS(SELECT 1" +
          authenticated +
          scope +
          eligible +
          release +
          ") RETURNING user_id AS userId",
      )
      .bind(campaignId, campaignId, args[1], ...args, ...campaignRelease)
      .first<{ userId: string }>();
  }

  async function ask(
    token: string,
    campaignId: string,
    checkpointId: string,
    requestId: string,
    now: Date,
  ) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    return primary()
      .prepare(
        "INSERT INTO campaign_restore_requests(id,campaign_id,checkpoint_id,appointment_id,requested_by,requested_at)" +
          " SELECT ?, c.id, cp.id, d.appointment_id, s.user_id, ?" +
          authenticated +
          memberScope +
          delegate +
          " JOIN campaign_checkpoints cp ON cp.campaign_id=c.id AND cp.id=?" +
          eligible +
          release +
          requester +
          " AND NOT EXISTS(SELECT 1 FROM campaign_restore_requests prev WHERE prev.campaign_id=c.id" +
          " AND prev.appointment_id=d.appointment_id AND prev.checkpoint_id=cp.id AND prev.approved_at IS NULL)" +
          " ON CONFLICT(id) DO NOTHING RETURNING " +
          receipt,
      )
      .bind(requestId, args[1], campaignId, args[1], checkpointId, ...args, ...campaignRelease)
      .first<Receipt>();
  }

  async function queue(token: string, campaignId: string, now: Date) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const db = primary();
    const [access, checkpoints, requests] = await db.batch<
      {
        owner: number;
        canRequest: number;
        delegateUserId: string | null;
      } & SummaryRow &
        Receipt & { appliedAt: number | null }
    >([
      db
        .prepare(
          "SELECT c.owner_id=s.user_id AS owner, d.user_id=s.user_id AND c.owner_id<>s.user_id AS canRequest," +
            " d.user_id AS delegateUserId" +
            authenticated +
            memberScope +
            " LEFT JOIN campaign_restore_delegates d ON d.campaign_id=c.id" +
            eligible +
            release +
            " AND (c.owner_id=s.user_id OR d.user_id=s.user_id)",
        )
        .bind(campaignId, args[1], ...args, ...campaignRelease),
      db
        .prepare(
          "SELECT " +
            items("cp") +
            authenticated +
            memberScope +
            delegate +
            " JOIN campaign_checkpoints cp ON cp.campaign_id=c.id" +
            eligible +
            release +
            requester +
            " ORDER BY cp.created_at DESC,cp.id DESC LIMIT 5",
        )
        .bind(campaignId, args[1], ...args, ...campaignRelease),
      db
        .prepare(
          "SELECT r." +
            receipt
              .split(",")
              .map((x) => x.trim())
              .join(",r.") +
            ",rr.restored_at AS appliedAt" +
            authenticated +
            memberScope +
            " LEFT JOIN campaign_restore_delegates d ON d.campaign_id=c.id" +
            " JOIN campaign_restore_requests r ON r.campaign_id=c.id" +
            " LEFT JOIN campaign_restore_runs rr ON rr.request_id=r.id" +
            eligible +
            release +
            " AND (r.approved_at IS NOT NULL OR (r.appointment_id=d.appointment_id AND" +
            " EXISTS(SELECT 1 FROM campaign_checkpoints cp WHERE cp.id=r.checkpoint_id AND cp.campaign_id=c.id)))" +
            " AND (c.owner_id=s.user_id OR (d.user_id=s.user_id AND r.requested_by=s.user_id))" +
            " ORDER BY r.approved_at IS NULL DESC,r.requested_at DESC,r.id DESC LIMIT 25",
        )
        .bind(campaignId, args[1], ...args, ...campaignRelease),
    ]);
    const row = access?.results[0];
    return row
      ? {
          owner: row.owner === 1,
          canRequest: row.canRequest === 1,
          delegateUserId: row.delegateUserId,
          checkpoints: checkpoints?.results.map(summary) ?? [],
          requests: requests?.results ?? [],
        }
      : null;
  }

  async function approve(
    token: string,
    campaignId: string,
    checkpointId: string,
    requestId: string,
    fingerprint: string,
    now: Date,
  ) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const compared = await compare(token, campaignId, checkpointId, now);
    if (!compared || compared.preview.stateFingerprint !== fingerprint) return null;
    // Match the exact live projection again inside the guarded update. This
    // closes the interval between generating/verifying the hash and storing approval.
    return primary()
      .prepare(
        "UPDATE campaign_restore_requests AS r SET approved_by=(SELECT owner_id FROM campaigns WHERE id=r.campaign_id)," +
          " approved_at=?, fingerprint=? WHERE r.id=? AND r.approved_at IS NULL AND r.requested_at<=?" +
          " AND EXISTS(SELECT 1" +
          authenticated +
          scope +
          delegate +
          " JOIN campaign_checkpoints cp ON cp.campaign_id=c.id AND cp.id=?" +
          " JOIN campaign_members dm ON dm.campaign_id=c.id AND dm.user_id=d.user_id AND dm.joined_at<=?" +
          eligible +
          release +
          bounded +
          " AND c.id=r.campaign_id AND cp.id=r.checkpoint_id AND d.user_id=r.requested_by" +
          " AND d.appointment_id=r.appointment_id AND r.requested_by<>s.user_id" +
          " AND cp.snapshot=? AND (" +
          capture +
          ")=?) RETURNING " +
          receipt,
      )
      .bind(
        args[1],
        fingerprint,
        requestId,
        args[1],
        campaignId,
        args[1],
        checkpointId,
        args[1],
        ...args,
        ...campaignRelease,
        compared.saved,
        compared.current,
      )
      .first<Receipt>();
  }

  async function executeRestore(
    token: string,
    campaignId: string,
    checkpointId: string,
    requestId: string,
    fingerprint: string,
    now: Date,
  ) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const compared = await compare(token, campaignId, checkpointId, now);
    if (
      !compared ||
      compared.preview.stateFingerprint !== fingerprint ||
      compared.preview.changes.checkpointOnlyCharacters ||
      compared.preview.changes.currentOnlyCharacters
    )
      return null;
    // D1 serializes all gameplay writes with this statement; its trigger writes
    // the safety save and restores the gameplay projection before commit.
    return primary()
      .prepare(
        "INSERT INTO campaign_restore_runs(request_id,campaign_id,sequence,checkpoint_id,safety_id,parent_sequence," +
          " target_event_sequence,previous_event_sequence,restored_at,before_snapshot)" +
          " SELECT r.id,c.id,(SELECT coalesce(max(rr.sequence),0)+1 FROM campaign_restore_runs rr WHERE rr.campaign_id=c.id)," +
          " cp.id,?,coalesce(json_extract(cp.snapshot,'$.restoreSequence'),0),cp.event_sequence," +
          " json_extract(?,'$.journalSequence'),?,?" +
          authenticated +
          scope +
          delegate +
          " JOIN campaign_checkpoints cp ON cp.campaign_id=c.id AND cp.id=?" +
          " JOIN campaign_restore_requests r ON r.campaign_id=c.id AND r.checkpoint_id=cp.id AND r.id=?" +
          " JOIN campaign_members dm ON dm.campaign_id=c.id AND dm.user_id=d.user_id AND dm.joined_at<=?" +
          eligible +
          requireReleaseFlags(inventoryRelease) +
          bounded +
          " AND r.approved_by=s.user_id AND r.approved_at<=? AND r.fingerprint=? AND r.requested_by<>s.user_id" +
          " AND d.user_id=r.requested_by AND d.appointment_id=r.appointment_id" +
          " AND cp.snapshot=? AND (" +
          capture +
          ")=?" +
          " ON CONFLICT(request_id) DO NOTHING RETURNING request_id AS requestId,safety_id AS safetyId,restored_at AS restoredAt",
      )
      .bind(
        crypto.randomUUID(),
        compared.current,
        args[1],
        compared.current,
        campaignId,
        args[1],
        checkpointId,
        requestId,
        args[1],
        ...args,
        ...inventoryRelease,
        args[1],
        fingerprint,
        compared.saved,
        compared.current,
      )
      .first<{ requestId: string; safetyId: string; restoredAt: number }>();
  }

  async function readProgress(token: string, campaignId: string, now: Date) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const row = await primary()
      .prepare(
        "SELECT coalesce(g.revision,0) AS revision,coalesce(g.document," +
          emptyProgress +
          ") AS document" +
          authenticated +
          scope +
          " LEFT JOIN campaign_progress g ON g.campaign_id=c.id" +
          eligible +
          release,
      )
      .bind(campaignId, args[1], ...args, ...campaignRelease)
      .first<{ revision: number; document: string }>();
    return row
      ? campaignProgressSchema.parse({ revision: row.revision, document: JSON.parse(row.document) })
      : null;
  }

  async function saveProgress(token: string, campaignId: string, raw: unknown, now: Date) {
    const parsed = campaignProgressSchema.safeParse(raw);
    const args = await sessionArgs(token, now);
    if (!parsed.success || !args) return null;
    const { revision } = parsed.data;
    let { document } = parsed.data;
    if (document.skillWorld === undefined) {
      const current = await readProgress(token, campaignId, now);
      if (!current || current.revision !== revision) return null;
      if (current.document.skillWorld)
        document = { ...document, skillWorld: current.document.skillWorld };
    }
    const row = await primary()
      .prepare(
        "INSERT INTO campaign_progress(campaign_id,revision,document) SELECT c.id,?,?" +
          authenticated +
          scope +
          " LEFT JOIN campaign_progress g ON g.campaign_id=c.id" +
          eligible +
          release +
          " AND coalesce(g.revision,0)=? ON CONFLICT(campaign_id) DO UPDATE SET revision=excluded.revision,document=excluded.document" +
          " RETURNING revision",
      )
      .bind(
        revision + 1,
        JSON.stringify(document),
        campaignId,
        args[1],
        ...args,
        ...campaignRelease,
        revision,
      )
      .first<{ revision: number }>();
    return row ? { revision: row.revision, document } : null;
  }

  const playAccess = authenticated + scope + eligible + release;
  const playMetadata =
    "ps.id, ps.started_at AS startedAt, ps.ended_at AS endedAt, ps.checkpoint_id AS checkpointId";
  type PlaySession = {
    id: string;
    startedAt: number;
    endedAt: number | null;
    checkpointId: string | null;
  };
  const playJoin = " JOIN campaign_play_sessions ps ON ps.campaign_id=c.id AND ps.id=?";

  async function playSession(token: string, campaignId: string, now: Date) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const row = await primary()
      .prepare(
        "SELECT ps.id, ps.started_at AS startedAt" +
          authenticated +
          scope +
          " LEFT JOIN campaign_play_sessions ps ON ps.campaign_id=c.id AND ps.ended_at IS NULL" +
          eligible +
          release,
      )
      .bind(campaignId, args[1], ...args, ...campaignRelease)
      .first<{ id: string | null; startedAt: number | null }>();
    if (!row) return null;
    return {
      active: row.id && row.startedAt !== null ? { id: row.id, startedAt: row.startedAt } : null,
    };
  }

  async function startPlaySession(token: string, campaignId: string, id: string, now: Date) {
    const args = await sessionArgs(token, now);
    if (!args || !z.uuid().safeParse(id).success) return null;
    const at = args[1];
    const db = primary();
    const [, receipt] = await db.batch<PlaySession>([
      db
        .prepare(
          "INSERT INTO campaign_play_sessions(id,campaign_id,started_at)" +
            " SELECT ?,c.id,?" +
            playAccess +
            " ON CONFLICT DO NOTHING",
        )
        .bind(id, at, campaignId, at, ...args, ...campaignRelease),
      db
        .prepare("SELECT " + playMetadata + authenticated + scope + playJoin + eligible + release)
        .bind(campaignId, at, id, ...args, ...campaignRelease),
    ]);
    return receipt?.results[0] ?? null;
  }

  async function endPlaySession(token: string, campaignId: string, id: string, now: Date) {
    const args = await sessionArgs(token, now);
    if (!args || !z.uuid().safeParse(id).success) return { state: "missing" } as const;
    const at = args[1];
    const checkpointId = crypto.randomUUID();
    const db = primary();
    const access = authenticated + scope + playJoin + eligible + release;
    const authArgs = [campaignId, at, id, ...args, ...campaignRelease] as const;
    // A single D1 transaction captures gameplay and records the stable end receipt.
    // A retry after normal checkpoint rotation reads the receipt, not a new snapshot.
    const [added, , receipt] = await db.batch<PlaySession & { available: number }>([
      db
        .prepare(
          "WITH candidate AS (SELECT c.id AS campaign_id," +
            capture +
            " AS snap" +
            access +
            " AND ps.ended_at IS NULL AND ps.started_at<=? AND " +
            capacity +
            bounded +
            ") INSERT INTO campaign_checkpoints(id,campaign_id,name,kind,pinned,snapshot,event_sequence,created_at)" +
            " SELECT ?,campaign_id,'End of play session','automatic',0,snap,json_extract(snap,'$.journalSequence'),?" +
            " FROM candidate WHERE length(CAST(snap AS BLOB))<=900000 RETURNING id",
        )
        .bind(...authArgs, at, checkpointId, at),
      db
        .prepare(
          "UPDATE campaign_play_sessions SET ended_at=?,checkpoint_id=?" +
            " WHERE campaign_id=? AND id=? AND ended_at IS NULL AND EXISTS" +
            " (SELECT 1 FROM campaign_checkpoints WHERE id=? AND campaign_id=? AND kind='automatic')",
        )
        .bind(at, checkpointId, campaignId, id, checkpointId, campaignId),
      db
        .prepare("SELECT " + playMetadata + "," + capacity + " AS available" + access)
        .bind(...authArgs),
    ]);
    const row = receipt?.results[0];
    if (!row) return { state: "missing" } as const;
    if (row.endedAt !== null && row.checkpointId)
      return {
        state: added?.results.length ? "ended" : "existing",
        endedAt: row.endedAt,
        checkpointId: row.checkpointId,
      } as const;
    return { state: row.available ? "unavailable" : "slots-pinned" } as const;
  }

  return {
    readProgress,
    saveProgress,
    playSession,
    startPlaySession,
    endPlaySession,
    create: (token: string, campaignId: string, raw: unknown, now: Date) =>
      build(token, campaignId, raw, now, "manual"),
    createAutomatic: (token: string, campaignId: string, raw: unknown, now: Date) =>
      build(token, campaignId, raw, now, "automatic"),

    preview: async (token: string, campaignId: string, checkpointId: string, now: Date) =>
      (await compare(token, campaignId, checkpointId, now))?.preview ?? null,
    appoint,
    revoke,
    ask,
    queue,
    approve,
    executeRestore,

    async list(token: string, campaignId: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const rows = await primary()
        .prepare(
          "SELECT " +
            items("cp") +
            authenticated +
            scope +
            " LEFT JOIN campaign_checkpoints cp ON cp.campaign_id=c.id" +
            eligible +
            release +
            " ORDER BY cp.created_at DESC,cp.id DESC LIMIT 5",
        )
        .bind(campaignId, args[1], ...args, ...campaignRelease)
        .all<SummaryRow>();
      return rows.results.length
        ? { checkpoints: rows.results.filter((row) => row.id !== null).map(summary) }
        : null;
    },

    async pin(token: string, campaignId: string, checkpointId: string, pinned: boolean, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const row = await primary()
        .prepare(
          "UPDATE campaign_checkpoints AS k SET pinned=? WHERE k.id=? AND k.kind<>'safety' AND EXISTS(" +
            "SELECT 1" +
            authenticated +
            scope +
            eligible +
            release +
            " AND c.id=k.campaign_id)" +
            " RETURNING id,name,kind,pinned,event_sequence AS eventSequence,created_at AS createdAt",
        )
        .bind(pinned ? 1 : 0, checkpointId, campaignId, args[1], ...args, ...campaignRelease)
        .first<SummaryRow>();
      return row ? summary(row) : null;
    },
  };
}
