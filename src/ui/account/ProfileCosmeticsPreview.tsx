import { useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  cosmeticSlotSchema,
  personalPicture,
  profileCosmeticCatalog,
  profileCosmeticLoadout,
  type ProfileCosmetic,
} from "@/shared/schemas/profile-cosmetics";

const base = "/api/v1/account/cosmetics-preview/";
const stateShape = z.strictObject({
  equipped: profileCosmeticLoadout,
  owned: z.array(z.string()),
  hasUpload: z.boolean(),
  testBalance: z.number().int().nonnegative(),
  purchasesEnabled: z.boolean(),
  csrfToken: z.string().regex(/^[0-9a-f]{64}$/),
});
const asset = (id: string) => base + "assets/" + encodeURIComponent(id);
const titles = { picture: "Profile pictures", frame: "Profile frames", banner: "Profile banners" };

async function request(action: string, body: unknown, csrf?: string, signal?: AbortSignal) {
  const response = await fetch(base + action, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw new Error(String(response.status));
  return stateShape.parse(await response.json());
}

export function ProfileCosmeticsPreview() {
  const [data, setData] = useState<z.infer<typeof stateShape>>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pictureVersion, setPictureVersion] = useState(0);
  const [confirm, setConfirm] = useState<ProfileCosmetic | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void request("read", {}, undefined, controller.signal)
      .then((state) => {
        if (!controller.signal.aborted) setData(state);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function apply(
    action: "equip" | "purchase",
    item: Pick<ProfileCosmetic, "slot"> & { id: string },
    clear = false,
  ) {
    if (!data || busy) return;
    setBusy(true);
    try {
      setData(
        await request(
          action,
          action === "equip" ? { slot: item.slot, id: clear ? null : item.id } : { id: item.id },
          data.csrfToken,
        ),
      );
      setNotice(action === "purchase" ? "Unlocked with test credits." : "Profile selection saved.");
      setConfirm(null);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setNotice(
        code === "402"
          ? "Not enough test credits."
          : code === "403"
            ? "Unlock this item before equipping it."
            : "Couldn’t save. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    if (!data || busy) return;
    const formats = ["image/png", "image/jpeg", "image/webp"];
    if (!formats.includes(file.type) || file.size > 8_000_000) {
      setNotice("Choose a PNG, JPEG, or WebP picture under 8 MB.");
      return;
    }
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      try {
        if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 16_000_000)
          throw new Error("Too large");
        const side = Math.min(bitmap.width, bitmap.height);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = Math.min(320, side);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Image conversion unavailable");
        context.drawImage(
          bitmap,
          (bitmap.width - side) / 2,
          (bitmap.height - side) / 2,
          side,
          side,
          0,
          0,
          canvas.width,
          canvas.height,
        );
        const bytes = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/png"),
        );
        if (!bytes || bytes.size > 350_000) throw new Error("Too large");
        const response = await fetch(base + "upload", {
          method: "POST",
          credentials: "same-origin",
          redirect: "error",
          cache: "no-store",
          headers: { "Content-Type": "image/png", "X-CSRF-Token": data.csrfToken },
          body: bytes,
        });
        if (!response.ok) throw new Error("Upload rejected");
        setData(stateShape.parse(await response.json()));
        setPictureVersion((n) => n + 1);
        setNotice("Your profile picture was uploaded privately.");
      } finally {
        bitmap.close();
      }
    } catch {
      setNotice("Couldn’t upload that picture. Try a smaller image.");
    } finally {
      setBusy(false);
    }
  }

  if (!data) return null;
  const { equipped } = data;
  return (
    <section className="mt-8 grid gap-5" aria-label="Profile cosmetics">
      <h2 className="text-xl font-heading">Profile cosmetics</h2>
      <div
        className="relative isolate overflow-hidden rounded-lg border"
        aria-label="Current profile appearance"
      >
        {equipped.banner && (
          <img
            className="h-32 w-full object-cover"
            alt="Equipped banner"
            src={asset(equipped.banner)}
          />
        )}
        <div className="relative m-3 h-20 w-20 overflow-hidden rounded-lg bg-background">
          {equipped.picture && (
            <img
              className="h-full w-full"
              key={equipped.picture === personalPicture ? pictureVersion : equipped.picture}
              alt="Equipped profile picture"
              src={asset(equipped.picture)}
            />
          )}
          {equipped.frame && (
            <img
              className="absolute inset-0 h-full w-full"
              alt="Equipped profile frame"
              src={asset(equipped.frame)}
            />
          )}
        </div>
      </div>
      {data.purchasesEnabled && <p>Sandbox: {data.testBalance} test credits. No real charges.</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="grid gap-2 rounded border p-3">
        <label>
          Upload your own profile picture
          <input
            className="block"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
        </label>
        <p>Private in this preview. Only profile pictures can be uploaded.</p>
        {data.hasUpload && (
          <div className="grid gap-2">
            <img
              key={pictureVersion}
              className="h-20 w-20 object-cover"
              src={asset(personalPicture)}
              alt="Your uploaded profile picture"
            />
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                void apply(
                  "equip",
                  { slot: "picture", id: personalPicture },
                  equipped.picture === personalPicture,
                )
              }
            >
              {equipped.picture === personalPicture
                ? "Remove uploaded picture"
                : "Equip uploaded picture"}
            </Button>
          </div>
        )}
      </div>
      {cosmeticSlotSchema.options.map((slot) => (
        <div key={slot} className="grid gap-2">
          <h3>{titles[slot]}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {profileCosmeticCatalog
              .filter((item) => item.slot === slot)
              .map((item) => {
                const owned = !item.testCost || data.owned.includes(item.id);
                const active = equipped[slot] === item.id;
                return (
                  <article key={item.id} className="grid gap-2 rounded border p-3">
                    <img
                      src={asset(item.id)}
                      alt=""
                      className={
                        slot === "banner" ? "h-20 w-full object-cover" : "h-20 w-20 object-contain"
                      }
                    />
                    <p>{item.name}</p>
                    {owned ? (
                      <Button
                        type="button"
                        aria-label={(active ? "Remove " : "Equip ") + item.name}
                        disabled={busy}
                        onClick={() => void apply("equip", item, active)}
                      >
                        {active ? "Remove" : "Equip"}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        aria-label={"Buy " + item.name + " with test credits"}
                        disabled={busy || !data.purchasesEnabled}
                        onClick={() => setConfirm(item)}
                      >
                        {data.purchasesEnabled
                          ? item.testCost + " test credits"
                          : "Checkout unavailable"}
                      </Button>
                    )}
                  </article>
                );
              })}
          </div>
        </div>
      ))}
      {confirm && (
        <div className="rounded border p-4" role="group" aria-label="Confirm test purchase">
          <p>
            Use {confirm.testCost} test credits to unlock {confirm.name}?
          </p>
          <Button type="button" disabled={busy} onClick={() => void apply("purchase", confirm)}>
            Confirm test purchase
          </Button>{" "}
          <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirm(null)}>
            Cancel
          </Button>
        </div>
      )}
    </section>
  );
}
