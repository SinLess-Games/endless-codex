import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  campaignEquipmentPageSchema,
  campaignJournalPageSchema,
  campaignRewardTargetsSchema,
  grantCampaignCurrencySchema,
  grantCampaignExperienceSchema,
  grantCampaignItemSchema,
} from "@/shared/schemas/campaign-persistence";
import type { AccountPreferences } from "@/shared/schemas/account-profile";
import { readerDate, readerNumber } from "./account-reader";
import type { CampaignPreviewCall } from "./CampaignWorldPreview";

const receipt = z.object({ state: z.enum(["granted", "already-granted"]) });
const actions = ["grantExperience", "grantItem", "grantCurrency"] as const;
type Action = (typeof actions)[number];
type Draft = {
  action: Action;
  fields: {
    operationId: string;
    characterId: string;
    amount: number;
    itemId?: string;
    denomination?: string;
  };
};
const limits: Record<Action, number> = {
  grantExperience: 99999999,
  grantItem: 10000,
  grantCurrency: 1000000,
};
const base = {
  grantExperience: grantCampaignExperienceSchema,
  grantItem: grantCampaignItemSchema,
  grantCurrency: grantCampaignCurrencySchema,
};
type Props = {
  campaignId: string;
  call: CampaignPreviewCall;
  appearance?: AccountPreferences | undefined;
  reloadKey: number;
};
type RewardsProps = Props & {
  canGrant: boolean;
  proof: () => Promise<string | null>;
  onGranted: () => void;
};

function RewardJournal({ campaignId, call, appearance, reloadKey }: Props) {
  const [before, setBefore] = useState<number>();
  const [data, setData] = useState<z.infer<typeof campaignJournalPageSchema>>();
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    void call(
      "campaigns.recentGameplayJournal",
      { campaignId, beforeSequence: before },
      { signal: controller.signal },
    )
      .then((raw) => {
        if (controller.signal.aborted) return;
        setData(campaignJournalPageSchema.safeParse(raw).data);
        setLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setData(undefined);
        setLoading(false);
      });
    return () => controller.abort();
  }, [call, campaignId, before, reloadKey]);
  if (!data && !loading) return null;
  return (
    <section aria-label="Gameplay journal" className="grid gap-2 rounded border p-3">
      <h3 className="font-heading text-lg">Gameplay journal</h3>
      <p>Recent rewards you’re allowed to see. Rewound rewards are kept in history.</p>
      {loading ? (
        <p role="status">Loading campaign journal…</p>
      ) : !data?.events.length ? (
        <p>No visible rewards yet.</p>
      ) : (
        <ul className="grid gap-1" aria-label="Reward history">
          {data.events.map((event) => {
            const count = readerNumber(event.amount, appearance);
            const reward =
              event.kind === "grant-experience"
                ? count + " XP"
                : event.kind === "grant-currency"
                  ? count + " " + (event.denomination ?? "coins")
                  : count + " × " + (event.itemName ?? "item");
            return (
              <li key={event.operationId}>
                <strong>{reward}</strong> for{" "}
                {event.recipientName ?? "a character no longer available"}
                {!event.onCurrentTimeline && <span> · Rewound or removed</span>}
                {" · "}
                <time dateTime={new Date(event.recordedAt).toISOString()}>
                  {readerDate(new Date(event.recordedAt), appearance)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {data?.next && (
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setBefore(data.next ?? undefined);
            }}
          >
            Older rewards
          </Button>
        )}
        {before && (
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setBefore(undefined);
            }}
          >
            Back to latest rewards
          </Button>
        )}
      </div>
    </section>
  );
}

export function CampaignRewards({
  campaignId,
  call,
  appearance,
  reloadKey,
  canGrant,
  proof,
  onGranted,
}: RewardsProps) {
  const [recipients, setRecipients] = useState<z.infer<typeof campaignRewardTargetsSchema>>();
  const [catalog, setCatalog] = useState<z.infer<typeof campaignEquipmentPageSchema>>();
  const [recipientPage, setRecipientPage] = useState<string>();
  const [itemPage, setItemPage] = useState<string>();
  const [action, setAction] = useState<Action>("grantExperience");
  const [pending, setPending] = useState<Draft>();
  const [amountInput, setAmountInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [journalRefresh, setJournalRefresh] = useState(0);
  const [targetsRefresh, setTargetsRefresh] = useState(0);
  const [refreshingTargets, setRefreshingTargets] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    if (!canGrant) return;
    const controller = new AbortController();
    void call(
      "campaigns.rewardTargets",
      { campaignId, after: recipientPage },
      { signal: controller.signal },
    )
      .then((raw) => {
        if (controller.signal.aborted) return;
        setRecipients(campaignRewardTargetsSchema.safeParse(raw).data);
        setRefreshingTargets(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setRecipients(undefined);
        setRefreshingTargets(false);
      });
    return () => controller.abort();
  }, [canGrant, call, campaignId, recipientPage, reloadKey, targetsRefresh]);

  useEffect(() => {
    if (!canGrant) return;
    const controller = new AbortController();
    void call(
      "campaigns.equipmentCatalog",
      { campaignId, after: itemPage },
      { signal: controller.signal },
    )
      .then((raw) => {
        if (!controller.signal.aborted) setCatalog(campaignEquipmentPageSchema.safeParse(raw).data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalog(undefined);
      });
    return () => controller.abort();
  }, [canGrant, call, campaignId, itemPage]);

  async function send(draft: Draft) {
    if (submitting.current || !canGrant) return;
    submitting.current = true;
    setBusy(true);
    setPending(draft);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      const result = receipt.parse(
        await call(
          "campaigns." + draft.action,
          { campaignId, ...draft.fields },
          { write: true, csrf },
        ),
      );
      setPending(undefined);
      setAmountInput("");
      setNotice(
        result.state === "already-granted"
          ? "Reward already saved. It was not granted twice."
          : "Reward granted.",
      );
      setJournalRefresh((value) => value + 1);
      onGranted();
    } catch {
      setNotice(
        "Couldn’t confirm the reward. Retry this same reward safely, or check the journal before starting a different one.",
      );
      setJournalRefresh((value) => value + 1);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || submitting.current) return;
    const data = new FormData(event.currentTarget);
    const parsed = base[action].safeParse({
      operationId: crypto.randomUUID(),
      characterId: String(data.get("recipient") ?? ""),
      amount: Number(data.get("quantity")),
      ...(action === "grantItem" ? { itemId: String(data.get("asset") ?? "") } : {}),
      ...(action === "grantCurrency" ? { denomination: String(data.get("coin") ?? "") } : {}),
    });
    if (!parsed.success) {
      setNotice("Choose a character and enter a valid amount.");
      return;
    }
    void send({ action, fields: parsed.data });
  }

  const unavailable = busy || !!pending;
  return (
    <>
      {canGrant && (
        <section aria-label="Dungeon Master rewards" className="grid gap-2 rounded border p-3">
          <h3 className="font-heading text-lg">Dungeon Master rewards</h3>
          <p>Rewards are saved directly to the chosen character. No player entry is needed.</p>
          {recipients && (
            <form className="grid gap-2" onSubmit={submit}>
              <label>
                Reward character{" "}
                <select
                  key={recipientPage ?? "first"}
                  className="shell-select"
                  name="recipient"
                  required
                  disabled={unavailable || refreshingTargets}
                >
                  <option value="">Select reward recipient</option>
                  {recipients.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              {(recipients.next || recipientPage) && (
                <div className="flex flex-wrap gap-2">
                  {recipients.next && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={unavailable || refreshingTargets}
                      onClick={() => {
                        setRefreshingTargets(true);
                        setRecipientPage(recipients.next ?? undefined);
                      }}
                    >
                      More characters
                    </Button>
                  )}
                  {recipientPage && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={unavailable || refreshingTargets}
                      onClick={() => {
                        setRefreshingTargets(true);
                        setRecipientPage(undefined);
                      }}
                    >
                      First characters
                    </Button>
                  )}
                </div>
              )}
              <label>
                Reward type{" "}
                <select
                  className="shell-select"
                  value={action}
                  disabled={unavailable}
                  onChange={(event) => {
                    const selected = actions.find((value) => value === event.currentTarget.value);
                    if (selected) {
                      setAction(selected);
                      setAmountInput("");
                    }
                  }}
                >
                  <option value="grantExperience">Experience points</option>
                  <option value="grantItem" disabled={!catalog?.items.length}>
                    Equipment
                  </option>
                  <option value="grantCurrency" disabled={!catalog}>
                    Coins
                  </option>
                </select>
              </label>
              {action === "grantItem" && (
                <>
                  <label>
                    Reward item{" "}
                    <select
                      key={itemPage ?? "first-assets"}
                      className="shell-select"
                      name="asset"
                      required
                      disabled={unavailable}
                    >
                      <option value="">Choose equipment</option>
                      {catalog?.items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {catalog?.next && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-fit"
                      disabled={unavailable}
                      onClick={() => setItemPage(catalog.next ?? undefined)}
                    >
                      More reward items
                    </Button>
                  )}
                  {itemPage && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-fit"
                      disabled={unavailable}
                      onClick={() => setItemPage(undefined)}
                    >
                      First reward items
                    </Button>
                  )}
                </>
              )}
              {action === "grantCurrency" && (
                <label>
                  Coin denomination{" "}
                  <select name="coin" className="shell-select" disabled={unavailable}>
                    <option value="gp">Gold (gp)</option>
                    <option value="sp">Silver (sp)</option>
                    <option value="cp">Copper (cp)</option>
                    <option value="pp">Platinum (pp)</option>
                  </select>
                </label>
              )}
              <label>
                Reward amount{" "}
                <Input
                  key={action}
                  name="quantity"
                  value={amountInput}
                  onChange={(event) => setAmountInput(event.currentTarget.value)}
                  type="number"
                  min={1}
                  max={limits[action]}
                  step={1}
                  required
                  disabled={unavailable}
                />
              </label>
              <Button
                type="submit"
                className="w-fit"
                disabled={
                  unavailable ||
                  refreshingTargets ||
                  !recipients.items.length ||
                  (action === "grantItem" && !catalog?.items.length)
                }
              >
                Grant reward
              </Button>
            </form>
          )}
          {!recipients?.items.length && <p>No eligible characters to reward.</p>}
          <Button
            type="button"
            variant="outline"
            className="w-fit"
            disabled={unavailable || refreshingTargets}
            onClick={() => {
              setRefreshingTargets(true);
              setTargetsRefresh((value) => value + 1);
            }}
          >
            Refresh reward characters
          </Button>
          {pending && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={busy} onClick={() => void send(pending)}>
                Retry same reward
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Discard this pending attempt? Check the journal first so you don’t send the same reward twice.",
                    )
                  )
                    setPending(undefined);
                }}
              >
                Discard pending reward
              </Button>
            </div>
          )}
          {notice && <p role="status">{notice}</p>}
        </section>
      )}
      <RewardJournal
        key={reloadKey + ":" + journalRefresh}
        campaignId={campaignId}
        call={call}
        appearance={appearance}
        reloadKey={reloadKey}
      />
    </>
  );
}
