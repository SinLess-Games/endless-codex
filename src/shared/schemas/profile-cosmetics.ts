import { z } from "zod";

export const cosmeticSlotSchema = z.enum(["picture", "frame", "banner"]);
export type CosmeticSlot = z.infer<typeof cosmeticSlotSchema>;
export const profileCosmeticCatalog = [
  { id: "codex-mark", slot: "picture", name: "Codex Mark", testCost: 0 },
  { id: "violet-orb", slot: "picture", name: "Violet Orb", testCost: 10 },
  { id: "silver-border", slot: "frame", name: "Silver Border", testCost: 0 },
  { id: "gilded-veil", slot: "frame", name: "Gilded Veil", testCost: 15 },
  { id: "nightfall", slot: "banner", name: "Nightfall", testCost: 0 },
  { id: "astral-road", slot: "banner", name: "Astral Road", testCost: 20 },
] as const;
export type ProfileCosmetic = (typeof profileCosmeticCatalog)[number];
export const findProfileCosmetic = (id: string) =>
  profileCosmeticCatalog.find((item) => item.id === id);
export const profileCosmeticAsset = (item: ProfileCosmetic) =>
  "profiles/catalog/v1/" +
  { picture: "pictures", frame: "frames", banner: "banners" }[item.slot] +
  "/" +
  item.id +
  ".png";
export const personalPicture = "uploaded-picture";
const selection = z.string().max(48).nullable();
export const profileCosmeticLoadout = z
  .strictObject({
    picture: selection,
    frame: selection,
    banner: selection,
  })
  .refine((loadout) =>
    cosmeticSlotSchema.options.every(
      (slot) =>
        loadout[slot] === null ||
        (slot === "picture" && loadout[slot] === personalPicture) ||
        findProfileCosmetic(loadout[slot])?.slot === slot,
    ),
  );
export const defaultCosmeticLoadout = { picture: null, frame: null, banner: null };
export const equipProfileCosmetic = z.strictObject({ slot: cosmeticSlotSchema, id: selection });
