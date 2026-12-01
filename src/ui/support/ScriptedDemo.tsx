import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { chooseDemo, demoScenes, previewRoll } from "@/ui/adventure/gameplay-model";
import { isFeatureEnabled, type FeatureFlagState } from "@/shared/schemas/feature-flags";
import { previewEnabled } from "./support-model";

const characters = ["Lantern traveler", "Archive scout", "Garden keeper"] as const;
const items = ["Lantern", "Travel cloak", "Blank map"] as const;
const encounterSteps = [
  "A stone sentinel blocks the path.",
  "You offer a peaceful greeting. The sentinel considers your words.",
  "The sentinel steps aside. Example encounter complete.",
] as const;

function Demo({ flags }: { flags: readonly FeatureFlagState[] }) {
  const enabled = (key: Parameters<typeof previewEnabled>[1]) => previewEnabled(flags, key);
  const [scene, setScene] = useState(0);
  const [roll, setRoll] = useState<number | null>(null);
  const [character, setCharacter] = useState<(typeof characters)[number]>(characters[0]);
  const [inspected, setInspected] = useState<(typeof items)[number] | null>(null);
  const [encounter, setEncounter] = useState(0);
  const [scheme, setScheme] = useState<"dark" | "light">("dark");
  const [layout, setLayout] = useState("split");
  const heading = useRef<HTMLHeadingElement>(null);
  const current = demoScenes[scene];
  function go(next: number) {
    setScene(next);
    requestAnimationFrame(() => heading.current?.focus());
  }
  return (
    <DesignSurface
      surface="refined"
      scheme={enabled("demoAppearance") ? scheme : "dark"}
      className="min-h-screen p-4 sm:p-8"
    >
      <main className="mx-auto grid max-w-3xl gap-4">
        <p className="rounded-md border bg-card p-3">
          Original scripted local preview. No AI, live ruleset, purchase, account, analytics or
          saved session. Reload resets the demo.
        </p>
        <h1 className="font-heading text-3xl">The Lantern Gate: scripted demo</h1>
        {(enabled("demoAppearance") || enabled("demoLayouts")) && (
          <div className="flex flex-wrap items-end gap-3">
            {enabled("demoAppearance") && (
              <Button
                variant="outline"
                onClick={() => setScheme(scheme === "dark" ? "light" : "dark")}
              >
                Demo {scheme === "dark" ? "light" : "dark"} appearance
              </Button>
            )}
            {enabled("demoLayouts") && (
              <label className="grid gap-1">
                Demo panel layout
                <select
                  className="min-h-11 rounded border bg-background p-2"
                  value={layout}
                  onChange={(e) => setLayout(e.target.value)}
                >
                  <option value="split">Split panels</option>
                  <option value="stacked">Stacked panels</option>
                </select>
              </label>
            )}
          </div>
        )}
        {(enabled("demoCharacters") || enabled("demoInventory")) && (
          <div
            className={
              enabled("demoLayouts") && layout === "split"
                ? "grid gap-2 sm:grid-cols-2"
                : "grid gap-2"
            }
          >
            {enabled("demoCharacters") && (
              <section className="rounded-md border bg-card p-4 grid gap-2">
                <h2 className="font-semibold">Preset character</h2>
                <label className="grid gap-1">
                  Choose preset character
                  <select
                    className="min-h-11 rounded border bg-background p-2"
                    value={character}
                    onChange={(e) => {
                      const next = characters.find((item) => item === e.target.value);
                      if (next) setCharacter(next);
                    }}
                  >
                    {characters.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
                <p>
                  Original fictional character: {character}. No ruleset statistics or permanent
                  character record.
                </p>
              </section>
            )}
            {enabled("demoInventory") && (
              <section className="rounded-md border bg-card p-4 grid gap-2">
                <h2 className="font-semibold">Example inventory</h2>
                <div className="flex flex-wrap gap-2">
                  {items.map((item) => (
                    <Button
                      key={item}
                      variant="outline"
                      aria-pressed={inspected === item}
                      onClick={() => setInspected(item)}
                    >
                      {item}
                    </Button>
                  ))}
                </div>
                {inspected && <p role="status">Examining {inspected}. Example item only.</p>}
              </section>
            )}
          </div>
        )}
        <section className="grid gap-3 rounded-lg border bg-card p-5">
          <h2 ref={heading} tabIndex={-1} className="font-heading text-xl">
            {current.title}
          </h2>
          <p className="font-narrative">{current.text}</p>
          {current.choices.map((choice, i) => (
            <Button key={choice.label} variant="outline" onClick={() => go(chooseDemo(scene, i))}>
              {choice.label}
            </Button>
          ))}
          {!current.choices.length && <p role="status">Scripted adventure complete.</p>}
        </section>
        {enabled("demoEncounter") && (
          <section className="grid gap-2 rounded-md border bg-card p-4">
            <h2 className="font-semibold">Example encounter</h2>
            <p>Fixed, peaceful demonstration. Not a combat engine or rules outcome.</p>
            <p role="status">{encounterSteps[encounter]}</p>
            <Button
              variant="outline"
              disabled={encounter >= encounterSteps.length - 1}
              onClick={() =>
                setEncounter((value) => Math.min(value + 1, encounterSteps.length - 1))
              }
            >
              Advance example encounter
            </Button>
          </section>
        )}
        <div className="flex flex-wrap gap-2">
          {enabled("demoDice") && (
            <Button onClick={() => setRoll(previewRoll({ count: 1, sides: 20 }, Math.random)[0])}>
              Roll example d20
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              go(0);
              setRoll(null);
              setCharacter(characters[0]);
              setInspected(null);
              setEncounter(0);
              setScheme("dark");
              setLayout("split");
            }}
          >
            Restart demo
          </Button>
        </div>
        {enabled("demoDice") && roll !== null && (
          <p role="status">
            Example roll: {roll}. This does not alter the story or determine a rules outcome.
          </p>
        )}
      </main>
    </DesignSurface>
  );
}
export function ScriptedDemo({
  flag,
  capabilityAvailable,
  flags = [],
}: {
  flag: FeatureFlagState | null;
  capabilityAvailable: boolean;
  flags?: readonly FeatureFlagState[];
}) {
  if (flag?.key !== "scriptedDemo" || !isFeatureEnabled(flag, capabilityAvailable))
    return (
      <main>
        <h1>Scripted demo</h1>
        <p>Demo is unavailable.</p>
      </main>
    );
  return <Demo flags={flags} />;
}
