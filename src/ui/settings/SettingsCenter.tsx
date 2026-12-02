import {
  isFeatureEnabled,
  featureFlagLabels,
  type FeatureFlagKey,
  type FeatureFlagState,
} from "@/shared/schemas/feature-flags";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResourcePreview } from "@/ui/data/ResourcePreview";
import { t, resultCount } from "@/ui/i18n/locale";
import { Field } from "@/ui/adventure/AdventureLibrary";
import {
  audioChannels,
  outputChannels,
  effectiveVolume,
  contentTopics,
  defaultSettings,
  mediaPreset,
  translate,
  type PlayerSettings,
} from "./settings-model";
const descriptions = {
  general: "language English direction RTL",
  appearance: "theme colors fonts image accessibility contrast text motion",
  workspace: "onboarding navigation workspace hints",
  shortcuts: "keyboard shortcut bindings commands",
  accessibility:
    "high contrast reduced motion low stimulation text scale reading width spacing font captions",
  audio: "music ambience UI combat narration microphone volume mute",
  media: "text cinematic balanced graphics animation portraits image adaptive",
  ai: "AI transparency model routing provider context usage cost allowance",
  gameplay:
    "content boundaries violence horror romance warnings narrative style pacing guidance response instructions",
  advanced:
    "graphics performance particles glow blur dice motion preload battery resource request loading retry cancellation cache",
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
  accessibility,
  shortcuts,
  flags = [],
}: {
  value: PlayerSettings;
  onSave: (v: PlayerSettings) => void;
  appearance: ReactNode;
  workspace: ReactNode;
  account: ReactNode;
  accessibility: ReactNode;
  shortcuts: ReactNode;
  flags?: readonly FeatureFlagState[];
}) {
  const enabled = (key: FeatureFlagKey) =>
    isFeatureEnabled(flags.find((flag) => flag.key === key) ?? null, true);
  const unavailable = (key: FeatureFlagKey) => (
    <p role="status">{featureFlagLabels[key]} is disabled in this preview.</p>
  );
  const audioEnabled = enabled("audio");
  const narrationEnabled = enabled("narration");
  const voiceEnabled = enabled("voiceInput");
  const [query, setQuery] = useState("");
  const [reset, setReset] = useState(false);
  const matches = (Object.keys(descriptions) as Category[]).filter(visible);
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
      {query.trim() && <p role="status">{resultCount(matches.length)}</p>}
      {!matches.length && <p>{t("settings.noResults")}</p>}
      {section(
        "general",
        <>
          <p>
            English is the initial interface language. Other translations are not available yet.
          </p>
          {(
            [
              ["locale", "settings.language"],
              ["narrativeLocale", "settings.narrativeLanguage"],
              ["voiceLocale", "settings.voiceLanguage"],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={t(label)}>
              <select className="shell-select" value={value[key]} disabled>
                <option value="en">English</option>
              </select>
            </Field>
          ))}
          <Field label={t("settings.direction")}>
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
      {visible("shortcuts") && shortcuts}
      {section("accessibility", accessibility)}
      {section(
        "audio",
        <>
          <p>Saved audio preferences only. No audio plays and the microphone is not requested.</p>
          {!audioEnabled && unavailable("audio")}
          {!narrationEnabled && unavailable("narration")}
          {!voiceEnabled && unavailable("voiceInput")}
          {audioChannels
            .filter((channel) =>
              channel === "narration"
                ? narrationEnabled
                : channel === "micGain"
                  ? voiceEnabled
                  : audioEnabled,
            )
            .map((channel) => (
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
                    onSave({
                      ...value,
                      audio: { ...value.audio, [channel]: Number(e.target.value) },
                    })
                  }
                />
              </Field>
            ))}
          {outputChannels
            .filter((channel) => (channel === "narration" ? narrationEnabled : audioEnabled))
            .map((channel) => (
              <label key={channel} className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  checked={value.mutes[channel]}
                  onChange={(e) =>
                    onSave({ ...value, mutes: { ...value.mutes, [channel]: e.target.checked } })
                  }
                />{" "}
                Mute {channel} (effective output {effectiveVolume(value, channel)}%)
              </label>
            ))}
          {narrationEnabled && (
            <>
              <Field label="Narration rate">
                <span>{value.narrationRate}%</span>
                <input
                  type="range"
                  min={50}
                  max={200}
                  value={value.narrationRate}
                  onChange={(e) => onSave({ ...value, narrationRate: Number(e.target.value) })}
                />
              </Field>
              <label className="flex min-h-11 items-center gap-2">
                <input
                  type="checkbox"
                  checked={value.ducking}
                  onChange={(e) => onSave({ ...value, ducking: e.target.checked })}
                />{" "}
                Duck music during narration
              </label>
            </>
          )}
          {voiceEnabled && (
            <Field label="Voice input preference">
              <select
                className="shell-select"
                value={value.voiceMode}
                onChange={(e) =>
                  onSave({ ...value, voiceMode: e.target.value as PlayerSettings["voiceMode"] })
                }
              >
                <option value="off">Off</option>
                <option value="pushToTalk">Push to talk (unavailable)</option>
                <option value="activity">Voice activity (unavailable)</option>
              </select>
            </Field>
          )}
          <p>
            {t("settings.audioNotice")} Device selection requires permission and a media service.
          </p>
        </>,
      )}
      {section(
        "media",
        <>
          {enabled("media") ? (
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
              {(["images", "animations", "narration"] as const)
                .filter((key) => key !== "narration" || narrationEnabled)
                .map((key) => (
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
              {(["scenes", "portraits", "items", "soundscapes"] as const).map((key) => (
                <label key={key} className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={value.mediaOptions[key]}
                    disabled={value.media !== "custom"}
                    onChange={(e) =>
                      onSave({
                        ...value,
                        mediaOptions: { ...value.mediaOptions, [key]: e.target.checked },
                      })
                    }
                  />{" "}
                  {key}
                </label>
              ))}
              <p>{t("settings.mediaNotice")}</p>
            </>
          ) : (
            unavailable("media")
          )}
          {enabled("advancedSettings") ? (
            <>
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
                Visual controls affect supported local presentation only. Accessibility overrides
                effects. No media generation or render-rate guarantee.
              </p>
            </>
          ) : (
            unavailable("advancedSettings")
          )}
        </>,
      )}
      {section(
        "ai",
        enabled("aiTransparency") ? (
          <>
            <p>
              Automatic routing only. Provider assignments, token usage, cost and context are
              unavailable.
            </p>
            <dl className="grid gap-2">
              {[
                "Provider assignment",
                "Model assignment",
                "Input usage",
                "Output usage",
                "Media usage",
                "Remaining allowance",
                "Estimated and actual cost",
                "Context categories",
                "Recent operations",
                "Campaign breakdown",
              ].map((label) => (
                <div key={label} className="flex flex-wrap justify-between gap-2 border-b p-2">
                  <dt>{label}</dt>
                  <dd>{t("common.unavailable")}</dd>
                </div>
              ))}
            </dl>
            <p>No provider secrets, internal instructions or hidden context are exposed.</p>
          </>
        ) : (
          unavailable("aiTransparency")
        ),
      )}
      {section(
        "gameplay",
        <>
          {enabled("gameplay") ? (
            <>
              <h3 className="font-semibold">Global narrative preference defaults</h3>
              {(
                [
                  ["style", ["balanced", "descriptive", "concise"]],
                  ["pacing", ["slow", "balanced", "fast"]],
                  ["guidance", ["minimal", "balanced", "frequent"]],
                  ["responseLength", ["short", "medium", "long"]],
                ] as const
              ).map(([key, options]) => (
                <Field key={key} label={key}>
                  <select
                    className="shell-select"
                    value={value.aiBehavior[key]}
                    onChange={(e) =>
                      onSave({
                        ...value,
                        aiBehavior: { ...value.aiBehavior, [key]: e.target.value },
                      })
                    }
                  >
                    {options.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </Field>
              ))}
              <Field label="Default narrative instructions">
                <textarea
                  className="min-h-24 w-full rounded border bg-background p-2"
                  maxLength={1000}
                  value={value.aiBehavior.instructions}
                  onChange={(e) =>
                    onSave({
                      ...value,
                      aiBehavior: { ...value.aiBehavior, instructions: e.target.value },
                    })
                  }
                />
              </Field>
            </>
          ) : (
            unavailable("gameplay")
          )}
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
          <Field label="Custom content boundaries">
            <textarea
              className="min-h-24 w-full rounded border bg-background p-2"
              maxLength={500}
              value={value.customBoundary}
              onChange={(e) => onSave({ ...value, customBoundary: e.target.value })}
            />
          </Field>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={value.contentWarnings}
              onChange={(e) => onSave({ ...value, contentWarnings: e.target.checked })}
            />{" "}
            Prefer content warnings
          </label>
          {enabled("celebrations") ? (
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={value.reading.celebrations}
                onChange={(e) =>
                  onSave({
                    ...value,
                    reading: { ...value.reading, celebrations: e.target.checked },
                  })
                }
              />{" "}
              Prefer milestone celebrations
            </label>
          ) : (
            unavailable("celebrations")
          )}
          <p>
            Local preferences are not model safety enforcement; mandatory safeguards still apply. No
            AI or celebration service is connected.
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
        enabled("notifications") ? (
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
          </>
        ) : (
          unavailable("notifications")
        ),
      )}
      {section(
        "advanced",
        <>
          {enabled("advancedSettings") ? (
            <>
              <h3 className="font-semibold">Visual effect preferences</h3>
              {(
                ["particles", "glow", "blur", "diceMotion", "preload", "batterySaver"] as const
              ).map((key) => (
                <label key={key} className="flex min-h-11 gap-2 items-center">
                  <input
                    type="checkbox"
                    checked={value.visual[key]}
                    disabled={value.graphics !== "custom" && key !== "batterySaver"}
                    onChange={(e) =>
                      onSave({ ...value, visual: { ...value.visual, [key]: e.target.checked } })
                    }
                  />{" "}
                  {key}
                </label>
              ))}
              <p>
                Choose Custom graphics to adjust individual effects. Battery saving and
                accessibility override decoration. Preloading is a preference only.
              </p>
            </>
          ) : (
            unavailable("advancedSettings")
          )}
          <ResourcePreview />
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
