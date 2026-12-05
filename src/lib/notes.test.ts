import { afterEach, expect, it, vi } from "vitest";
import { closeDatabase, query } from "./db";
import { saveNote } from "./notes";

afterEach(async () => {
  await closeDatabase();
  vi.unstubAllEnvs();
});

it("saves notes in the database and returns IDs for retrieval", async () => {
  vi.stubEnv("DATABASE_URL", "memory://");
  vi.stubEnv("VERCEL", "");
  const [first, second] = await Promise.all([
    saveNote("Leslie's note"),
    saveNote("Another note"),
  ]);
  expect(first.id).not.toBe(second.id);
  expect(
    await query("SELECT body FROM notes WHERE id = $1", [first.id]),
  ).toEqual([{ body: "Leslie's note" }]);
});
