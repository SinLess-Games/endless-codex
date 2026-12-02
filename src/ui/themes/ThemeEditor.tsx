import { useEffect, useState, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { DesignSurface } from "@/ui/design/DesignSurface";
import {
  MAX_THEME_DOCUMENT_CHARS,
  MAX_THEMES,
  personalThemeSchema,
  parseThemeDocument,
  type PersonalTheme,
  type ThemeLibrary,
  type ThemeAccessibility,
} from "@/shared/schemas/personal-theme";
import { isFeatureEnabled, type FeatureFlagState } from "@/shared/schemas/feature-flags";
import { builtInThemes, defaultThemeId } from "./theme-engine";
import {
  addTheme,
  deleteTheme,
  loadLibrary,
  resolveTheme,
  saveLibrary,
  updateTheme,
  defaultLibrary,
} from "./theme-library";
import { normalizeThemeImage, readThemeImage } from "./theme-images";
import { PersonalThemeSurface } from "./PersonalThemeSurface";

function Field({ name, children }: { name: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1 text-sm font-medium">
      {name}
      {children}
    </label>
  );
}
const selectStyle = "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-2";
function Range({
  name,
  value,
  min,
  max,
  onChange,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <Field name={name}>
      <span className="text-muted-foreground">{value}</span>
      <input
        aria-label={name}
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-primary"
      />
    </Field>
  );
}
function PlayerSample({ theme, access }: { theme: PersonalTheme; access: ThemeAccessibility }) {
  return (
    <PersonalThemeSurface
      theme={theme}
      access={access}
      className="grid gap-4"
      data-testid="theme-preview"
    >
      <Card>
        <CardHeader>
          <CardTitle className="theme-sample-heading">Your next adventure</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="theme-sample-copy text-card-foreground">
            Campaign library · Character roster
          </p>
          <p className="theme-sample-copy font-narrative text-card-foreground">
            Beyond the moonlit gates, a new story awaits.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="celestial" asChild>
              <a href="#theme-example" onClick={(e) => e.preventDefault()}>
                Sample action
              </a>
            </Button>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">Preview dialog</Button>
              </DialogTrigger>
              <DialogContent
                heading="Themed dialog"
                description="Portal uses the same personal theme."
              />
            </Dialog>
          </div>
        </CardContent>
      </Card>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border bg-card p-3 text-card-foreground">Characters</div>
        <div className="rounded-md border bg-card p-3 text-card-foreground">Journal</div>
      </div>
    </PersonalThemeSurface>
  );
}
function Editor({
  embedded = false,
  onLibraryChange,
}: {
  embedded?: boolean;
  onLibraryChange?: (library: ThemeLibrary) => void;
}) {
  const [initial] = useState(() => {
    try {
      return loadLibrary(window.localStorage);
    } catch {
      return { library: defaultLibrary(), warning: "Local storage unavailable." };
    }
  });
  const [library, setLibrary] = useState(initial.library);
  const [systemLight, setSystemLight] = useState(
    () => window.matchMedia("(prefers-color-scheme: light)").matches,
  );
  const [draft, setDraft] = useState(() =>
    structuredClone(resolveTheme(initial.library, systemLight)),
  );
  const [message, setMessage] = useState(initial.warning);
  const [busy, setBusy] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const activeCustom = library.custom.some((entry) => entry.id === library.activeId);
  const valid = personalThemeSchema.safeParse(draft);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const change = () => setSystemLight(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  const preview =
    library.activeId === "system"
      ? resolveTheme(library, systemLight)
      : valid.success
        ? valid.data
        : resolveTheme(library, systemLight);
  const currentDraft = library.activeId === "system" ? preview : draft;
  function commit(next: ThemeLibrary, notice: string) {
    try {
      saveLibrary(window.localStorage, next);
      setLibrary(next);
      onLibraryChange?.(next);
      setMessage(notice);
      return true;
    } catch {
      setMessage("Could not save preferences. Existing saved themes were preserved.");
      return false;
    }
  }
  function select(id: string) {
    const next = { ...library, activeId: id };
    if (commit(next, "Selected theme.")) {
      setDraft(structuredClone(resolveTheme(next, systemLight)));
      setDeletePending(false);
    }
  }
  function change(next: PersonalTheme) {
    setDraft(next);
    setMessage("");
  }
  function store(asNew: boolean) {
    if (!valid.success) return;
    try {
      const value = asNew
        ? {
            ...valid.data,
            name: activeCustom ? valid.data.name.slice(0, 52) + " copy" : valid.data.name,
          }
        : valid.data;
      const next = asNew
        ? addTheme(library, "custom-" + crypto.randomUUID(), value)
        : updateTheme(library, library.activeId, value);
      if (commit(next, "Theme saved on this device."))
        setDraft(structuredClone(resolveTheme(next, systemLight)));
    } catch {
      setMessage("Theme library is full or the theme is invalid.");
    }
  }
  async function importFile(file: File) {
    setBusy(true);
    try {
      if (file.size > MAX_THEME_DOCUMENT_CHARS) throw new Error();
      const value = parseThemeDocument(await file.text());
      if (value.background.image)
        value.background.image = await normalizeThemeImage(value.background.image);
      const next = addTheme(library, "custom-" + crypto.randomUUID(), value);
      if (commit(next, "Theme imported on this device.")) setDraft(structuredClone(value));
    } catch {
      setMessage("Import rejected: unsupported, invalid, oversized theme or full library.");
    } finally {
      setBusy(false);
      if (importRef.current) importRef.current.value = "";
    }
  }
  async function upload(file: File) {
    setBusy(true);
    try {
      const image = await readThemeImage(file);
      setDraft((current) => ({
        ...current,
        background: { ...current.background, mode: "image", image },
      }));
      setMessage("Background decoded and sanitized.");
    } catch {
      setMessage("Image rejected. Use a valid PNG within 384 KiB and 1600 × 1600 pixels.");
    } finally {
      setBusy(false);
      if (imageRef.current) imageRef.current.value = "";
    }
  }
  function exportTheme() {
    if (!valid.success) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(preview, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "endless-codex-theme.json";
    a.click();
    // Keep the blob alive until the browser has consumed the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const editable = library.activeId !== "system";
  const Container = embedded ? "div" : "main";
  const Heading = embedded ? "h2" : "h1";
  return (
    <DesignSurface
      surface="refined"
      className={embedded ? "min-w-0" : "min-h-screen bg-background text-foreground p-4 sm:p-8"}
    >
      <Container className="mx-auto max-w-7xl space-y-5">
        <header className="space-y-2">
          <Heading className="font-heading text-2xl font-semibold">Personal themes</Heading>
          <p className="text-muted-foreground">
            Local player appearance preview. No account or gameplay data is stored.
          </p>
        </header>
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-4">
            <fieldset disabled={busy} className="grid min-w-0 gap-3 rounded-xl border bg-card p-4">
              <legend className="px-1 font-semibold">Theme library</legend>
              <Field name="Selected theme">
                <select
                  className={selectStyle}
                  value={library.activeId}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="system">Follow system appearance</option>
                  {Object.entries(builtInThemes).map(([id, t]) => (
                    <option key={id} value={id}>
                      {t.name}
                    </option>
                  ))}
                  {library.custom.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.theme.name}
                    </option>
                  ))}
                </select>
              </Field>
              <p className="text-sm text-muted-foreground">
                Built-ins are immutable. Edit a draft, then save as a new theme. Selecting another
                theme discards unsaved changes.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={!valid.success || !editable || library.custom.length >= MAX_THEMES}
                  onClick={() => store(true)}
                >
                  {activeCustom ? "Duplicate theme" : "Save as new theme"}
                </Button>
                <Button
                  variant="outline"
                  disabled={!activeCustom || !valid.success}
                  onClick={() => store(false)}
                >
                  Save changes
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setDraft(structuredClone(resolveTheme(library, systemLight)));
                    setMessage("Unsaved edits reset.");
                  }}
                >
                  Reset edits
                </Button>
                <Button
                  variant="outline"
                  disabled={!activeCustom}
                  onClick={() => setDeletePending(true)}
                >
                  Delete theme
                </Button>
              </div>
              {deletePending && (
                <div className="grid gap-2 rounded-md border p-3">
                  <p>Delete this custom theme from this device?</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="destructive"
                      onClick={() => {
                        const next = deleteTheme(library, library.activeId);
                        if (commit(next, "Theme deleted.")) {
                          setDraft(structuredClone(resolveTheme(next, systemLight)));
                          setDeletePending(false);
                        }
                      }}
                    >
                      Confirm deletion
                    </Button>
                    <Button variant="outline" onClick={() => setDeletePending(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() => importRef.current?.click()}
                  disabled={library.custom.length >= MAX_THEMES}
                >
                  Import JSON
                </Button>
                <input
                  ref={importRef}
                  type="file"
                  accept=".json,application/json"
                  aria-label="Import theme file"
                  hidden
                  onChange={(e) => {
                    if (e.target.files?.[0]) void importFile(e.target.files[0]);
                  }}
                />
                <Button variant="outline" disabled={!valid.success} onClick={exportTheme}>
                  Export JSON
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                {library.custom.length} / {MAX_THEMES} custom themes
              </p>
            </fieldset>
            <fieldset
              disabled={!editable || busy}
              className="grid min-w-0 gap-3 rounded-xl border bg-card p-4"
            >
              <legend className="px-1 font-semibold">Appearance</legend>
              <Field name="Theme name">
                <Input
                  value={currentDraft.name}
                  maxLength={60}
                  onChange={(e) => change({ ...draft, name: e.target.value })}
                />
              </Field>
              <Field name="Color scheme">
                <select
                  className={selectStyle}
                  value={currentDraft.scheme}
                  onChange={(e) =>
                    change({ ...draft, scheme: e.target.value as PersonalTheme["scheme"] })
                  }
                >
                  <option value="dark">Dark</option>
                  <option value="light">Light</option>
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                {Object.entries(currentDraft.colors).map(([key, value]) => (
                  <Field key={key} name={key}>
                    <input
                      aria-label={key + " color"}
                      type="color"
                      value={value}
                      className="h-11 w-full rounded-md border border-input bg-background"
                      onChange={(e) =>
                        change({ ...draft, colors: { ...draft.colors, [key]: e.target.value } })
                      }
                    />
                    <span className="font-mono text-xs">{value}</span>
                  </Field>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">
                Text, control and focus colors are adjusted for contrast when needed.
              </p>
            </fieldset>
            <fieldset
              disabled={!editable || busy}
              className="grid min-w-0 gap-3 rounded-xl border bg-card p-4"
            >
              <legend className="px-1 font-semibold">Typography</legend>
              {(["body", "heading", "narrative"] as const).map((key) => (
                <div key={key} className="grid gap-2">
                  <Field name={key + " font"}>
                    <select
                      className={selectStyle}
                      value={currentDraft.typography[key].preset}
                      onChange={(e) =>
                        change({
                          ...draft,
                          typography: {
                            ...draft.typography,
                            [key]: {
                              preset: e.target
                                .value as PersonalTheme["typography"]["body"]["preset"],
                              localName: e.target.value === "local" ? "Arial" : "",
                            },
                          },
                        })
                      }
                    >
                      {["inter", "serif", "mono", "system", "local"].map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {currentDraft.typography[key].preset === "local" && (
                    <Field name={key + " installed font name"}>
                      <Input
                        value={currentDraft.typography[key].localName}
                        maxLength={64}
                        onChange={(e) =>
                          change({
                            ...draft,
                            typography: {
                              ...draft.typography,
                              [key]: { ...draft.typography[key], localName: e.target.value },
                            },
                          })
                        }
                      />
                    </Field>
                  )}
                </div>
              ))}
              <Range
                name="Theme text size (%)"
                min={90}
                max={150}
                value={currentDraft.typography.scale}
                onChange={(scale) =>
                  change({ ...draft, typography: { ...draft.typography, scale } })
                }
              />
              <p className="text-sm text-muted-foreground">
                Use bundled presets or a locally installed font. Missing fonts fall back to system
                fonts; no remote font fetching.
              </p>
            </fieldset>
          </div>
          <div className="min-w-0 space-y-4">
            <section className="grid gap-2">
              <h2 className="font-heading text-xl font-semibold">Live preview</h2>
              <PlayerSample theme={preview} access={library.accessibility} />
              {!valid.success && (
                <p role="alert">Invalid draft. Showing the last saved theme until corrected.</p>
              )}
            </section>
            <fieldset
              disabled={!editable || busy}
              className="grid min-w-0 gap-3 rounded-xl border bg-card p-4"
            >
              <legend className="px-1 font-semibold">Background</legend>
              <Field name="Background style">
                <select
                  className={selectStyle}
                  value={currentDraft.background.mode}
                  onChange={(e) =>
                    change({
                      ...draft,
                      background: {
                        ...draft.background,
                        mode: e.target.value as PersonalTheme["background"]["mode"],
                      },
                    })
                  }
                >
                  <option value="solid">Solid</option>
                  <option value="gradient">Gradient</option>
                  <option value="image" disabled={!currentDraft.background.image}>
                    Image
                  </option>
                </select>
              </Field>
              <Field name="Gradient color">
                <input
                  aria-label="Gradient color"
                  type="color"
                  className="h-11 w-full"
                  value={currentDraft.background.color}
                  onChange={(e) =>
                    change({ ...draft, background: { ...draft.background, color: e.target.value } })
                  }
                />
              </Field>
              <Range
                name="Gradient angle"
                min={0}
                max={360}
                value={currentDraft.background.angle}
                onChange={(angle) =>
                  change({ ...draft, background: { ...draft.background, angle } })
                }
              />
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => imageRef.current?.click()}>
                  Upload PNG
                </Button>
                <input
                  ref={imageRef}
                  type="file"
                  accept="image/png"
                  aria-label="Background image file"
                  hidden
                  onChange={(e) => {
                    if (e.target.files?.[0]) void upload(e.target.files[0]);
                  }}
                />
                <Button
                  variant="outline"
                  disabled={!currentDraft.background.image}
                  onClick={() =>
                    change({
                      ...draft,
                      background: { ...draft.background, image: null, mode: "solid" },
                    })
                  }
                >
                  Remove image
                </Button>
              </div>
              <Range
                name="Background opacity (%)"
                min={0}
                max={100}
                value={currentDraft.background.opacity}
                onChange={(opacity) =>
                  change({ ...draft, background: { ...draft.background, opacity } })
                }
              />
              <Range
                name="Background blur (px)"
                min={0}
                max={12}
                value={currentDraft.background.blur}
                onChange={(blur) => change({ ...draft, background: { ...draft.background, blur } })}
              />
              <Field name="Image position">
                <select
                  className={selectStyle}
                  value={currentDraft.background.position}
                  onChange={(e) =>
                    change({
                      ...draft,
                      background: {
                        ...draft.background,
                        position: e.target.value as PersonalTheme["background"]["position"],
                      },
                    })
                  }
                >
                  {["center", "top", "bottom"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
            </fieldset>
            <fieldset
              disabled={!editable || busy}
              className="grid min-w-0 gap-3 rounded-xl border bg-card p-4"
            >
              <legend className="px-1 font-semibold">Effects and density</legend>
              {(
                [
                  ["radius", "Corner radius (px)", 0, 24],
                  ["glow", "Glow (%)", 0, 100],
                  ["shadow", "Shadow (%)", 0, 100],
                  ["density", "Spacing (%)", 75, 150],
                  ["border", "Border width (px)", 1, 3],
                  ["panelOpacity", "Panel tint (%)", 60, 100],
                ] as const
              ).map(([key, name, min, max]) => (
                <Range
                  key={key}
                  name={name}
                  min={min}
                  max={max}
                  value={currentDraft.effects[key]}
                  onChange={(v) => change({ ...draft, effects: { ...draft.effects, [key]: v } })}
                />
              ))}
            </fieldset>
            <fieldset disabled={busy} className="grid min-w-0 gap-3 rounded-xl border bg-card p-4">
              <legend className="px-1 font-semibold">Accessibility overrides</legend>
              {(
                [
                  ["highContrast", "High contrast borders"],
                  ["reducedMotion", "Reduced motion"],
                  ["lowStimulation", "Low stimulation"],
                ] as const
              ).map(([key, name]) => (
                <label key={key} className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    className="size-5 accent-primary"
                    checked={library.accessibility[key]}
                    onChange={(e) =>
                      commit(
                        {
                          ...library,
                          accessibility: { ...library.accessibility, [key]: e.target.checked },
                        },
                        "Accessibility preferences saved.",
                      )
                    }
                  />
                  {name}
                </label>
              ))}
              <Range
                name="Accessibility text size (%)"
                min={100}
                max={200}
                value={library.accessibility.textScale}
                onChange={(textScale) =>
                  commit(
                    { ...library, accessibility: { ...library.accessibility, textScale } },
                    "Accessibility preferences saved.",
                  )
                }
              />
              <Button
                variant="outline"
                onClick={() =>
                  commit(
                    {
                      ...library,
                      activeId: defaultThemeId,
                      accessibility: defaultLibrary().accessibility,
                    },
                    "Default accessibility and theme selection restored.",
                  ) && setDraft(structuredClone(builtInThemes[defaultThemeId]))
                }
              >
                Restore default appearance
              </Button>
            </fieldset>
          </div>
        </div>
        <p role="status" className="rounded-md border bg-card p-3">
          {busy ? "Processing local file…" : message || "Changes are previewed until saved."}
        </p>
      </Container>
    </DesignSurface>
  );
}

export function ThemeEditor({
  flag,
  capabilityAvailable,
  embedded,
  onLibraryChange,
}: {
  flag: FeatureFlagState | null;
  capabilityAvailable: boolean;
  embedded?: boolean;
  onLibraryChange?: (library: ThemeLibrary) => void;
}) {
  if (flag?.key !== "themeEditor" || !isFeatureEnabled(flag, capabilityAvailable))
    return (
      <section>
        {embedded ? <h2>Personal themes</h2> : <h1>Personal themes</h1>}
        <p>Theme editor is unavailable.</p>
      </section>
    );
  return <Editor embedded={embedded} onLibraryChange={onLibraryChange} />;
}
