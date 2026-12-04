import { accountReaderAttributes, readerDate } from "@/ui/account/account-reader";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PanelTabs, PanelTabList, PanelTab, PanelTabContent } from "@/components/ui/panel-tabs";
import { Field } from "./AdventureLibrary";
import { areaClass } from "./preview-labels";
import { useAdventure } from "./AdventureContext";
import { gameplayToolsSchema, questStatuses, type GameplayTools } from "./gameplay-tools";
import { Entry } from "./RichNarrative";

export function HistoryTools({ initial }: { initial?: string }) {
  const { tools, updateTools, entries, reader } = useAdventure();
  const labels =
    reader?.displayLanguage === "es"
      ? ["transcripción", "resumen", "misiones", "notas", "cronología"]
      : ["transcript", "summary", "quests", "notes", "timeline"];
  const [search, setSearch] = useState("");
  const [only, setOnly] = useState(false);
  const [note, setNote] = useState("");
  const [quest, setQuest] = useState("");
  const [message, setMessage] = useState("");
  const rows = entries.filter(
    (e) =>
      JSON.stringify(e).toLowerCase().includes(search.toLowerCase()) &&
      (!only || (!!e.id && tools.bookmarks.includes(e.id))),
  );
  function apply(fn: (s: GameplayTools) => GameplayTools) {
    try {
      const next = gameplayToolsSchema.parse(fn(tools));
      updateTools(() => next);
      setMessage("Preview history tools updated.");
      return true;
    } catch {
      setMessage("Change rejected or preview record limit reached.");
      return false;
    }
  }
  function exportHistory() {
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              version: 1,
              kind: "temporary-gameplay-preview",
              entries: rows,
              summary: tools.summary,
              notes: tools.notes,
              quests: tools.quests,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "endless-codex-history-preview.json";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="grid min-w-0 gap-3">
      <p>
        Temporary local records. Not a complete or server-confirmed session transcript. No private
        DM data is supplied.
      </p>
      <PanelTabs
        defaultValue={initial ?? (reader?.preferCaptions === false ? "timeline" : "transcript")}
      >
        <PanelTabList aria-label="History tools">
          {["transcript", "summary", "quests", "notes", "timeline"].map((t, index) => (
            <PanelTab key={t} value={t}>
              {labels[index]}
            </PanelTab>
          ))}
        </PanelTabList>
        <PanelTabContent value="transcript" className="grid gap-2">
          <Field label="Search preview history">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
          <label className="flex gap-2">
            <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />{" "}
            Bookmarked only
          </label>
          <Button variant="outline" onClick={exportHistory}>
            Export preview history
          </Button>
          {rows.map((e, i) => (
            <article
              key={e.id ?? i}
              className="grid gap-1 rounded border p-2"
              {...accountReaderAttributes(reader)}
            >
              <Entry entry={e} />
              {e.id && (
                <Button
                  variant="outline"
                  aria-pressed={tools.bookmarks.includes(e.id)}
                  onClick={() => {
                    const entryId = e.id;
                    if (!entryId) return;
                    apply((s) => ({
                      ...s,
                      bookmarks: s.bookmarks.includes(entryId)
                        ? s.bookmarks.filter((id) => id !== entryId)
                        : [
                            ...s.bookmarks.filter((id) => entries.some((v) => v.id === id)),
                            entryId,
                          ],
                    }));
                  }}
                >
                  {tools.bookmarks.includes(e.id) ? "Remove bookmark" : "Bookmark entry"}
                </Button>
              )}
            </article>
          ))}
          {!rows.length && <p>No matching preview entries.</p>}
        </PanelTabContent>
        <PanelTabContent value="summary">
          <Field label="Manual campaign summary">
            <textarea
              className={areaClass}
              maxLength={2000}
              value={tools.summary}
              onChange={(e) => apply((s) => ({ ...s, summary: e.target.value }))}
            />
          </Field>
          <p>AI-generated summaries are unavailable; this is an editable local draft.</p>
        </PanelTabContent>
        <PanelTabContent value="quests" className="grid gap-2">
          <Field label="Quest title">
            <Input maxLength={80} value={quest} onChange={(e) => setQuest(e.target.value)} />
          </Field>
          <Button
            disabled={!quest.trim() || tools.quests.length >= 30}
            onClick={() => {
              if (
                apply((s) => ({
                  ...s,
                  quests: [
                    ...s.quests,
                    { id: crypto.randomUUID(), title: quest, status: "open", notes: "" },
                  ],
                }))
              )
                setQuest("");
            }}
          >
            Add preview quest
          </Button>
          {tools.quests.map((q) => (
            <section key={q.id} className="grid gap-1 rounded border p-2">
              <h4>{q.title}</h4>
              <Field label={q.title + " status"}>
                <select
                  className="shell-select"
                  value={q.status}
                  onChange={(e) =>
                    apply((s) =>
                      gameplayToolsSchema.parse({
                        ...s,
                        quests: s.quests.map((r) =>
                          r.id === q.id ? { ...r, status: e.target.value } : r,
                        ),
                      }),
                    )
                  }
                >
                  {questStatuses.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
              <Field label={q.title + " notes"}>
                <textarea
                  className={areaClass}
                  maxLength={500}
                  value={q.notes}
                  onChange={(e) =>
                    apply((s) => ({
                      ...s,
                      quests: s.quests.map((r) =>
                        r.id === q.id ? { ...r, notes: e.target.value } : r,
                      ),
                    }))
                  }
                />
              </Field>
            </section>
          ))}
        </PanelTabContent>
        <PanelTabContent value="notes" className="grid gap-2">
          <Field label="Temporary note">
            <textarea
              className={areaClass}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <Button
            disabled={!note.trim() || tools.notes.length >= 30}
            onClick={() => {
              if (
                apply((s) => ({
                  ...s,
                  notes: [...s.notes, { id: crypto.randomUUID(), text: note }],
                }))
              )
                setNote("");
            }}
          >
            Add preview note
          </Button>
          {tools.notes.map((n) => (
            <div key={n.id} className="rounded border p-2">
              <p className="whitespace-pre-wrap break-words">{n.text}</p>
              <Button
                variant="outline"
                onClick={() =>
                  apply((s) => ({ ...s, notes: s.notes.filter((r) => r.id !== n.id) }))
                }
              >
                Remove preview note
              </Button>
            </div>
          ))}
        </PanelTabContent>
        <PanelTabContent value="timeline" className="grid gap-2">
          {entries.map((e, i) => (
            <div
              key={e.id ?? i}
              className="rounded border p-2"
              {...accountReaderAttributes(reader)}
            >
              <p lang={reader?.regionalFormat}>
                {e.at !== undefined ? readerDate(new Date(e.at), reader) : "Time unavailable"}
              </p>
              <Entry entry={e} />
            </div>
          ))}
          {!entries.length && <p>No preview timeline events.</p>}
        </PanelTabContent>
      </PanelTabs>
      <p role="status">{message}</p>
    </div>
  );
}
