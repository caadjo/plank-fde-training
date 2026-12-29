import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listMemories } from "@/lib/memory";
import { visitorId } from "@/lib/visitor";
import SettingsPage from "./page";

vi.mock("next/cache", () => ({ io: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/lib/visitor", () => ({ visitorId: vi.fn() }));
vi.mock(import("@/lib/memory"), async (original) => ({
  ...(await original()),
  listMemories: vi.fn(),
}));

const visitor = "c0b91ad0-04c6-4e2a-8a78-fcda241411ac";

async function renderSettings() {
  const stream = await renderToReadableStream(<SettingsPage />);
  await stream.allReady;
  return new Response(stream).text();
}

describe("memory settings route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(visitorId).mockResolvedValue(visitor);
    vi.mocked(listMemories).mockResolvedValue([]);
  });

  it("lists the current visitor's memories by kind with individual and bulk forget controls", async () => {
    vi.mocked(listMemories).mockResolvedValue([
      { kind: "preference", text: "Prefere respostas curtas." },
      { kind: "entity", text: "Trabalha em Finanças." },
      { kind: "case", text: "Cuida da solicitação 123." },
    ]);
    const html = await renderSettings();
    expect(listMemories).toHaveBeenCalledWith(visitor);
    for (const text of [
      "Memória do WorkBot",
      "3 memórias",
      "Preferências",
      "Pessoas e sistemas",
      "Casos",
      "Prefere respostas curtas.",
      "Trabalha em Finanças.",
      "Cuida da solicitação 123.",
      "Esquecer tudo",
    ])
      expect(html).toContain(text);
    expect(html.match(/aria-label="Esquecer:/g)).toHaveLength(3);
  });

  it("shows a load error when the memory store is unavailable", async () => {
    vi.mocked(listMemories).mockRejectedValue(new Error("offline"));
    expect(await renderSettings()).toContain(
      "Não foi possível carregar as memórias",
    );
  });

  it("shows an empty state without querying memories for an unidentified visitor", async () => {
    vi.mocked(visitorId).mockResolvedValue(undefined);
    expect(await renderSettings()).toContain("Nenhuma memória registrada.");
    expect(listMemories).not.toHaveBeenCalled();
  });
});
