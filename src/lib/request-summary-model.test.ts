import "@/testing/database";
import { expect, it, vi } from "vitest";
import {
  createRequest,
  listRequests,
  requestCategory,
  requestSummary,
  updateRequestStatus,
} from "./requests";
vi.mock("next/cache", () => ({ io: vi.fn().mockResolvedValue(undefined) }));

it("agrega todas as solicitações, limita os registros recentes e omite detalhes", async () => {
  for (let i = 0; i < 12; i++) {
    const item = await createRequest({
      title: `Solicitação ${i}`,
      details: "Privado",
      team: i % 2 ? "operations" : "support",
      priority: "high",
    });
    if (i === 0) await updateRequestStatus(item.id, "completed");
  }
  const summary = await requestSummary();
  expect(summary.total).toBe(12);
  expect(summary.byStatus).toEqual({ new: 11, in_progress: 0, completed: 1 });
  expect(summary.byTeam).toEqual({ operations: 6, support: 6, finance: 0 });
  expect(summary.byPriority.high).toBe(12);
  expect(summary.latest).toHaveLength(10);
  expect(summary.latest[0].id).toBe((await listRequests())[0].id);
  expect(summary.latest[0]).not.toHaveProperty("details");
  const group = await requestCategory({ group: "team", category: "support" });
  expect(group.total).toBe(6);
  expect(group.latest.every((row) => row.team === "support")).toBe(true);
  await expect(
    requestCategory({ group: "team", category: "invalid" }),
  ).rejects.toThrow();
});

it("retorna zeros para categorias sem solicitações", async () => {
  expect(await requestSummary()).toEqual({
    total: 0,
    byStatus: { new: 0, in_progress: 0, completed: 0 },
    byTeam: { operations: 0, finance: 0, support: 0 },
    byPriority: { low: 0, medium: 0, high: 0 },
    latest: [],
  });
  expect(
    await requestCategory({ group: "priority", category: "high" }),
  ).toEqual({ total: 0, latest: [] });
});
