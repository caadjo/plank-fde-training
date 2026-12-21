import "@/testing/database";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { expect, it, vi } from "vitest";
import { chatModel } from "@/lib/chat";
import { createRequest } from "@/lib/requests";
import { readGeneratedStream } from "@/lib/generated-stream";
import { POST, GET } from "./route";
vi.mock("@/lib/catalog", () => ({
  catalog: { prompt: () => "CATALOGO_WORKBOT" },
}));
vi.mock("next/cache", () => ({ io: vi.fn().mockResolvedValue(undefined) }));
vi.mock(import("@/lib/chat"), async (original) => ({
  ...(await original()),
  chatModel: vi.fn(),
}));

const patches = [
  { op: "add", path: "/root", value: "page" },
  {
    op: "add",
    path: "/elements/page",
    value: { type: "Page", props: { title: "Painel" } },
  },
];
function model(lines: unknown[]) {
  const mock = new MockLanguageModelV4({
    doStream: {
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "txt" },
          ...lines.map((value) => ({
            type: "text-delta" as const,
            id: "txt",
            delta: JSON.stringify(value) + "\n",
          })),
          { type: "text-end", id: "txt" },
          {
            type: "finish",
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
          },
        ],
      }),
    },
  });
  vi.mocked(chatModel).mockReturnValue(mock);
  return mock;
}
const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/generate", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );

it("transmite dois patches, instrui o modelo e usa somente dados autorizados", async () => {
  await createRequest({ title: "Identificável", details: "Privado" });
  const mock = model(patches);
  const updates: unknown[] = [];
  const response = await post({ prompt: "Monte um painel" });
  expect(response.status).toBe(200);
  const spec = await readGeneratedStream(response, null, (value) =>
    updates.push(value),
  );
  expect(updates).toHaveLength(2);
  expect(spec.root).toBe("page");
  const system = JSON.stringify(mock.doStreamCalls[0].prompt);
  expect(system).toContain("Identificável");
  expect(system).toContain("CATALOGO_WORKBOT");
  expect(system).toContain("submit_request");
  expect(system).not.toContain("Privado");
  expect(
    (await (await GET(new Request("http://localhost/api/generate"))).json())
      .total,
  ).toBe(1);
});
it("rejeita uma resposta inválida durante o stream", async () => {
  model([
    patches[0],
    { op: "add", path: "/elements/page", value: { type: "Script", props: {} } },
  ]);
  await expect(
    readGeneratedStream(await post({ prompt: "Painel" }), null, () => {}),
  ).rejects.toThrow();
});
it("rejeita especificações anteriores inválidas", async () => {
  expect(
    (
      await post({
        prompt: "Painel",
        previousSpec: { root: "missing", elements: {} },
      })
    ).status,
  ).toBe(400);
});

it("gera os três exemplos e refina o gráfico sem perder os indicadores e a tabela", async () => {
  const add = (
    id: string,
    type: string,
    props: object,
    children?: string[],
  ) => ({
    op: "add",
    path: `/elements/${id}`,
    value: { type, props, ...(children ? { children } : {}) },
  });
  const root = patches[0];
  const dashboard = [
    root,
    add("page", "Page", { title: "Operações" }, [
      "total",
      "team",
      "status",
      "recent",
    ]),
    add("total", "Metric", { label: "Total" }),
    add("team", "BarChart", { title: "Por equipe", group: "team" }),
    add("status", "BarChart", { title: "Por status", group: "status" }),
    add("recent", "Table", { title: "Recentes", columns: ["title", "status"] }),
  ];
  model(dashboard);
  const original = await readGeneratedStream(
    await post({
      prompt:
        "Monte um painel de operações com o total de solicitações, gráficos por equipe e status e uma tabela das mais recentes.",
    }),
    null,
    () => {},
  );
  const mock = model([
    { op: "replace", path: "/elements/team/type", value: "PieChart" },
  ]);
  const updated = await readGeneratedStream(
    await post({
      prompt: "Troque o gráfico por equipe para pizza e mantenha o restante",
      currentSpec: original,
      context: { previousSpec: original },
    }),
    original,
    () => {},
  );
  expect(updated.elements.team.type).toBe("PieChart");
  expect(updated.elements.total).toEqual(original.elements.total);
  expect(updated.elements.recent).toEqual(original.elements.recent);
  expect(updated.elements.status).toEqual(original.elements.status);
  expect(JSON.stringify(mock.doStreamCalls[0].prompt)).toContain("paginaAtual");

  model([
    root,
    add("page", "Page", { title: "Abertura" }, ["form"]),
    add("form", "Form", { title: "Nova solicitação" }, [
      "title",
      "priority",
      "details",
      "button",
    ]),
    add("title", "Input", { name: "title", label: "Título", required: true }),
    add("priority", "Select", { name: "priority", label: "Prioridade" }),
    add("details", "Textarea", {
      name: "details",
      label: "Detalhes",
      when: { field: "priority", equals: "high" },
    }),
    add("button", "Button", { label: "Cadastrar", action: "submit_request" }),
  ]);
  const form = await readGeneratedStream(
    await post({
      prompt:
        "Crie um formulário de abertura de solicitação com validação e campos que se adaptem às respostas anteriores.",
      currentSpec: { root: "", elements: {} },
    }),
    null,
    () => {},
  );
  expect(form.elements.details.props.when).toEqual({
    field: "priority",
    equals: "high",
  });
  expect(form.elements.button.props.action).toBe("submit_request");

  model([
    root,
    add("page", "Page", { title: "Histórico" }, ["timeline"]),
    add("timeline", "Timeline", { title: "Últimas solicitações" }),
  ]);
  const timeline = await readGeneratedStream(
    await post({
      prompt:
        "Mostre as últimas solicitações em uma linha do tempo com data, equipe, prioridade e status.",
    }),
    null,
    () => {},
  );
  expect(timeline.elements.timeline.type).toBe("Timeline");
});

it("usa o mesmo escopo compartilhado de /requests para visitantes distintos", async () => {
  await createRequest({ title: "Visível no escopo de solicitações" });
  const read = (visitor: string) =>
    GET(
      new Request("http://localhost/api/generate", {
        headers: { Cookie: `workbot_visitor=${visitor}` },
      }),
    );
  const first = await (await read("visitor-a")).json();
  const second = await (await read("visitor-b")).json();
  expect(first).toEqual(second);
  expect(first.latest).toContainEqual(
    expect.objectContaining({ title: "Visível no escopo de solicitações" }),
  );
});
