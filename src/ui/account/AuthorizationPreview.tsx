import { SignOutButton } from "./SignOutButton";
import campaignEmblem from "@/ui/assets/brand/book-emblem.webp";
import "./campaign-workspace.css";
import {
  BookOpen,
  ScrollText,
  Users,
  Backpack,
  Map,
  Layers,
  Swords,
  Shield,
  Home,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import {
  builtInRulesets,
  campaignSystemSchema,
  campaignCoinSchema,
} from "@/shared/schemas/campaign-persistence";
import { CampaignRewards } from "./CampaignRewards";
import { CampaignEquipmentCatalog } from "./CampaignEquipmentCatalog";
import { GameplayRecoveryBin } from "./GameplayRecoveryBin";
import { CampaignProgress } from "./CampaignProgress";
import { CampaignCheckpointsPreview } from "./CampaignCheckpointsPreview";
import { CampaignSheetPreview } from "./CampaignSheetPreview";
import { CampaignWorldPreview, CreateCampaignPreview } from "./CampaignWorldPreview";
import { type AccountPreferences } from "@/shared/schemas/account-profile";
import { accountReaderAttributes, readerDate, readerNumber } from "./account-reader";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { builtInThemes, themeVariables } from "@/ui/themes/theme-engine";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { campaignDelegations, globalRoles, globalRoleLabels } from "@/shared/auth/roles";

const base = "/api/v1/trpc";
const csrfShape = z.object({ csrfToken: z.string().regex(/^[0-9a-f]{64}$/) });
const campaignIdShape = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
const eventShape = z.object({ kind: z.string(), recordedAt: z.number() });
const noticeShape = eventShape.extend({
  campaignId: z.string(),
  invitationId: z.string().nullable(),
});
const accessShape = z.object({
  name: z.string(),
  role: z.enum(["dungeon-master", "assistant-dungeon-master", "custom", "player"]),
  grants: z.array(z.enum(campaignDelegations)),
  nameOfCustomRole: z.string().nullable(),
});
const disputeShape = z.object({
  id: z.string(),
  summary: z.string(),
  resolution: z.string().nullable(),
});
const namedPage = z.object({
  items: z.array(z.object({ id: campaignIdShape, name: z.string() })).max(50),
  next: campaignIdShape.nullable(),
});
const inventoryPage = z.object({
  items: z
    .array(
      z.object({
        id: campaignIdShape,
        itemId: campaignIdShape,
        quantity: z.number(),
        name: z.string(),
      }),
    )
    .max(50),
  next: campaignIdShape.nullable(),
});
const staffTargetShape = z.object({
  items: z.array(
    z.object({
      id: campaignIdShape,
      name: z.string(),
      email: z.string(),
      role: z.string(),
      mfaReady: z.number(),
    }),
  ),
  next: campaignIdShape.nullable(),
});
const moneyShape = z.strictObject({
  coins: z
    .array(
      z.strictObject({ denomination: campaignCoinSchema, balance: z.number().int().nonnegative() }),
    )
    .max(4),
});
const roleLabels = {
  "dungeon-master": "Dungeon Master",
  "assistant-dungeon-master": "Assistant Dungeon Master",
  custom: "Custom role",
  player: "Player",
};
const envelope = z.object({ result: z.object({ data: z.unknown() }) });
async function call(
  procedure: string,
  input: unknown,
  options: { write?: boolean; csrf?: string; signal?: AbortSignal } = {},
) {
  const url =
    base +
    "/" +
    procedure +
    (options.write ? "" : "?" + new URLSearchParams({ input: JSON.stringify(input) }));
  const response = await fetch(url, {
    method: options.write ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    signal: options.signal,
    headers: options.write
      ? {
          "Content-Type": "application/json",
          ...(options.csrf ? { "X-CSRF-Token": options.csrf } : {}),
        }
      : {},
    body: options.write ? JSON.stringify(input) : undefined,
  });
  return response.ok ? envelope.parse(await response.json()).result.data : null;
}
async function csrf(signal?: AbortSignal) {
  const value = await call("authorization.csrf", null, { write: true, signal });
  return value === null ? null : csrfShape.parse(value).csrfToken;
}
const eventLabels: Record<string, string> = {
  invite: "Campaign invitation",
  "accept-invite": "Joined campaign",
  "remove-member": "Removed from campaign",
  "resolve-dispute": "Dispute resolved",
  "set-assistant": "Assistant permissions assigned",
  "remove-assistant": "Assistant assignment revoked",
  "save-role": "Custom role saved",
  "delete-role": "Custom role deleted",
  "set-custom": "Custom role assigned",
  "remove-custom": "Custom assignment revoked",
  "offer-transfer": "Ownership transfer offered",
  "cancel-transfer": "Ownership offer canceled",
  "accept-transfer": "Campaign ownership transferred",
};

const ownerCommands = [
  { kind: "set-assistant", title: "Set assistant permissions", fields: ["target", "permissions"] },
  { kind: "remove-assistant", title: "Revoke assistant assignment", fields: ["target"] },
  {
    kind: "save-role",
    title: "Create or update custom role",
    fields: ["role", "name", "permissions"],
  },
  { kind: "delete-role", title: "Delete custom role", fields: ["role"] },
  { kind: "set-custom", title: "Assign custom role", fields: ["target", "role"] },
  { kind: "remove-custom", title: "Revoke custom assignment", fields: ["target"] },
  { kind: "offer-transfer", title: "Offer ownership transfer", fields: ["target"] },
] as const;

type Surface = "combined" | "campaigns" | "staff";

export function AuthorizationPreview({
  surface = "combined",
  appearance,
}: {
  surface?: Surface;
  appearance?: AccountPreferences;
}) {
  const theme =
    appearance && appearance.themePreset !== "device"
      ? builtInThemes[appearance.themePreset]
      : undefined;
  const spanish = appearance?.displayLanguage === "es";
  const copy = (en: string, es: string) => (spanish ? es : en);
  const campaignView = surface !== "staff";
  const [campaign, setCampaign] = useState("");
  const [selected, setSelected] = useState("");
  const [access, setAccess] = useState<z.infer<typeof accessShape> | null>(null);
  const [history, setHistory] = useState<z.infer<typeof eventShape>[]>([]);
  const [notices, setNotices] = useState<z.infer<typeof noticeShape>[]>([]);
  const [disputes, setDisputes] = useState<z.infer<typeof disputeShape>[]>([]);
  const [offer, setOffer] = useState<string | null>(null);
  const [staff, setStaff] = useState(false);
  const [staffTargets, setStaffTargets] = useState<z.infer<typeof staffTargetShape> | null>(null);
  const [staffAfter, setStaffAfter] = useState("");
  const [staffRevision, setStaffRevision] = useState(0);
  useEffect(() => {
    if (!staff || surface === "campaigns") return;
    const controller = new AbortController();
    void call("authorization.staffTargets", staffAfter ? { after: staffAfter } : {}, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted)
          setStaffTargets(data === null ? null : staffTargetShape.parse(data));
      })
      .catch(() => {
        if (!controller.signal.aborted) setStaffTargets(null);
      });
    return () => controller.abort();
  }, [staff, surface, staffAfter, staffRevision]);

  const [campaigns, setCampaigns] = useState<z.infer<typeof namedPage> | null>(null);
  const [characters, setCharacters] = useState<z.infer<typeof namedPage> | null>(null);
  const [character, setCharacter] = useState("");
  const [inventory, setInventory] = useState<z.infer<typeof inventoryPage> | null>(null);
  const [money, setMoney] = useState<z.infer<typeof moneyShape> | null>(null);
  const [hasAccount, setHasAccount] = useState(false);
  const [persistencePreview, setPersistencePreview] = useState(false);
  const [command, setCommand] = useState("set-assistant");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Checking your account…");
  const operation = useRef(false);
  const patch = useRef<AbortController | null>(null);

  const loadWorkspace = useCallback(
    async (id: string, characterId: string, signal: AbortSignal) => {
      const options = { signal };
      const [staffState, list, inbox, persistenceState, selectedData] = await Promise.all([
        call("authorization.canManageStaff", null, options),
        campaignView ? call("campaigns.list", {}, options) : null,
        campaignView ? call("campaigns.inbox", null, options) : null,
        campaignView ? call("campaigns.persistencePreview", null, options) : null,
        campaignView && id
          ? Promise.all([
              call("campaigns.access", { campaignId: id }, options),
              call("campaigns.offer", { campaignId: id }, options),
              call("campaigns.history", { campaignId: id }, options),
              call("campaigns.disputes", { campaignId: id }, options),
              call("characters.listOwn", { campaignId: id }, options),
              characterId ? call("inventory.list", { campaignId: id, characterId }, options) : null,
              characterId
                ? call("inventory.coins", { campaignId: id, characterId }, options)
                : null,
            ])
          : null,
      ]);
      if (signal.aborted) return;
      const [
        permission = null,
        currentOffer = null,
        events = null,
        openDisputes = null,
        own = null,
        items = null,
        coins = null,
      ] = selectedData ?? [];
      const canView = permission !== null;
      setStaff(staffState === true);
      setHasAccount(staffState !== null);
      setPersistencePreview(persistenceState === true);
      setCampaigns(list === null ? null : namedPage.parse(list));
      setNotices(inbox === null ? [] : z.array(noticeShape).parse(inbox));
      setAccess(canView ? accessShape.parse(permission) : null);
      setOffer(
        canView && currentOffer !== null
          ? z.object({ id: campaignIdShape }).parse(currentOffer).id
          : null,
      );
      setHistory(canView && events !== null ? z.array(eventShape).parse(events) : []);
      setDisputes(
        canView && openDisputes !== null ? z.array(disputeShape).parse(openDisputes) : [],
      );
      setCharacters(canView && own !== null ? namedPage.parse(own) : null);
      setInventory(canView && items !== null ? inventoryPage.parse(items) : null);
      setMoney(canView && coins !== null ? moneyShape.parse(coins) : null);
    },
    [campaignView],
  );

  const refresh = useCallback(
    async (id: string, characterId: string) => {
      patch.current?.abort();
      const controller = new AbortController();
      patch.current = controller;
      try {
        await loadWorkspace(id, characterId, controller.signal);
        return !controller.signal.aborted;
      } catch {
        if (!controller.signal.aborted) {
          setStaff(false);
          setHasAccount(false);
          setPersistencePreview(false);
          setAccess(null);
          setCampaigns(null);
          setNotices([]);
          setCharacters(null);
          setInventory(null);
          setMoney(null);
          setHistory([]);
          setDisputes([]);
          setOffer(null);
          setStatus("Couldn’t check access. Private data and controls are hidden.");
        }
        return false;
      }
    },
    [loadWorkspace],
  );

  useEffect(() => {
    const reload = () => {
      if (!operation.current && document.visibilityState === "visible") {
        void refresh(campaign, character).then((loaded) => {
          if (loaded) setStatus((value) => (value.startsWith("Checking") ? "" : value));
        });
      }
    };
    reload();
    window.addEventListener("focus", reload);
    window.addEventListener("pageshow", reload);
    document.addEventListener("visibilitychange", reload);
    const interval = window.setInterval(reload, 15_000);
    return () => {
      window.removeEventListener("focus", reload);
      window.removeEventListener("pageshow", reload);
      document.removeEventListener("visibilitychange", reload);
      window.clearInterval(interval);
      patch.current?.abort();
    };
  }, [campaign, character, refresh]);

  function openCampaign(id: string) {
    patch.current?.abort();
    setAccess(null);
    setOffer(null);
    setHistory([]);
    setDisputes([]);
    setCharacters(null);
    setInventory(null);
    setMoney(null);
    setCharacter("");
    setStatus("");
    if (id === campaign && !character) void refresh(id, "");
    else setCampaign(id);
  }

  async function perform(action: () => Promise<string>) {
    if (operation.current) return;
    operation.current = true;
    patch.current?.abort();
    setBusy(true);
    try {
      setStatus(await action());
    } catch {
      setStatus("That action couldn’t be completed.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  async function change(id: string, endpoint: string, body: object) {
    const procedure =
      endpoint === "/staff-command"
        ? "authorization.changeStaffRole"
        : endpoint === "/membership"
          ? "campaigns.changeMembership"
          : "campaigns.changeRole";
    const token = await csrf();
    const input = id ? { campaignId: id, command: body } : body;
    const saved = token && (await call(procedure, input, { write: true, csrf: token })) !== null;
    // Re-read even for a denial so revoked controls never stay on screen.
    if (endpoint === "/staff-command") setStaffRevision((x) => x + 1);
    await refresh(id || campaign, id === campaign ? character : "");
    if (!saved)
      return "Change not applied. Check your access and sign in again with MFA for sensitive changes.";
    if (id && id !== campaign) {
      setCampaign(id);
      setSelected(id);
      setCharacter("");
    }
    return "Change saved.";
  }

  const [restoreVersion, setRestoreVersion] = useState(0);
  const [rewardTargetsVersion, setRewardTargetsVersion] = useState(0);
  const owner = access?.role === "dungeon-master";
  const designedWorkspace = surface === "campaigns";
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [rulesetLabel, setRulesetLabel] = useState<{ campaignId: string; label: string }>();
  useEffect(() => {
    if (!campaign || !persistencePreview || !access) return;
    const controller = new AbortController();
    void call("campaigns.ruleset", { campaignId: campaign }, { signal: controller.signal })
      .then((raw) => {
        const pin = z.object({ system: campaignSystemSchema }).safeParse(raw);
        if (!controller.signal.aborted && pin.success)
          setRulesetLabel({ campaignId: campaign, label: builtInRulesets[pin.data.system].label });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [campaign, persistencePreview, access]);
  const workspaceLinks = [
    { label: "Overview", href: "#campaign-overview", icon: Home },
    ...(persistencePreview
      ? [
          { label: "Story", href: "#campaign-story", icon: BookOpen },
          { label: "Characters", href: "#your-characters", icon: Users },
          { label: "Inventory", href: "#campaign-inventory", icon: Backpack },
          { label: "Quests", href: "#campaign-progress", icon: Swords },
          { label: "Encounters", href: "#campaign-progress", icon: Swords },
          { label: "Journal", href: "#campaign-story", icon: ScrollText },
          { label: "World", href: "#campaign-world", icon: Map },
          { label: "Checkpoints", href: "#campaign-sidebar", icon: Layers },
          { label: "Access & roles", href: "#campaign-access", icon: Shield },
        ]
      : []),
  ];
  const permitted = (permission: (typeof campaignDelegations)[number]) =>
    access?.grants.includes(permission);
  const ownerCommand = ownerCommands.find(({ kind }) => kind === command);
  function submitRole(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownerCommand || !owner) return;
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(
      ownerCommand.fields
        .filter((field) => field !== "permissions")
        .map((field) => [field, String(form.get(field) ?? "").trim()]),
    );
    void perform(() =>
      change(campaign, "/command", {
        kind: command,
        ...body,
        ...(ownerCommand.fields.some((field) => field === "permissions")
          ? { permissions: form.getAll("permissions") }
          : {}),
        ...(command === "offer-transfer" ? { confirm: true } : {}),
      }),
    );
  }

  return (
    <DesignSurface
      surface={theme ? "refined" : undefined}
      scheme={theme?.scheme}
      personalVariables={theme && themeVariables(theme, appearance)}
      className={
        designedWorkspace ? "account-workspace-theme campaign-workspace" : "account-workspace-theme"
      }
      data-account-theme={appearance?.themePreset}
    >
      <section className="site-detail-card grid gap-4" aria-labelledby="authorization-title">
        {designedWorkspace && (
          <header className="campaign-topbar">
            <a className="campaign-brand" href="/">
              <img src={campaignEmblem} alt="" />
              <span>Endless Codex</span>
            </a>
            <div className="campaign-topbar-current">
              <span>Campaign</span>
              {hasAccount && campaigns !== null ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (selected) openCampaign(selected);
                  }}
                  className="campaign-header-picker"
                >
                  <select
                    className="shell-select"
                    aria-label={copy("Choose a campaign", "Elegir una campaña")}
                    value={selected}
                    onChange={(event) => {
                      const id = event.target.value;
                      setSelected(id);
                      openCampaign(id);
                    }}
                    disabled={busy}
                  >
                    <option value="">{copy("Select a campaign", "Seleccionar una campaña")}</option>
                    {campaigns.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" variant="outline" disabled={busy || !selected}>
                    {copy("Open campaign", "Abrir campaña")}
                  </Button>
                </form>
              ) : (
                <strong>{access?.name ?? "Select a campaign"}</strong>
              )}
            </div>
            {access && rulesetLabel?.campaignId === campaign && (
              <span className="campaign-ruleset">{rulesetLabel.label}</span>
            )}
            <span className="campaign-topbar-save">
              {access ? "Server-authoritative saves" : "Protected workspace"}
            </span>
            <a href="/account" className="campaign-account-link">
              My account
            </a>
            <SignOutButton />
          </header>
        )}
        <h1
          className={designedWorkspace ? "sr-only" : "font-heading text-2xl"}
          id="authorization-title"
          lang={spanish ? "es" : "en"}
        >
          {surface === "staff"
            ? "Administration"
            : surface === "campaigns"
              ? copy("Campaign workspace", "Espacio de campaña")
              : copy("Campaign access and roles", "Acceso y roles de campaña")}
        </h1>
        {!designedWorkspace && (
          <p>
            Protected development preview only. Sensitive changes require a sign-in with MFA within
            the last five minutes.
          </p>
        )}
        <p className={designedWorkspace ? "campaign-workspace-status" : undefined} role="status">
          {status ||
            (!hasAccount
              ? "Sign in to an eligible account to continue."
              : surface === "staff" && !staff
                ? "Staff assignment is unavailable for this session."
                : "")}
        </p>
        <nav
          aria-label="Workspace navigation"
          className={designedWorkspace ? "campaign-utility" : "flex flex-wrap items-center gap-2"}
        >
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void perform(async () =>
                (await refresh(campaign, character))
                  ? "Access refreshed."
                  : "Couldn’t check access.",
              )
            }
          >
            Refresh access
          </Button>
          {surface === "campaigns" && staff && (
            <Button asChild variant="outline">
              <a href="/admin">Administration</a>
            </Button>
          )}
          {surface === "staff" && (
            <Button asChild variant="outline">
              <a href="/app">Back to campaigns</a>
            </Button>
          )}
        </nav>
        <div
          className={designedWorkspace ? "campaign-workspace-layout" : "grid gap-4"}
          data-campaign-open={designedWorkspace && access ? "true" : undefined}
          data-rail-collapsed={designedWorkspace && railCollapsed ? "true" : undefined}
        >
          {designedWorkspace && (
            <aside className="campaign-workspace-rail">
              <nav aria-label="Campaign workspace sections">
                {workspaceLinks.map(({ label, href, icon: Icon }) => (
                  <a
                    key={label}
                    href={label === "Overview" || access ? href : "#campaign-overview"}
                    title={
                      label === "Overview" || access ? label : "Select a campaign to open " + label
                    }
                    aria-label={label}
                    aria-disabled={label !== "Overview" && !access ? true : undefined}
                    onClick={(event) => {
                      if (label !== "Overview" && !access) event.preventDefault();
                    }}
                  >
                    <Icon aria-hidden="true" size={19} />
                    <span>{label}</span>
                  </a>
                ))}
              </nav>
              <button
                className="campaign-rail-toggle"
                type="button"
                aria-label={
                  railCollapsed ? "Expand campaign navigation" : "Collapse campaign navigation"
                }
                aria-expanded={!railCollapsed}
                onClick={() => setRailCollapsed((value) => !value)}
              >
                {railCollapsed ? (
                  <ChevronsRight aria-hidden="true" size={20} />
                ) : (
                  <ChevronsLeft aria-hidden="true" size={20} />
                )}
              </button>
            </aside>
          )}
          <div
            className="campaign-workspace-body"
            id={designedWorkspace ? undefined : "campaign-overview"}
            tabIndex={designedWorkspace ? 0 : undefined}
            aria-label={designedWorkspace ? "Campaign content" : undefined}
          >
            {designedWorkspace && !access && (
              <div className="campaign-empty-layout" id="campaign-overview">
                <div className="campaign-main-column">
                  <div className="campaign-hero campaign-welcome-hero">
                    <div className="campaign-workspace-kicker">Campaign overview</div>
                    <h2 className="font-heading">Your next adventure awaits</h2>
                    <p>Open an existing campaign or create a new world.</p>
                    {persistencePreview && (
                      <a
                        className="campaign-new-link"
                        href="#campaign-tools"
                        onClick={() => {
                          const details =
                            document.querySelector<HTMLDetailsElement>("#campaign-tools details");
                          if (details) details.open = true;
                        }}
                      >
                        Begin a new campaign
                      </a>
                    )}
                  </div>
                  <section className="campaign-story-panel" aria-label="Campaign story empty state">
                    <div className="campaign-workspace-kicker">Active session</div>
                    <h3 className="font-heading text-xl">Your story starts here</h3>
                    <p>
                      Choose a campaign below to open its story, characters, and saved gameplay
                      history.
                    </p>
                    <div className="campaign-empty-journal">
                      <ScrollText size={23} aria-hidden="true" />
                      <div>
                        <strong>Gameplay journal</strong>
                        <p>No campaign selected. Your recorded actions will appear here.</p>
                      </div>
                    </div>
                  </section>
                </div>
                <aside className="campaign-side-column" aria-label="Campaign overview sidebar">
                  <section className="campaign-party-panel">
                    <h3 className="font-heading text-lg">
                      <Users size={20} aria-hidden="true" /> Party
                    </h3>
                    <p>Select a campaign to see your characters.</p>
                  </section>
                  <section className="campaign-party-panel">
                    <h3 className="font-heading text-lg">
                      <Layers size={20} aria-hidden="true" /> Campaign checkpoints
                    </h3>
                    <p>No campaign selected. Saved checkpoints will appear here.</p>
                    <Button disabled>Create checkpoint</Button>
                    <Button variant="outline" disabled>
                      Restore to checkpoint
                    </Button>
                  </section>
                </aside>
              </div>
            )}
            <div
              id="campaign-tools"
              className={designedWorkspace ? "campaign-picker-panel" : "grid gap-3"}
            >
              {hasAccount && campaignView && (
                <>
                  {persistencePreview && (!designedWorkspace || !campaign) && (
                    <CreateCampaignPreview
                      call={call}
                      proof={csrf}
                      onCreated={(id) => {
                        setSelected(id);
                        openCampaign(id);
                      }}
                    />
                  )}
                  {persistencePreview && (
                    <GameplayRecoveryBin
                      target={
                        owner && campaign && access
                          ? { id: campaign, name: access.name }
                          : undefined
                      }
                      call={call}
                      proof={csrf}
                      appearance={appearance}
                      onChanged={(action) => {
                        if (action === "delete") {
                          setSelected("");
                          openCampaign("");
                        }
                        void refresh(
                          action === "delete" ? "" : campaign,
                          action === "delete" ? "" : character,
                        );
                      }}
                    />
                  )}
                  {!designedWorkspace &&
                    (campaigns === null ? (
                      <p>Campaigns are unavailable in this session.</p>
                    ) : campaigns.items.length === 0 ? (
                      <p>You are not a member of any active campaigns.</p>
                    ) : (
                      <form
                        className="grid gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (selected) openCampaign(selected);
                        }}
                      >
                        <label>
                          <span lang={spanish ? "es" : "en"}>
                            {copy("Choose a campaign", "Elegir una campaña")}
                          </span>{" "}
                          <select
                            className="shell-select"
                            value={selected}
                            onChange={(event) => setSelected(event.target.value)}
                            required
                          >
                            <option value="">
                              {copy("Select a campaign", "Seleccionar una campaña")}
                            </option>
                            {campaigns.items.map((item) => (
                              <option value={item.id} key={item.id}>
                                {item.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <Button type="submit" className="w-fit" disabled={busy || !selected}>
                          <span lang={spanish ? "es" : "en"}>
                            {copy("Open campaign", "Abrir campaña")}
                          </span>
                        </Button>
                      </form>
                    ))}
                  {campaigns?.next && <p>Showing the first 50 active campaigns.</p>}
                  {campaign && !access && <p>Campaign details are not available.</p>}
                  <h2 className="font-heading text-xl" lang={spanish ? "es" : "en"}>
                    {copy("Membership notices", "Avisos de membresía")}
                  </h2>
                  {notices.length === 0 ? (
                    <p>No notices.</p>
                  ) : (
                    <ul className="grid gap-2" {...accountReaderAttributes(appearance)}>
                      {notices.map((notice, index) => (
                        <li key={notice.kind + notice.recordedAt + index}>
                          {eventLabels[notice.kind] ?? "Membership changed"} · {notice.campaignId}
                          {notice.invitationId && (
                            <Button
                              type="button"
                              disabled={busy}
                              variant="outline"
                              onClick={() => {
                                if (confirm("Join this campaign?"))
                                  void perform(() =>
                                    change(notice.campaignId, "/membership", {
                                      kind: "accept-invite",
                                      invitation: notice.invitationId,
                                      confirm: true,
                                    }),
                                  );
                              }}
                            >
                              Accept invitation
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
            {access && (
              <section
                aria-label="Current campaign"
                id={designedWorkspace ? "campaign-overview" : undefined}
                className={designedWorkspace ? "campaign-current" : "grid gap-3 rounded border p-3"}
              >
                <div className={designedWorkspace ? "campaign-hero" : undefined}>
                  <div className="campaign-workspace-kicker">Campaign overview</div>
                  <h2 className="font-heading text-xl">{access.name}</h2>
                  {rulesetLabel?.campaignId === campaign && (
                    <span className="campaign-ruleset">{rulesetLabel.label}</span>
                  )}
                </div>
                {persistencePreview && !designedWorkspace && (
                  <nav aria-label="Campaign sections" className="flex flex-wrap gap-2">
                    <Button asChild variant="outline">
                      <a href="#campaign-world">World</a>
                    </Button>
                    <Button asChild variant="outline">
                      <a href="#your-characters">Characters</a>
                    </Button>
                    {owner && (
                      <Button asChild variant="outline">
                        <a href="#campaign-checkpoints">Checkpoints</a>
                      </Button>
                    )}
                  </nav>
                )}
                <div className={designedWorkspace ? "campaign-content-grid" : "grid gap-3"}>
                  <div className="campaign-main-column">
                    {persistencePreview && (
                      <section
                        id="campaign-story"
                        className={designedWorkspace ? "campaign-story-panel" : "grid gap-2"}
                      >
                        <div className="campaign-workspace-kicker">Active campaign</div>
                        <h3 className="font-heading text-xl">Story and gameplay journal</h3>
                        <p>
                          Confirmed gameplay changes are saved to this campaign. AI narration is not
                          enabled in this phase.
                        </p>
                        {persistencePreview && campaign && (
                          <CampaignRewards
                            key={campaign + "-rewards"}
                            campaignId={campaign}
                            call={call}
                            proof={csrf}
                            appearance={appearance}
                            reloadKey={restoreVersion + rewardTargetsVersion}
                            canGrant={owner || permitted("rewards") === true}
                            onGranted={() => void refresh(campaign, character)}
                          />
                        )}
                      </section>
                    )}
                    {persistencePreview && (
                      <CampaignWorldPreview
                        key={campaign}
                        campaignId={campaign}
                        owner={owner}
                        call={call}
                        proof={csrf}
                        appearance={appearance}
                      />
                    )}
                    {persistencePreview && campaign && owner && (
                      <div id="campaign-progress">
                        <CampaignProgress
                          key={campaign + "-progress-" + restoreVersion}
                          campaignId={campaign}
                          call={call}
                          proof={csrf}
                        />
                      </div>
                    )}
                    <div id="campaign-access" className="grid gap-2">
                      <p {...accountReaderAttributes(appearance)}>
                        <span lang={spanish ? "es" : "en"}>{copy("Your role:", "Tu rol:")}</span>{" "}
                        {access.nameOfCustomRole ?? roleLabels[access.role]}.
                      </p>
                      {access.grants.length !== 0 && (
                        <p>
                          Permissions:{" "}
                          {access.grants.map((grant) => grant.replaceAll("-", " ")).join(", ")}.
                        </p>
                      )}
                    </div>
                    <section
                      id="your-characters"
                      aria-label="Your characters"
                      className="grid gap-2 rounded border p-3"
                    >
                      <h3 className="font-heading text-lg">Your characters</h3>
                      {characters === null ? (
                        <p>Character access is unavailable.</p>
                      ) : characters.items.length === 0 ? (
                        <p>You have no active characters in this campaign.</p>
                      ) : (
                        <label>
                          Choose a character{" "}
                          <select
                            className="shell-select"
                            value={character}
                            onChange={(event) => {
                              patch.current?.abort();
                              setInventory(null);
                              setMoney(null);
                              setCharacter(event.target.value);
                            }}
                            disabled={busy}
                          >
                            <option value="">Select a character</option>
                            {characters.items.map((entry) => (
                              <option key={entry.id} value={entry.id}>
                                {entry.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {characters?.next && <p>Showing the first 50 active characters.</p>}
                      {persistencePreview && campaign && (
                        <CampaignSheetPreview
                          key={campaign + ":" + restoreVersion}
                          campaignId={campaign}
                          characterId={character}
                          call={call}
                          proof={csrf}
                          onCreated={(id) => {
                            setRewardTargetsVersion((value) => value + 1);
                            patch.current?.abort();
                            setInventory(null);
                            setMoney(null);
                            setCharacter(id);
                          }}
                        />
                      )}
                      {persistencePreview && campaign && (
                        <GameplayRecoveryBin
                          key={campaign + "-recovery"}
                          characterCampaignId={campaign}
                          target={characters?.items.find((entry) => entry.id === character)}
                          call={call}
                          proof={csrf}
                          appearance={appearance}
                          onChanged={(action) => {
                            setRewardTargetsVersion((value) => value + 1);
                            if (action === "delete") {
                              setCharacter("");
                              setInventory(null);
                              setMoney(null);
                              setRestoreVersion((value) => value + 1);
                            }
                            void refresh(campaign, action === "delete" ? "" : character);
                          }}
                        />
                      )}
                      {persistencePreview && campaign && (
                        <CampaignEquipmentCatalog
                          key={campaign + "-equipment"}
                          campaignId={campaign}
                          call={call}
                        />
                      )}
                      <div id="campaign-inventory">
                        {character && (
                          <section aria-label="Character inventory">
                            <h4 className="font-semibold">Inventory</h4>
                            {money && (
                              <section aria-label="Coin purse" className="my-2">
                                <h5 className="font-semibold">Coin purse</h5>
                                {money.coins.length ? (
                                  <ul className="flex flex-wrap gap-3">
                                    {money.coins.map(({ denomination, balance }) => (
                                      <li key={denomination}>
                                        {readerNumber(balance, appearance)} {denomination}
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p>No coins recorded.</p>
                                )}
                              </section>
                            )}
                            {inventory === null ? (
                              <p>Inventory is unavailable.</p>
                            ) : inventory.items.length === 0 ? (
                              <p>Inventory is empty.</p>
                            ) : (
                              <ul {...accountReaderAttributes(appearance)}>
                                {inventory.items.map((entry) => (
                                  <li key={entry.id}>
                                    {entry.name} × {readerNumber(entry.quantity, appearance)}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {inventory?.next && <p>Showing the first 50 inventory entries.</p>}
                          </section>
                        )}
                      </div>
                    </section>
                    {offer && (
                      <Button
                        className="w-fit"
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const kind = owner ? "cancel-transfer" : "accept-transfer";
                          if (
                            confirm(
                              owner
                                ? "Cancel the pending transfer?"
                                : "Accept ownership of this campaign?",
                            )
                          )
                            void perform(() =>
                              change(campaign, "/command", {
                                kind,
                                offer,
                                ...(owner ? {} : { confirm: true }),
                              }),
                            );
                        }}
                      >
                        {owner ? "Cancel ownership offer" : "Accept ownership"}
                      </Button>
                    )}
                    {owner && (
                      <form onSubmit={submitRole} className="grid gap-2">
                        <label>
                          Role action{" "}
                          <select
                            value={command}
                            onChange={(event) => setCommand(event.target.value)}
                          >
                            {ownerCommands.map(({ kind, title }) => (
                              <option key={kind} value={kind}>
                                {title}
                              </option>
                            ))}
                          </select>
                        </label>
                        {ownerCommand?.fields.map((field) =>
                          field === "permissions" ? (
                            <fieldset key={command + field} className="grid gap-1">
                              <legend>Delegated permissions</legend>
                              {campaignDelegations.map((permission) => (
                                <label key={permission}>
                                  <input type="checkbox" name="permissions" value={permission} />{" "}
                                  {permission.replaceAll("-", " ")}
                                </label>
                              ))}
                            </fieldset>
                          ) : (
                            <label key={command + field}>
                              {field === "target"
                                ? "Member account ID"
                                : field === "role"
                                  ? "Custom role ID"
                                  : "Role name"}
                              <Input
                                name={field}
                                maxLength={field === "name" ? 64 : 128}
                                required
                              />
                            </label>
                          ),
                        )}
                        <label>
                          <input type="checkbox" required /> Confirm this change
                        </label>
                        <Button type="submit" className="w-fit" disabled={busy}>
                          Save role change
                        </Button>
                      </form>
                    )}
                    {(permitted("invite-members") || permitted("remove-members")) && (
                      <form
                        className="grid gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const form = new FormData(event.currentTarget);
                          const kind = form.get("kind");
                          const target = form.get("target");
                          if (
                            kind === "invite" ||
                            (kind === "remove-member" && confirm("Remove this member?"))
                          )
                            void perform(() =>
                              change(campaign, "/membership", {
                                kind,
                                target,
                                ...(kind === "remove-member" ? { confirm: true } : {}),
                              }),
                            );
                        }}
                      >
                        <label>
                          Membership action{" "}
                          <select name="kind">
                            {permitted("invite-members") && (
                              <option value="invite">Invite a player</option>
                            )}
                            {permitted("remove-members") && (
                              <option value="remove-member">Remove a member</option>
                            )}
                          </select>
                        </label>
                        <label>
                          Player account ID <Input name="target" required maxLength={128} />
                        </label>
                        <Button type="submit" className="w-fit" disabled={busy}>
                          Apply membership action
                        </Button>
                      </form>
                    )}
                    <form
                      className="grid gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const summary = new FormData(event.currentTarget).get("summary");
                        void perform(() =>
                          change(campaign, "/membership", { kind: "open-dispute", summary }),
                        );
                      }}
                    >
                      <label>
                        Ordinary gameplay dispute <Input name="summary" required maxLength={500} />
                      </label>
                      <Button type="submit" className="w-fit" disabled={busy}>
                        Send to dungeon master
                      </Button>
                    </form>
                    <ul aria-label="Visible disputes" className="grid gap-2">
                      {disputes.map((dispute) => (
                        <li key={dispute.id}>
                          <p {...accountReaderAttributes(appearance)}>
                            {dispute.summary} · {dispute.resolution ?? copy("Open", "Abierta")}
                          </p>
                          {owner && dispute.resolution === null && (
                            <form
                              onSubmit={(event) => {
                                event.preventDefault();
                                const resolution = new FormData(event.currentTarget).get(
                                  "resolution",
                                );
                                void perform(() =>
                                  change(campaign, "/membership", {
                                    kind: "resolve-dispute",
                                    dispute: dispute.id,
                                    resolution,
                                  }),
                                );
                              }}
                            >
                              <label>
                                Resolution <Input name="resolution" required maxLength={500} />
                              </label>
                              <Button type="submit" disabled={busy}>
                                Resolve dispute
                              </Button>
                            </form>
                          )}
                        </li>
                      ))}
                    </ul>
                    {history.length !== 0 && (
                      <ul
                        aria-label={copy("Your role history", "Historial de tus roles")}
                        {...accountReaderAttributes(appearance)}
                      >
                        {history.map((event, index) => (
                          <li key={event.kind + event.recordedAt + index}>
                            {eventLabels[event.kind] ?? "Role changed"} ·{" "}
                            <time
                              lang={appearance?.regionalFormat}
                              dateTime={new Date(event.recordedAt).toISOString()}
                            >
                              {readerDate(new Date(event.recordedAt), appearance)}
                            </time>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <aside
                    id="campaign-sidebar"
                    className="campaign-side-column"
                    aria-label="Campaign sidebar"
                  >
                    {designedWorkspace && (
                      <section className="campaign-party-panel" aria-label="Your party characters">
                        <h3 className="font-heading text-lg">
                          <Users size={20} aria-hidden="true" /> Party overview
                        </h3>
                        {characters?.items.length ? (
                          <ul>
                            {characters.items.map((entry) => (
                              <li key={entry.id}>
                                <a
                                  href="#your-characters"
                                  onClick={() => {
                                    patch.current?.abort();
                                    setInventory(null);
                                    setMoney(null);
                                    setCharacter(entry.id);
                                  }}
                                >
                                  <span className="campaign-character-monogram" aria-hidden="true">
                                    {entry.name.slice(0, 1).toUpperCase()}
                                  </span>
                                  <span>{entry.name}</span>
                                </a>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p>No active characters yet.</p>
                        )}
                      </section>
                    )}
                    {persistencePreview && campaign && (
                      <CampaignCheckpointsPreview
                        key={campaign + "-checkpoints"}
                        campaignId={campaign}
                        owner={owner}
                        call={call}
                        proof={csrf}
                        onRestored={() => {
                          setRestoreVersion((value) => value + 1);
                          void refresh(campaign, character);
                        }}
                        appearance={appearance}
                      />
                    )}
                  </aside>
                </div>
                {designedWorkspace && persistencePreview && (
                  <div className="campaign-save-footer">
                    <ScrollText aria-hidden="true" size={18} />{" "}
                    <span>Campaign records are saved on the server after confirmed actions.</span>
                    <a href="#campaign-story">Latest gameplay history</a>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
        {staff && surface !== "campaigns" && (
          <form
            className="grid gap-2 rounded border p-3"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const role = data.get("role");
              void perform(() =>
                change("", "/staff-command", {
                  kind: role === "revoke" ? "revoke" : "assign",
                  target: data.get("target"),
                  ...(role === "revoke" ? {} : { role }),
                  confirm: true,
                }),
              );
            }}
          >
            <h2 className="font-heading text-xl">Staff assignment</h2>
            <label>
              User account
              <select name="target" required defaultValue="">
                <option value="" disabled>
                  Select a verified account
                </option>
                {staffTargets?.items.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email}) —{" "}
                    {globalRoleLabels[u.role as keyof typeof globalRoleLabels] ?? u.role}
                    {u.mfaReady ? "" : " (MFA required for assignment)"}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={!staffAfter}
                onClick={() => setStaffAfter("")}
              >
                First page
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!staffTargets?.next}
                onClick={() => setStaffAfter(staffTargets?.next ?? "")}
              >
                Next page
              </Button>
            </div>

            <label>
              New role{" "}
              <select name="role">
                {globalRoles
                  .filter((role) => role !== "owner" && role !== "player")
                  .map((role) => (
                    <option key={role} value={role}>
                      {globalRoleLabels[role]}
                    </option>
                  ))}
                <option value="revoke">Revoke staff role</option>
              </select>
            </label>
            <label>
              <input type="checkbox" required /> Confirm this change
            </label>
            <Button type="submit" className="w-fit" disabled={busy}>
              Save staff change
            </Button>
          </form>
        )}
      </section>
    </DesignSurface>
  );
}
