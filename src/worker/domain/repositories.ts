/**
 * Persistence ports. Application services depend on these interfaces, not on
 * Drizzle, D1, Worker context, or tRPC.
 */
export interface UserRecord {
  readonly id: string;
  readonly displayName: string;
}

export interface CampaignRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly deletedAt: Date | null;
}

export interface CharacterRecord {
  readonly id: string;
  readonly campaignId: string;
  readonly ownerId: string;
  readonly name: string;
  readonly deletedAt: Date | null;
}

export interface InventoryRecord {
  readonly id: string;
  readonly characterId: string;
  readonly itemId: string;
  readonly quantity: number;
}

export interface UserRepository {
  findById(id: string): Promise<UserRecord | null>;
}

export interface CampaignRepository {
  findActiveById(id: string): Promise<CampaignRecord | null>;
  listActiveForOwner(ownerId: string): Promise<readonly CampaignRecord[]>;
  softDelete(id: string, at: Date): Promise<boolean>;
}

export interface CharacterRepository {
  findActiveById(id: string): Promise<CharacterRecord | null>;
  listActiveForCampaign(campaignId: string): Promise<readonly CharacterRecord[]>;
  softDelete(id: string, at: Date): Promise<boolean>;
}

export interface InventoryRepository {
  listForActiveCharacter(characterId: string): Promise<readonly InventoryRecord[]>;
}
