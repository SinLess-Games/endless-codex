import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, CharacterSheet } from "./AdventureLibrary";
import { areaClass, modeLabels } from "./preview-labels";
import { useAdventure } from "./AdventureContext";
import { isCharacterActive, combatModes, controlModes } from "./preview-model";
import { previewRoll, type DiceInput, type PreviewEntry } from "./gameplay-model";
import { panelRegistry, type PanelId } from "@/ui/workspace/dock-model";
import { playerHref } from "@/ui/shell/shell-model";

function Entry({ entry }: { entry: PreviewEntry }) {
  return entry.kind === "text" ? (
    <p className="whitespace-pre-wrap break-words">{entry.text}</p>
  ) : (
    <div className="rounded-md border p-2">
      <strong>Preview dice</strong>
      <p>
        {entry.values.join(" + ")} = {entry.values.reduce((a, b) => a + b, 0)} (d{entry.sides})
      </p>
    </div>
  );
}
function Dice() {
  const [count, setCount] = useState(1);
  const [sides, setSides] = useState<DiceInput["sides"]>(20);
  const [visual, setVisual] = useState("instant");
  const [result, setResult] = useState<number[]>([]);
  const { addEntry } = useAdventure();
  return (
    <div className="grid gap-2">
      <p>Local, non-authoritative dice preview. No game rules or save.</p>
      <Field label="Dice count">
        <Input
          type="number"
          min={1}
          max={10}
          value={count}
          onChange={(e) => setCount(Number(e.target.value))}
        />
      </Field>
      <Field label="Dice sides">
        <select
          className="shell-select"
          value={sides}
          onChange={(e) => setSides(Number(e.target.value) as DiceInput["sides"])}
        >
          {[4, 6, 8, 10, 12, 20, 100].map((n) => (
            <option key={n} value={n}>
              d{n}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Dice appearance">
        <select className="shell-select" value={visual} onChange={(e) => setVisual(e.target.value)}>
          <option value="instant">Instant results</option>
          <option value="visual">Decorative dice tiles (not 3D)</option>
        </select>
      </Field>
      <Button
        disabled={!Number.isInteger(count) || count < 1 || count > 10}
        onClick={() => {
          const values = previewRoll({ count, sides }, Math.random);
          setResult(values);
          addEntry({ kind: "dice", sides, values });
        }}
      >
        Roll preview dice
      </Button>
      {result.length > 0 && (
        <div role="status" className="flex flex-wrap gap-2">
          {visual === "visual" &&
            result.map((v, i) => (
              <span className="rounded-md border bg-background p-3 font-mono" key={i}>
                {v}
              </span>
            ))}
          <p>Total: {result.reduce((a, b) => a + b, 0)}</p>
        </div>
      )}
    </div>
  );
}
function Narrative() {
  const { entries, addEntry, state } = useAdventure();
  const [text, setText] = useState("");
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("freeform");
  const characters = state.characters.filter((c) => isCharacterActive(state, c));
  return (
    <div className="grid gap-3">
      <p className="font-narrative">
        An unwritten story awaits. The following composer only records local preview actions;
        nothing is sent to a Game Master.
      </p>
      <Field label="Current actor">
        <select
          className="shell-select"
          value={characters.some((c) => c.id === actor) ? actor : ""}
          onChange={(e) => setActor(e.target.value)}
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
        <select className="shell-select" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="freeform">Freeform text</option>
          <option value="mechanical">Mechanical action draft</option>
          <option value="voice">Voice (unavailable)</option>
        </select>
      </Field>
      <div className="grid gap-2">
        {entries.slice(-5).map((entry, i) => (
          <Entry key={i} entry={entry} />
        ))}
      </div>
      <Field label="Action draft">
        <textarea
          className={areaClass}
          maxLength={800}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <Button variant="outline" onClick={() => setText("Inspect the surroundings.")}>
        Suggested action
      </Button>
      <Button
        disabled={!text.trim() || action === "voice"}
        onClick={() => {
          addEntry({
            kind: "text",
            text:
              (characters.find((c) => c.id === actor)?.name ?? "Preview actor") +
              ": " +
              text.trim(),
          });
          setText("");
        }}
      >
        Record preview action
      </Button>
      <p>Last confirmed server save: unavailable.</p>
    </div>
  );
}
export function InventoryPreview() {
  const [view, setView] = useState("grid");
  const [search, setSearch] = useState("");
  return (
    <div className="grid gap-2">
      <Field label="Inventory view">
        <select className="shell-select" value={view} onChange={(e) => setView(e.target.value)}>
          <option value="grid">Grid</option>
          <option value="list">List</option>
          <option value="equipment">Equipment</option>
        </select>
      </Field>
      <Field label="Search inventory">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} />
      </Field>
      <div className={view === "list" ? "grid gap-2" : "grid grid-cols-2 gap-2"}>
        {(view === "equipment"
          ? ["Equipment slots", "Equipped items"]
          : view === "grid"
            ? ["Item grid", "Containers"]
            : ["Item list", "Party inventory"]
        ).map((v) => (
          <div key={v} className="rounded-md border border-dashed p-3">
            <strong>{v}</strong>
            <p>No connected item records.</p>
          </div>
        ))}
      </div>
      <p>Currency, capacity, stacks and equipment rules are unavailable.</p>
    </div>
  );
}
function Combat() {
  const [mode, setMode] = useState("hybrid");
  const [target, setTarget] = useState("");
  return (
    <div className="grid gap-2">
      <Field label="Combat presentation">
        <select className="shell-select" value={mode} onChange={(e) => setMode(e.target.value)}>
          {combatModes.map((v) => (
            <option key={v} value={v}>
              {modeLabels[v]}
            </option>
          ))}
        </select>
      </Field>
      <p>Initiative, turns, resources and encounter state: not connected.</p>
      {mode !== "narrative" && (
        <div className="grid grid-cols-4 gap-1" aria-label="Example tactical grid">
          {Array.from({ length: 16 }, (_, i) => (
            <Button
              key={i}
              aria-label={"Example square " + (i + 1)}
              variant={target === String(i) ? "secondary" : "outline"}
              aria-pressed={target === String(i)}
              onClick={() => setTarget(String(i))}
              className="min-w-0 p-1"
            >
              {i + 1}
            </Button>
          ))}
        </div>
      )}
      {mode !== "tactical" && <p>Encounter narration will appear here.</p>}
      <p>No combat actions are executed.</p>
    </div>
  );
}
function Party() {
  const [mode, setMode] = useState("solo");
  const { state } = useAdventure();
  return (
    <div className="grid gap-2">
      <Field label="Party control mode">
        <select className="shell-select" value={mode} onChange={(e) => setMode(e.target.value)}>
          {controlModes.map((v) => (
            <option key={v} value={v}>
              {modeLabels[v]}
            </option>
          ))}
        </select>
      </Field>
      {state.characters
        .filter((c) => isCharacterActive(state, c))
        .map((c) => (
          <p key={c.id}>{c.name} · preview roster</p>
        ))}
      <p>Delegation and turn ownership require an authoritative session.</p>
    </div>
  );
}
function CharacterPanel() {
  const { state, art } = useAdventure();
  const [id, setId] = useState("");
  const characters = state.characters.filter((c) => isCharacterActive(state, c));
  const selected = characters.find((c) => c.id === id) ?? characters[0];
  return selected ? (
    <div className="grid gap-2">
      <Field label="Preview character">
        <select
          className="shell-select"
          value={selected.id}
          onChange={(e) => setId(e.target.value)}
        >
          {characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <CharacterSheet character={selected} portrait={art[selected.id]} />
    </div>
  ) : (
    <p>
      No preview character.{" "}
      <a className="shell-inline-link" href={playerHref("characters")}>
        Open character library
      </a>
      .
    </p>
  );
}
export function GameplayPanel({ panel }: { panel: PanelId }) {
  const { entries, addEntry } = useAdventure();
  const [note, setNote] = useState("");
  const [filter, setFilter] = useState("");
  return (
    <div className="dock-placeholder min-w-0">
      <h3 className="font-heading font-semibold">{panelRegistry[panel]}</h3>
      {panel === "narrative" ? (
        <Narrative />
      ) : panel === "dice" ? (
        <Dice />
      ) : panel === "inventory" ? (
        <InventoryPreview />
      ) : panel === "combat" ? (
        <Combat />
      ) : panel === "party" ? (
        <Party />
      ) : panel === "character" ? (
        <CharacterPanel />
      ) : panel === "notes" ? (
        <>
          <Field label="Temporary note">
            <textarea
              className={areaClass}
              value={note}
              maxLength={1000}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <Button
            disabled={!note.trim()}
            onClick={() => {
              addEntry({ kind: "text", text: note });
              setNote("");
            }}
          >
            Add preview note
          </Button>
          <p>Notes are temporary and appear in preview history.</p>
        </>
      ) : panel === "history" || panel === "activity" ? (
        <>
          <Field label="Search preview history">
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} />
          </Field>
          {entries
            .filter((e) => JSON.stringify(e).toLowerCase().includes(filter.toLowerCase()))
            .map((entry, i) => (
              <Entry key={i} entry={entry} />
            ))}
          <p>Local preview history only, not a session transcript.</p>
        </>
      ) : panel === "ai" ? (
        <p>
          Provider, model, context, token use, cost and allowance: unavailable. Routing is
          automatic; no provider keys or internal instructions are exposed.
        </p>
      ) : (
        <p>
          Registered panel.{" "}
          {panel === "map"
            ? "Map editing and fog of war are deferred."
            : panel === "quests"
              ? "Quest state and timeline are not connected."
              : panel === "codex"
                ? "Verified licensed rule content is not loaded."
                : "System-specific data is not connected."}
        </p>
      )}
    </div>
  );
}
