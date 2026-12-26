import { useEffect, useState } from "react";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  campaignProgressSchema,
  encounterStatusSchema,
  questStatusSchema,
} from "@/shared/schemas/campaign-persistence";
import type { CampaignPreviewCall } from "./CampaignWorldPreview";

type Progress = z.infer<typeof campaignProgressSchema>;
type Document = Progress["document"];

export function CampaignProgress({
  campaignId,
  call,
  proof,
}: {
  campaignId: string;
  call: CampaignPreviewCall;
  proof: () => Promise<string | null>;
}) {
  const [saved, setSaved] = useState<Progress>();
  const [draft, setDraft] = useState<Document>();
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void call("campaigns.progress", { campaignId }, { signal: controller.signal })
      .then((raw) => {
        if (controller.signal.aborted) return;
        const progress = campaignProgressSchema.parse(raw);
        setSaved(progress);
        setDraft(progress.document);
      })
      .catch(() => {
        if (!controller.signal.aborted) setNotice("Couldn’t load quest and encounter progress.");
      });
    return () => controller.abort();
  }, [campaignId, call, reload]);

  async function save() {
    if (!saved || !draft || busy) return;
    const payload = campaignProgressSchema.safeParse({ revision: saved.revision, document: draft });
    if (!payload.success) {
      setNotice("Enter a title for every entry and a round between 1 and 999.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      const current = campaignProgressSchema.parse(
        await call(
          "campaigns.saveProgress",
          { campaignId, ...payload.data },
          { write: true, csrf },
        ),
      );
      setSaved(current);
      setDraft(current.document);
      setNotice("Quest and encounter progress saved.");
    } catch {
      setNotice(
        "Couldn’t save progress. It may have changed in another tab or after a restore. Copy any unsaved edits before reloading.",
      );
    } finally {
      setBusy(false);
    }
  }

  const changed = !!saved && !!draft && JSON.stringify(saved.document) !== JSON.stringify(draft);
  return (
    <section aria-label="Quests and encounters" className="grid gap-3 rounded border p-3">
      <h3 className="font-heading text-lg">Quests and encounters</h3>
      <p>Track campaign progress here. This is separate from the combat rehearsal.</p>
      {draft && (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy} className="grid gap-3">
            <legend>Quests</legend>
            {draft.quests.map((quest, index) => {
              const patch = (change: Partial<typeof quest>) =>
                setDraft((current) =>
                  current
                    ? {
                        ...current,
                        quests: current.quests.map((row) =>
                          row.id === quest.id ? { ...row, ...change } : row,
                        ),
                      }
                    : current,
                );
              return (
                <div className="grid gap-2 rounded border p-2" key={quest.id}>
                  <label>
                    Quest {index + 1} title
                    <Input
                      value={quest.title}
                      required
                      maxLength={100}
                      onChange={(event) => patch({ title: event.target.value })}
                    />
                  </label>
                  <label>
                    Quest {index + 1} status{" "}
                    <select
                      aria-label={`Quest ${index + 1} status`}
                      value={quest.status}
                      onChange={(event) =>
                        patch({ status: questStatusSchema.parse(event.target.value) })
                      }
                    >
                      {questStatusSchema.options.map((status) => (
                        <option value={status} key={status}>
                          {status.replace("-", " ")}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              className="w-fit"
              disabled={draft.quests.length >= 50}
              onClick={() =>
                setDraft({
                  ...draft,
                  quests: [...draft.quests, { id: crypto.randomUUID(), title: "", status: "open" }],
                })
              }
            >
              Add quest
            </Button>
          </fieldset>
          <fieldset disabled={busy} className="grid gap-3">
            <legend>Encounters</legend>
            {draft.encounters.map((encounter, index) => {
              const patch = (change: Partial<typeof encounter>) =>
                setDraft((current) =>
                  current
                    ? {
                        ...current,
                        encounters: current.encounters.map((row) =>
                          row.id === encounter.id ? { ...row, ...change } : row,
                        ),
                      }
                    : current,
                );
              return (
                <div className="grid gap-2 rounded border p-2" key={encounter.id}>
                  <label>
                    Encounter {index + 1} title
                    <Input
                      value={encounter.title}
                      required
                      maxLength={100}
                      onChange={(event) => patch({ title: event.target.value })}
                    />
                  </label>
                  <label>
                    Encounter {index + 1} status{" "}
                    <select
                      aria-label={`Encounter ${index + 1} status`}
                      value={encounter.status}
                      onChange={(event) =>
                        patch({ status: encounterStatusSchema.parse(event.target.value) })
                      }
                    >
                      {encounterStatusSchema.options.map((status) => (
                        <option value={status} key={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Encounter {index + 1} round
                    <Input
                      type="number"
                      min={1}
                      max={999}
                      required
                      value={encounter.round || ""}
                      onChange={(event) => patch({ round: Number(event.target.value) })}
                    />
                  </label>
                </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              className="w-fit"
              disabled={draft.encounters.length >= 50}
              onClick={() =>
                setDraft({
                  ...draft,
                  encounters: [
                    ...draft.encounters,
                    { id: crypto.randomUUID(), title: "", status: "planned", round: 1 },
                  ],
                })
              }
            >
              Add encounter
            </Button>
          </fieldset>
          <Button type="submit" className="w-fit" disabled={busy || !changed}>
            Save quest and encounter progress
          </Button>
        </form>
      )}
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        disabled={busy}
        onClick={() => {
          if (changed && !window.confirm("Discard unsaved quest and encounter edits?")) return;
          setNotice("");
          setReload((value) => value + 1);
        }}
      >
        Reload quest and encounter progress
      </Button>
      <p role="status">{notice}</p>
    </section>
  );
}
