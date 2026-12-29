import { MockLanguageModelV4 } from "ai/test";
import type { UIMessage } from "ai";
import { expect, it } from "vitest";
import {
  compact,
  contextBudget,
  contextLimits,
  ContextBudgetError,
  fitContext,
  sizeOf,
} from "./context";
import { tool as defineTool } from "ai";
import { z } from "zod";

const message = (
  id: string,
  role: "user" | "assistant",
  text: string,
): UIMessage => ({ id, role, parts: [{ type: "text", text }] });
const first = message(
  "first",
  "user",
  "My goal is to investigate a finance case.",
);
const old = message("old", "assistant", "Old notes " + "x".repeat(400));
const user = message("recent", "user", "What should I do now?");
const tool: UIMessage = {
  id: "tool",
  role: "assistant",
  parts: [
    {
      type: "tool-read_page",
      toolCallId: "read-1",
      state: "output-available",
      input: { url: "https://example.com" },
      output: "x".repeat(500),
    },
  ],
};
const latest = message("last", "user", "What is the next step?");

it("reserves instructions, memory, tool schemas and generation space", async () => {
  const tools = {
    read: defineTool({ inputSchema: z.object({ url: z.string() }) }),
  };
  const { fixed, budget } = await contextBudget("x".repeat(12_000), tools);
  expect(fixed).toBeGreaterThan(3_000);
  expect(
    budget +
      fixed +
      contextLimits.output +
      contextLimits.summary +
      contextLimits.safety +
      contextLimits.toolSteps,
  ).toBe(contextLimits.window);
});

it("rejects oversized mandatory messages and drops oversized middle messages", () => {
  expect(() => fitContext([first], sizeOf(first) - 1)).toThrow(
    ContextBudgetError,
  );
  expect(() => fitContext([first, old, latest], sizeOf(first))).toThrow(
    ContextBudgetError,
  );
  expect(
    fitContext([first, old, latest], sizeOf(first) + sizeOf(latest)).dropped,
  ).toEqual([old]);
});

it("counts JSON data and keeps a tool turn intact on summary failure", async () => {
  const panel: UIMessage = {
    id: "panel",
    role: "assistant",
    parts: [
      {
        type: "data-panel",
        data: { elements: { page: { props: { label: "x".repeat(4000) } } } },
      },
    ],
  };
  expect(sizeOf(panel)).toBeGreaterThan(1000);
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      throw new Error("offline");
    },
  });
  const kept = [first, user, tool, latest];
  expect(
    await compact(
      model,
      [first, panel, user, tool, latest],
      kept.reduce((sum, item) => sum + sizeOf(item), 0),
    ),
  ).toEqual({ messages: kept, summary: undefined });
});

it("returns histories within budget unchanged and counts tool inputs and results", () => {
  const messages = [first, old, user, tool, latest];
  expect(fitContext(messages, 1_000)).toEqual({ kept: messages, dropped: [] });
  expect(sizeOf(tool)).toBeGreaterThan(125);
  expect(sizeOf(tool)).toBeGreaterThan(JSON.stringify(tool).length / 4);
});

it("keeps the original intent and whole recent turns within the budget", () => {
  const messages = [first, old, user, tool, latest];
  const budget = [first, user, tool, latest].reduce(
    (total, item) => total + sizeOf(item),
    0,
  );
  expect(fitContext(messages, budget)).toEqual({
    kept: [first, user, tool, latest],
    dropped: [old],
  });
  expect(fitContext(messages, sizeOf(first) + sizeOf(latest))).toEqual({
    kept: [first, latest],
    dropped: [old, user, tool],
  });
  expect(() =>
    fitContext([first, user, tool], sizeOf(first) + sizeOf(user)),
  ).toThrow(ContextBudgetError);
});

it("summarizes exactly the dropped middle and skips the model inside the budget", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: "text", text: "The person reviewed old notes." }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: {
          total: 10,
          noCache: 10,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 5, text: 5, reasoning: undefined },
      },
      warnings: [],
    },
  });
  expect(
    (await compact(model, [first, latest], 1_000)).summary,
  ).toBeUndefined();
  expect(model.doGenerateCalls).toHaveLength(0);
  const result = await compact(
    model,
    [first, old, latest],
    sizeOf(first) + sizeOf(latest),
  );
  expect(result).toEqual({
    messages: [first, latest],
    summary: "The person reviewed old notes.",
  });
  const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
  expect(prompt).toContain("Old notes");
  expect(prompt).not.toContain("My goal");
  expect(prompt).not.toContain("What is the next step?");
});
