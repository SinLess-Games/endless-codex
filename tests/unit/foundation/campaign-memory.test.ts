import { describe, expect, it, vi } from "vitest";
import { campaignMemoryDraftSchema, memoryKindSchema } from "@/shared/schemas/campaign-memory";
import {
  createCampaignMemorySearch,
  memoryNamespace,
} from "@/worker/lib/rules/campaign-memory-search";
import type { createCampaignMemoryStore } from "@/worker/database/campaign-memory";
const draft = {
  operationId: crypto.randomUUID(),
  expectedBranch: 0,
  key: "scene",
  kind: "story-event",
  audience: "party",
  title: "Scene",
  summary: "Fictional test memory",
};
const memory = {
  ...draft,
  kind: "story-event" as const,
  audience: "party" as const,
  campaignId: "campaign",
  sequence: 1,
  branch: 0,
  fingerprint: "a".repeat(64),
  recordedAt: Date.now(),
};
const values = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
describe("campaign memory contracts", () => {
  it("validates all memory kinds and rejects unbounded or arbitrary input", () => {
    for (const kind of memoryKindSchema.options)
      expect(campaignMemoryDraftSchema.safeParse({ ...draft, kind }).success).toBe(true);
    for (const patch of [
      { kind: "unknown" },
      { audience: "public" },
      { expectedBranch: -1 },
      { summary: "x".repeat(1001) },
      { title: " " },
      { operationId: "bad" },
      { key: "/" },
      { secret: "not a memory" },
    ])
      expect(campaignMemoryDraftSchema.safeParse({ ...draft, ...patch }).success).toBe(false);
  });
  it("isolates namespaces, retries failed indexing and refuses stale or revoked recall", async () => {
    expect(await memoryNamespace("campaign", "party")).not.toBe(
      await memoryNamespace("campaign", "owner"),
    );
    expect(await memoryNamespace("campaign", "party")).not.toBe(
      await memoryNamespace("other", "party"),
    );
    const pending = vi.fn().mockResolvedValue(memory);
    const markIndexed = vi.fn().mockResolvedValue(undefined);
    const authorized = vi.fn().mockResolvedValue({ owner: 0, branch: 0, id: "campaign" });
    const list = vi.fn().mockResolvedValue([memory]);
    const store = { pending, markIndexed, authorized, list } as unknown as ReturnType<
      typeof createCampaignMemoryStore
    >;
    const embed = vi.fn().mockResolvedValue([values]);
    const upsert = vi.fn().mockResolvedValue({ mutationId: "x" });
    const query = vi.fn().mockResolvedValue({
      matches: [
        {
          id: memory.fingerprint,
          score: 0.8,
          metadata: { fingerprint: memory.fingerprint, sequence: 1, branch: 0 },
        },
        { id: memory.fingerprint, score: NaN, metadata: {} },
        {
          id: memory.fingerprint,
          score: 1,
          metadata: { fingerprint: memory.fingerprint, sequence: 2, branch: 0 },
        },
        { id: "unknown", score: 0.9, metadata: { fingerprint: "unknown", sequence: 1, branch: 0 } },
      ],
    });
    const service = createCampaignMemorySearch(store, { upsert, query }, embed);
    upsert.mockRejectedValueOnce(new Error("Synthetic outage"));
    await expect(service.indexNext(new Date())).rejects.toThrow("outage");
    expect(markIndexed).not.toHaveBeenCalled();
    expect(await service.indexNext(new Date())).toBe(true);
    expect(markIndexed).toHaveBeenCalledOnce();
    expect(await service.recall("token", "campaign", "scene", new Date())).toEqual([
      { memory, score: 0.8 },
    ]);
    authorized
      .mockResolvedValueOnce({ owner: 1, branch: 0, id: "campaign" })
      .mockResolvedValueOnce(null);
    expect(await service.recall("token", "campaign", "scene", new Date())).toBeNull();
    list.mockResolvedValueOnce(null);
    expect(await service.recall("token", "campaign", "scene", new Date())).toEqual([]);
    query.mockResolvedValueOnce({
      matches: [
        {
          id: memory.fingerprint,
          score: 1,
          metadata: { fingerprint: memory.fingerprint, branch: 1, sequence: 1 },
        },
      ],
    });
    expect(await service.recall("token", "campaign", "scene", new Date())).toEqual([]);
    for (const [q, n] of [
      ["x".repeat(501), 1],
      ["x", 0],
      ["x", 11],
      ["x", 1.5],
    ] as const)
      await expect(service.recall("token", "campaign", q, new Date(), n)).rejects.toThrow(
        RangeError,
      );
    embed.mockResolvedValueOnce([]);
    await expect(service.indexNext(new Date())).rejects.toThrow("embedding");
    embed.mockResolvedValueOnce([values.map(() => NaN)]);
    await expect(service.indexNext(new Date())).rejects.toThrow("embedding");
    pending.mockResolvedValueOnce(null);
    expect(await service.indexNext(new Date())).toBe(false);
  });
});
