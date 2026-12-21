import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStateStore } from "@json-render/react";
import { GeneratedUI } from "@/components/generated-ui";
import { requestSummarySchema } from "@/lib/request-summary-model";
import { afterAll, expect, it, vi } from "vitest";
import { closeDatabase } from "@/lib/db";
import { createRequest } from "@/lib/requests";
import { readGeneratedStream } from "@/lib/generated-stream";
import { POST, GET } from "./route";
vi.mock("next/cache", () => ({ io: vi.fn().mockResolvedValue(undefined) }));
vi.stubEnv("DATABASE_URL", "memory://");
vi.stubEnv("VERCEL", "");
afterAll(async () => {
  await closeDatabase();
  vi.unstubAllEnvs();
});

it("gera um painel de solicitações recentes com o modelo configurado", async () => {
  const title = "Live " + randomUUID();
  await createRequest({ title });
  const response = await POST(
    new Request("http://localhost/api/generate", {
      method: "POST",
      body: JSON.stringify({
        prompt:
          "Crie um painel de operações com tabela das solicitações recentes e um gráfico por equipe.",
      }),
    }),
  );
  const updates: unknown[] = [];
  const spec = await readGeneratedStream(response, null, (value) =>
    updates.push(value),
  );
  expect(updates[0]).toMatchObject({ root: expect.any(String) });
  expect(
    Object.values(spec.elements).some((element) =>
      ["Table", "BarChart", "PieChart", "LineChart"].includes(element.type),
    ),
  ).toBe(true);
  const summary = requestSummarySchema.parse(
    await (await GET(new Request("http://localhost/api/generate"))).json(),
  );
  expect(summary.latest).toContainEqual(expect.objectContaining({ title }));
  expect(
    renderToStaticMarkup(
      createElement(GeneratedUI, {
        spec,
        summary,
        refresh: async () => {},
        busy: false,
        store: createStateStore({}),
      }),
    ),
  ).toContain(title);
});
