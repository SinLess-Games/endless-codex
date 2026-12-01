import { z } from "zod";
import {
  isFeatureEnabled,
  type FeatureFlagKey,
  type FeatureFlagState,
} from "@/shared/schemas/feature-flags";

export const supportFlags = [
  "supportTickets",
  "bugReports",
  "featureRequests",
  "supportDiagnostics",
  "aiSupport",
  "humanEscalation",
] as const;
export const demoFlags = [
  "demoCharacters",
  "demoInventory",
  "demoDice",
  "demoEncounter",
  "demoAppearance",
  "demoLayouts",
] as const;
export function previewEnabled(flags: readonly FeatureFlagState[], key: FeatureFlagKey) {
  return isFeatureEnabled(flags.find((flag) => flag.key === key) ?? null, true);
}

export const requestKinds = {
  ticket: { flag: "supportTickets", label: "Private support ticket" },
  bug: { flag: "bugReports", label: "Bug report" },
  feature: { flag: "featureRequests", label: "Feature request" },
} as const;
export type RequestKind = keyof typeof requestKinds;
export const supportDraftSchema = z.strictObject({
  kind: z.enum(["ticket", "bug", "feature"]),
  title: z.string().trim().min(1).max(100),
  details: z.string().trim().min(1).max(1500),
  diagnostics: z.boolean(),
});

export function availableRequestKinds(flags: readonly FeatureFlagState[]): RequestKind[] {
  return (Object.keys(requestKinds) as RequestKind[]).filter((kind) =>
    previewEnabled(flags, requestKinds[kind].flag),
  );
}
export function reviewSupportDraft(input: unknown, flags: readonly FeatureFlagState[]) {
  const parsed = supportDraftSchema.safeParse(input);
  if (!parsed.success || !availableRequestKinds(flags).includes(parsed.data.kind)) return null;
  if (parsed.data.diagnostics && !previewEnabled(flags, "supportDiagnostics")) return null;
  return parsed.data;
}
// An explicit allowlist of non-identifying fixture metadata, not a device or network probe.
export const exampleDiagnostics = {
  surface: "support-preview",
  build: "development fixture",
  connection: "not checked",
} as const;
