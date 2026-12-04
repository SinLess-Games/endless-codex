import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AccountPreferences } from "@/shared/schemas/account-profile";
import {
  campaignCheckpointPreviewSchema,
  campaignCheckpointSummarySchema,
} from "@/shared/schemas/campaign-persistence";
import { readerDate } from "./account-reader";
import type { CampaignPreviewCall } from "./CampaignWorldPreview";

const listing = z.strictObject({ checkpoints: z.array(campaignCheckpointSummarySchema).max(5) });

const queueSchema = z.object({
  canRequest: z.boolean(),
  delegateUserId: z.string().nullable(),
  checkpoints: z.array(campaignCheckpointSummarySchema).max(5),
  requests: z
    .array(
      z.object({
        id: z.uuid(),
        checkpointId: z.uuid(),
        requestedBy: z.string(),
        approvedAt: z.number().nullable(),
        approvedBy: z.string().nullable(),
        appliedAt: z.number().nullable(),
      }),
    )
    .max(25),
});
const activePlaySession = z.object({ id: z.uuid(), startedAt: z.number() });
const playSessionStatus = z.object({ active: activePlaySession.nullable() });
const created = z.object({ checkpoint: campaignCheckpointSummarySchema });
const labels = { manual: "Manual", automatic: "Automatic", safety: "Safety" } as const;

export function CampaignCheckpointsPreview({
  campaignId,
  owner,
  call,
  proof,
  onRestored,
  appearance,
}: {
  campaignId: string;
  owner: boolean;
  call: CampaignPreviewCall;
  proof: () => Promise<string | null>;
  onRestored: () => void;
  appearance?: AccountPreferences;
}) {
  const [queue, setQueue] = useState<z.infer<typeof queueSchema>>();
  const [activeRequest, setActiveRequest] = useState<{ id: string; approved: boolean }>();
  const [saved, setSaved] = useState<z.infer<typeof listing>>();
  const [play, setPlay] = useState<z.infer<typeof playSessionStatus>>();
  const startId = useRef<string>(undefined);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [preview, setPreview] = useState<z.infer<typeof campaignCheckpointPreviewSchema>>();
  const operation = useRef(false);
  const request = useRef<{ name: string; checkpointId: string } | null>(null);
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    void call("campaigns.checkpoints", { campaignId }, { signal: controller.signal })
      .then((raw) => {
        if (controller.signal.aborted) return;
        const parsed = listing.safeParse(raw);
        setSaved(parsed.success ? parsed.data : undefined);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSaved(undefined);
      });
    return () => controller.abort();
  }, [call, campaignId, owner, reload]);

  useEffect(() => {
    const controller = new AbortController();
    void call("campaigns.restoreQueue", { campaignId }, { signal: controller.signal })
      .then((raw) => {
        if (!controller.signal.aborted) setQueue(queueSchema.safeParse(raw).data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setQueue(undefined);
      });
    return () => controller.abort();
  }, [call, campaignId, reload]);

  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    void call("campaigns.playSession", { campaignId }, { signal: controller.signal })
      .then((raw) => {
        if (controller.signal.aborted) return;
        const state = playSessionStatus.safeParse(raw).data;
        if (state?.active) startId.current = undefined;
        setPlay(state);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPlay(undefined);
      });
    return () => controller.abort();
  }, [call, campaignId, owner, reload]);

  async function changePlaySession(action: "start" | "end", sessionId: string) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      const raw = await call(
        action === "start" ? "campaigns.startPlaySession" : "campaigns.endPlaySession",
        { campaignId, sessionId },
        { write: true, csrf },
      );
      if (action === "start") {
        const active = activePlaySession.parse(raw);
        setPlay({ active });
        startId.current = undefined;
        setNotice("Play session started.");
      } else {
        z.object({ state: z.enum(["ended", "existing"]), checkpointId: z.uuid() }).parse(raw);
        setPlay({ active: null });
        setPreview(undefined);
        setActiveRequest(undefined);
        setNotice("Play session ended. Checkpoint saved automatically.");
      }
    } catch {
      setNotice(
        action === "start"
          ? "Couldn’t confirm the start. Check the session status or try again."
          : "Couldn’t confirm the end. Check the session status and make sure an unpinned slot is available before trying again.",
      );
    } finally {
      setReload((value) => value + 1);
      operation.current = false;
      setBusy(false);
    }
  }

  async function changeRestore(method: string, input: object, message: string) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      if (!(await call(method, { campaignId, ...input }, { write: true, csrf }))) throw new Error();
      setNotice(message);
      if (method === "campaigns.executeCheckpointRestore") onRestored();
    } catch {
      setNotice(
        method === "campaigns.executeCheckpointRestore"
          ? "Couldn’t restore. If the campaign changed, ask the Dungeon Master for a new request and approve the fresh preview."
          : "Couldn’t save that change. Refresh the request and review the current checkpoint.",
      );
    } finally {
      setPreview(undefined);
      setActiveRequest(undefined);
      setReload((value) => value + 1);
      operation.current = false;
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation.current) return;
    const form = event.currentTarget;
    const name = String(new FormData(form).get("checkpointName") ?? "").trim();
    if (!name || name.length > 100) {
      setNotice("Enter a checkpoint name.");
      return;
    }
    operation.current = true;
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      if (request.current?.name !== name)
        request.current = { name, checkpointId: crypto.randomUUID() };
      created.parse(
        await call(
          "campaigns.createCheckpoint",
          { campaignId, ...request.current },
          { write: true, csrf },
        ),
      );
      request.current = null;
      setPreview(undefined);
      form.reset();
      setReload((value) => value + 1);
      setNotice("Checkpoint saved.");
    } catch {
      setReload((value) => value + 1);
      setNotice("Couldn’t save the checkpoint. Check that there’s an unpinned slot and try again.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  async function pin(id: string, pinned: boolean) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      const checkpoint = campaignCheckpointSummarySchema.parse(
        await call(
          "campaigns.pinCheckpoint",
          { campaignId, checkpointId: id, pinned },
          { write: true, csrf },
        ),
      );
      setSaved((state) =>
        state
          ? { checkpoints: state.checkpoints.map((row) => (row.id === id ? checkpoint : row)) }
          : state,
      );
      setNotice(pinned ? "Checkpoint pinned." : "Checkpoint unpinned.");
    } catch {
      setNotice("Couldn’t change the pin. Try again.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  async function review(checkpointId: string, restoreRequest?: { id: string; approved: boolean }) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setNotice("");
    setPreview(undefined);
    setActiveRequest(restoreRequest);
    try {
      setPreview(
        campaignCheckpointPreviewSchema.parse(
          await call("campaigns.previewCheckpoint", { campaignId, checkpointId }),
        ),
      );
    } catch {
      setNotice("Couldn’t preview that checkpoint. No data changed.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  if (owner ? !saved : !queue?.canRequest) return null;
  const checkpoints = saved?.checkpoints ?? queue?.checkpoints ?? [];
  const ordinary = checkpoints.filter((row) => row.kind !== "safety");
  const allPinned = ordinary.length >= 4 && ordinary.every((row) => row.pinned);
  return (
    <section
      id="campaign-checkpoints"
      aria-label="Campaign checkpoints"
      className="grid gap-3 rounded border p-3"
    >
      <h3 className="font-heading text-lg">Campaign checkpoints</h3>
      <p>
        Save up to four regular checkpoints. A fifth slot is reserved for the safety save before a
        restore. Pinned checkpoints aren’t replaced.
      </p>
      <p>
        Restoring rewinds sheets, inventory, coins, and saved quest and encounter progress. It saves
        the current state first and leaves roles, membership, and billing alone.
      </p>
      {owner && (
        <>
          {play && (
            <div className="flex flex-wrap items-center gap-2">
              {play.active ? (
                <>
                  <p>Play session in progress.</p>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || allPinned}
                    onClick={() => {
                      if (play.active) void changePlaySession("end", play.active.id);
                    }}
                  >
                    End play session and save
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    startId.current ??= crypto.randomUUID();
                    void changePlaySession("start", startId.current);
                  }}
                >
                  Start play session
                </Button>
              )}
            </div>
          )}
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => void save(event)}>
            <label>
              Checkpoint name
              <Input name="checkpointName" required maxLength={100} disabled={busy || allPinned} />
            </label>
            <Button type="submit" disabled={busy || allPinned}>
              Create checkpoint
            </Button>
          </form>
          {allPinned && <p>Unpin a checkpoint before saving another.</p>}
          {!checkpoints.length ? (
            <p>No checkpoints yet.</p>
          ) : (
            <ul className="grid gap-2">
              {checkpoints.map((row) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"
                  key={row.id}
                >
                  <div>
                    <strong>{row.name}</strong>
                    <p className="text-sm">
                      {labels[row.kind]}
                      {row.pinned ? " · Pinned" : ""} ·{" "}
                      <time dateTime={new Date(row.createdAt).toISOString()}>
                        {readerDate(new Date(row.createdAt), appearance)}
                      </time>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      aria-label={"Preview " + row.name}
                      onClick={() => void review(row.id)}
                    >
                      Preview restore
                    </Button>
                    {row.kind !== "safety" && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        aria-label={(row.pinned ? "Unpin " : "Pin ") + row.name}
                        onClick={() => void pin(row.id, !row.pinned)}
                      >
                        {row.pinned ? "Unpin" : "Pin"}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {queue && (
        <section aria-label="Restore requests" className="grid gap-2 rounded border p-3">
          <h4 className="font-heading">Restore requests</h4>
          <p>
            Campaign ownership starts with the creator. An appointed Dungeon Master can request a
            restore; only the owner can approve it. This appointment does not change campaign
            ownership or other permissions.
          </p>
          {owner && (
            <>
              {queue.delegateUserId && <p>Current requester: {queue.delegateUserId}</p>}
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const userId = String(
                    new FormData(event.currentTarget).get("requester") ?? "",
                  ).trim();
                  if (userId)
                    void changeRestore(
                      "campaigns.appointRestoreRequester",
                      { userId },
                      "Restore requester appointed.",
                    );
                }}
              >
                <label>
                  Dungeon Master account ID
                  <Input name="requester" required maxLength={128} disabled={busy} />
                </label>
                <Button type="submit" disabled={busy}>
                  Appoint restore requester
                </Button>
                {queue.delegateUserId && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void changeRestore(
                        "campaigns.revokeRestoreRequester",
                        {},
                        "Restore requester removed.",
                      )
                    }
                  >
                    Remove requester
                  </Button>
                )}
              </form>
            </>
          )}
          {queue.canRequest && (
            <>
              {queue.checkpoints.length === 0 && <p>No checkpoints are available to request.</p>}
              {queue.checkpoints.map((checkpoint) => (
                <Button
                  key={checkpoint.id}
                  type="button"
                  variant="outline"
                  className="w-fit"
                  disabled={
                    busy ||
                    queue.requests.some(
                      (row) => row.checkpointId === checkpoint.id && row.approvedAt === null,
                    )
                  }
                  onClick={() =>
                    void changeRestore(
                      "campaigns.requestCheckpointRestore",
                      { checkpointId: checkpoint.id, requestId: crypto.randomUUID() },
                      "Restore requested. The campaign owner must review it.",
                    )
                  }
                >
                  Request restore: {checkpoint.name}
                </Button>
              ))}
            </>
          )}
          {queue.requests.map((row) => {
            const checkpoint = checkpoints.find((checkpoint) => checkpoint.id === row.checkpointId);
            return (
              <div key={row.id} className="grid gap-1 rounded border p-2">
                <p>
                  {checkpoint?.name ?? "Checkpoint no longer available"} ·{" "}
                  {row.appliedAt !== null
                    ? "Restored"
                    : row.approvedAt !== null
                      ? "Approved, not performed"
                      : "Awaiting owner approval"}
                </p>
                {owner && (
                  <p className="text-sm">
                    Requested by {row.requestedBy}
                    {row.approvedBy ? " · Approved by " + row.approvedBy : ""}
                  </p>
                )}
                {owner && row.appliedAt === null && checkpoint && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-fit"
                    disabled={busy}
                    onClick={() =>
                      void review(checkpoint.id, { id: row.id, approved: row.approvedAt !== null })
                    }
                  >
                    {row.approvedAt === null ? "Review request: " : "Review approved restore: "}
                    {checkpoint.name}
                  </Button>
                )}
              </div>
            );
          })}
        </section>
      )}

      {preview && (
        <section
          aria-label="Restore preview"
          className="grid gap-2 rounded border p-3"
          aria-live="polite"
        >
          <h4 className="font-heading">Restore preview: {preview.checkpoint.name}</h4>
          <p>No game data has changed. This compares the checkpoint with the current campaign.</p>
          <ul className="grid gap-1">
            <li>Changed character sheets: {preview.changes.characterSheets}</li>
            <li>Changed inventories: {preview.changes.inventories}</li>
            <li>Changed coin purses: {preview.changes.coinPurses}</li>
            {preview.changes.quests === null ? (
              <li>This older checkpoint will leave quests and encounters unchanged.</li>
            ) : (
              <>
                <li>Changed quests: {preview.changes.quests}</li>
                <li>Changed encounters: {preview.changes.encounters}</li>
              </>
            )}

            <li>Characters only in this checkpoint: {preview.changes.checkpointOnlyCharacters}</li>
            <li>
              Characters only in the current campaign: {preview.changes.currentOnlyCharacters}
            </li>
            <li>
              Gameplay journal entries since this checkpoint: {preview.changes.laterJournalEntries}
            </li>
          </ul>
          {activeRequest && !activeRequest.approved && (
            <Button
              type="button"
              className="w-fit"
              disabled={busy}
              onClick={() =>
                void changeRestore(
                  "campaigns.approveCheckpointRestore",
                  {
                    checkpointId: preview.checkpoint.id,
                    requestId: activeRequest.id,
                    stateFingerprint: preview.stateFingerprint,
                  },
                  "Restore approved. No game data was changed.",
                )
              }
            >
              Approve restore request
            </Button>
          )}
          {activeRequest?.approved && (
            <>
              {(preview.changes.checkpointOnlyCharacters > 0 ||
                preview.changes.currentOnlyCharacters > 0) && (
                <p>Restores are unavailable when the active character roster differs.</p>
              )}
              <Button
                type="button"
                variant="destructive"
                className="w-fit"
                disabled={
                  busy ||
                  preview.changes.checkpointOnlyCharacters > 0 ||
                  preview.changes.currentOnlyCharacters > 0
                }
                onClick={() => {
                  if (
                    window.confirm(
                      "Restore this checkpoint? This rewinds campaign gameplay. A safety checkpoint will keep the current state.",
                    )
                  ) {
                    void changeRestore(
                      "campaigns.executeCheckpointRestore",
                      {
                        checkpointId: preview.checkpoint.id,
                        requestId: activeRequest.id,
                        stateFingerprint: preview.stateFingerprint,
                      },
                      "Campaign restored. A safety checkpoint saved the previous state.",
                    );
                  }
                }}
              >
                Apply approved restore
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="outline"
            className="w-fit"
            onClick={() => setPreview(undefined)}
          >
            Close preview
          </Button>
        </section>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
