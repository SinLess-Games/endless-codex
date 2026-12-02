import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "./AdventureLibrary";
import { useAdventure } from "./AdventureContext";
import { combatModes, isCharacterActive } from "./preview-model";
import { modeLabels } from "./preview-labels";
import {
  gameplayToolsSchema,
  startEncounter,
  nextTurn,
  type GameplayTools,
} from "./gameplay-tools";

export function CombatPreview() {
  const { state, tools, updateTools, addEntry } = useAdventure();
  const [mode, setMode] = useState(state.campaigns[0]?.combat ?? "hybrid");
  const [target, setTarget] = useState(0);
  const [intent, setIntent] = useState("inspect");
  const [notice, setNotice] = useState("");
  const encounter = tools.encounter;
  const current = encounter.participants[encounter.turn];
  function apply(fn: (s: GameplayTools) => GameplayTools) {
    try {
      const next = fn(tools);
      updateTools(() => next);
      setNotice("Local encounter preview updated.");
    } catch {
      setNotice("Encounter change rejected.");
    }
  }
  return (
    <div className="grid min-w-0 gap-2">
      <p>
        Non-authoritative encounter rehearsal. Initiative, positions and resources are manually
        edited examples; no damage, movement legality or turn permission is calculated.
      </p>
      <Field label="Combat presentation">
        <select
          className="shell-select"
          value={mode}
          onChange={(e) => {
            const found = combatModes.find((v) => v === e.target.value);
            if (found) setMode(found);
          }}
        >
          {combatModes.map((v) => (
            <option key={v} value={v}>
              {modeLabels[v]}
            </option>
          ))}
        </select>
      </Field>
      <Button
        variant="outline"
        onClick={() => {
          const characters = state.characters
            .filter((c) => isCharacterActive(state, c))
            .slice(0, 15);
          const participants = [
            ...characters.map((c, i) => ({
              id: c.id,
              name: c.name,
              initiative: 10,
              health: 100,
              square: i,
            })),
            {
              id: crypto.randomUUID(),
              name: "Training marker",
              initiative: 5,
              health: 100,
              square: 15,
            },
          ];
          apply((s) => startEncounter(s, participants));
        }}
      >
        Initialize preview encounter
      </Button>
      {current && (
        <>
          <p>
            Round {encounter.round} · Current turn: {current.name}
          </p>
          <div className="grid gap-2">
            {encounter.participants.map((p) => (
              <section key={p.id} className="rounded border p-2">
                <h4>
                  {p.name}
                  {p.id === current.id ? " · current" : ""}
                </h4>
                <Field label={p.name + " initiative"}>
                  <Input
                    type="number"
                    min={0}
                    max={99}
                    value={p.initiative}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isInteger(n) && n >= 0 && n <= 99)
                        apply((s) =>
                          gameplayToolsSchema.parse({
                            ...s,
                            encounter: {
                              ...s.encounter,
                              participants: s.encounter.participants.map((r) =>
                                r.id === p.id ? { ...r, initiative: n } : r,
                              ),
                            },
                          }),
                        );
                    }}
                  />
                </Field>
                <Field label={p.name + " resource"}>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={p.health}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isInteger(n) && n >= 0 && n <= 100)
                        apply((s) =>
                          gameplayToolsSchema.parse({
                            ...s,
                            encounter: {
                              ...s.encounter,
                              participants: s.encounter.participants.map((r) =>
                                r.id === p.id ? { ...r, health: n } : r,
                              ),
                            },
                          }),
                        );
                    }}
                  />
                </Field>
              </section>
            ))}
          </div>
          <Button
            variant="outline"
            onClick={() => apply((s) => startEncounter(s, s.encounter.participants))}
          >
            Sort initiative and restart preview round
          </Button>
          {mode !== "narrative" && (
            <div className="gameplay-tactical-grid" aria-label="Example tactical grid">
              {Array.from({ length: 16 }, (_, i) => (
                <Button
                  key={i}
                  aria-label={"Example square " + (i + 1)}
                  variant={target === i ? "secondary" : "outline"}
                  aria-pressed={target === i}
                  onClick={() => setTarget(i)}
                >
                  {i + 1}
                  {encounter.participants.some((p) => p.square === i) ? " •" : ""}
                </Button>
              ))}
            </div>
          )}
          {mode !== "narrative" && (
            <>
              <p>Selected square: {target + 1}</p>
              <Button
                variant="outline"
                onClick={() =>
                  apply((s) =>
                    gameplayToolsSchema.parse({
                      ...s,
                      encounter: {
                        ...s.encounter,
                        participants: s.encounter.participants.map((p) =>
                          p.id === current.id ? { ...p, square: target } : p,
                        ),
                      },
                    }),
                  )
                }
              >
                Place current preview token
              </Button>
            </>
          )}
          {mode !== "tactical" && <p>Encounter narration is a local draft only.</p>}
          <Field label="Combat action intent">
            <select
              className="shell-select"
              value={intent}
              onChange={(e) => setIntent(e.target.value)}
            >
              {["inspect", "move", "interact", "other"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          <Button
            onClick={() => {
              addEntry({
                kind: "text",
                text:
                  current.name +
                  ": preview combat intent " +
                  intent +
                  (mode !== "narrative" ? " at square " + (target + 1) : ""),
              });
              setNotice("Intent recorded without executing a combat action.");
            }}
          >
            Record combat intent
          </Button>
          <Button
            disabled={
              encounter.round === 999 && encounter.turn === encounter.participants.length - 1
            }
            onClick={() => apply(nextTurn)}
          >
            Advance preview turn
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              apply((s) => ({ ...s, encounter: { participants: [], turn: 0, round: 1 } }))
            }
          >
            End preview encounter
          </Button>
        </>
      )}
      <p role="status">{notice}</p>
      <p>
        Range, area of effect, fog, line of sight and GM authorization require the future rules
        engine.
      </p>
    </div>
  );
}
