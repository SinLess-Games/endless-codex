import { describe, it, expect, vi } from "vitest";
import {
  generateNarration,
  narratorModel,
  narratorTokenBudget,
} from "@/worker/lib/rules/ai-narrator";
import { aiTurnDraftSchema } from "@/shared/schemas/ai-gameplay";
describe("managed fantasy narrator", () => {
  it("uses the fixed model and output budget, records only reported usage", async () => {
    const run = vi.fn().mockResolvedValue({
      choices: [
        { message: { content: "  Amber light spilled from the arch.  " }, finish_reason: "stop" },
      ],
      usage: { prompt_tokens: 40, completion_tokens: 12 },
    });
    const ai = { run } as unknown as Ai;
    const signal = new AbortController().signal;
    expect(await generateNarration(ai, { world: "fictional" }, "Look around", signal)).toEqual({
      model: narratorModel,
      narration: "Amber light spilled from the arch.",
      usage: { inputTokens: 40, outputTokens: 12 },
    });
    expect(run).toHaveBeenCalledWith(
      narratorModel,
      expect.objectContaining({
        max_tokens: narratorTokenBudget,
        messages: expect.arrayContaining([
          expect.objectContaining({ role: "system" }),
          expect.objectContaining({
            role: "user",
            content: expect.stringContaining("Look around"),
          }),
        ]),
      }),
      { signal },
    );
    run.mockResolvedValueOnce({
      choices: [{ message: { content: "Fictional scene" }, finish_reason: "stop" }],
    });
    expect((await generateNarration(ai, {}, "Look")).usage).toBeNull();
    run.mockResolvedValueOnce({
      choices: [{ message: { content: "Fictional scene" }, finish_reason: "stop" }],
      usage: { prompt_tokens: -1, completion_tokens: 5 },
    });
    expect((await generateNarration(ai, {}, "Look")).usage).toBeNull();
  });
  it("rejects incomplete and malformed generation outputs", async () => {
    const run = vi.fn();
    const ai = { run } as unknown as Ai;
    for (const result of [
      {},
      { choices: [] },
      {
        choices: [
          { message: { content: "What will you do?\n- Enter\n- Leave" }, finish_reason: "stop" },
        ],
      },
      { choices: [{ message: { content: "1. Enter\n2. Leave" }, finish_reason: "stop" }] },
      { choices: [{ message: { content: " " }, finish_reason: "stop" }] },
      { choices: [{ message: { content: "x".repeat(5001) }, finish_reason: "stop" }] },
      { choices: [{ message: { content: "partial" }, finish_reason: "length" }] },
    ]) {
      run.mockResolvedValueOnce(result);
      await expect(generateNarration(ai, {}, "Look")).rejects.toThrow("Narrator");
    }
    const base = { operationId: crypto.randomUUID(), expectedBranch: 0, action: "Look" };
    expect(aiTurnDraftSchema.safeParse(base).success).toBe(true);
    for (const patch of [
      { action: "x".repeat(501) },
      { action: " " },
      { expectedBranch: -1 },
      { model: "client-selected" },
    ])
      expect(aiTurnDraftSchema.safeParse({ ...base, ...patch }).success).toBe(false);
  });
});
