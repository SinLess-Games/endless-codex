import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { accountUsernameSchema, profileFieldsSchema } from "@/shared/schemas/account-profile";
import { cosmeticSlotSchema } from "@/shared/schemas/profile-cosmetics";

const publicBase = "/api/v1/profiles-preview/";
const blockBase = "/api/v1/account/profile-blocking/";
const profileResponse = z.strictObject({
  username: accountUsernameSchema,
  fields: profileFieldsSchema,
  media: z.array(cosmeticSlotSchema),
});
const blockResponse = z.strictObject({
  blocked: z.array(z.strictObject({ id: z.uuid(), username: accountUsernameSchema })),
  csrfToken: z.string().regex(/^[0-9a-f]{64}$/),
});

async function manage(
  action: "read" | "block" | "unblock",
  payload: unknown,
  csrf?: string,
  signal?: AbortSignal,
) {
  const response = await fetch(blockBase + action, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("Unable to manage blocking");
  return blockResponse.parse(await response.json());
}

export function ProfileBlockingPreview() {
  const [data, setData] = useState<z.infer<typeof blockResponse>>();
  const [username, setUsername] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void manage("read", {}, undefined, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setData(next);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  async function change(action: "block" | "unblock", value: string) {
    if (!data || busy) return;
    setBusy(true);
    try {
      const next = await manage(
        action,
        action === "block" ? { username: value } : { blockId: value },
        data.csrfToken,
      );
      setData(next);
      if (action === "block") {
        setUsername("");
        setNotice(
          next.blocked.some((row) => row.username === value)
            ? "Profile blocked."
            : "No visible profile could be blocked.",
        );
      } else setNotice("Profile unblocked.");
    } catch {
      setNotice("Couldn’t update the block list.");
    } finally {
      setBusy(false);
    }
  }
  function block(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = accountUsernameSchema.safeParse(username);
    if (!input.success) {
      setNotice("Enter a valid username.");
      return;
    }
    void change("block", input.data);
  }
  if (!data) return null;
  return (
    <section aria-label="Blocked profiles" className="mt-7 grid gap-3 rounded border p-4">
      <h2 className="font-heading text-xl">Blocked profiles</h2>
      <p>
        Blocking hides both profiles from each other. You can block a visible profile by username.
      </p>
      <form onSubmit={block} className="flex flex-wrap items-end gap-3">
        <label>
          Username to block
          <input
            className="block rounded border p-2"
            autoCapitalize="none"
            value={username}
            maxLength={24}
            onChange={(event) => setUsername(event.target.value)}
            required
          />
        </label>
        <Button disabled={busy} type="submit">
          Block profile
        </Button>
      </form>
      {notice && <p role="status">{notice}</p>}
      {data.blocked.length > 0 && (
        <ul className="grid gap-2">
          {data.blocked.map((row) => (
            <li key={row.id} className="flex gap-3 items-center">
              <span>{row.username}</span>
              <Button
                disabled={busy}
                type="button"
                variant="outline"
                onClick={() => void change("unblock", row.id)}
              >
                Unblock {row.username}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PublicProfilePreview({ username }: { username: string }) {
  const [profile, setProfile] = useState<z.infer<typeof profileResponse>>();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(publicBase + encodeURIComponent(username), {
      signal: controller.signal,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Profile unavailable");
        const next = profileResponse.parse(await response.json());
        if (!controller.signal.aborted) setProfile(next);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true);
      });
    return () => controller.abort();
  }, [username]);
  if (!profile)
    return (
      <section className="site-detail-card">
        <p role="status">{loaded ? "Profile unavailable." : "Loading profile…"}</p>
      </section>
    );
  const media = (slot: string) =>
    publicBase + encodeURIComponent(profile.username) + "/media/" + slot;
  return (
    <section className="site-detail-card grid gap-3">
      {profile.media.includes("banner") && (
        <img className="w-full rounded-lg" src={media("banner")} alt="Profile banner" />
      )}
      <div className="relative h-20 w-20">
        {profile.media.includes("picture") && (
          <img className="h-full w-full" src={media("picture")} alt="Profile picture" />
        )}
        {profile.media.includes("frame") && (
          <img
            className="absolute inset-0 h-full w-full"
            src={media("frame")}
            alt="Profile frame"
          />
        )}
      </div>
      <h1 className="font-heading text-2xl">
        {profile.fields.displayName ?? "@" + profile.username}
      </h1>
      {profile.fields.displayName && <p>@{profile.username}</p>}
      {profile.fields.pronouns && <p>{profile.fields.pronouns}</p>}
      {profile.fields.biography && (
        <p className="whitespace-pre-wrap">{profile.fields.biography}</p>
      )}
      <a href="/account/profile-preview">Back to your profile settings</a>
    </section>
  );
}
