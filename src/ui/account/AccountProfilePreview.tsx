import { AccountPresentationFields } from "./AccountPresentationFields";
import { AccountDataPreview } from "./AccountDataPreview";
import { AccountExportPreview } from "./AccountExportPreview";
import { ProfileBlockingPreview } from "./PublicProfilePreview";
import { ProfileCosmeticsPreview } from "./ProfileCosmeticsPreview";
import { accountAppearanceChanged } from "./use-account-appearance";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  accountPreferencesResponseSchema,
  accountUsernameSchema,
  profileFieldsSchema,
  profileVisibilitySchema,
} from "@/shared/schemas/account-profile";

const pageSchema = z.strictObject({
  csrfToken: z.string().min(1).max(1024),
  username: accountUsernameSchema.nullable(),
  publicProfile: z.boolean(),
  profile: profileFieldsSchema,
  visibility: profileVisibilitySchema,
  preferences: accountPreferencesResponseSchema,
});
type Page = z.infer<typeof pageSchema>;
const inputClass = "shell-select w-full border rounded p-2";
const booleanPreferences = {
  highContrast: "High contrast",
  reducedMotion: "Reduced motion",
  lowStimulation: "Low stimulation",
} as const;

async function send(action: "read" | "update", body: unknown, csrf?: string, signal?: AbortSignal) {
  const result = await fetch("/api/v1/account/profile-preview/" + action, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    signal,
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    body: JSON.stringify(body),
  });
  if (!result.ok) throw new Error(String(result.status));
  return pageSchema.parse(await result.json());
}

function diff<T extends object>(base: T, next: T) {
  return Object.fromEntries(
    (Object.keys(next) as (keyof T)[])
      .filter((key) => next[key] !== base[key])
      .map((key) => [key, next[key]]),
  );
}

export function AccountProfilePreview({
  hosted = false,
  hostedExport = false,
}: {
  hosted?: boolean;
  hostedExport?: boolean;
}) {
  const [saved, setSaved] = useState<Page | null>(null);
  const [draft, setDraft] = useState<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Loading your profile and preferences…");

  useEffect(() => {
    const controller = new AbortController();
    void send("read", {}, undefined, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        setSaved(page);
        setDraft(page);
        setNotice("");
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setNotice(
          error instanceof Error && error.message === "401"
            ? "Sign in to a verified account to edit your profile."
            : "The profile editor is unavailable.",
        );
      });
    return () => controller.abort();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saved || !draft || busy) return;
    const patch = {
      profile: diff(saved.profile, draft.profile),
      visibility: diff(saved.visibility, draft.visibility),
      preferences: diff(saved.preferences, draft.preferences),
    };
    const changes = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => Object.keys(value).length),
    );
    if (draft.username !== saved.username) {
      const proposed = accountUsernameSchema.safeParse(draft.username);
      if (!proposed.success) {
        setNotice(
          "Choose 3 to 24 letters, numbers or underscores, starting with a letter. Some names are reserved.",
        );
        return;
      }
      if (proposed.data !== saved.username) Object.assign(changes, { username: proposed.data });
    }
    if (draft.publicProfile !== saved.publicProfile) {
      if (draft.publicProfile && !accountUsernameSchema.safeParse(draft.username).success) {
        setNotice("Choose a username before sharing your profile.");
        return;
      }
      Object.assign(changes, { publicProfile: draft.publicProfile });
    }
    if (!Object.keys(changes).length) {
      setNotice("No changes to save.");
      return;
    }
    setBusy(true);
    try {
      const updated = await send("update", changes, saved.csrfToken);
      setSaved(updated);
      setDraft(updated);
      setNotice("Profile and preferences saved.");
      window.dispatchEvent(new Event(accountAppearanceChanged));
    } catch (error) {
      setNotice(
        error instanceof Error && error.message === "409"
          ? "That username is already taken."
          : "Couldn't save. If your session expired, sign in again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="account-archive-panel site-detail-card mx-auto w-full max-w-4xl grid gap-4"
      aria-labelledby="profile-settings-title"
    >
      <h1 id="profile-settings-title" className="font-heading text-2xl">
        Profile and preferences
      </h1>
      <p>
        Profiles start private. In this preview, only signed-in players can see a shared profile.
        Uploaded pictures stay private.
      </p>
      {draft && (!hosted || hostedExport) && <a href="#account-data">Go to account data</a>}
      {notice && <p role="status">{notice}</p>}
      {draft && (
        <form onSubmit={save} className="grid gap-4">
          <fieldset disabled={busy} className="grid gap-3">
            <legend className="font-heading">Profile</legend>
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={draft.publicProfile}
                onChange={(event) => setDraft({ ...draft, publicProfile: event.target.checked })}
              />
              Share profile with signed-in players
            </label>
            {saved?.publicProfile && saved.username && (
              <a href={"/players/" + encodeURIComponent(saved.username)}>Open shared profile</a>
            )}

            <label>
              Username
              <input
                className={inputClass}
                maxLength={24}
                autoCapitalize="none"
                spellCheck={false}
                value={draft.username ?? ""}
                onChange={(event) => setDraft({ ...draft, username: event.target.value })}
              />
            </label>
            <p>
              Your unique username is separate from your display name and stays private in this
              preview.
            </p>
            <label>
              Display name
              <input
                className={inputClass}
                maxLength={60}
                required={draft.profile.displayName !== undefined}
                value={draft.profile.displayName ?? ""}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    profile: { ...draft.profile, displayName: event.target.value },
                  })
                }
              />
            </label>
            <label>
              Biography
              <textarea
                className={inputClass}
                maxLength={500}
                value={draft.profile.biography ?? ""}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    profile: { ...draft.profile, biography: event.target.value },
                  })
                }
              />
            </label>
            <label>
              Pronouns
              <input
                className={inputClass}
                maxLength={40}
                value={draft.profile.pronouns ?? ""}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    profile: { ...draft.profile, pronouns: event.target.value },
                  })
                }
              />
            </label>
            {(
              [
                ["displayName", "Display name"],
                ["biography", "Biography"],
                ["pronouns", "Pronouns"],
                ["picture", "Catalog picture"],
                ["frame", "Catalog frame"],
                ["banner", "Catalog banner"],
              ] as const
            ).map(([field, title]) => (
              <label key={field}>
                {title} visibility
                <select
                  className={inputClass}
                  value={draft.visibility[field]}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      visibility: {
                        ...draft.visibility,
                        [field]: event.target.value === "public" ? "public" : "private",
                      },
                    })
                  }
                >
                  <option value="private">Private</option>
                  <option value="public">Public when enabled</option>
                </select>
              </label>
            ))}
          </fieldset>
          <fieldset disabled={busy} className="grid gap-3">
            <legend className="font-heading">Accessibility and reading</legend>
            {Object.entries(booleanPreferences).map(([key, title]) => {
              const field = key as keyof typeof booleanPreferences;
              return (
                <label key={field} className="flex gap-2">
                  <input
                    type="checkbox"
                    checked={draft.preferences[field]}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        preferences: { ...draft.preferences, [field]: event.target.checked },
                      })
                    }
                  />
                  {title}
                </label>
              );
            })}
            <label>
              Text size: {draft.preferences.textScale}%
              <input
                className="block w-full"
                type="range"
                min={100}
                max={200}
                value={draft.preferences.textScale}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    preferences: { ...draft.preferences, textScale: event.target.valueAsNumber },
                  })
                }
              />
            </label>
            <AccountPresentationFields
              value={draft.preferences}
              onChange={(patch) =>
                setDraft({ ...draft, preferences: { ...draft.preferences, ...patch } })
              }
            />
          </fieldset>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </Button>
        </form>
      )}
      {draft && <ProfileCosmeticsPreview />}
      {draft && <ProfileBlockingPreview />}
      {hosted && hostedExport && draft && (
        <div id="account-data" className="scroll-mt-8">
          <AccountExportPreview />
        </div>
      )}
      {!hosted && (
        <AccountDataPreview
          signedIn={Boolean(draft)}
          onDeletionScheduled={() => {
            setSaved(null);
            setDraft(null);
            setNotice("");
            window.dispatchEvent(new Event(accountAppearanceChanged));
          }}
        />
      )}
      <a href={hosted ? "/account" : "/account/connections-preview"}>Back to account</a>
    </section>
  );
}
