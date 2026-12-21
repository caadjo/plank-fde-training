"use client";

import { useRef, useState } from "react";
import { createStateStore } from "@json-render/react";
import { GeneratedUI } from "@/components/generated-ui";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import type { GeneratedSpec } from "@/lib/generated-spec";
import { readGeneratedStream } from "@/lib/generated-stream";
import {
  requestSummarySchema,
  type RequestSummary,
} from "@/lib/request-summary-model";

export const examples = [
  "Monte um painel de operações com o total de solicitações, gráficos por equipe e status e uma tabela das mais recentes.",
  "Crie um formulário de abertura de solicitação com validação e campos que se adaptem às respostas anteriores.",
  "Mostre as últimas solicitações em uma linha do tempo com data, equipe, prioridade e status.",
] as const;

export function Generator() {
  const [page, setPage] = useState(0);
  return (
    <GeneratorPage key={page} onNewPage={() => setPage((value) => value + 1)} />
  );
}

function GeneratorPage({ onNewPage }: { onNewPage: () => void }) {
  const [store] = useState(() => createStateStore({}));
  const [prompt, setPrompt] = useState("");
  const [spec, setSpec] = useState<GeneratedSpec | null>(null);
  const [summary, setSummary] = useState<RequestSummary | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [dataError, setDataError] = useState("");
  const committed = useRef<GeneratedSpec | null>(null);
  const [hasPage, setHasPage] = useState(false);
  const running = useRef(false);
  const lastPrompt = useRef("");
  const refreshNumber = useRef(0);
  async function refresh() {
    const number = ++refreshNumber.current;
    try {
      const response = await fetch("/api/generate", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = requestSummarySchema.parse(await response.json());
      if (number === refreshNumber.current) {
        setSummary(data);
        setDataError("");
      }
    } catch {
      if (number === refreshNumber.current) {
        setSummary(null);
        setDataError("Não foi possível carregar os dados das solicitações.");
      }
      throw new Error("Dados indisponíveis.");
    }
  }
  async function generate(text: string) {
    if (!text.trim() || running.current || text.length > 4000) return;
    running.current = true;
    setStreaming(true);
    setError("");
    lastPrompt.current = text;
    void refresh().catch(() => {});
    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: text,
          currentSpec: committed.current ?? undefined,
        }),
      });
      const result = await readGeneratedStream(
        response,
        committed.current,
        setSpec,
      );
      for (const [key, value] of Object.entries(result.state ?? {})) {
        if (store.get("/" + key) === undefined) store.set("/" + key, value);
      }
      committed.current = result;
      setHasPage(true);
      setSpec(result);
      setPrompt("");
    } catch {
      setSpec(committed.current);
      setError("Não foi possível concluir a página. Tente novamente.");
    } finally {
      running.current = false;
      setStreaming(false);
    }
  }
  const visible =
    spec?.root && spec.elements[spec.root]?.type === "Page" ? spec : null;

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
      <aside className="space-y-5">
        <Card>
          <CardContent className="space-y-4">
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void generate(prompt);
              }}
            >
              <label
                htmlFor="page-description"
                className="text-sm font-medium block"
              >
                {hasPage
                  ? "Como deseja refinar a página?"
                  : "Descreva a página"}
              </label>
              <Textarea
                id="page-description"
                className="min-h-36 resize-y"
                value={prompt}
                maxLength={4000}
                required
                disabled={streaming}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Ex.: organize as solicitações por equipe…"
              />
              <div className="flex gap-2 flex-wrap">
                <Button
                  type="submit"
                  disabled={streaming || !prompt.trim()}
                  size="lg"
                >
                  {streaming
                    ? "Gerando…"
                    : hasPage
                      ? "Refinar página"
                      : "Gerar página"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={streaming}
                  onClick={onNewPage}
                >
                  Nova página
                </Button>
              </div>
            </form>
            <div className="border-t pt-4 space-y-2">
              <h2 className="font-medium text-sm">Experimente</h2>
              {examples.map((example) => (
                <button
                  type="button"
                  key={example}
                  disabled={streaming}
                  className="w-full rounded-lg border p-3 text-left text-sm hover:bg-muted focus-visible:outline-2 disabled:opacity-50"
                  onClick={() => setPrompt(example)}
                >
                  {example}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
        {error && (
          <Alert>
            <p>{error}</p>
            <Button
              className="mt-2"
              variant="outline"
              onClick={() => void generate(lastPrompt.current)}
            >
              Tentar novamente
            </Button>
          </Alert>
        )}
      </aside>
      <section
        aria-label="Prévia da página gerada"
        className="min-w-0 rounded-xl border p-4 sm:p-6"
      >
        {streaming && (
          <p
            role="status"
            className="mb-4 text-sm text-muted-foreground animate-pulse"
          >
            Gerando a página progressivamente…
          </p>
        )}
        {dataError && visible && (
          <p role="alert" className="mb-4 text-sm text-destructive">
            {dataError}{" "}
            <Button
              variant="outline"
              onClick={() => void refresh().catch(() => {})}
            >
              Atualizar dados
            </Button>
          </p>
        )}
        {visible ? (
          <GeneratedUI
            spec={visible}
            summary={summary}
            refresh={refresh}
            busy={streaming}
            store={store}
          />
        ) : (
          <div className="flex min-h-64 flex-col items-center justify-center space-y-2 text-center">
            <h2 className="font-medium">Sua próxima página começa aqui</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Escreva uma descrição ou escolha um exemplo para começar.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
