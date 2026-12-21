import { describe, expect, it } from "vitest";
import {
  actionDefinitions,
  applyGeneratedPatch,
  componentDefinitions,
  emptySpec,
  generatedSpecSchema,
  renderableSpec,
} from "./generated-spec";
import { readGeneratedStream } from "./generated-stream";

const elements = {
  page: {
    type: "Page",
    props: { title: "Painel" },
    children: ["total", "chart", "table"],
  },
  total: { type: "Metric", props: { label: "Total" } },
  chart: { type: "BarChart", props: { title: "Equipes", group: "team" } },
  table: { type: "Table", props: { title: "Recentes", columns: ["title"] } },
};
const page = generatedSpecSchema.parse({ root: "page", elements });
const line = (patch: unknown) => JSON.stringify(patch) + "\n";

describe("catálogo seguro", () => {
  it("define os 22 componentes e somente o cadastro", () => {
    expect(Object.keys(componentDefinitions)).toHaveLength(22);
    expect(Object.keys(actionDefinitions)).toEqual(["submit_request"]);
  });
  it.each([
    { type: "Unknown", props: {} },
    { type: "Grid", props: { columns: 5 } },
    { type: "Progress", props: { label: "Progresso", value: -1 } },
    { type: "Alert", props: { title: "A", text: "B", tone: "other" } },
    { type: "Badge", props: { label: "A", tone: "other" } },
    { type: "Text", props: { text: "A", html: "<script>" } },
    { type: "Button", props: { label: "Enviar", action: "navigate" } },
    { type: "Text", props: { text: { $state: "/private" } } },
    { type: "Metric", props: { label: "A", group: "team", category: "wrong" } },
    {
      type: "Text",
      props: { text: "A" },
      on: { press: { action: "setState" } },
    },
  ])("rejeita elementos fora do catálogo: %j", (element) => {
    expect(() =>
      applyGeneratedPatch(emptySpec(), {
        op: "add",
        path: "/elements/item",
        value: element,
      }),
    ).toThrow();
  });
  it("rejeita caminhos perigosos e referências cíclicas", () => {
    expect(() =>
      applyGeneratedPatch(page, {
        op: "add",
        path: "/elements/__proto__",
        value: {},
      }),
    ).toThrow();
    expect(() =>
      applyGeneratedPatch(page, {
        op: "replace",
        path: "/elements/page/children",
        value: ["page"],
      }),
    ).toThrow();
    expect(
      generatedSpecSchema.safeParse({
        root: "page",
        elements: { page: elements.page },
      }).success,
    ).toBe(false);
  });
  it("refina o gráfico e preserva as outras partes", () => {
    const next = applyGeneratedPatch(page, {
      op: "replace",
      path: "/elements/chart/type",
      value: "PieChart",
    });
    expect(next.elements.chart.type).toBe("PieChart");
    expect(next.elements.total).toEqual(page.elements.total);
    expect(next.elements.table).toEqual(page.elements.table);
    expect(generatedSpecSchema.safeParse(next).success).toBe(true);
  });
  it("recebe dois patches incrementalmente e exige confirmação final", async () => {
    const updates: unknown[] = [];
    const root = line({ op: "add", path: "/root", value: "page" });
    const body = line({
      op: "add",
      path: "/elements/page",
      value: { type: "Page", props: { title: "Painel" } },
    });
    const done = line({ op: "test", path: "/root", value: "page" });
    let push!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        push = controller;
      },
    });
    const encoder = new TextEncoder();
    let previewReady!: () => void;
    const preview = new Promise<void>((resolve) => {
      previewReady = resolve;
    });
    const result = readGeneratedStream(new Response(stream), null, (spec) => {
      updates.push(renderableSpec(spec));
      if (updates.length === 2) previewReady();
    });
    push.enqueue(encoder.encode(root));
    push.enqueue(encoder.encode(body));
    await preview;
    expect(updates).toEqual([null, expect.objectContaining({ root: "page" })]);
    push.enqueue(encoder.encode(done));
    push.close();
    expect((await result).root).toBe("page");
    await expect(
      readGeneratedStream(new Response(root + body), null, () => {}),
    ).rejects.toThrow();
  });
});
