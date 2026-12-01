import { z } from "zod";

const title = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) =>
    Array.from(value).every((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    }),
  );
const details = z.string().trim().min(1).max(1500);
const consent = z.literal(true);
export const githubFeedbackSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("feature"), title, details, publicationConsent: consent }),
  z.strictObject({
    kind: z.literal("bug"),
    title,
    details,
    steps: details,
    expected: details,
    actual: details,
    publicationConsent: consent,
  }),
]);
export type GithubFeedback = z.infer<typeof githubFeedbackSchema>;
