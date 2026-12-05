import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { createTools, runTool, tool } from "./tools";

afterEach(() => vi.unstubAllEnvs());

it("only exposes Brave search when configured", () => {
  vi.stubEnv("BRAVE_SEARCH_API_KEY", "");
  const confirm = async () => false;
  expect(createTools(confirm).map(({ name }) => name)).toEqual([
    "calculator",
    "read_url",
    "save_note",
  ]);
  vi.stubEnv("BRAVE_SEARCH_API_KEY", "test-key");
  expect(createTools(confirm).map(({ name }) => name)).toContain("web_search");
});

it("returns recoverable errors and runs only valid calls", async () => {
  const run = vi.fn(() => {
    throw new Error("Try a different value.");
  });
  const registry = [
    tool({
      name: "example",
      description: "Example tool",
      input: z.strictObject({ value: z.string() }),
      run,
    }),
  ];
  await expect(
    runTool(registry, "missing", { input: {} }),
  ).resolves.toMatchObject({
    failed: true,
    result: expect.stringContaining("Unknown tool"),
  });
  await expect(
    runTool(registry, "example", { json: "{" }),
  ).resolves.toMatchObject({
    failed: true,
    result: expect.stringContaining("complete JSON"),
  });
  await expect(
    runTool(registry, "example", { input: { value: 42 } }),
  ).resolves.toMatchObject({
    failed: true,
    result: expect.stringContaining("Invalid input"),
  });
  expect(run).not.toHaveBeenCalled();
  await expect(
    runTool(registry, "example", { json: '{"value":"one"}' }),
  ).resolves.toMatchObject({ failed: true, result: "Try a different value." });
  expect(run).toHaveBeenCalledWith({ value: "one" });
});

it("requires confirmation to persist a note", async () => {
  const confirm = vi.fn(async () => false);
  await expect(
    runTool(createTools(confirm), "save_note", {
      input: { text: "  reminder " },
    }),
  ).resolves.toMatchObject({
    failed: true,
    result: expect.stringContaining("did not confirm"),
  });
  expect(confirm).toHaveBeenCalledWith("reminder");
});
