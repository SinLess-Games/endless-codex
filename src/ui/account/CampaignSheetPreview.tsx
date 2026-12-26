import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  builtInRulesets,
  CampaignSystem,
  campaignSystemSchema,
  characterSheetSchema,
  newCharacterSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { useCampaignSync } from "./useCampaignSync";
import type { CampaignPreviewCall } from "./CampaignWorldPreview";

const pinShape = z.strictObject({
  system: campaignSystemSchema,
  rulesetVersion: z.number().int().positive(),
  sheetVersion: z.number().int().positive(),
});
const readShape = pinShape.extend({
  sheet: characterSheetSchema,
  revision: z.number().int().positive(),
  savedAt: z.number(),
});
const saveShape = z.object({
  sheet: characterSheetSchema,
  revision: z.number().int().positive(),
});
const abilities = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
} as const;
type Ability = keyof typeof abilities;
const abilityKeys = Object.keys(abilities) as Ability[];
const ranks = z.enum(["untrained", "trained", "expert", "master", "legendary"]);

function SheetFields({
  sheet,
  change,
}: {
  sheet: CharacterSheet;
  change: (sheet: CharacterSheet) => void;
}) {
  const [rankInputs, setRankInputs] = useState(0);
  const classic = sheet.system === CampaignSystem.Dnd35;
  return (
    <>
      <fieldset className="grid gap-3 rounded border p-3 sm:grid-cols-3">
        <legend className="font-heading">{classic ? "Ability scores" : "Ability modifiers"}</legend>
        {abilityKeys.map((key) => (
          <label key={key}>
            {abilities[key]}
            <Input
              type="number"
              min={classic ? 0 : -20}
              max={classic ? 100 : 50}
              step={1}
              required
              defaultValue={classic ? sheet.abilityScores[key] : sheet.abilityModifiers[key]}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                if (!Number.isInteger(value)) return;
                if (sheet.system === CampaignSystem.Dnd35)
                  change({ ...sheet, abilityScores: { ...sheet.abilityScores, [key]: value } });
                else
                  change({
                    ...sheet,
                    abilityModifiers: { ...sheet.abilityModifiers, [key]: value },
                  });
              }}
            />
          </label>
        ))}
      </fieldset>
      <label className="max-w-xs">
        Experience points
        <Input
          type="number"
          min={0}
          max={99_999_999}
          step={1}
          required
          defaultValue={sheet.experience}
          onChange={(event) => {
            const value = event.target.valueAsNumber;
            if (Number.isInteger(value)) change({ ...sheet, experience: value });
          }}
        />
      </label>
      {sheet.system === CampaignSystem.Dnd35 ? (
        <fieldset className="grid gap-3 rounded border p-3">
          <legend className="font-heading">Skill ranks</legend>
          <p className="text-sm">You can enter half ranks. For example, 1.5 is one and a half.</p>
          {sheet.skillRankHalves.map((skill, index) => (
            <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_8rem_auto]">
              <label>
                Skill {index + 1} ID
                <Input
                  value={skill.skillId}
                  maxLength={96}
                  required
                  placeholder="climb"
                  onChange={(event) =>
                    change({
                      ...sheet,
                      skillRankHalves: sheet.skillRankHalves.map((entry, i) =>
                        i === index ? { ...entry, skillId: event.target.value } : entry,
                      ),
                    })
                  }
                />
              </label>
              <label>
                Rank {index + 1}
                <Input
                  type="number"
                  min={0}
                  max={250}
                  step={0.5}
                  key={rankInputs}
                  defaultValue={skill.halves / 2}
                  required
                  onChange={(event) => {
                    const halves = event.target.valueAsNumber * 2;
                    if (Number.isInteger(halves))
                      change({
                        ...sheet,
                        skillRankHalves: sheet.skillRankHalves.map((entry, i) =>
                          i === index ? { ...entry, halves } : entry,
                        ),
                      });
                  }}
                />
              </label>
              <Button
                type="button"
                variant="outline"
                aria-label={"Remove skill " + (index + 1)}
                onClick={() => {
                  setRankInputs((value) => value + 1);
                  change({
                    ...sheet,
                    skillRankHalves: sheet.skillRankHalves.filter((_, i) => i !== index),
                  });
                }}
              >
                Remove
              </Button>
            </div>
          ))}
          <Button
            type="button"
            className="w-fit"
            variant="outline"
            disabled={sheet.skillRankHalves.length >= 128}
            onClick={() =>
              change({
                ...sheet,
                skillRankHalves: [...sheet.skillRankHalves, { skillId: "", halves: 0 }],
              })
            }
          >
            Add skill rank
          </Button>
        </fieldset>
      ) : (
        <>
          <fieldset className="grid gap-2 rounded border p-3 sm:grid-cols-2">
            <legend className="font-heading">Ancestry and heritage</legend>
            <label>
              Ancestry ID
              <Input
                maxLength={96}
                value={sheet.ancestryId ?? ""}
                onChange={(event) => change({ ...sheet, ancestryId: event.target.value || null })}
              />
            </label>
            <label>
              Heritage ID
              <Input
                maxLength={96}
                value={sheet.heritageId ?? ""}
                onChange={(event) => change({ ...sheet, heritageId: event.target.value || null })}
              />
            </label>
          </fieldset>
          <fieldset className="grid gap-3 rounded border p-3">
            <legend className="font-heading">Proficiencies</legend>
            {sheet.proficiencies.map((skill, index) => (
              <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_10rem_auto]">
                <label>
                  Skill {index + 1} ID
                  <Input
                    maxLength={96}
                    required
                    placeholder="acrobatics"
                    value={skill.skillId}
                    onChange={(event) =>
                      change({
                        ...sheet,
                        proficiencies: sheet.proficiencies.map((entry, i) =>
                          i === index ? { ...entry, skillId: event.target.value } : entry,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  <span id={"proficiency-rank-" + index}>Proficiency {index + 1}</span>
                  <select
                    className="shell-select block"
                    aria-labelledby={"proficiency-rank-" + index}
                    value={skill.rank}
                    onChange={(event) => {
                      const rank = ranks.safeParse(event.target.value);
                      if (rank.success)
                        change({
                          ...sheet,
                          proficiencies: sheet.proficiencies.map((entry, i) =>
                            i === index ? { ...entry, rank: rank.data } : entry,
                          ),
                        });
                    }}
                  >
                    {ranks.options.map((rank) => (
                      <option value={rank} key={rank}>
                        {rank}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  aria-label={"Remove proficiency " + (index + 1)}
                  onClick={() =>
                    change({
                      ...sheet,
                      proficiencies: sheet.proficiencies.filter((_, i) => i !== index),
                    })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            <Button
              type="button"
              className="w-fit"
              variant="outline"
              disabled={sheet.proficiencies.length >= 128}
              onClick={() =>
                change({
                  ...sheet,
                  proficiencies: [...sheet.proficiencies, { skillId: "", rank: "untrained" }],
                })
              }
            >
              Add proficiency
            </Button>
          </fieldset>
        </>
      )}
    </>
  );
}

function CharacterSheetEditor({
  campaignId,
  characterId,
  call,
  proof,
}: {
  campaignId: string;
  characterId: string;
  call: CampaignPreviewCall;
  proof: () => Promise<string | null>;
}) {
  const [draft, setDraft] = useState<CharacterSheet>();
  const [revision, setRevision] = useState(0);
  const [load, setLoad] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Loading character sheet…");
  const submitLock = useRef(false);
  const editing = useRef(false);
  const [remoteChange, setRemoteChange] = useState(false);
  const onSyncChanged = useCallback(() => {
    if (editing.current || submitLock.current) {
      setRemoteChange(true);
      return;
    }
    setLoad((value) => value + 1);
  }, []);
  const checkSync = useCampaignSync(call, campaignId, characterId, onSyncChanged);

  useEffect(() => {
    const controller = new AbortController();
    void call("characters.sheet", { campaignId, characterId }, { signal: controller.signal })
      .then((raw) => {
        if (controller.signal.aborted) return;
        if (editing.current || submitLock.current) {
          setRemoteChange(true);
          return;
        }
        const data = readShape.safeParse(raw);
        if (!data.success) {
          setDraft(undefined);
          setNotice("No compatible sheet is saved for this character.");
          return;
        }
        setDraft(data.data.sheet);
        setRevision(data.data.revision);
        setRemoteChange(false);
        setNotice((prior) => (prior === "Loading character sheet…" ? "" : prior));
      })
      .catch(() => {
        if (!controller.signal.aborted && !editing.current && !submitLock.current) {
          setDraft(undefined);
          setNotice("Couldn’t load the sheet. Check your sign-in and try again.");
        }
      });
    return () => controller.abort();
  }, [campaignId, characterId, call, load]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || submitLock.current) return;
    const checked = characterSheetSchema.safeParse(draft);
    if (!checked.success) {
      setNotice("Check the values and use each skill ID only once.");
      return;
    }
    submitLock.current = true;
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      const response = saveShape.parse(
        await call(
          "characters.saveSheet",
          { campaignId, characterId, revision, sheet: checked.data },
          { write: true, csrf },
        ),
      );
      editing.current = false;
      setRemoteChange(false);
      setDraft(response.sheet);
      setRevision(response.revision);
      setNotice("Character sheet saved.");
    } catch {
      setNotice(
        "Couldn’t save. If the sheet changed in another tab, reload the latest version before retrying.",
      );
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-3 rounded border p-3" aria-label="Character sheet">
      {draft && (
        <h4 className="font-heading text-lg">
          {builtInRulesets[draft.system].label} character sheet
        </h4>
      )}
      {draft && (
        <form
          onSubmit={(event) => void save(event)}
          onChangeCapture={() => {
            editing.current = true;
          }}
          className="grid gap-3"
        >
          <fieldset className="grid gap-3" disabled={busy}>
            <SheetFields
              key={revision}
              sheet={draft}
              change={(next) => {
                editing.current = true;
                setDraft(next);
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Save character sheet</Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (editing.current && !window.confirm("Discard unsaved character sheet edits?"))
                    return;
                  editing.current = false;
                  setDraft(undefined);
                  setNotice("Loading character sheet…");
                  setLoad((value) => value + 1);
                }}
              >
                Reload character sheet
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      {remoteChange && (
        <p role="status">A newer character sheet is available. Your edits are unchanged.</p>
      )}
      <Button type="button" variant="outline" className="w-fit" onClick={checkSync}>
        Check for character updates
      </Button>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

export function CampaignSheetPreview({
  campaignId,
  characterId,
  call,
  proof,
  onCreated,
}: {
  campaignId: string;
  characterId: string;
  call: CampaignPreviewCall;
  proof: () => Promise<string | null>;
  onCreated: (id: string) => void;
}) {
  const [pin, setPin] = useState<z.infer<typeof pinShape>>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const submitLock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    void call("campaigns.ruleset", { campaignId }, { signal: controller.signal })
      .then((raw) => {
        if (controller.signal.aborted) return;
        const data = pinShape.safeParse(raw);
        setPin(data.success ? data.data : undefined);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPin(undefined);
      });
    return () => controller.abort();
  }, [call, campaignId]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pin || submitLock.current) return;
    const form = event.currentTarget;
    const draft = newCharacterSchema.safeParse({ name: new FormData(form).get("characterName") });
    if (!draft.success) {
      setNotice("Enter a character name.");
      return;
    }
    submitLock.current = true;
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      const result = z
        .object({ id: z.uuid() })
        .parse(
          await call("characters.create", { campaignId, ...draft.data }, { write: true, csrf }),
        );
      form.reset();
      setNotice("Character created.");
      onCreated(result.id);
    } catch {
      setNotice("Couldn’t create the character. Check your campaign access.");
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }
  if (!pin) return null;
  return (
    <section
      id="campaign-character-sheets"
      aria-label="Character sheets"
      className="grid gap-3 rounded border p-3"
    >
      <h3 className="font-heading text-lg">Character sheets</h3>
      <p className="text-sm">
        Campaign system: {builtInRulesets[pin.system].label}. The preview saves these fields; full
        rules and catalog choices aren’t connected yet.
      </p>
      <details>
        <summary className="cursor-pointer">Create a character</summary>
        <form className="mt-2 grid gap-2 sm:max-w-sm" onSubmit={(event) => void add(event)}>
          <label>
            Character name <Input name="characterName" required maxLength={100} />
          </label>
          <Button className="w-fit" type="submit" disabled={busy}>
            Create character
          </Button>
        </form>
      </details>
      {notice && <p role="status">{notice}</p>}
      {characterId ? (
        <CharacterSheetEditor
          key={characterId}
          campaignId={campaignId}
          characterId={characterId}
          call={call}
          proof={proof}
        />
      ) : (
        <p>Choose one of your characters above to open their sheet.</p>
      )}
    </section>
  );
}
