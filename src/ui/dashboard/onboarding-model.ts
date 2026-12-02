import { z } from "zod";

export const guideSteps = [
  {
    id: "welcome",
    title: "Welcome to Endless Codex",
    description:
      "Explore the player interface at your own pace. This tour is optional and does not create an account or game.",
  },
  {
    id: "appearance",
    title: "Make it your own",
    description:
      "Choose a personal theme, typography and accessibility preferences in Settings. Your appearance is saved on this device.",
  },
  {
    id: "navigation",
    title: "Find your way",
    description:
      "Use the sidebar, mobile navigation or command palette to open registered destinations. The palette supports keyboard search.",
  },
  {
    id: "workspace",
    title: "Arrange your workspace",
    description:
      "Choose a workspace preset in the header. Story contains movable panels and saved layouts; the dashboard stays fixed.",
  },
  {
    id: "systems",
    title: "Explore game systems",
    description:
      "The Codex will list verified, supported rulesets. No playable ruleset is available in this preview.",
  },
  {
    id: "gameMaster",
    title: "Choose how to tell your story",
    description:
      "Human, AI and AI-assisted Game Master experiences are planned. None is connected to a playable session yet.",
  },
  {
    id: "adventure",
    title: "Prepare your first adventure",
    description:
      "Campaign and character libraries will support multiple campaigns and characters. Creation is not available until the underlying services are implemented.",
  },
] as const;
export const guideSchema = z
  .strictObject({
    version: z.literal(1),
    status: z.enum(["new", "inProgress", "skipped", "completed"]),
    step: z
      .number()
      .int()
      .min(0)
      .max(guideSteps.length - 1),
    hints: z.boolean(),
  })
  .refine(
    (value) =>
      (value.status !== "completed" || value.step === guideSteps.length - 1) &&
      (value.status !== "new" || value.step === 0),
    "Invalid guide progress",
  );
export type GuidePreferences = z.infer<typeof guideSchema>;
export type GuideAction = "start" | "back" | "next" | "skip" | "restart" | "toggleHints";
export const guideStorageKey = "endless-codex.onboarding.v1";
export function defaultGuide(): GuidePreferences {
  return { version: 1, status: "new", step: 0, hints: true };
}
export function transitionGuide(current: GuidePreferences, action: GuideAction): GuidePreferences {
  if (action === "toggleHints") return { ...current, hints: !current.hints };
  if (action === "restart") return { ...current, status: "inProgress", step: 0 };
  if (action === "start")
    return {
      ...current,
      status: "inProgress",
      step: current.status === "completed" ? 0 : current.step,
    };
  if (action === "skip") return { ...current, status: "skipped" };
  if (current.status !== "inProgress") return current;
  if (action === "back") return { ...current, step: Math.max(0, current.step - 1) };
  return current.step === guideSteps.length - 1
    ? { ...current, status: "completed" }
    : { ...current, step: current.step + 1 };
}
export function loadGuide(storage: Pick<Storage, "getItem">): {
  preferences: GuidePreferences;
  warning: string;
} {
  try {
    const raw = storage.getItem(guideStorageKey);
    if (!raw) return { preferences: defaultGuide(), warning: "" };
    if (raw.length > 2048) throw new Error();
    return { preferences: guideSchema.parse(JSON.parse(raw)), warning: "" };
  } catch {
    return {
      preferences: defaultGuide(),
      warning: "Onboarding preferences could not be read; restored defaults.",
    };
  }
}
export function saveGuide(storage: Pick<Storage, "setItem">, value: GuidePreferences) {
  storage.setItem(guideStorageKey, JSON.stringify(guideSchema.parse(value)));
}
