import { MockLanguageModelV4 } from "ai/test";
import { afterEach, expect, it, vi } from "vitest";
import { closeDatabase } from "./db";
import {
  extractMemories,
  forget,
  forgetAll,
  listMemories,
  memoryNote,
  remember,
  type Memory,
} from "./memory";

const short: Memory = {
  kind: "preference",
  text: "The person prefers short answers.",
};
const finance: Memory = {
  kind: "entity",
  text: "The person works in finance.",
};
const caseFact: Memory = {
  kind: "case",
  text: "The person is handling request 123.",
};

afterEach(async () => {
  await closeDatabase();
  vi.unstubAllEnvs();
});

it("stores unique facts per visitor and deletes only the visitor's memories", async () => {
  vi.stubEnv("DATABASE_URL", "memory://");
  vi.stubEnv("VERCEL", "");
  await remember("one", [short, finance]);
  await remember("one", [{ ...short, kind: "entity" }, caseFact]);
  await remember("two", [short]);
  expect(await listMemories("one")).toHaveLength(3);
  expect(await listMemories("one")).toContainEqual(short);
  expect(await listMemories("two")).toEqual([short]);
  await forget("one", short.text);
  expect(await listMemories("one")).not.toContainEqual(short);
  await forgetAll("one");
  expect(await listMemories("one")).toEqual([]);
  expect(await listMemories("two")).toEqual([short]);
});

it("includes relevant structured facts in the memory note and bounds its size", () => {
  expect(memoryNote([])).toBe("");
  expect(memoryNote([short, finance])).toContain(short.text);
  expect(memoryNote([short, finance])).toContain(finance.text);
  expect(
    memoryNote(
      Array.from({ length: 100 }, () => ({
        kind: "case",
        text: "x".repeat(500),
      })),
    ).length,
  ).toBeLessThan(8_300);
});

it("extracts typed new facts with the small model and supplies the known facts", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: {
      content: [
        { type: "text", text: JSON.stringify({ memories: [short, finance] }) },
      ],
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
    await extractMemories(
      model,
      {
        user: "I work in finance and prefer short answers.",
        assistant: "Of course.",
      },
      [short],
    ),
  ).toEqual([finance]);
  const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
  expect(prompt).toContain(short.text);
  expect(prompt).toContain("I work in finance");
  expect(prompt).toContain("Of course.");
});
