import { isFeatureEnabled } from "@/shared/schemas/feature-flags";
import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSurface } from "@/ui/design/surface-context";
import { Field } from "./AdventureLibrary";
import { useAdventure } from "./AdventureContext";
import { previewRoll, type DiceInput } from "./gameplay-model";
import { projectDie } from "./dice-geometry";
import "./gameplay-preview.css";

function Die({
  sides,
  value,
  color,
  material,
  animate,
  rollId,
}: {
  sides: number;
  value: number;
  color: string;
  material: string;
  animate: boolean;
  rollId: number;
}) {
  const [frame, setFrame] = useState({ id: 0, angle: 0 });
  useEffect(() => {
    if (!animate) return;
    let handle = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now;
      const elapsed = Math.min(650, now - start);
      setFrame({ id: rollId, angle: (elapsed / 650) * 6.28 });
      if (elapsed < 650) handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [animate, rollId]);
  const angle = animate && frame.id === rollId ? frame.angle : 0;
  return (
    <div className="preview-die" style={{ "--die-color": color } as CSSProperties}>
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        className="w-full"
        data-die-sides={sides === 100 ? 10 : sides}
      >
        {projectDie(sides, angle).map((face, i) => (
          <polygon
            key={i}
            points={face.points}
            fill="var(--die-color)"
            fillOpacity={material === "glass" ? 0.55 : 0.85}
            stroke="currentColor"
            strokeWidth=".9"
            style={{
              filter: material === "metal" ? `brightness(${1 + face.depth * 0.6})` : undefined,
            }}
          />
        ))}
      </svg>
      <span className="preview-die-value">{value}</span>
    </div>
  );
}
export function DicePreview() {
  const [count, setCount] = useState(1);
  const [sides, setSides] = useState<DiceInput["sides"]>(20);
  const [visual, setVisual] = useState("instant");
  const [color, setColor] = useState("#8f65d8");
  const [material, setMaterial] = useState("metal");
  const [result, setResult] = useState<{
    sides: DiceInput["sides"];
    values: number[];
    id: number;
  } | null>(null);
  const { addEntry, diceMotion, flags } = useAdventure();
  const visualEnabled = isFeatureEnabled(flags.find((flag) => flag.key === "dice3d") ?? null, true);
  const showVisual = visualEnabled && visual === "visual";
  const surface = useSurface();
  const [osReduced, setOsReduced] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setOsReduced(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  return (
    <div className="grid min-w-0 gap-2">
      <p>
        Local, non-authoritative dice preview. The 3D mesh is decorative; the recorded result never
        depends on animation.
      </p>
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
      {visualEnabled ? (
        <Field label="Dice appearance">
          <select
            className="shell-select"
            value={visual}
            onChange={(e) => setVisual(e.target.value)}
          >
            <option value="instant">Instant results</option>
            <option value="visual">3D polyhedral dice</option>
          </select>
        </Field>
      ) : (
        <p>3D dice presentation is disabled in this preview. Instant rolls remain available.</p>
      )}
      {showVisual && (
        <>
          <Field label="Dice material">
            <select
              className="shell-select"
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
            >
              <option value="metal">Metal</option>
              <option value="glass">Translucent</option>
              <option value="stone">Stone</option>
            </select>
          </Field>
          <Field label="Dice color">
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          </Field>
        </>
      )}
      <Button
        disabled={!Number.isInteger(count) || count < 1 || count > 10}
        onClick={() => {
          const values = previewRoll({ count, sides }, Math.random);
          setResult((old) => ({ sides, values, id: (old?.id ?? 0) + 1 }));
          addEntry({ kind: "dice", sides, values });
        }}
      >
        Roll preview dice
      </Button>
      {result && (
        <div role="status" className="grid gap-2">
          {showVisual && (
            <div className="flex flex-wrap gap-1" aria-hidden="true">
              {result.values.flatMap((v, i) =>
                result.sides === 100
                  ? [
                      <Die
                        key={i + "t"}
                        sides={10}
                        value={v === 100 ? 0 : Math.floor(v / 10) * 10}
                        color={color}
                        material={material}
                        animate={diceMotion && !surface.reducedMotion && !osReduced}
                        rollId={result.id}
                      />,
                      <Die
                        key={i + "u"}
                        sides={10}
                        value={v % 10}
                        color={color}
                        material={material}
                        animate={diceMotion && !surface.reducedMotion && !osReduced}
                        rollId={result.id}
                      />,
                    ]
                  : [
                      <Die
                        key={i}
                        sides={result.sides}
                        value={v}
                        color={color}
                        material={material}
                        animate={diceMotion && !surface.reducedMotion && !osReduced}
                        rollId={result.id}
                      />,
                    ],
              )}
            </div>
          )}
          <p>
            Rolls: {result.values.join(", ")} (d{result.sides})
          </p>
          <p>Total: {result.values.reduce((a, b) => a + b, 0)}</p>
        </div>
      )}
    </div>
  );
}
