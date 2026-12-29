import { afterEach, expect, it, vi } from "vitest";
import { closeDatabase } from "@/lib/db";
import { listMemories, remember, type Memory } from "@/lib/memory";
import { forgetMemory, forgetAllMemories, removeMemory } from "./actions";

const { cookies, revalidatePath } = vi.hoisted(() => ({
  cookies: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies }));
vi.mock("next/cache", () => ({ revalidatePath }));
afterEach(async () => {
  await closeDatabase();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it("reports a failed deletion without a visitor and ignores a supplied identity", async () => {
  cookies.mockResolvedValue({ get: () => undefined });
  const data = new FormData();
  data.set("all", "yes");
  data.set("visitor", "c0b91ad0-04c6-4e2a-8a78-fcda241411ac");
  expect(await removeMemory("", data)).toContain("Não foi possível");
  expect(revalidatePath).not.toHaveBeenCalled();
});

it("forgets individual or all memories for the current visitor only", async () => {
  vi.stubEnv("DATABASE_URL", "memory://");
  vi.stubEnv("VERCEL", "");
  const visitor = "c0b91ad0-04c6-4e2a-8a78-fcda241411ac";
  const other = "eae42771-9d2b-4a90-b9fc-08532bcdb8bd";
  const fact: Memory = {
    kind: "preference",
    text: "The person prefers short answers.",
  };
  await remember(visitor, [fact]);
  await remember(other, [fact]);
  cookies.mockResolvedValue({ get: () => undefined });
  await forgetAllMemories();
  expect(await listMemories(visitor)).toEqual([fact]);
  cookies.mockResolvedValue({ get: () => ({ value: visitor }) });
  await forgetMemory(fact.text);
  expect(await listMemories(visitor)).toEqual([]);
  expect(await listMemories(other)).toEqual([fact]);
  await remember(visitor, [fact]);
  await forgetAllMemories();
  expect(await listMemories(visitor)).toEqual([]);
  expect(await listMemories(other)).toEqual([fact]);
  expect(revalidatePath).toHaveBeenCalledWith("/settings");
});
