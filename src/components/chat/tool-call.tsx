import { getToolName, type DynamicToolUIPart, type ToolUIPart } from "ai";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  ChevronDown,
  LoaderCircle,
  Wrench,
} from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";

type Part = ToolUIPart | DynamicToolUIPart;
export type ResolveApproval = (id: string, approved: boolean) => void;

const tools: Record<string, { title: string; running: string }> = {
  calculator: { title: "Calculadora", running: "Calculando…" },
  read_url: { title: "Leitura de página", running: "Lendo a página…" },
  save_note: { title: "Salvar nota", running: "Salvando a nota…" },
  web_search: { title: "Busca na web", running: "Buscando na web…" },
};

const searchResults = z.array(
  z.object({
    title: z.string(),
    url: z.url({ protocol: /^https?$/ }),
    description: z.string().optional(),
  }),
);
const pageResult = z.object({
  text: z.string(),
  url: z.url({ protocol: /^https?$/ }),
});
const noteResult = z.object({ id: z.string() });
const noteInput = z.object({ text: z.string() });

function Result({ name, output }: { name: string; output: unknown }) {
  if (name === "calculator" && typeof output === "number") {
    return (
      <p className="px-3 pb-3 text-sm">
        <span className="text-muted-foreground">Resultado</span>{" "}
        <output className="font-semibold tabular-nums">
          {new Intl.NumberFormat("pt-BR", {
            maximumSignificantDigits: 17,
          }).format(output)}
        </output>
      </p>
    );
  }
  if (name === "web_search") {
    const results = searchResults.safeParse(output);
    if (results.success)
      return (
        <ul className="grid gap-2 px-3 pb-3 sm:grid-cols-2">
          {results.data.map(({ title, url, description }, index) => (
            <li key={`${url}-${index}`} className="min-w-0">
              <a
                className="block h-full rounded-md border bg-background p-3 text-sm focus-visible:outline-2"
                href={url}
                target="_blank"
                rel="noreferrer"
              >
                <span className="flex items-start justify-between gap-2 font-medium">
                  <span className="wrap-anywhere">{title}</span>
                  <ArrowUpRight
                    className="size-4 shrink-0"
                    aria-hidden="true"
                  />
                </span>
                <span className="mt-1 block truncate text-xs text-muted-foreground">
                  {new URL(url).hostname}
                </span>
                {description && (
                  <span className="mt-2 line-clamp-3 leading-relaxed text-muted-foreground">
                    {description}
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>
      );
  }
  if (name === "read_url") {
    const page = pageResult.safeParse(output);
    if (page.success)
      return (
        <div className="space-y-2 px-3 pb-3 text-sm">
          <a
            href={page.data.url}
            target="_blank"
            rel="noreferrer"
            className="block truncate font-medium underline underline-offset-2"
          >
            {page.data.url}
          </a>
          <p className="line-clamp-3 leading-relaxed text-muted-foreground">
            {page.data.text}
          </p>
        </div>
      );
  }
  if (name === "save_note" && noteResult.safeParse(output).success) {
    return <p className="px-3 pb-3 text-sm">Nota salva.</p>;
  }
  return null;
}

function RawValue({ label, value }: { label: string; value: unknown }) {
  if (value === undefined) return null;
  return (
    <div className="border-t p-3">
      <p className="mb-1 text-xs font-semibold">{label}</p>
      <pre
        tabIndex={0}
        className="max-h-56 overflow-auto whitespace-pre-wrap wrap-anywhere rounded bg-background p-2 font-mono text-xs"
      >
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

export function ToolCall({
  part,
  busy,
  resolve,
}: {
  part: Part;
  busy: boolean;
  resolve: ResolveApproval;
}) {
  const name = getToolName(part);
  const tool = tools[name] ?? { title: name, running: "Executando…" };
  const running =
    part.state === "input-streaming" ||
    part.state === "input-available" ||
    part.state === "approval-responded";
  const awaitingApproval = part.state === "approval-requested";
  const failed = part.state === "output-error";
  const denied = part.state === "output-denied";
  const status = running
    ? busy
      ? tool.running
      : "Interrompida"
    : awaitingApproval
      ? "Aguardando confirmação"
      : failed
        ? "Falhou"
        : denied
          ? "Cancelada"
          : "Concluída";
  const Icon =
    running && busy
      ? LoaderCircle
      : failed
        ? AlertCircle
        : part.state === "output-available"
          ? Check
          : Wrench;
  const note =
    name === "save_note" ? noteInput.safeParse(part.input) : undefined;

  return (
    <section
      aria-label={tool.title}
      className="min-w-0 rounded-lg border bg-muted/50"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2.5 text-sm">
        <Icon
          aria-hidden="true"
          className={
            running && busy ? "size-4 motion-safe:animate-spin" : "size-4"
          }
        />
        <span className="font-medium">{tool.title}</span>
        <span className={failed ? "text-destructive" : "text-muted-foreground"}>
          {status}
        </span>
      </div>
      {failed && (
        <p className="px-3 pb-3 text-sm wrap-anywhere text-destructive">
          {part.errorText}
        </p>
      )}
      {part.state === "output-available" && (
        <Result name={name} output={part.output} />
      )}
      {awaitingApproval && (
        <div className="space-y-3 px-3 pb-3">
          {note?.success && (
            <p className="rounded-md border bg-background p-3 text-sm whitespace-pre-wrap wrap-anywhere">
              {note.data.text}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="lg"
              disabled={busy}
              onClick={() => resolve(part.approval.id, true)}
            >
              Salvar nota
            </Button>
            <Button
              size="lg"
              variant="outline"
              disabled={busy}
              onClick={() => resolve(part.approval.id, false)}
            >
              Recusar
            </Button>
          </div>
        </div>
      )}
      {part.input !== undefined && (
        <details
          className="group border-t"
          open={running && busy ? true : undefined}
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm text-muted-foreground focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
            <ChevronDown
              className="size-4 -rotate-90 group-open:rotate-0"
              aria-hidden="true"
            />
            Detalhes da ferramenta
          </summary>
          <RawValue label="Entrada" value={part.input} />
          {part.state === "output-available" && (
            <RawValue label="Saída" value={part.output} />
          )}
        </details>
      )}
    </section>
  );
}
