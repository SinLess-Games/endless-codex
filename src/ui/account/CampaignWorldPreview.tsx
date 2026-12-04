import { useCampaignSync } from "./useCampaignSync";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { type AccountPreferences } from "@/shared/schemas/account-profile";
import {
  builtInRulesets,
  campaignWorldRecordSchema,
  campaignWorldSchema,
  campaignWorldViewSchema,
  newCampaignSchema,
  type CampaignWorldDraft,
} from "@/shared/schemas/campaign-persistence";
import { accountReaderAttributes } from "./account-reader";

export type CampaignPreviewCall = (
  procedure: string,
  input: unknown,
  options?: { write?: boolean; csrf?: string; signal?: AbortSignal },
) => Promise<unknown>;
const outcome = z.object({ id: z.uuid() });
const blank: CampaignWorldDraft = { name: "", premise: "", startingLocation: "" };

function worldFields(form: FormData) {
  return {
    name: String(form.get("worldName") ?? ""),
    premise: String(form.get("worldPremise") ?? ""),
    startingLocation: String(form.get("worldStart") ?? ""),
  };
}

function WorldFields({ value = blank }: { value?: CampaignWorldDraft }) {
  return (
    <>
      <label>
        World name
        <Input name="worldName" defaultValue={value.name} required maxLength={100} />
      </label>
      <label>
        World premise <span className="text-sm">(optional)</span>
        <Textarea name="worldPremise" defaultValue={value.premise} maxLength={2000} />
      </label>
      <label>
        Starting location <span className="text-sm">(optional)</span>
        <Input name="worldStart" defaultValue={value.startingLocation} maxLength={160} />
      </label>
      <p className="text-sm">
        Campaign members can read this. Keep DM-only secrets out of these fields.
      </p>
    </>
  );
}

export function CreateCampaignPreview({
  call,
  proof,
  onCreated,
}: {
  call: CampaignPreviewCall;
  proof: () => Promise<string | null>;
  onCreated: (id: string) => void;
}) {
  const [includeWorld, setIncludeWorld] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const submitting = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const payload = newCampaignSchema.safeParse({
      name: fields.get("campaignName"),
      system: fields.get("system"),
      ...(includeWorld ? { world: worldFields(fields) } : {}),
    });
    if (!payload.success) {
      setNotice("Enter a campaign name, select a system, and name your world if adding one.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      const created = outcome.parse(
        await call("campaigns.create", payload.data, { write: true, csrf }),
      );
      form.reset();
      setIncludeWorld(false);
      setNotice("Campaign created.");
      onCreated(created.id);
    } catch {
      setNotice("Couldn’t create the campaign. Check your sign-in and try again.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <details className="rounded border p-3">
      <summary className="cursor-pointer font-heading">Create a campaign</summary>
      <form className="mt-3 grid gap-3" onSubmit={(event) => void submit(event)}>
        <label>
          Campaign name
          <Input name="campaignName" required maxLength={100} />
        </label>
        <label>
          <span id="new-campaign-system-label">Campaign system</span>
          <select
            name="system"
            aria-labelledby="new-campaign-system-label"
            className="shell-select block"
            required
            defaultValue=""
          >
            <option value="">Choose a system</option>
            {Object.entries(builtInRulesets).map(([id, rules]) => (
              <option key={id} value={id}>
                {rules.label}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm">The system cannot change after campaign creation.</p>
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={includeWorld}
            onChange={(event) => setIncludeWorld(event.target.checked)}
          />
          Create a world for this campaign
        </label>
        {includeWorld && (
          <fieldset className="grid gap-2 rounded border p-3" disabled={busy}>
            <legend>World setup</legend>
            <WorldFields />
          </fieldset>
        )}
        <Button type="submit" className="w-fit" disabled={busy}>
          Create campaign
        </Button>
        {notice && <p role="status">{notice}</p>}
      </form>
    </details>
  );
}

export function CampaignWorldPreview({
  campaignId,
  owner,
  call,
  proof,
  appearance,
}: {
  campaignId: string;
  owner: boolean;
  call: CampaignPreviewCall;
  proof: () => Promise<string | null>;
  appearance?: AccountPreferences;
}) {
  const [record, setRecord] = useState<z.infer<typeof campaignWorldViewSchema>>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [requested, setRequested] = useState(0);
  const editing = useRef(false);
  const saving = useRef(false);
  const [remoteChange, setRemoteChange] = useState(false);
  const onSyncChanged = useCallback(() => {
    if (editing.current || saving.current) {
      setRemoteChange(true);
      return;
    }
    setRequested((value) => value + 1);
  }, []);
  const checkSync = useCampaignSync(call, campaignId, null, onSyncChanged);

  useEffect(() => {
    const controller = new AbortController();
    void call("campaigns.world", { campaignId }, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (editing.current || saving.current) {
          setRemoteChange(true);
          return;
        }
        const parsed = campaignWorldViewSchema.safeParse(data);
        setRecord(parsed.success ? parsed.data : undefined);
        setRemoteChange(false);
      })
      .catch(() => {
        if (!controller.signal.aborted && !editing.current && !saving.current) setRecord(undefined);
      });
    return () => controller.abort();
  }, [call, campaignId, owner, requested]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record?.canEdit || !owner || saving.current) return;
    const change = campaignWorldSchema.safeParse(worldFields(new FormData(event.currentTarget)));
    if (!change.success) {
      setNotice("Enter a world name and check the field lengths.");
      return;
    }
    saving.current = true;
    setBusy(true);
    setNotice("");
    try {
      const csrf = await proof();
      if (!csrf) throw new Error();
      const data = await call(
        "campaigns.saveWorld",
        {
          campaignId,
          revision: record.world?.revision ?? 0,
          world: change.data,
        },
        { write: true, csrf },
      );
      const world = campaignWorldRecordSchema.parse(data);
      editing.current = false;
      setRemoteChange(false);
      setRecord({ canEdit: true, world });
      setNotice("World saved.");
    } catch {
      setNotice(
        "Couldn’t save the world. Reload it before trying again; someone may have edited it.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  if (!record) return null;
  return (
    <section
      id="campaign-world"
      aria-label="Campaign world"
      className="grid gap-3 rounded border p-3"
    >
      <h3 className="font-heading text-lg">Campaign world</h3>
      {record.world ? (
        <div {...accountReaderAttributes(appearance)} className="grid gap-2">
          <h4 className="font-semibold">{record.world.name}</h4>
          {record.world.premise && <p className="whitespace-pre-wrap">{record.world.premise}</p>}
          {record.world.startingLocation && (
            <p>Starting location: {record.world.startingLocation}</p>
          )}
        </div>
      ) : (
        <p>No world has been added yet.</p>
      )}
      {owner && record.canEdit && (
        <details>
          <summary className="cursor-pointer">
            {record.world ? "Edit campaign world" : "Add a campaign world"}
          </summary>
          <form
            key={record.world?.revision ?? 0}
            className="mt-2 grid gap-3"
            onSubmit={(event) => void save(event)}
            onChangeCapture={() => {
              editing.current = true;
            }}
          >
            <WorldFields value={record.world ?? blank} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                Save world
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (editing.current && !window.confirm("Discard unsaved world edits?")) return;
                  editing.current = false;
                  setNotice("");
                  setRequested((value) => value + 1);
                }}
              >
                Reload world
              </Button>
            </div>
          </form>
        </details>
      )}
      {remoteChange && (
        <p role="status">A newer campaign world is available. Your edits are unchanged.</p>
      )}
      <Button type="button" variant="outline" className="w-fit" onClick={checkSync}>
        Check for world updates
      </Button>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
