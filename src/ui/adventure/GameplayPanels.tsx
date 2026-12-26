import {
  isFeatureEnabled,
  featureFlagLabels,
  type FeatureFlagKey,
} from "@/shared/schemas/feature-flags";
import { useState } from "react";
import { Button } from "@/components/ui/button";

import { Field, CharacterSheet } from "./AdventureLibrary";
import { modeLabels } from "./preview-labels";
import { useAdventure } from "./AdventureContext";
import { isCharacterActive, controlModes } from "./preview-model";
import { DicePreview } from "./DicePreview";
import { Narrative } from "./RichNarrative";
import { InventoryPreview } from "./InventoryTools";
import { CombatPreview } from "./CombatPreview";
import { HistoryTools } from "./HistoryTools";
import { panelRegistry, type PanelId } from "@/ui/workspace/dock-model";
import { playerHref } from "@/ui/shell/shell-model";

function Party() {
  const { state, tools, updateTools } = useAdventure();
  const mode = tools.partyMode ?? state.campaigns[0]?.control ?? "solo";
  const characters = state.characters.filter((c) => isCharacterActive(state, c));
  const actor = characters.find((c) => c.id === tools.actorId);
  return (
    <div className="grid gap-2">
      <Field label="Party control mode">
        <select
          className="shell-select"
          value={mode}
          onChange={(e) => {
            const choice = controlModes.find((v) => v === e.target.value);
            if (choice) updateTools((s) => ({ ...s, partyMode: choice, delegated: [] }));
          }}
        >
          {controlModes.map((v) => (
            <option key={v} value={v}>
              {modeLabels[v]}
            </option>
          ))}
        </select>
      </Field>
      <p>Selected actor: {actor?.name ?? "None"}</p>
      {characters.map((c) => (
        <section key={c.id} className="grid gap-2 rounded border p-2">
          <strong>{c.name}</strong>
          <Button
            variant="outline"
            aria-pressed={actor?.id === c.id}
            onClick={() => updateTools((s) => ({ ...s, actorId: c.id }))}
          >
            Select {c.name}
          </Button>
          {mode === "hybrid" && (
            <label className="flex flex-wrap items-center gap-2">
              <input
                type="checkbox"
                checked={tools.delegated.includes(c.id)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  updateTools((s) => ({
                    ...s,
                    delegated: checked
                      ? [...s.delegated, c.id]
                      : s.delegated.filter((id) => id !== c.id),
                  }));
                }}
              />{" "}
              Draft AI delegation
            </label>
          )}
        </section>
      ))}
      {!characters.length && <p>No active preview characters.</p>}
      <p>Control and delegation are local preferences only; no AI execution or turn permissions.</p>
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
      <CharacterSheet
        character={selected}
        portrait={art[selected.id]}
        campaign={state.campaigns.find((c) => c.id === selected.campaignId)}
      />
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
const panelFlags: Partial<Record<PanelId, FeatureFlagKey>> = {
  narrative: "gameplay",
  party: "gameplay",
  character: "characters",
  inventory: "inventory",
  combat: "combat",
  dice: "dice",
  notes: "history",
  history: "history",
  activity: "history",
  quests: "history",
  ai: "aiTransparency",
};

export function GameplayPanel({ panel }: { panel: PanelId }) {
  const { flags } = useAdventure();
  const key = panelFlags[panel];
  const enabled = !key || isFeatureEnabled(flags.find((flag) => flag.key === key) ?? null, true);

  return (
    <div className="dock-placeholder min-w-0">
      <h3 className="font-heading font-semibold">{panelRegistry[panel]}</h3>
      {!enabled && key ? (
        <p role="status">{featureFlagLabels[key]} is disabled in this preview.</p>
      ) : panel === "narrative" ? (
        <Narrative />
      ) : panel === "dice" ? (
        <DicePreview />
      ) : panel === "inventory" ? (
        <InventoryPreview />
      ) : panel === "combat" ? (
        <CombatPreview />
      ) : panel === "party" ? (
        <Party />
      ) : panel === "character" ? (
        <CharacterPanel />
      ) : panel === "notes" || panel === "history" || panel === "activity" || panel === "quests" ? (
        <HistoryTools
          initial={
            panel === "notes"
              ? "notes"
              : panel === "quests"
                ? "quests"
                : panel === "activity"
                  ? "timeline"
                  : undefined
          }
        />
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
            : panel === "codex"
              ? "Verified licensed rule content is not loaded."
              : "System-specific data is not connected."}
        </p>
      )}
    </div>
  );
}
