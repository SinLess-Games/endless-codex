import { useState, type ReactNode } from "react";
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
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1 font-medium">
      {label}
      {children}
    </label>
  );
}
import { areaClass, modeLabels } from "./preview-labels";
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
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid gap-2">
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
          accept="image/png"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setBusy(true);
            try {
              onChange(await readThemeImage(file));
              setMessage("Local artwork preview ready.");
            } catch {
              setMessage("Image rejected. Use a static PNG within 384 KiB and 1600 × 1600.");
            } finally {
              setBusy(false);
            }
          }}
        />
      </Field>
      {value && (
        <Button variant="outline" onClick={() => onChange(null)}>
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
  onArtwork: (id: string, image: string) => void;
  enabled: boolean;
};
function CampaignWizard({ state, onChange, onArtwork, onClose }: Props & { onClose: () => void }) {
  const [draft, setDraft] = useState(defaultCampaign);
  const [step, setStep] = useState(0);
  const [art, setArt] = useState<string | null>(null);
  const [error, setError] = useState("");
  const steps =
    draft.mode === "quick" ? ["Identity", "Review"] : ["Identity", "World and gameplay", "Review"];
  const current = steps[step];
  const valid = campaignDraftSchema.safeParse(draft).success;
  return (
    <div className="grid gap-3">
      <Progress
        label={"Campaign setup " + (step + 1) + " of " + steps.length}
        value={step + 1}
        max={steps.length}
      />
      <h3 className="font-semibold">{current}</h3>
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
              maxLength={80}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </Field>
          <Field label="Game system">
            <select className="shell-select" value={draft.system} onChange={() => {}}>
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
          <Artwork label="Campaign cover" value={art} onChange={setArt} />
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
          <Field label="Narrative boundaries">
            <textarea
              className={areaClass}
              maxLength={500}
              value={draft.boundaries}
              onChange={(e) => setDraft({ ...draft, boundaries: e.target.value })}
            />
          </Field>
        </>
      ) : (
        <div className="grid gap-1">
          <strong>{draft.name}</strong>
          <p>
            Original interface fixture · {modeLabels[draft.gm]} · {modeLabels[draft.control]} ·{" "}
            {modeLabels[draft.combat]}
          </p>
          <p>
            No rules engine or GM service is connected. This creates a temporary interface record
            only.
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={step === 0} onClick={() => setStep(step - 1)}>
          Back
        </Button>
        {step < steps.length - 1 ? (
          <Button disabled={!valid} onClick={() => setStep(step + 1)}>
            Next
          </Button>
        ) : (
          <Button
            disabled={!valid}
            onClick={() => {
              try {
                const id = crypto.randomUUID();
                onChange(addCampaign(state, id, draft));
                if (art) onArtwork(id, art);
                onClose();
              } catch {
                setError("Campaign draft rejected or preview limit reached.");
              }
            }}
          >
            Create preview campaign
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
function CharacterWizard({ state, onChange, onArtwork, onClose }: Props & { onClose: () => void }) {
  const available = state.campaigns.filter((c) => !c.archived);
  const [draft, setDraft] = useState(() => defaultCharacter(available[0]?.id ?? ""));
  const [review, setReview] = useState(false);
  const [art, setArt] = useState<string | null>(null);
  const [error, setError] = useState("");
  const valid = characterDraftSchema.safeParse(draft).success && draft.mode !== "ai";
  return (
    <div className="grid gap-3">
      {review ? (
        <>
          <h3 className="font-semibold">Review character</h3>
          <p>
            {draft.name} · {available.find((c) => c.id === draft.campaignId)?.name} ·{" "}
            {modeLabels[draft.mode]}
          </p>
          <p>
            Attributes are illustrative original fixture fields, not validated ruleset statistics.
          </p>
        </>
      ) : (
        <>
          <Field label="Character name">
            <Input
              value={draft.name}
              maxLength={80}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </Field>
          <Field label="Campaign">
            <select
              className="shell-select"
              value={draft.campaignId}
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
              <div className="grid grid-cols-2 gap-2">
                {attributeKeys.map((k) => (
                  <Field key={k} label={k}>
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      value={draft.attributes[k]}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          attributes: { ...draft.attributes, [k]: Number(e.target.value) },
                        })
                      }
                    />
                  </Field>
                ))}
              </div>
              <Field label="Biography">
                <textarea
                  className={areaClass}
                  maxLength={2000}
                  value={draft.biography}
                  onChange={(e) => setDraft({ ...draft, biography: e.target.value })}
                />
              </Field>
              <Artwork label="Character portrait" value={art} onChange={setArt} />
            </>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {review ? (
          <>
            <Button variant="outline" onClick={() => setReview(false)}>
              Back
            </Button>
            <Button
              disabled={!valid}
              onClick={() => {
                try {
                  const id = crypto.randomUUID();
                  onChange(addCharacter(state, id, draft));
                  if (art) onArtwork(id, art);
                  onClose();
                } catch {
                  setError("Character draft rejected. Check campaign and preview limits.");
                }
              }}
            >
              Create preview character
            </Button>
          </>
        ) : (
          <Button disabled={!valid} onClick={() => setReview(true)}>
            Review character
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function CharacterSheet({
  character,
  portrait,
}: {
  character: Character;
  portrait?: string;
}) {
  return (
    <div className="grid gap-3">
      {portrait && (
        <img
          src={portrait}
          alt="Character portrait"
          className="max-h-40 max-w-full object-contain"
        />
      )}
      <h3 className="font-heading text-xl">{character.name}</h3>
      <p>Original fixture sheet · No authoritative character statistics</p>
      <PanelTabs defaultValue="attributes">
        <PanelTabList aria-label="Character sheet sections">
          {["attributes", "biography", "skills", "equipment", "spells"].map((t) => (
            <PanelTab key={t} value={t}>
              {t}
            </PanelTab>
          ))}
        </PanelTabList>
        <PanelTabContent value="attributes">
          <dl className="grid grid-cols-2 gap-2">
            {attributeKeys.map((k) => (
              <div key={k} className="rounded-md border p-3">
                <dt>{k}</dt>
                <dd className="text-xl font-semibold">{character.attributes[k]}</dd>
              </div>
            ))}
          </dl>
        </PanelTabContent>
        <PanelTabContent value="biography">
          <p className="whitespace-pre-wrap">{character.biography || "No biography entered."}</p>
        </PanelTabContent>
        {["skills", "equipment", "spells"].map((t) => (
          <PanelTabContent key={t} value={t}>
            <p>System-specific {t} are not connected.</p>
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
  const [filter, setFilter] = useState("");
  const campaigns = kind === "campaigns";
  const items = campaigns ? state.campaigns : state.characters;
  const rows = searchNamed(
    items.filter(
      (item) =>
        (campaigns ? item.archived : !isCharacterActive(state, item as Character)) === archived &&
        (!filter || campaigns || (item as Character).campaignId === filter),
    ),
    query,
    descending,
  );
  return (
    <section
      className="grid gap-4 min-w-0"
      aria-label={campaigns ? "Campaign library" : "Character library"}
    >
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
            query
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
              <h2 className="shell-section-title">{item.name}</h2>
              {campaigns ? (
                <>
                  <p>{modeLabels[(item as Campaign).gm]} · Original interface fixture</p>
                  <p>
                    {state.characters.filter((c) => c.campaignId === item.id && !c.archived).length}{" "}
                    preview characters
                  </p>
                  <details>
                    <summary>Campaign details</summary>
                    <p className="whitespace-pre-wrap">
                      {(item as Campaign).world || "No world concept entered."}
                    </p>
                    <p>
                      {modeLabels[(item as Campaign).control]} control ·{" "}
                      {modeLabels[(item as Campaign).combat]} combat
                    </p>
                    <p className="whitespace-pre-wrap">
                      {(item as Campaign).boundaries || "No draft boundaries entered."}
                    </p>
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
                    <DialogContent heading={item.name} description="System-defined fixture sheet">
                      <CharacterSheet character={item as Character} portrait={art[item.id]} />
                    </DialogContent>
                  </Dialog>
                </>
              )}
              {confirm === item.id ? (
                <div className="grid gap-2">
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
