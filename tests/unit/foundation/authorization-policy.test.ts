import { describe, expect, it } from "vitest";
import { allowsCampaignAction, allowsStaffAction } from "@/worker/lib/authorization/policy";

const player = { userId: "player", mfaVerified: true };
const campaign = { id: "campaign-1", ownerId: "dm" };
const assistant = {
  campaignId: campaign.id,
  userId: player.userId,
  active: true,
  role: "assistant-dungeon-master" as const,
  grants: ["combat", "remove-members", "transfer-ownership", "delegate-permission"],
};

describe("Phase 4.4 deny-by-default policy", () => {
  it("requires current staff MFA and an explicit active assignment to the caller", () => {
    const active = { userId: player.userId, active: true, role: "finance" };
    expect(allowsStaffAction(player, active, "review-billing-dispute")).toBe(true);
    expect(
      allowsStaffAction({ ...player, mfaVerified: false }, active, "review-billing-dispute"),
    ).toBe(false);
    expect(allowsStaffAction(player, { ...active, active: false }, "review-billing-dispute")).toBe(
      false,
    );
    expect(
      allowsStaffAction(player, { ...active, userId: "other" }, "review-billing-dispute"),
    ).toBe(false);
    expect(allowsStaffAction(player, active, "refund")).toBe(false);
    expect(allowsStaffAction(player, active, "review-content-report")).toBe(false);
    expect(allowsStaffAction(player, active, "constructor")).toBe(false);
  });

  it("isolates campaigns and immediately denies inactive or absent membership", () => {
    expect(allowsCampaignAction(player, campaign, assistant, "combat")).toBe(true);
    expect(
      allowsCampaignAction(player, { ...campaign, id: "elsewhere" }, assistant, "combat"),
    ).toBe(false);
    expect(allowsCampaignAction(player, campaign, { ...assistant, active: false }, "combat")).toBe(
      false,
    );
    expect(allowsCampaignAction(player, campaign, null, "view-campaign")).toBe(false);
    expect(allowsCampaignAction(player, campaign, { ...assistant, role: "player" }, "combat")).toBe(
      false,
    );
    expect(allowsCampaignAction(player, campaign, assistant, "story")).toBe(false);
  });

  it("bounds assistant grants and protects the owner", () => {
    expect(allowsCampaignAction(player, campaign, assistant, "remove-members", "other")).toBe(true);
    expect(
      allowsCampaignAction(player, campaign, assistant, "remove-members", campaign.ownerId),
    ).toBe(false);
    expect(allowsCampaignAction(player, campaign, assistant, "transfer-ownership", "other")).toBe(
      false,
    );
    expect(allowsCampaignAction(player, campaign, assistant, "delegate-permission", "other")).toBe(
      false,
    );
  });

  it("uses the actual owner relationship, not the dungeon-master label alone", () => {
    const dm = { userId: campaign.ownerId, mfaVerified: false };
    const owner = { ...assistant, userId: dm.userId, role: "dungeon-master" as const };
    expect(allowsCampaignAction(dm, campaign, owner, "delegate-permission", player.userId)).toBe(
      true,
    );
    expect(allowsCampaignAction(dm, campaign, owner, "delegate-permission", dm.userId)).toBe(false);
    expect(
      allowsCampaignAction(player, campaign, { ...owner, userId: player.userId }, "combat"),
    ).toBe(false);
  });
});
