import { and, eq, isNull } from "drizzle-orm";
import type {
  CampaignRepository,
  CharacterRepository,
  InventoryRepository,
  UserRepository,
} from "../domain/repositories";
import type { AppDatabase } from "./connection";
import { campaigns, characterInventory, characters, users } from "./schema";

export function createRepositories(db: AppDatabase): {
  users: UserRepository;
  campaigns: CampaignRepository;
  characters: CharacterRepository;
  inventory: InventoryRepository;
} {
  const userRepository: UserRepository = {
    async findById(id) {
      const [row] = await db
        .select({ id: users.id, displayName: users.displayName })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      return row ?? null;
    },
  };

  const campaignRepository: CampaignRepository = {
    async findActiveById(id) {
      const [row] = await db
        .select({
          id: campaigns.id,
          ownerId: campaigns.ownerId,
          name: campaigns.name,
          deletedAt: campaigns.deletedAt,
        })
        .from(campaigns)
        .where(and(eq(campaigns.id, id), isNull(campaigns.deletedAt)))
        .limit(1);
      return row ?? null;
    },
    async listActiveForOwner(ownerId) {
      return db
        .select({
          id: campaigns.id,
          ownerId: campaigns.ownerId,
          name: campaigns.name,
          deletedAt: campaigns.deletedAt,
        })
        .from(campaigns)
        .where(and(eq(campaigns.ownerId, ownerId), isNull(campaigns.deletedAt)));
    },
    async softDelete(id, at) {
      const updated = await db
        .update(campaigns)
        .set({ deletedAt: at, updatedAt: at })
        .where(and(eq(campaigns.id, id), isNull(campaigns.deletedAt)))
        .returning({ id: campaigns.id });
      return updated.length > 0;
    },
  };

  const characterRepository: CharacterRepository = {
    async findActiveById(id) {
      const [row] = await db
        .select({
          id: characters.id,
          campaignId: characters.campaignId,
          ownerId: characters.ownerId,
          name: characters.name,
          deletedAt: characters.deletedAt,
        })
        .from(characters)
        .innerJoin(
          campaigns,
          and(eq(characters.campaignId, campaigns.id), isNull(campaigns.deletedAt)),
        )
        .where(and(eq(characters.id, id), isNull(characters.deletedAt)))
        .limit(1);
      return row ?? null;
    },
    async listActiveForCampaign(campaignId) {
      return db
        .select({
          id: characters.id,
          campaignId: characters.campaignId,
          ownerId: characters.ownerId,
          name: characters.name,
          deletedAt: characters.deletedAt,
        })
        .from(characters)
        .innerJoin(campaigns, eq(characters.campaignId, campaigns.id))
        .where(
          and(
            eq(characters.campaignId, campaignId),
            isNull(characters.deletedAt),
            isNull(campaigns.deletedAt),
          ),
        );
    },
    async softDelete(id, at) {
      const updated = await db
        .update(characters)
        .set({ deletedAt: at, updatedAt: at })
        .where(and(eq(characters.id, id), isNull(characters.deletedAt)))
        .returning({ id: characters.id });
      return updated.length > 0;
    },
  };

  const inventoryRepository: InventoryRepository = {
    async listForActiveCharacter(characterId) {
      return db
        .select({
          id: characterInventory.id,
          characterId: characterInventory.characterId,
          itemId: characterInventory.itemId,
          quantity: characterInventory.quantity,
        })
        .from(characterInventory)
        .innerJoin(
          characters,
          and(
            eq(characterInventory.characterId, characters.id),
            isNull(characters.deletedAt),
          ),
        )
        .innerJoin(
          campaigns,
          and(eq(characters.campaignId, campaigns.id), isNull(campaigns.deletedAt)),
        )
        .where(eq(characterInventory.characterId, characterId));
    },
  };

  return {
    users: userRepository,
    campaigns: campaignRepository,
    characters: characterRepository,
    inventory: inventoryRepository,
  };
}
