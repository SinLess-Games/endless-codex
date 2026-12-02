import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Progress } from "@/components/ui/progress";
import { PanelTabs, PanelTabList, PanelTab, PanelTabContent } from "@/components/ui/panel-tabs";
import { readThemeImage } from "@/ui/themes/theme-images";
import {
  campaignDraftSchema,
  characterDraftSchema,
  defaultCampaign,
  defaultCharacter,
  gmModes,
  controlModes,
  combatModes,
  creationModes,
  attributeKeys,
  skillKeys,
  resolveSheetDefinition,
  campaignTopics,
  guidedConcepts,
  applyGuidedConcept,
  campaignDraft,
  characterDraft,
  updateCampaign,
  updateCharacter,
  exportCharacterSheet,
  type CampaignDraft,
  type CharacterDraft,
  addCampaign,
  addCharacter,
  archiveCampaign,
  archiveCharacter,
  isCharacterActive,
  searchNamed,
  type AdventurePreview,
  type Campaign,
  type Character,
} from "./preview-model";
import { areaClass, modeLabels } from "./preview-labels";
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 max-w-full gap-1 break-words font-medium">
      {label}
      {children}
    </label>
  );
}
function Options({
  values,
  value,
  onChange,
}: {
  values: readonly string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <select className="shell-select" value={value} onChange={(e) => onChange(e.target.value)}>
      {values.map((v) => (
        <option key={v} value={v}>
          {modeLabels[v] ?? v}
        </option>
      ))}
    </select>
  );
}
function Artwork({
  label,
  value,
  onChange,
  onBusy,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid min-w-0 gap-2">
      {value && (
        <img
          src={value}
          alt={label + " preview"}
          className="max-h-40 max-w-full rounded-md object-contain"
        />
      )}
      <Field label={label + " (optional PNG)"}>
        <input
          type="file"
          className="block w-full min-w-0 max-w-full text-sm"
          accept="image/png"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setBusy(true);
            onBusy(true);
            try {
              onChange(await readThemeImage(file));
              setMessage("Local artwork preview ready.");
            } catch {
              setMessage("Image rejected. Use a static PNG within 384 KiB and 1600 × 1600.");
            } finally {
              setBusy(false);
              onBusy(false);
            }
          }}
        />
      </Field>
      {value && (
        <Button variant="outline" disabled={busy} onClick={() => onChange(null)}>
          Remove artwork
        </Button>
      )}
      <p role="status">{message}</p>
    </div>
  );
}
type Props = {
  state: AdventurePreview;
  onChange: (s: AdventurePreview) => void;
  art: Record<string, string>;
  onArtwork: (id: string, image: string | null) => void;
  enabled: boolean;
};
function CampaignWizard({
  state,
  onChange,
  onArtwork,
  onClose,
  existing,
  art: artwork,
}: Props & { onClose: () => void; existing?: Campaign }) {
  const [draft, setDraft] = useState(() =>
    existing ? campaignDraft(existing) : defaultCampaign(),
  );
  const [step, setStep] = useState(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const moveStep = (next: number) => {
    setStep(next);
    requestAnimationFrame(() => stepHeading.current?.focus());
  };
  const [art, setArt] = useState<string | null>(existing ? (artwork[existing.id] ?? null) : null);
  const [error, setError] = useState("");
  const [artBusy, setArtBusy] = useState(false);
  const steps =
    draft.mode === "quick" && !existing
      ? ["Identity", "Review"]
      : ["Identity", "World and gameplay", "Review"];
  const current = steps[step];
  const valid = campaignDraftSchema.safeParse(draft).success && !artBusy;
  return (
    <div className="grid min-w-0 gap-3">
      <Progress
        label={"Campaign setup " + (step + 1) + " of " + steps.length}
        value={step + 1}
        max={steps.length}
      />
      <h3 ref={stepHeading} tabIndex={-1} className="font-semibold">
        {current}
      </h3>
      {current === "Identity" ? (
        <>
          <Field label="Creation mode">
            <Options
              values={["quick", "advanced"]}
              value={draft.mode}
              onChange={(v) => {
                setDraft({ ...draft, mode: v as typeof draft.mode });
                setStep(0);
              }}
            />
          </Field>
          <Field label="Campaign name">
            <Input
              value={draft.name}
              required
              maxLength={80}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </Field>
          <Field label="Game system">
            <select className="shell-select" value={draft.system} disabled>
              <option value="original-preview">Original interface fixture (not playable)</option>
            </select>
          </Field>
          <Field label="Game Master">
            <Options
              values={gmModes}
              value={draft.gm}
              onChange={(v) => setDraft({ ...draft, gm: v as typeof draft.gm })}
            />
          </Field>
          <Artwork label="Campaign cover" value={art} onChange={setArt} onBusy={setArtBusy} />
        </>
      ) : current === "World and gameplay" ? (
        <>
          <Field label="Party control">
            <Options
              values={controlModes}
              value={draft.control}
              onChange={(v) => setDraft({ ...draft, control: v as typeof draft.control })}
            />
          </Field>
          <Field label="Combat presentation">
            <Options
              values={combatModes}
              value={draft.combat}
              onChange={(v) => setDraft({ ...draft, combat: v as typeof draft.combat })}
            />
          </Field>
          <Field label="World concept">
            <textarea
              className={areaClass}
              maxLength={1000}
              value={draft.world}
              onChange={(e) => setDraft({ ...draft, world: e.target.value })}
            />
          </Field>
          <Field label="Story premise">
            <textarea
              className={areaClass}
              maxLength={1000}
              value={draft.story}
              onChange={(e) => setDraft({ ...draft, story: e.target.value })}
            />
          </Field>
          <Field label="Difficulty preference">
            <Options
              values={["relaxed", "standard", "challenging"]}
              value={draft.difficulty}
              onChange={(v) => setDraft({ ...draft, difficulty: v as CampaignDraft["difficulty"] })}
            />
          </Field>
          <Field label="House rules draft">
            <textarea
              className={areaClass}
              maxLength={1500}
              value={draft.houseRules}
              onChange={(e) => setDraft({ ...draft, houseRules: e.target.value })}
            />
          </Field>
          <Field label="Game Master instructions">
            <textarea
              className={areaClass}
              maxLength={1000}
              value={draft.gmInstructions}
              onChange={(e) => setDraft({ ...draft, gmInstructions: e.target.value })}
            />
          </Field>
          <p>
            Human authority is retained in assisted mode. Instructions and preferences do not
            execute rules or change safety enforcement.
          </p>
          <Field label="Narrative boundaries">
            <textarea
              className={areaClass}
              maxLength={500}
              value={draft.boundaries}
              onChange={(e) => setDraft({ ...draft, boundaries: e.target.value })}
            />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="font-semibold">Campaign content overrides</legend>
            {campaignTopics.map((topic) => (
              <Field key={topic} label={topic + " boundary"}>
                <Options
                  values={["inherit", "avoid", "fade", "standard"]}
                  value={draft.contentOverrides[topic]}
                  onChange={(v) =>
                    setDraft({
                      ...draft,
                      contentOverrides: { ...draft.contentOverrides, [topic]: v },
                    })
                  }
                />
              </Field>
            ))}
          </fieldset>
        </>
      ) : (
        <div className="grid gap-1">
          <strong>{draft.name}</strong>
          <p>
            Original interface fixture · {modeLabels[draft.gm]} · {modeLabels[draft.control]} ·{" "}
            {modeLabels[draft.combat]}
          </p>
          <p>
            Difficulty: {draft.difficulty}. Story: {draft.story || "Not entered"}
          </p>
          <details className="min-w-0">
            <summary>Review full campaign configuration</summary>
            <dl className="grid gap-2 break-words">
              <dt>World concept</dt>
              <dd className="whitespace-pre-wrap break-words">{draft.world || "Not entered"}</dd>
              <dt>House rules draft</dt>
              <dd className="whitespace-pre-wrap break-words">
                {draft.houseRules || "Not entered"}
              </dd>
              <dt>Game Master instructions</dt>
              <dd className="whitespace-pre-wrap break-words">
                {draft.gmInstructions || "Not entered"}
              </dd>
              <dt>Narrative boundaries</dt>
              <dd className="whitespace-pre-wrap break-words">
                {draft.boundaries || "Not entered"}
              </dd>
              {campaignTopics.map((topic) => (
                <div key={topic}>
                  <dt>{topic}</dt>
                  <dd>{draft.contentOverrides[topic]}</dd>
                </div>
              ))}
            </dl>
          </details>
          {art && (
            <img
              src={art}
              alt="Selected campaign cover"
              className="max-h-40 max-w-full object-contain"
            />
          )}
          <p>House rules and instructions are unexecuted drafts.</p>
          <p>
            No rules engine or GM service is connected. This creates a temporary interface record
            only.
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={step === 0} onClick={() => moveStep(step - 1)}>
          Back
        </Button>
        {step < steps.length - 1 ? (
          <Button disabled={!valid} onClick={() => moveStep(step + 1)}>
            Next
          </Button>
        ) : (
          <Button
            disabled={!valid}
            onClick={() => {
              try {
                const id = existing?.id ?? crypto.randomUUID();
                onChange(
                  existing ? updateCampaign(state, id, draft) : addCampaign(state, id, draft),
                );
                onArtwork(id, art);
                onClose();
              } catch {
                setError("Campaign draft rejected or preview limit reached.");
              }
            }}
          >
            {existing ? "Save campaign settings" : "Create preview campaign"}
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
      {!valid && !artBusy && (
        <p className="text-sm">Enter a campaign name and valid configuration to continue.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
function CharacterWizard({
  state,
  onChange,
  onArtwork,
  onClose,
  existing,
  art: artwork,
}: Props & { onClose: () => void; existing?: Character }) {
  const available = state.campaigns.filter((c) => !c.archived);
  const [draft, setDraft] = useState(() =>
    existing ? characterDraft(existing) : defaultCharacter(available[0]?.id ?? ""),
  );
  const [review, setReview] = useState(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const moveReview = (next: boolean) => {
    setReview(next);
    requestAnimationFrame(() => reviewHeading.current?.focus());
  };
  const [art, setArt] = useState<string | null>(existing ? (artwork[existing.id] ?? null) : null);
  const [error, setError] = useState("");
  const [artBusy, setArtBusy] = useState(false);
  const valid = characterDraftSchema.safeParse(draft).success && draft.mode !== "ai" && !artBusy;
  return (
    <div className="grid min-w-0 gap-3">
      {review ? (
        <>
          <h3 className="font-semibold" ref={reviewHeading} tabIndex={-1}>
            Review character
          </h3>
          <p>
            {draft.name} · {available.find((c) => c.id === draft.campaignId)?.name} ·{" "}
            {modeLabels[draft.mode]}
          </p>
          <p>Concept: {draft.concept || "Not entered"}</p>
          <dl className="grid grid-cols-2 gap-2">
            {attributeKeys.map((k) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{draft.attributes[k]}</dd>
              </div>
            ))}
          </dl>
          <details>
            <summary>Review full character draft</summary>
            <dl className="grid gap-2 break-words">
              <dt>Biography</dt>
              <dd className="whitespace-pre-wrap break-words">
                {draft.biography || "Not entered"}
              </dd>
              {skillKeys.map((k) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{draft.skills[k]}</dd>
                </div>
              ))}
              {sheetNoteFields.map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd className="whitespace-pre-wrap break-words">{draft[key] || "Not entered"}</dd>
                </div>
              ))}
            </dl>
          </details>
          {art && (
            <img
              src={art}
              alt="Selected character portrait"
              className="max-h-40 max-w-full object-contain"
            />
          )}
          <p>
            Attributes are illustrative original fixture fields, not validated ruleset statistics.
          </p>
        </>
      ) : (
        <>
          <h3 className="font-semibold" ref={reviewHeading} tabIndex={-1}>
            Character details
          </h3>
          <Field label="Character name">
            <Input
              value={draft.name}
              required
              maxLength={80}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </Field>
          <Field label="Campaign">
            <select
              className="shell-select"
              aria-label="Campaign"
              value={draft.campaignId}
              disabled={!!existing}
              onChange={(e) => setDraft({ ...draft, campaignId: e.target.value })}
            >
              {available.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Character creation">
            <Options
              values={creationModes}
              value={draft.mode}
              onChange={(v) => setDraft({ ...draft, mode: v as typeof draft.mode })}
            />
          </Field>
          {draft.mode === "ai" ? (
            <p role="status">
              AI generation is not available. Choose Guided or Manual to prepare a fixture.
            </p>
          ) : (
            <>
              <p>
                {draft.mode === "guided"
                  ? "Guided preview: review the four original example attributes."
                  : "Manual preview: enter bounded sample attribute values."}
              </p>
              {draft.mode === "guided" && (
                <Field label="Guided example">
                  <select
                    className="shell-select"
                    value={guidedConcepts.some((c) => c === draft.concept) ? draft.concept : ""}
                    onChange={(e) => {
                      const chosen = guidedConcepts.find((c) => c === e.target.value);
                      if (chosen) setDraft(applyGuidedConcept(draft, chosen));
                    }}
                  >
                    <option value="">Choose an optional starting example</option>
                    {guidedConcepts.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Character concept">
                <Input
                  value={draft.concept}
                  maxLength={120}
                  onChange={(e) => setDraft({ ...draft, concept: e.target.value })}
                />
              </Field>
              <p>System-defined example attributes (1–20)</p>
              <div className="grid grid-cols-2 gap-2">
                {attributeKeys.map((k) => (
                  <Field key={k} label={k}>
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      aria-invalid={
                        !Number.isInteger(draft.attributes[k]) ||
                        draft.attributes[k] < 1 ||
                        draft.attributes[k] > 20
                      }
                      value={Number.isNaN(draft.attributes[k]) ? "" : draft.attributes[k]}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          attributes: {
                            ...draft.attributes,
                            [k]: e.target.value === "" ? NaN : Number(e.target.value),
                          },
                        })
                      }
                    />
                  </Field>
                ))}
              </div>
              <fieldset className="grid gap-2">
                <legend className="font-semibold">Example skills (0–10)</legend>
                <div className="grid grid-cols-2 gap-2">
                  {skillKeys.map((k) => (
                    <Field key={k} label={k}>
                      <Input
                        type="number"
                        min={0}
                        max={10}
                        aria-invalid={
                          !Number.isInteger(draft.skills[k]) ||
                          draft.skills[k] < 0 ||
                          draft.skills[k] > 10
                        }
                        value={Number.isNaN(draft.skills[k]) ? "" : draft.skills[k]}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            skills: {
                              ...draft.skills,
                              [k]: e.target.value === "" ? NaN : Number(e.target.value),
                            },
                          })
                        }
                      />
                    </Field>
                  ))}
                </div>
              </fieldset>
              <Field label="Biography">
                <textarea
                  className={areaClass}
                  maxLength={2000}
                  value={draft.biography}
                  onChange={(e) => setDraft({ ...draft, biography: e.target.value })}
                />
              </Field>
              <details>
                <summary className="cursor-pointer font-semibold">
                  Additional sheet sections
                </summary>
                <div className="grid gap-3 pt-2">
                  {sheetNoteFields.map(([key, label]) => (
                    <Field key={key} label={label}>
                      <textarea
                        className={areaClass}
                        maxLength={1000}
                        value={draft[key]}
                        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                      />
                    </Field>
                  ))}
                </div>
              </details>
              <Artwork
                label="Character portrait"
                value={art}
                onChange={setArt}
                onBusy={setArtBusy}
              />
            </>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {review ? (
          <>
            <Button variant="outline" onClick={() => moveReview(false)}>
              Back
            </Button>
            <Button
              disabled={!valid}
              onClick={() => {
                try {
                  const id = existing?.id ?? crypto.randomUUID();
                  onChange(
                    existing ? updateCharacter(state, id, draft) : addCharacter(state, id, draft),
                  );
                  onArtwork(id, art);
                  onClose();
                } catch {
                  setError("Character draft rejected. Check campaign and preview limits.");
                }
              }}
            >
              {existing ? "Save character changes" : "Create preview character"}
            </Button>
          </>
        ) : (
          <Button disabled={!valid} onClick={() => moveReview(true)}>
            Review character
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
      {!valid && draft.mode !== "ai" && !artBusy && (
        <p className="text-sm">
          Enter a character name, choose an active campaign and keep attributes and skills within
          their displayed ranges.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
const sheetNoteFields = [
  ["abilities", "Abilities and feats"],
  ["combatNotes", "Combat and resource notes"],
  ["equipment", "Equipment notes"],
  ["spells", "Spellbook notes"],
  ["relationships", "Relationships"],
  ["progression", "Progression notes"],
  ["conditions", "Conditions"],
] as const satisfies readonly (readonly [keyof CharacterDraft, string])[];
export function CharacterSheet({
  character,
  portrait,
  campaign,
}: {
  character: Character;
  portrait?: string;
  campaign?: Campaign;
}) {
  const definition =
    campaign && campaign.id === character.campaignId
      ? resolveSheetDefinition(campaign.system)
      : null;
  if (!definition)
    return (
      <p role="status">Character sheet unavailable: no matching campaign system definition.</p>
    );
  return (
    <div className="grid min-w-0 gap-3">
      {portrait && (
        <img
          src={portrait}
          alt="Character portrait"
          className="max-h-40 max-w-full object-contain"
        />
      )}
      <h3 className="font-heading text-xl">{character.name}</h3>
      <p>
        {definition.name} · Sheet v{definition.version} · No authoritative character statistics
      </p>
      <p>
        {character.concept || "No concept entered"}
        {campaign ? " · " + campaign.name : ""}
      </p>
      {campaign && (
        <Button
          variant="outline"
          tooltip="Export a non-playable character preview as JSON"
          onClick={() => {
            const data = exportCharacterSheet(character, campaign);
            const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
            const a = document.createElement("a");
            a.href = url;
            a.download = "endless-codex-character-preview.json";
            a.click();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Export preview sheet
        </Button>
      )}
      <PanelTabs defaultValue="attributes">
        <PanelTabList aria-label="Character sheet sections">
          {definition.sections.map((t) => (
            <PanelTab key={t} value={t}>
              {t}
            </PanelTab>
          ))}
        </PanelTabList>
        <PanelTabContent value="attributes">
          <dl className="grid grid-cols-2 gap-2">
            {definition.attributes.map((k) => (
              <div key={k} className="rounded-md border p-3">
                <dt>{k}</dt>
                <dd className="text-xl font-semibold">{character.attributes[k]}</dd>
              </div>
            ))}
          </dl>
        </PanelTabContent>
        <PanelTabContent value="biography">
          <p className="whitespace-pre-wrap break-words">
            {character.biography || "No biography entered."}
          </p>
        </PanelTabContent>
        <PanelTabContent value="skills">
          <dl className="grid grid-cols-2 gap-2">
            {skillKeys.map((k) => (
              <div key={k} className="rounded border p-2">
                <dt>{k}</dt>
                <dd>{character.skills[k]}</dd>
              </div>
            ))}
          </dl>
        </PanelTabContent>
        {sheetNoteFields.map(([key, label]) => (
          <PanelTabContent key={key} value={key === "combatNotes" ? "combat" : key}>
            <h4 className="font-semibold">{label}</h4>
            <p className="whitespace-pre-wrap break-words">
              {character[key] || "No preview notes entered."}
            </p>
            <p>Authoritative mechanics are not connected.</p>
          </PanelTabContent>
        ))}
      </PanelTabs>
    </div>
  );
}
export function AdventureLibrary(props: Props & { kind: "campaigns" | "characters" }) {
  const { state, onChange, art, kind, enabled } = props;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [descending, setDescending] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const savedEdit = useRef<string | null>(null);
  const libraryHeading = useRef<HTMLHeadingElement>(null);
  function focusSavedRecord(id: string) {
    requestAnimationFrame(() =>
      (document.getElementById("adventure-record-" + id) ?? libraryHeading.current)?.focus(),
    );
  }
  const [filter, setFilter] = useState("");
  const [gmFilter, setGmFilter] = useState("");
  const campaigns = kind === "campaigns";
  const items = campaigns ? state.campaigns : state.characters;
  const rows = searchNamed(
    items.filter(
      (item) =>
        (campaigns ? item.archived : !isCharacterActive(state, item as Character)) === archived &&
        (!filter || campaigns || (item as Character).campaignId === filter) &&
        (!gmFilter || !campaigns || (item as Campaign).gm === gmFilter),
    ),
    query,
    descending,
  );
  return (
    <section
      className="grid gap-4 min-w-0"
      aria-label={campaigns ? "Campaign library" : "Character library"}
    >
      <h2 className="sr-only" ref={libraryHeading} tabIndex={-1}>
        {campaigns ? "Campaign library" : "Character library"}
      </h2>
      <p className="shell-panel">
        Local interface sandbox. Records and artwork are temporary, reset on reload, and cannot
        launch a game or affect an account.
      </p>
      <div className="flex flex-wrap gap-2 items-end">
        <Field label={campaigns ? "Search campaigns" : "Search characters"}>
          <Input value={query} onChange={(e) => setQuery(e.target.value)} />
        </Field>
        <Field label="Archive filter">
          <select
            className="shell-select"
            value={archived ? "archived" : "active"}
            onChange={(e) => setArchived(e.target.value === "archived")}
          >
            <option value="active">Active</option>
            <option value="archived">Archived or inactive</option>
          </select>
        </Field>
        <Field label="Sort by name">
          <select
            className="shell-select"
            value={descending ? "desc" : "asc"}
            onChange={(e) => setDescending(e.target.value === "desc")}
          >
            <option value="asc">A–Z</option>
            <option value="desc">Z–A</option>
          </select>
        </Field>
        {campaigns && (
          <Field label="Filter Game Master">
            <select
              className="shell-select"
              value={gmFilter}
              onChange={(e) => setGmFilter(e.target.value)}
            >
              <option value="">All Game Master modes</option>
              {gmModes.map((mode) => (
                <option key={mode} value={mode}>
                  {modeLabels[mode]}
                </option>
              ))}
            </select>
          </Field>
        )}
        {!campaigns && (
          <Field label="Filter campaign">
            <select
              className="shell-select"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">All campaigns</option>
              {state.campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button
              disabled={!enabled || (!campaigns && !state.campaigns.some((c) => !c.archived))}
            >
              {campaigns ? "New campaign" : "New character"}
            </Button>
          </DialogTrigger>
          <DialogContent
            className="grid-cols-[minmax(0,1fr)]"
            heading={campaigns ? "Campaign setup" : "Character setup"}
            description="Temporary preview only; no account or server write."
          >
            {open &&
              (campaigns ? (
                <CampaignWizard {...props} onClose={() => setOpen(false)} />
              ) : (
                <CharacterWizard {...props} onClose={() => setOpen(false)} />
              ))}
          </DialogContent>
        </Dialog>
      </div>
      {!enabled && <p>Creation is disabled by the preview feature gate.</p>}
      {!campaigns && !state.campaigns.some((c) => !c.archived) && (
        <p>Create an active preview campaign before adding a character.</p>
      )}
      {!rows.length ? (
        <EmptyState
          heading={
            query || filter || gmFilter
              ? "No matching records"
              : archived
                ? "No inactive preview records"
                : campaigns
                  ? "No preview campaigns"
                  : "No preview characters"
          }
          description="No live account data is available."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((item) => (
            <article key={item.id} className="shell-panel grid gap-3">
              {art[item.id] && (
                <img
                  src={art[item.id]}
                  alt=""
                  className="max-h-40 w-full object-contain rounded-md"
                />
              )}
              <h2 id={"adventure-record-" + item.id} tabIndex={-1} className="shell-section-title">
                {item.name}
              </h2>
              {campaigns ? (
                <>
                  <p>{modeLabels[(item as Campaign).gm]} · Original interface fixture</p>
                  <p>
                    {state.characters.filter((c) => c.campaignId === item.id && !c.archived).length}{" "}
                    preview characters
                  </p>
                  <details>
                    <summary>Campaign details</summary>
                    <p className="whitespace-pre-wrap break-words">
                      {(item as Campaign).world || "No world concept entered."}
                    </p>
                    <p>
                      {modeLabels[(item as Campaign).control]} control ·{" "}
                      {modeLabels[(item as Campaign).combat]} combat
                    </p>
                    <p>Difficulty: {(item as Campaign).difficulty}</p>
                    <p className="whitespace-pre-wrap break-words">
                      {(item as Campaign).story || "No story premise entered."}
                    </p>
                    <p className="whitespace-pre-wrap break-words">
                      {(item as Campaign).boundaries || "No draft boundaries entered."}
                    </p>
                    <h3 className="font-semibold">Campaign roster</h3>
                    {state.characters.filter((c) => c.campaignId === item.id).length === 0 ? (
                      <p>No preview characters.</p>
                    ) : (
                      <ul className="list-disc ps-5">
                        {state.characters
                          .filter((c) => c.campaignId === item.id)
                          .map((c) => (
                            <li key={c.id}>
                              {c.name} · {isCharacterActive(state, c) ? "Active" : "Inactive"}
                            </li>
                          ))}
                      </ul>
                    )}
                  </details>
                </>
              ) : (
                <>
                  <p>
                    Campaign:{" "}
                    {state.campaigns.find((c) => c.id === (item as Character).campaignId)?.name}
                  </p>
                  <Dialog>
                    <DialogTrigger asChild>
                      <Button variant="outline">View sheet</Button>
                    </DialogTrigger>
                    <DialogContent
                      className="grid-cols-[minmax(0,1fr)]"
                      heading={item.name}
                      description="System-defined fixture sheet"
                    >
                      <CharacterSheet
                        character={item as Character}
                        portrait={art[item.id]}
                        campaign={state.campaigns.find(
                          (c) => c.id === (item as Character).campaignId,
                        )}
                      />
                    </DialogContent>
                  </Dialog>
                </>
              )}
              <Dialog
                open={editing === item.id}
                onOpenChange={(value) => setEditing(value ? item.id : null)}
              >
                <DialogTrigger asChild>
                  <Button
                    variant="outline"
                    disabled={
                      !enabled ||
                      (campaigns ? item.archived : !isCharacterActive(state, item as Character))
                    }
                  >
                    {campaigns ? "Edit campaign settings" : "Edit character"}
                  </Button>
                </DialogTrigger>
                <DialogContent
                  className="grid-cols-[minmax(0,1fr)]"
                  heading={campaigns ? "Edit campaign settings" : "Edit character"}
                  description="Changes affect temporary preview data only. Campaign and system associations cannot be transferred."
                  onCloseAutoFocus={(e) => {
                    if (savedEdit.current === item.id) {
                      e.preventDefault();
                      savedEdit.current = null;
                      focusSavedRecord(item.id);
                    }
                  }}
                >
                  {editing === item.id &&
                    (campaigns ? (
                      <CampaignWizard
                        {...props}
                        existing={item as Campaign}
                        onChange={(next) => {
                          savedEdit.current = item.id;
                          onChange(next);
                          focusSavedRecord(item.id);
                        }}
                        onClose={() => setEditing(null)}
                      />
                    ) : (
                      <CharacterWizard
                        {...props}
                        existing={item as Character}
                        onChange={(next) => {
                          savedEdit.current = item.id;
                          onChange(next);
                          focusSavedRecord(item.id);
                        }}
                        onClose={() => setEditing(null)}
                      />
                    ))}
                </DialogContent>
              </Dialog>
              {!campaigns && !item.archived && !isCharacterActive(state, item as Character) && (
                <p>Inactive because the parent campaign is archived.</p>
              )}
              {confirm === item.id ? (
                <div className="grid min-w-0 gap-2">
                  <p>Confirm {item.archived ? "restore" : "archive"} of this preview record?</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => {
                        onChange(
                          campaigns
                            ? archiveCampaign(state, item.id, !item.archived)
                            : archiveCharacter(state, item.id, !item.archived),
                        );
                        setConfirm(null);
                      }}
                    >
                      Confirm change
                    </Button>
                    <Button variant="outline" onClick={() => setConfirm(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="outline"
                  disabled={
                    !enabled ||
                    (!campaigns &&
                      item.archived &&
                      !state.campaigns.some(
                        (c) => c.id === (item as Character).campaignId && !c.archived,
                      ))
                  }
                  onClick={() => setConfirm(item.id)}
                >
                  {item.archived ? "Restore" : "Archive"}
                </Button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
