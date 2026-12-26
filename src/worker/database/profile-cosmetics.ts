import {
  defaultCosmeticLoadout,
  findProfileCosmetic,
  profileCosmeticAsset,
  personalPicture,
  profileCosmeticLoadout,
  type CosmeticSlot,
  type ProfileCosmetic,
} from "@/shared/schemas/profile-cosmetics";
import {
  privateLoadoutKey,
  privatePictureKey,
  privateProfileDigest,
} from "@/worker/database/account-private-media";

export function createProfileCosmeticStore(binding: D1Database, media: R2Bucket) {
  const db = () => binding.withSession("first-primary");
  const key = async (id: string) => privateLoadoutKey(await privateProfileDigest(id));
  const uploadKey = async (id: string) => privatePictureKey(await privateProfileDigest(id));
  async function owned(userId: string) {
    const rows = await db()
      .prepare("SELECT cosmetic_id FROM profile_cosmetic_preview_purchases WHERE user_id = ?")
      .bind(userId)
      .all<{ cosmetic_id: string }>();
    return new Set(rows.results.map((x) => x.cosmetic_id));
  }
  async function read(userId: string) {
    const object = await media.get(await key(userId));
    if (!object) return { values: defaultCosmeticLoadout, etag: null };
    if (object.size > 2048) throw new Error("Invalid saved cosmetic selection");
    return { values: profileCosmeticLoadout.parse(await object.json()), etag: object.etag };
  }
  async function status(userId: string) {
    const [saved, purchases, balance] = await Promise.all([
      read(userId),
      owned(userId),
      db()
        .prepare("SELECT balance FROM profile_cosmetic_preview_credits WHERE user_id=?")
        .bind(userId)
        .first<number>("balance"),
    ]);
    return {
      equipped: saved.values,
      owned: [...purchases],
      testBalance: balance ?? 0,
      hasUpload: !!(await media.head(await uploadKey(userId))),
    };
  }

  return {
    async openPreviewWallet(userId: string) {
      await db()
        .prepare(
          "INSERT OR IGNORE INTO profile_cosmetic_preview_credits(user_id,balance) VALUES(?,50)",
        )
        .bind(userId)
        .run();
    },
    async upload(userId: string, bytes: Uint8Array<ArrayBuffer>) {
      // One stable object per account. Replace it only after the new image has
      // been validated; deleting first would lose the old picture on retry.
      await media.put(await uploadKey(userId), bytes, {
        httpMetadata: { contentType: "image/png", cacheControl: "no-store" },
      });
    },
    async picture(userId: string) {
      return media.get(await uploadKey(userId));
    },
    status,
    async exportSettings(userId: string) {
      const [saved, balance] = await Promise.all([
        read(userId),
        db()
          .prepare("SELECT balance FROM profile_cosmetic_preview_credits WHERE user_id=?")
          .bind(userId)
          .first<number>("balance"),
      ]);
      return { equipped: saved.values, testCreditBalance: balance ?? 0 };
    },
    async publicCatalogSelections(userId: string) {
      return (await read(userId)).values;
    },
    async asset(item: ProfileCosmetic) {
      const object = await media.get(profileCosmeticAsset(item));
      if (!object || object.size > 786_432 || object.httpMetadata?.contentType !== "image/png")
        return null;
      return object;
    },
    async equip(userId: string, slot: CosmeticSlot, id: string | null) {
      const item = id ? findProfileCosmetic(id) : null;
      if (id === personalPicture) {
        if (slot !== "picture") return "invalid" as const;
        if (!(await media.head(await uploadKey(userId)))) return "missing" as const;
      } else if (id && (!item || item.slot !== slot)) return "invalid" as const;
      if (item && item.testCost > 0 && !(await owned(userId)).has(item.id))
        return "locked" as const;
      if (item && !(await media.head(profileCosmeticAsset(item)))) return "missing" as const;
      const objectKey = await key(userId);
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = await read(userId);
        if (current.values[slot] === id) return "saved" as const;
        const payload = profileCosmeticLoadout.parse({ ...current.values, [slot]: id });
        const onlyIf =
          current.etag !== null
            ? { etagMatches: current.etag }
            : new Headers({ "If-None-Match": "*" });
        const next = await media.put(objectKey, JSON.stringify(payload), {
          onlyIf,
          httpMetadata: { contentType: "application/json", cacheControl: "no-store" },
        });
        if (next) return "saved" as const;
      }
      return "conflict" as const;
    },
    async purchasePreview(userId: string, item: ProfileCosmetic) {
      const cost = item.testCost;
      if (!cost) return "owned" as const;
      if (!(await media.head(profileCosmeticAsset(item)))) return "missing" as const;
      const operation = crypto.randomUUID();
      const tx = db();
      const [receipt] = await tx.batch([
        tx
          .prepare(
            `INSERT INTO profile_cosmetic_preview_purchases(user_id, cosmetic_id, operation_id, cost)
           SELECT user_id, ?, ?, ? FROM profile_cosmetic_preview_credits WHERE user_id=? AND balance>=?
           ON CONFLICT(user_id,cosmetic_id) DO NOTHING`,
          )
          .bind(item.id, operation, cost, userId, cost),
        tx
          .prepare(
            `UPDATE profile_cosmetic_preview_credits SET balance=balance-? WHERE user_id=?
           AND EXISTS(SELECT 1 FROM profile_cosmetic_preview_purchases WHERE user_id=? AND operation_id=?)`,
          )
          .bind(cost, userId, userId, operation),
      ]);
      if (receipt.meta.changes === 1 || (await owned(userId)).has(item.id)) return "owned" as const;
      return "insufficient" as const;
    },
  };
}
