import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/ui/adventure/AdventureLibrary";
import {
  audioChannels,
  contentTopics,
  defaultSettings,
  mediaPreset,
  translate,
  type PlayerSettings,
} from "./settings-model";
const descriptions = {
  general: "language English direction RTL",
  appearance: "theme colors fonts image accessibility contrast text motion",
  workspace: "onboarding shortcuts navigation workspace hints",
  audio: "music ambience UI combat narration microphone volume mute",
  media: "text cinematic balanced graphics animation portraits image adaptive",
  ai: "AI transparency model routing content boundaries gameplay",
  account: "account subscription profile credits cosmetics",
  privacy: "security consent training analytics data deletion devices",
  notifications: "notifications events preferences",
  about: "version about help",
} as const;
type Category = keyof typeof descriptions;
export function SettingsCenter({
  value,
  onSave,
  appearance,
  workspace,
  account,
}: {
  value: PlayerSettings;
  onSave: (v: PlayerSettings) => void;
  appearance: ReactNode;
  workspace: ReactNode;
  account: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [reset, setReset] = useState(false);
  function visible(key: Category) {
    return (translate(key) + " " + descriptions[key])
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  }
  function section(key: Category, children: ReactNode) {
    return visible(key) ? (
      <section className="shell-panel grid gap-3" aria-label={translate(key)}>
        <h2 className="shell-section-title">{translate(key)}</h2>
        {children}
      </section>
    ) : null;
  }
  return (
    <div className="grid gap-4 min-w-0">
      <Field label={translate("search")}>
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Themes, volume, privacy…"
        />
      </Field>
      {!(Object.keys(descriptions) as Category[]).some(visible) && <p>No matching settings.</p>}
      {section(
        "general",
        <>
          <p>
            English is the initial interface language. Other translations are not available yet.
          </p>
          <Field label="Reading direction">
            <select
              className="shell-select"
              value={value.direction}
              onChange={(e) =>
                onSave({ ...value, direction: e.target.value as PlayerSettings["direction"] })
              }
            >
              <option value="ltr">Left to right</option>
              <option value="rtl">Right to left preview</option>
            </select>
          </Field>
        </>,
      )}
      {visible("appearance") && appearance}
      {visible("workspace") && workspace}
      {section(
        "audio",
        <>
          <p>Saved audio preferences only. No audio plays and the microphone is not requested.</p>
          {audioChannels.map((channel) => (
            <Field
              key={channel}
              label={channel === "micGain" ? "Microphone gain" : channel + " volume"}
            >
              <span>{value.audio[channel]}%</span>
              <input
                type="range"
                min={0}
                max={100}
                value={value.audio[channel]}
                onChange={(e) =>
                  onSave({ ...value, audio: { ...value.audio, [channel]: Number(e.target.value) } })
                }
              />
            </Field>
          ))}
        </>,
      )}
      {section(
        "media",
        <>
          <Field label="Media preset">
            <select
              className="shell-select"
              value={value.media}
              onChange={(e) =>
                onSave(mediaPreset(value, e.target.value as PlayerSettings["media"]))
              }
            >
              {["text", "balanced", "cinematic", "custom"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          {(["images", "animations", "narration"] as const).map((key) => (
            <label className="flex min-h-11 items-center gap-2" key={key}>
              <input
                type="checkbox"
                checked={value[key]}
                disabled={value.media !== "custom"}
                onChange={(e) => onSave({ ...value, [key]: e.target.checked })}
              />
              {key}
            </label>
          ))}
          <Field label="Graphics quality preference">
            <select
              className="shell-select"
              value={value.graphics}
              onChange={(e) =>
                onSave({ ...value, graphics: e.target.value as PlayerSettings["graphics"] })
              }
            >
              {["adaptive", "performance", "balanced", "ultra", "custom"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          <p>
            Quality preferences are stored; adaptive rendering and media services are not
            implemented. Accessibility overrides effects.
          </p>
        </>,
      )}
      {section(
        "ai",
        <>
          <p>
            Automatic routing only. Provider assignments, token usage, cost and context are
            unavailable.
          </p>
          <h3 className="font-semibold">Content boundary defaults</h3>
          {contentTopics.map((topic) => (
            <Field key={topic} label={topic}>
              <select
                className="shell-select"
                value={value.boundaries[topic]}
                onChange={(e) =>
                  onSave({ ...value, boundaries: { ...value.boundaries, [topic]: e.target.value } })
                }
              >
                {["avoid", "fade", "standard"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </Field>
          ))}
          <p>
            Local preferences are not model safety enforcement; mandatory safeguards still apply.
          </p>
        </>,
      )}
      {visible("account") && account}
      {section(
        "privacy",
        <>
          <p>
            Account security, sessions, data export/deletion and training consent require
            authenticated services. No training consent is collected here. Optional public-site
            analytics remains a separate per-page choice.
          </p>
        </>,
      )}
      {section(
        "notifications",
        <>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={value.notifications}
              onChange={(e) => onSave({ ...value, notifications: e.target.checked })}
            />{" "}
            Allow future in-app notifications
          </label>
          <p>No notifications are sent or device permission requested.</p>
        </>,
      )}
      {section(
        "about",
        <>
          <p>
            Endless Codex development preview. Account, gameplay and paid services are unavailable.
          </p>
          <Button variant="outline" onClick={() => setReset(true)}>
            Reset general preferences
          </Button>
          {reset && (
            <div className="flex flex-wrap gap-2">
              <p>Restore only these general settings? Themes and layouts are preserved.</p>
              <Button
                onClick={() => {
                  onSave(defaultSettings());
                  setReset(false);
                }}
              >
                Confirm reset preferences
              </Button>
              <Button variant="outline" onClick={() => setReset(false)}>
                Cancel
              </Button>
            </div>
          )}
        </>,
      )}
    </div>
  );
}
