import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { campaignEquipmentPageSchema, CampaignSystem } from "@/shared/schemas/campaign-persistence";
import type { CampaignPreviewCall } from "./CampaignWorldPreview";

type Catalog = ReturnType<typeof campaignEquipmentPageSchema.parse>;

export function CampaignEquipmentCatalog({
  campaignId,
  call,
}: {
  campaignId: string;
  call: CampaignPreviewCall;
}) {
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [after, setAfter] = useState<string>();
  const [data, setData] = useState<Catalog>();
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    void call("campaigns.equipmentCatalog", { campaignId, query, after }, { signal: abort.signal })
      .then((raw) => {
        if (abort.signal.aborted) return;
        const parsed = campaignEquipmentPageSchema.safeParse(raw);
        setData(parsed.data);
        setLoading(false);
        if (parsed.success) setAvailable(true);
      })
      .catch(() => {
        if (abort.signal.aborted) return;
        setData(undefined);
        setLoading(false);
      });
    return () => abort.abort();
  }, [after, call, campaignId, query]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = draft.trim();
    if (value === query && after === undefined) return;
    setLoading(true);
    setAfter(undefined);
    setQuery(value);
  }

  if (!available && !data) return null;
  return (
    <section aria-label="Equipment catalog" className="grid gap-2 rounded border p-3">
      <h3 className="font-heading text-lg">Equipment catalog</h3>
      {data && (
        <p>
          {data.system === CampaignSystem.Dnd35 ? "D&D 3.5" : "Pathfinder 2e Remaster"} · catalog
          version {data.rulesetVersion}
        </p>
      )}
      <p>Starter equipment only. Browsing the catalog doesn’t add anything to your inventory.</p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={search}>
        <label>
          Find equipment
          <Input
            maxLength={80}
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
        </label>
        <Button type="submit" variant="outline">
          Search equipment
        </Button>
      </form>
      {loading ? (
        <p role="status">Loading equipment…</p>
      ) : !data ? (
        <p role="status">Equipment catalog unavailable.</p>
      ) : data.items.length === 0 ? (
        <p role="status">No matching equipment.</p>
      ) : (
        <ul aria-label="Equipment results" className="grid grid-cols-2 gap-1">
          {data.items.map((item) => (
            <li data-catalog-item={item.id} key={item.id}>
              {item.name}
            </li>
          ))}
        </ul>
      )}
      {data?.next && (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            setAfter(data.next ?? undefined);
          }}
        >
          More equipment
        </Button>
      )}
      {after && (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            setAfter(undefined);
          }}
        >
          Back to first page
        </Button>
      )}
    </section>
  );
}
