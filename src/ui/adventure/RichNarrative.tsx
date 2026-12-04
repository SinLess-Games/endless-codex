import { accountReaderAttributes } from "@/ui/account/account-reader";
import { isFeatureEnabled } from "@/shared/schemas/feature-flags";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "./AdventureLibrary";
import { areaClass } from "./preview-labels";
import { useAdventure } from "./AdventureContext";
import { actionDraftSchema, type ActionDraft, type PreviewEntry } from "./gameplay-model";
import { itemCatalog, itemKeys, type ItemKey } from "./gameplay-tools";
import { isCharacterActive } from "./preview-model";

type Span = ActionDraft["spans"][number];
function Reference({ span }: { span: Extract<Span, { kind: "reference" }> }) {
  const { state } = useAdventure();
  const item =
    span.target === "item" && Object.hasOwn(itemCatalog, span.id)
      ? itemCatalog[span.id as ItemKey]
      : null;
  const character =
    span.target === "character"
      ? state.characters.find((c) => c.id === span.id && isCharacterActive(state, c))
      : null;
  if (!item && !character) return <span>{span.label} (reference unavailable)</span>;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-auto min-h-11 whitespace-normal">
          {item?.name ?? character?.name}
        </Button>
      </DialogTrigger>
      <DialogContent
        heading={item?.name ?? character?.name ?? "Reference"}
        description="Scoped original preview reference"
      >
        <p>{item?.description ?? character?.concept ?? "No description"}</p>
        <p>No authoritative rules or hidden information.</p>
      </DialogContent>
    </Dialog>
  );
}
export function Entry({ entry }: { entry: PreviewEntry }) {
  if (entry.kind === "text") return <p className="whitespace-pre-wrap break-words">{entry.text}</p>;
  if (entry.kind === "dice")
    return (
      <div className="rounded-md border p-2">
        <strong>Preview dice</strong>
        <p>
          {entry.values.join(" + ")} = {entry.values.reduce((a, b) => a + b, 0)} (d{entry.sides})
        </p>
      </div>
    );
  return (
    <article className="grid min-w-0 gap-1 rounded-md border p-2">
      <strong>
        {entry.action.actorLabel} · {entry.action.type}
      </strong>
      {entry.action.mechanic && <p>Intent: {entry.action.mechanic}</p>}
      <div className="whitespace-pre-wrap break-words font-narrative">
        {entry.action.spans.map((span, i) =>
          span.kind === "reference" ? (
            <Reference key={i} span={span} />
          ) : span.style === "bold" ? (
            <strong key={i}>{span.text}</strong>
          ) : span.style === "italic" ? (
            <em key={i}>{span.text}</em>
          ) : (
            <span key={i}>{span.text}</span>
          ),
        )}
      </div>
      <p className="text-sm">Recorded locally; not acknowledged by a server.</p>
    </article>
  );
}
export function Narrative() {
  const { state, entries, addEntry, tools, updateTools, flags, reader } = useAdventure();
  const voiceEnabled = isFeatureEnabled(
    flags.find((flag) => flag.key === "voiceInput") ?? null,
    true,
  );
  const [text, setText] = useState("");

  const [type, setType] = useState("freeform");
  const [mechanic, setMechanic] = useState<"inspect" | "move" | "interact" | "other">("inspect");
  const [style, setStyle] = useState<"plain" | "bold" | "italic">("plain");
  const [reference, setReference] = useState("");
  const [spans, setSpans] = useState<Span[]>([]);
  const [notice, setNotice] = useState("");
  const characters = state.characters.filter((c) => isCharacterActive(state, c));
  const current = characters.find((c) => c.id === tools.actorId);
  const validSpans = text.trim()
    ? [...spans, { kind: "text" as const, text: text.trim(), style }]
    : spans;
  const draft = actionDraftSchema.safeParse({
    type,
    actorId: current?.id ?? null,
    actorLabel: current?.name ?? "Preview actor",
    mechanic: type === "mechanical" ? mechanic : null,
    spans: validSpans,
  });
  function addReference() {
    const c = characters.find((c) => c.id === reference);
    const item = Object.hasOwn(itemCatalog, reference) ? itemCatalog[reference as ItemKey] : null;
    const span: Span | null = c
      ? { kind: "reference", target: "character", id: c.id, label: c.name }
      : item
        ? { kind: "reference", target: "item", id: reference, label: item.name }
        : null;
    if (!span) return;
    if (validSpans.length >= 20) return;
    setSpans([...validSpans, span]);
    setText("");
  }
  return (
    <div className="grid min-w-0 gap-3">
      <p
        className="font-narrative"
        {...accountReaderAttributes(reader)}
        lang={reader?.displayLanguage ?? "en"}
      >
        {reader?.displayLanguage === "es"
          ? "Te espera una historia por escribir. Redacta un borrador local; no se enviará al director de juego."
          : "An unwritten story awaits. Compose a local draft; nothing is sent to a Game Master."}
      </p>
      <Field label="Current actor">
        <select
          className="shell-select"
          value={current?.id ?? ""}
          onChange={(e) => {
            const actorId = e.target.value || null;
            updateTools((s) => ({ ...s, actorId }));
          }}
        >
          <option value="">No active actor</option>
          {characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Action type">
        <select className="shell-select" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="freeform">Freeform text</option>
          <option value="suggested">Suggested action draft</option>
          <option value="mechanical">Mechanical action draft</option>
          {voiceEnabled && <option value="voice">Voice (unavailable)</option>}
        </select>
      </Field>
      {type === "mechanical" && (
        <Field label="Mechanical intent">
          <select
            className="shell-select"
            value={mechanic}
            onChange={(e) => setMechanic(e.target.value as typeof mechanic)}
          >
            {["inspect", "move", "interact", "other"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
      )}
      {type === "voice" && (
        <p>Microphone and transcription are unavailable. Select a text action instead.</p>
      )}
      <div className="grid gap-2" {...accountReaderAttributes(reader)}>
        {entries.slice(-5).map((entry, i) => (
          <Entry key={entry.id ?? i} entry={entry} />
        ))}
      </div>
      <Field label="Text style">
        <select
          className="shell-select"
          value={style}
          onChange={(e) => setStyle(e.target.value as typeof style)}
        >
          {["plain", "bold", "italic"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <Field label="Action draft">
        <textarea
          className={areaClass}
          maxLength={800}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <Button
        variant="outline"
        disabled={!text.trim() || spans.length >= 20}
        onClick={() => {
          setSpans(validSpans);
          setText("");
        }}
      >
        Add formatted passage
      </Button>
      <Field label="Insert reference">
        <select
          className="shell-select"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        >
          <option value="">Choose reference</option>
          <optgroup label="Characters">
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Original example items">
            {itemKeys.map((k) => (
              <option key={k} value={k}>
                {itemCatalog[k].name}
              </option>
            ))}
          </optgroup>
        </select>
      </Field>
      <Button
        variant="outline"
        disabled={!reference || validSpans.length >= 20}
        onClick={addReference}
      >
        Add reference
      </Button>
      {spans.length > 0 && (
        <div className="rounded border p-2">
          <p>Draft blocks: {spans.length}/20</p>
          {spans.map((span, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <span className="min-w-0 break-words">
                {span.kind === "text" ? span.text : span.label}
              </span>
              <Button
                variant="ghost"
                aria-label={"Remove draft block " + (i + 1)}
                onClick={() => setSpans(spans.filter((_, n) => n !== i))}
              >
                Remove
              </Button>
            </div>
          ))}
        </div>
      )}
      <Button
        variant="outline"
        onClick={() => {
          setType("suggested");
          setText("Inspect the surroundings.");
        }}
      >
        Suggested action
      </Button>
      <Button
        disabled={!draft.success || type === "voice"}
        onClick={() => {
          if (draft.success && type !== "voice") {
            addEntry({ kind: "action", action: draft.data });
            setSpans([]);
            setText("");
            setNotice("Action recorded in local preview only.");
          }
        }}
      >
        Record preview action
      </Button>
      <p role="status">{notice}</p>
      <p>Server action status: unavailable. Last confirmed server save: unavailable.</p>
    </div>
  );
}
