import { createStateStore } from "@json-render/react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { catalog } from "@/lib/catalog";
import {
  componentDefinitions,
  generatedSpecSchema,
} from "@/lib/generated-spec";
import { GeneratedUI, registry, executeAction } from "./generated-ui";

it("cobre todo o catálogo e renderiza os 22 componentes", () => {
  expect(Object.keys(registry).sort()).toEqual(
    Object.keys(componentDefinitions).sort(),
  );
  const prompt = catalog.prompt();
  for (const component of Object.keys(componentDefinitions))
    expect(prompt).toContain(component);
  expect(prompt).toContain("submit_request");
  const elements = {
    page: {
      type: "Page",
      props: { title: "Painel" },
      children: ["stack", "form"],
    },
    stack: { type: "Stack", props: {}, children: ["grid", "card", "tabs"] },
    grid: {
      type: "Grid",
      props: { columns: 2 },
      children: ["metric", "progress"],
    },
    card: {
      type: "Card",
      props: { title: "Resumo" },
      children: [
        "heading",
        "text",
        "badge",
        "alert",
        "bar",
        "line",
        "pie",
        "table",
        "timeline",
      ],
    },
    heading: { type: "Heading", props: { text: "Indicadores" } },
    text: { type: "Text", props: { text: "Texto" } },
    metric: { type: "Metric", props: { label: "Total" } },
    progress: { type: "Progress", props: { label: "Progresso", value: 50 } },
    badge: { type: "Badge", props: { label: "Nova", tone: "info" } },
    alert: {
      type: "Alert",
      props: { title: "Atenção", text: "Aviso", tone: "warning" },
    },
    bar: { type: "BarChart", props: { title: "Barras", group: "team" } },
    line: { type: "LineChart", props: { title: "Linhas", group: "priority" } },
    pie: { type: "PieChart", props: { title: "Pizza", group: "status" } },
    table: {
      type: "Table",
      props: { title: "Tabela", columns: ["title", "status"] },
    },
    timeline: { type: "Timeline", props: { title: "Eventos" } },
    tabs: {
      type: "Tabs",
      props: { labels: ["Primeira aba"] },
      children: ["tab-content"],
    },
    "tab-content": { type: "Text", props: { text: "Conteúdo da aba" } },
    form: {
      type: "Form",
      props: { title: "Abrir" },
      children: ["input", "textarea", "select", "checkbox", "button"],
    },
    input: { type: "Input", props: { label: "Título", name: "title" } },
    textarea: {
      type: "Textarea",
      props: { label: "Detalhes", name: "details" },
    },
    select: { type: "Select", props: { label: "Equipe", name: "team" } },
    checkbox: {
      type: "Checkbox",
      props: { label: "Confirmar", name: "confirm" },
    },
    button: {
      type: "Button",
      props: { label: "Cadastrar", action: "submit_request" },
    },
  };
  const spec = generatedSpecSchema.parse({ root: "page", elements });
  const summary = {
    total: 1,
    byTeam: { operations: 1, support: 0, finance: 0 },
    byStatus: { new: 1, in_progress: 0, completed: 0 },
    byPriority: { low: 0, medium: 1, high: 0 },
    latest: [
      {
        id: "9f6664e3-1133-4ec1-a416-e3d32279a5b4",
        title: "Solicitação real",
        team: "operations",
        priority: "medium",
        status: "new",
        createdAt: "2026-12-20T12:00:00.000Z",
      },
    ],
  } as const;
  const markup = renderToStaticMarkup(
    <GeneratedUI
      spec={spec}
      summary={{ ...summary, latest: [...summary.latest] }}
      store={createStateStore({})}
      refresh={async () => {}}
      busy={false}
    />,
  );
  for (const text of [
    "Painel",
    "Indicadores",
    "Barras",
    "Linhas",
    "Pizza",
    "Tabela",
    "Eventos",
    "Solicitação real",
    "Cadastrar",
    "Título",
    "Primeira aba",
  ])
    expect(markup).toContain(text);
});

it("a ação registrada valida o cadastro e devolve o registro criado ao estado", async () => {
  const created = {
    id: "9f6664e3-1133-4ec1-a416-e3d32279a5b4",
    title: "Cadastro confirmado",
    details: "",
    team: "operations",
    priority: "medium",
    status: "new",
    createdAt: "2026-12-20T12:00:00.000Z",
  };
  const fetchMock = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ request: created }), { status: 201 }),
    );
  vi.stubGlobal("fetch", fetchMock);
  let state: Record<string, unknown> = {};
  const update = (
    updater: (previous: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    state = updater(state);
  };
  try {
    await expect(
      executeAction("submit_request", { title: "" }, update),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
    await executeAction("submit_request", { title: created.title }, update);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(state.created).toEqual(created);
  } finally {
    vi.unstubAllGlobals();
  }
});
