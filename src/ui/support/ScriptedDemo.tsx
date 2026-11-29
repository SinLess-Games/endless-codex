import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { chooseDemo, demoScenes, previewRoll } from "@/ui/adventure/gameplay-model";
import { isFeatureEnabled, type FeatureFlagState } from "@/shared/schemas/feature-flags";

function Demo() {
  const [scene, setScene] = useState(0);
  const [roll, setRoll] = useState<number | null>(null);
  const current = demoScenes[scene];
  return (
    <DesignSurface surface="refined" className="min-h-screen p-4 sm:p-8">
      <main className="mx-auto grid max-w-3xl gap-4">
        <p className="rounded-md border bg-card p-3">
          Original scripted local preview. No AI, live ruleset, purchase, account, analytics or
          saved session. Reload resets the demo.
        </p>
        <h1 className="font-heading text-3xl">The Lantern Gate: scripted demo</h1>
        <div className="grid gap-2 sm:grid-cols-2">
          <section className="rounded-md border bg-card p-4">
            <h2 className="font-semibold">Preset character</h2>
            <p>Lantern traveler · original fictional character</p>
          </section>
          <section className="rounded-md border bg-card p-4">
            <h2 className="font-semibold">Example inventory</h2>
            <p>Lantern, travel cloak, blank map</p>
          </section>
        </div>
        <section className="grid gap-3 rounded-lg border bg-card p-5">
          <h2 className="font-heading text-xl">{current.title}</h2>
          <p className="font-narrative">{current.text}</p>
          {current.choices.map((choice, i) => (
            <Button
              key={choice.label}
              variant="outline"
              onClick={() => setScene(chooseDemo(scene, i))}
            >
              {choice.label}
            </Button>
          ))}
          {!current.choices.length && <p role="status">Scripted adventure complete.</p>}
        </section>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setRoll(previewRoll({ count: 1, sides: 20 }, Math.random)[0])}>
            Roll example d20
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setScene(0);
              setRoll(null);
            }}
          >
            Restart demo
          </Button>
        </div>
        {roll !== null && (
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
}: {
  flag: FeatureFlagState | null;
  capabilityAvailable: boolean;
}) {
  if (flag?.key !== "scriptedDemo" || !isFeatureEnabled(flag, capabilityAvailable))
    return (
      <main>
        <h1>Scripted demo</h1>
        <p>Demo is unavailable.</p>
      </main>
    );
  return <Demo />;
}
