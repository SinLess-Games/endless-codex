export const helpTopics = [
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
] as const;
export function findHelp(query: string) {
  const q = query.trim().toLowerCase();
  return helpTopics.filter((t) =>
    (t.title + " " + t.text + " " + t.tags).toLowerCase().includes(q),
  );
}
