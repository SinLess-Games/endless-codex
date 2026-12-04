import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthorizationStore } from "@/worker/database/authorization";
import { readLoopbackAuthOrigin } from "@/worker/lib/auth/preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";

import {
  campaignAuthorizationCommand,
  createCampaignAuthorizationActions,
} from "@/worker/database/campaign-authorization-actions";

import {
  campaignMembershipCommand,
  createCampaignMembershipActions,
} from "@/worker/database/campaign-membership-actions";
import {
  createStaffAuthorizationActions,
  staffAuthorizationCommand,
} from "@/worker/database/staff-authorization-actions";

export const campaignAuthorizationPreviewActions = [
  "csrf",
  "command",
  "history",
  "offer",
  "membership",
  "disputes",
  "access",
] as const;
export const authorizationAccountActions = [
  "csrf",
  "inbox",
  "staff-csrf",
  "staff-command",
] as const;
export const AUTHORIZATION_ACCOUNT_PREVIEW = "/api/v1/auth/authorization/account";
const purpose = "campaign-authorization";

async function readCommand(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(4096);
  let offset = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (offset + chunk.value.byteLength > bytes.byteLength) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, offset)),
    ) as unknown;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export const AUTHORIZATION_CAMPAIGN_PREVIEW = "/api/v1/auth/authorization/campaign/:campaignId";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const empty = (status: number) => new Response(null, { status, headers });

/** Gated, local-only campaign authorization API. */
export async function handleAuthorizationCampaignPreview(
  request: Request,
  campaignId: string,
  env: Env,
  environment: AppEnvironment,
  action?:
    | (typeof campaignAuthorizationPreviewActions)[number]
    | (typeof authorizationAccountActions)[number],
) {
  if (environment !== "development" && environment !== "test") return empty(404);
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (vars?.AUTH_AUTHORIZATION_PREVIEW_ENABLED !== "true" || !env.DB) return empty(404);
  const url = new URL(request.url);
  const origin = readLoopbackAuthOrigin(vars.AUTH_OAUTH_PREVIEW_ORIGIN);
  if (!origin || url.origin !== origin || url.search) return empty(404);
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  if (request.headers.get("Origin") !== origin) return empty(403);
  const token = readWebAuthCookie(request);
  if (!token) return empty(401);
  try {
    const enabled = await env.DB.withSession("first-primary")
      .prepare(
        "SELECT enabled FROM feature_flag_changes WHERE key='authEmailPassword' ORDER BY revision DESC LIMIT 1",
      )
      .first<number>("enabled");
    if (enabled !== 1) return empty(404);
    const now = new Date();
    if (action) {
      if (
        request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !==
        "application/json"
      )
        return empty(400);
      const store = createCampaignAuthorizationActions(env.DB);
      const account = campaignId === "";
      const isStaff = action === "staff-csrf" || action === "staff-command";
      const csrfPurpose = isStaff ? "staff-authorization" : purpose;
      const membership = createCampaignMembershipActions(env.DB);
      if (action === "csrf" || action === "staff-csrf") {
        const allowed = isStaff
          ? await createAuthorizationStore(env.DB).allowsStaff(token, "manage-staff-roles", now)
          : account
            ? await membership.hasSession(token, now)
            : await createAuthorizationStore(env.DB).readCampaign(token, campaignId, now);
        if (!allowed) return empty(404);
        return Response.json(
          { csrfToken: await browserSessionCsrf(token, csrfPurpose) },
          { headers },
        );
      }
      if (
        !(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), csrfPurpose))
      )
        return empty(403);
      if (action === "inbox") {
        return Response.json(await membership.inbox(token, now), { headers });
      }
      if (action === "disputes") {
        return Response.json(await membership.disputes(token, campaignId, now), { headers });
      }
      if (action === "staff-command" || action === "membership") {
        const schema = isStaff ? staffAuthorizationCommand : campaignMembershipCommand;
        const command = schema.safeParse(await readCommand(request));
        if (!command.success) return empty(400);
        const result = isStaff
          ? await createStaffAuthorizationActions(env.DB).execute(token, command.data, new Date())
          : await membership.execute(token, campaignId, command.data, new Date());
        return result ? Response.json(result, { headers }) : empty(404);
      }
      if (action === "access") {
        const result = await createAuthorizationStore(env.DB).readOwnCampaignAccess(
          token,
          campaignId,
          now,
        );
        return result ? Response.json(result, { headers }) : empty(404);
      }
      if (action === "offer") {
        const offer = await store.pendingOffer(token, campaignId, now);
        return offer ? Response.json(offer, { headers }) : empty(404);
      }
      if (action === "history") {
        return Response.json(await store.ownHistory(token, campaignId, now), { headers });
      }
      const command = campaignAuthorizationCommand.safeParse(await readCommand(request));
      if (!command.success) return empty(400);
      const result = await store.execute(token, campaignId, command.data, new Date());
      return result ? Response.json(result, { headers }) : empty(404);
    }
    const campaign = await createAuthorizationStore(env.DB).readCampaign(
      token,
      campaignId,
      new Date(),
    );
    // Hide existence of other players' campaigns and expose no role data.
    return campaign ? Response.json(campaign, { headers }) : empty(404);
  } catch {
    return empty(503);
  }
}
