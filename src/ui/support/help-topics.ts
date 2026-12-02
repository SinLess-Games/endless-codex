import { z } from "zod";
import { queryOptions } from "@tanstack/react-query";

const helpCatalogSchema = z
  .array(
    z.strictObject({
      title: z.string().min(1).max(100),
      text: z.string().min(1).max(1000),
      tags: z.string().max(160),
    }),
  )
  .max(40);

export const helpTopics = helpCatalogSchema.parse([
  {
    title: "Getting started",
    text: "Endless Codex is in development. Gameplay, accounts and public installers are not available yet.",
    tags: "install account onboarding start",
  },
  {
    title: "Game systems and licensing",
    text: "Supported rulesets will be announced only after implementation and content rights are verified.",
    tags: "rules D&D license systems",
  },
  {
    title: "Plans and pricing",
    text: "The permanent free tier and planned base subscriptions are informational. Purchases and checkout are unavailable.",
    tags: "billing payment subscription",
  },
  {
    title: "Appearance and accessibility",
    text: "The local player preview supports themes, keyboard navigation and optional orientation. Public gameplay settings are not available.",
    tags: "contrast keyboard theme mobile",
  },
  {
    title: "Privacy and data",
    text: "The public website's optional analytics choice is separate from future account and AI training preferences. Legal agreements are pending approval.",
    tags: "privacy consent training analytics",
  },
  {
    title: "Community and feedback",
    text: "Use the official Discord for community discussion. The GitHub repository requires authorized access. No support ticket submission is available.",
    tags: "discord github bug request support",
  },
  {
    title: "Connection and known limitations",
    text: "The Service Status page runs an on-demand API connection check, not a full uptime report. Accounts, live gameplay and purchases are still unavailable.",
    tags: "known issues network health troubleshooting",
  },
  {
    title: "Release notes and downloads",
    text: "Check Changelog and Downloads for verified public releases. No native installer is currently offered.",
    tags: "release notes changelog downloads updates",
  },
  {
    title: "Reporting bugs safely",
    text: "Describe the problem and reproduction steps without credentials, payment details, private campaign text or personal data. Public community feedback is not private support.",
    tags: "bug feedback report diagnostics",
  },
]);
export const publicHelpOptions = queryOptions({
  queryKey: ["public", "help-catalog", "bundled-v1"] as const,
  queryFn: async () => helpCatalogSchema.parse(helpTopics),
  initialData: helpTopics,
  staleTime: Infinity,
  gcTime: 5 * 60 * 1000,
  networkMode: "always",
  retry: false,
});
export function findHelp(query: string, topics = helpTopics) {
  const q = query.trim().toLowerCase();
  return topics.filter((t) => (t.title + " " + t.text + " " + t.tags).toLowerCase().includes(q));
}
