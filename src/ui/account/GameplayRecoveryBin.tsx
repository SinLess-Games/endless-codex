import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { readerDate } from "./account-reader";
import type { CampaignPreviewCall } from "./CampaignWorldPreview";
import type { AccountPreferences } from "@/shared/schemas/account-profile";

const entry = z.object({ id: z.string(), name: z.string(), recoveryUntil: z.number().nullable() });
const page = z.object({ items: z.array(entry), next: z.string().nullable() });

export function GameplayRecoveryBin({
  characterCampaignId,
  target,
  onChanged,
  call,
  proof,
  appearance,
}: {
  characterCampaignId?: string;
  target?: { id: string; name: string } | undefined;
  onChanged: (action: "delete" | "recover") => void;
  call: CampaignPreviewCall;
  proof: () => Promise<string | null>;
  appearance?: AccountPreferences | undefined;
}) {
  const [data, setData] = useState<z.infer<typeof page>>();
  const [after, setAfter] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const writing = useRef(false);
  const label = characterCampaignId ? "Character recovery" : "Campaign recovery";
  const kind = characterCampaignId ? "character" : "campaign";

  useEffect(() => {
    const controller = new AbortController();
    void call(
      characterCampaignId ? "campaigns.characterRecoveryBin" : "campaigns.recoveryBin",
      { ...(characterCampaignId ? { campaignId: characterCampaignId } : {}), after },
      { signal: controller.signal },
    )
      .then((raw) => {
        if (!controller.signal.aborted) setData(page.safeParse(raw).data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setData(undefined);
      });
    return () => controller.abort();
  }, [after, call, characterCampaignId, refresh]);

  async function change(action: "delete" | "recover", record: { id: string; name: string }) {
    if (writing.current) return;
    if (
      action === "delete" &&
      !window.confirm(
        `Delete "${record.name}"? It will be hidden immediately and can be recovered for 30 days.`,
      )
    )
      return;
    writing.current = true;
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      const raw = await call(
        characterCampaignId ? "campaigns.changeCharacterLifecycle" : "campaigns.changeLifecycle",
        {
          ...(characterCampaignId
            ? { campaignId: characterCampaignId, characterId: record.id }
            : { campaignId: record.id }),
          action,
          confirm: true,
        },
        { csrf, write: true },
      );
      entry.parse(raw);
      setNotice(action === "delete" ? "Moved to recovery for 30 days." : "Recovered.");
      onChanged(action);
    } catch {
      setNotice(
        "Couldn’t apply that change. The item may no longer be available or the recovery window may have closed.",
      );
    } finally {
      writing.current = false;
      setBusy(false);
      setAfter(undefined);
      setRefresh((value) => value + 1);
    }
  }

  if (!target && !data?.items.length && !after && !notice) return null;
  return (
    <section aria-label={label} className="grid gap-2 rounded border p-3">
      <h3 className="font-heading text-lg">{label}</h3>
      {target && (
        <Button
          type="button"
          variant="destructive"
          className="w-fit"
          disabled={busy}
          onClick={() => void change("delete", target)}
        >
          Delete {kind}: {target.name}
        </Button>
      )}
      {data?.items.map((row) => (
        <div className="flex flex-wrap items-center gap-2" key={row.id}>
          <span>{row.name}</span>
          {row.recoveryUntil !== null && (
            <span>
              Recover by{" "}
              <time dateTime={new Date(row.recoveryUntil).toISOString()}>
                {readerDate(new Date(row.recoveryUntil), appearance)}
              </time>
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void change("recover", row)}
          >
            Recover {kind}: {row.name}
          </Button>
        </div>
      ))}
      {data?.next && (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={busy}
          onClick={() => setAfter(data.next ?? undefined)}
        >
          More deleted {kind}s
        </Button>
      )}
      {after && (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={busy}
          onClick={() => setAfter(undefined)}
        >
          Back to first page
        </Button>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
