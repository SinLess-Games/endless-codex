import { Button } from "@/components/ui/button";
import { Field } from "@/ui/adventure/AdventureLibrary";
import {
  defaultThemeAccessibility,
  type ThemeAccessibility,
} from "@/shared/schemas/personal-theme";
import type { PlayerSettings } from "./settings-model";
export function AccessibilitySettings({
  access,
  value,
  onAccess,
  onSave,
}: {
  access: ThemeAccessibility;
  value: PlayerSettings;
  onAccess: (a: ThemeAccessibility) => void;
  onSave: (v: PlayerSettings) => void;
}) {
  return (
    <div className="grid gap-3">
      <p>Accessibility overrides take precedence over theme effects and visual preferences.</p>
      <div className="flex flex-wrap gap-2">
        {[
          ["High contrast", { ...defaultThemeAccessibility, highContrast: true }],
          ["Reading comfort", { ...defaultThemeAccessibility, textScale: 125 }],
          ["Reduced motion", { ...defaultThemeAccessibility, reducedMotion: true }],
          [
            "Low stimulation",
            { ...defaultThemeAccessibility, reducedMotion: true, lowStimulation: true },
          ],
          ["Default accessibility", defaultThemeAccessibility],
        ].map(([label, preset]) => (
          <Button
            key={String(label)}
            variant="outline"
            onClick={() => onAccess(preset as ThemeAccessibility)}
          >
            {String(label)}
          </Button>
        ))}
      </div>
      {(["highContrast", "reducedMotion", "lowStimulation"] as const).map((key) => (
        <label key={key} className="flex min-h-11 gap-2 items-center">
          <input
            type="checkbox"
            checked={access[key]}
            onChange={(e) => onAccess({ ...access, [key]: e.target.checked })}
          />
          {
            {
              highContrast: "High contrast",
              reducedMotion: "Reduced motion",
              lowStimulation: "Low stimulation",
            }[key]
          }
        </label>
      ))}
      <Field label="Player text scale">
        <span>{access.textScale}%</span>
        <input
          type="range"
          min={100}
          max={200}
          value={access.textScale}
          onChange={(e) => onAccess({ ...access, textScale: Number(e.target.value) })}
        />
      </Field>
      <Field label="Narrative reading width">
        <select
          className="shell-select"
          value={value.reading.width}
          onChange={(e) =>
            onSave({
              ...value,
              reading: {
                ...value.reading,
                width: e.target.value as PlayerSettings["reading"]["width"],
              },
            })
          }
        >
          {["standard", "narrow", "wide"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <Field label="Narrative spacing">
        <select
          className="shell-select"
          value={value.reading.spacing}
          onChange={(e) =>
            onSave({
              ...value,
              reading: {
                ...value.reading,
                spacing: e.target.value as PlayerSettings["reading"]["spacing"],
              },
            })
          }
        >
          {["standard", "relaxed"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <Field label="Narrative font">
        <select
          className="shell-select"
          value={value.reading.font}
          onChange={(e) =>
            onSave({
              ...value,
              reading: {
                ...value.reading,
                font: e.target.value as PlayerSettings["reading"]["font"],
              },
            })
          }
        >
          {["theme", "system", "serif", "mono"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          checked={value.reading.captions}
          onChange={(e) =>
            onSave({ ...value, reading: { ...value.reading, captions: e.target.checked } })
          }
        />{" "}
        Prefer captions and transcripts
      </label>
      <p className="font-narrative ec-reading-sample rounded border p-3">
        The lantern glows in the quiet courtyard. This sample follows your reading preferences.
      </p>
    </div>
  );
}
