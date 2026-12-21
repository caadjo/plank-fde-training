"use client";

import Link from "next/link";
import {
  Children,
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  defineRegistry,
  JSONUIProvider,
  Renderer,
  useStateStore,
} from "@json-render/react";
import { catalog } from "@/lib/catalog";
import {
  type GeneratedSpec,
  componentDefinitions,
  renderableSpec,
} from "@/lib/generated-spec";
import {
  type RecentRequest,
  type RequestGroup,
  type RequestSummary,
  requestDetailsSchema,
} from "@/lib/request-summary-model";
import {
  priorityLabels,
  statusLabels,
  teamLabels,
  requestInputSchema,
  workRequestSchema,
} from "@/lib/request-model";
import { createRequestSubmission, submitRequest } from "@/lib/generated-submit";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { z } from "zod";

type Props<K extends keyof typeof componentDefinitions> = z.infer<
  (typeof componentDefinitions)[K]["props"]
>;
const DataContext = createContext<{
  summary: RequestSummary | null;
  refresh: () => Promise<void>;
  busy: boolean;
}>({ summary: null, refresh: async () => {}, busy: false });
const labels = {
  team: teamLabels,
  status: statusLabels,
  priority: priorityLabels,
};
const columnLabels = {
  title: "Solicitação",
  team: "Equipe",
  priority: "Prioridade",
  status: "Status",
  createdAt: "Data",
};
type Column = keyof typeof columnLabels;
const tones = {
  neutral: "bg-muted text-foreground",
  info: "bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-100",
  success:
    "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
  warning: "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
  danger: "bg-destructive/10 text-destructive",
};

function counts(
  summary: RequestSummary,
  group: RequestGroup,
): Record<string, number> {
  return {
    team: summary.byTeam,
    status: summary.byStatus,
    priority: summary.byPriority,
  }[group];
}
function categoryLabel(group: RequestGroup, key: string) {
  return (labels[group] as Record<string, string>)[key] ?? key;
}
function cell(row: RecentRequest, column: Column) {
  if (column === "createdAt")
    return new Date(row.createdAt).toLocaleString("pt-BR");
  if (column === "title") return row.title;
  return categoryLabel(column, row[column]);
}

function RequestsTable({
  rows,
  total,
  columns,
}: {
  rows: RecentRequest[];
  total: number;
  columns: Column[];
}) {
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ column: Column; descending: boolean }>();
  const filtered = rows.filter((row) =>
    columns.some((column) =>
      cell(row, column)
        .toLocaleLowerCase("pt-BR")
        .includes(filter.toLocaleLowerCase("pt-BR")),
    ),
  );
  if (sort)
    filtered.sort((a, b) => {
      const value =
        sort.column === "createdAt"
          ? a.createdAt.localeCompare(b.createdAt)
          : cell(a, sort.column).localeCompare(cell(b, sort.column), "pt-BR");
      return sort.descending ? -value : value;
    });
  return (
    <div className="space-y-3 min-w-0">
      <p className="text-xs text-muted-foreground">
        Mostrando {rows.length} de {total} solicitações (as mais recentes).
      </p>
      <Input
        aria-label="Filtrar solicitações recentes"
        placeholder="Filtrar registros…"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead
                key={column}
                scope="col"
                aria-sort={
                  sort?.column === column
                    ? sort.descending
                      ? "descending"
                      : "ascending"
                    : "none"
                }
                className="p-2 whitespace-nowrap"
              >
                <Button
                  variant="ghost"
                  onClick={() =>
                    setSort({
                      column,
                      descending:
                        sort?.column === column ? !sort.descending : false,
                    })
                  }
                >
                  {columnLabels[column]}{" "}
                  {sort?.column === column
                    ? sort.descending
                      ? "↓"
                      : "↑"
                    : "↕"}
                </Button>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {filtered.map((row) => (
            <TableRow key={row.id}>
              {columns.map((column) => (
                <TableCell key={column}>
                  {column === "title" ? (
                    <Link
                      className="underline underline-offset-2"
                      href={`/requests/${row.id}`}
                    >
                      {row.title}
                    </Link>
                  ) : (
                    cell(row, column)
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!filtered.length && (
        <p className="text-sm text-muted-foreground">
          Nenhuma solicitação encontrada.
        </p>
      )}
    </div>
  );
}

function Chart({
  title,
  group,
  kind,
}: Props<"BarChart"> & { kind: "bar" | "line" | "pie" }) {
  const { summary } = useContext(DataContext);
  const [selection, setSelection] = useState<{
    group: RequestGroup;
    category: string;
  }>();
  const [detailResult, setDetailResult] = useState<{
    selection: NonNullable<typeof selection>;
    summary: RequestSummary;
    details?: { total: number; latest: RecentRequest[] };
    error?: string;
  }>();
  useEffect(() => {
    if (!summary || !selection || selection.group !== group) return;
    const controller = new AbortController();
    const selected = selection;
    const snapshot = summary;
    async function load() {
      try {
        const result = await fetch(
          "/api/generate?" +
            new URLSearchParams({ group, category: selected.category }),
          { cache: "no-store", signal: controller.signal },
        );
        if (!result.ok) throw new Error();
        const data = requestDetailsSchema.parse(await result.json());
        if (!controller.signal.aborted)
          setDetailResult({
            selection: selected,
            summary: snapshot,
            details: data,
          });
      } catch {
        if (!controller.signal.aborted)
          setDetailResult({
            selection: selected,
            summary: snapshot,
            error: "Não foi possível carregar o recorte. Selecione novamente.",
          });
      }
    }
    void load();
    return () => controller.abort();
  }, [selection, summary, group]);
  if (!summary) return <p role="status">Dados indisponíveis.</p>;
  const entries = Object.entries(counts(summary, group));
  const total = entries.reduce((sum, [, value]) => sum + value, 0);
  const max = Math.max(1, ...entries.map(([, value]) => value));
  const colors = ["var(--chart-2)", "var(--chart-3)", "var(--chart-5)"];
  const chosen = selection?.group === group ? selection.category : undefined;
  const currentResult =
    detailResult?.summary === summary && detailResult.selection === selection
      ? detailResult
      : undefined;
  const details = currentResult?.details;
  const error = currentResult?.error;
  let offset = 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {kind === "bar" && (
          <div aria-hidden="true" className="space-y-2">
            {entries.map(([key, value], index) => (
              <div key={key} className="h-5 rounded bg-muted">
                <div
                  className="h-full rounded"
                  style={{
                    width: `${(value / max) * 100}%`,
                    backgroundColor: colors[index],
                  }}
                />
              </div>
            ))}
          </div>
        )}
        {kind === "line" && (
          <svg
            aria-hidden="true"
            viewBox="0 0 240 100"
            className="w-full max-h-40"
          >
            <path d="M 15 85 H 225" stroke="currentColor" opacity=".25" />
            <polyline
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              points={entries
                .map(
                  ([, value], i) =>
                    `${20 + i * 100},${85 - (value / max) * 70}`,
                )
                .join(" ")}
            />
            {entries.map(([key, value], i) => (
              <circle
                key={key}
                r="4"
                fill={colors[i]}
                cx={20 + i * 100}
                cy={85 - (value / max) * 70}
              />
            ))}
          </svg>
        )}
        {kind === "pie" && (
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            className="mx-auto size-36"
          >
            <circle
              cx="50"
              cy="50"
              r="35"
              fill="none"
              stroke="var(--muted)"
              strokeWidth="26"
            />
            {entries.map(([key, value], i) => {
              const length = total ? (value / total) * 100 : 0;
              const start = offset;
              offset += length;
              return (
                <circle
                  key={key}
                  cx="50"
                  cy="50"
                  r="35"
                  pathLength="100"
                  fill="none"
                  stroke={colors[i]}
                  strokeWidth="26"
                  strokeDasharray={`${length} ${100 - length}`}
                  strokeDashoffset={-start}
                  transform="rotate(-90 50 50)"
                />
              );
            })}
          </svg>
        )}
        <ul className="space-y-1" aria-label={title}>
          {entries.map(([key, value], i) => (
            <li key={key}>
              <button
                type="button"
                aria-pressed={chosen === key}
                onClick={() => setSelection({ group, category: key })}
                className="flex w-full justify-between items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-muted focus-visible:outline-2 aria-pressed:bg-muted"
              >
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="size-3 rounded-sm"
                    style={{ backgroundColor: colors[i] }}
                  />
                  {categoryLabel(group, key)}
                </span>
                <span className="font-medium tabular-nums">{value}</span>
              </button>
            </li>
          ))}
        </ul>
        {chosen && (
          <div className="border-t pt-3">
            <h4 className="font-medium mb-2">{categoryLabel(group, chosen)}</h4>
            {error ? (
              <p role="alert">{error}</p>
            ) : details ? (
              <RequestsTable
                rows={details.latest}
                total={details.total}
                columns={["title", "status", "priority", "createdAt"]}
              />
            ) : (
              <p role="status">Carregando registros…</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const FormContext = createContext<{
  submit: () => void;
  pending: boolean;
  completed: boolean;
  path: string;
} | null>(null);
function RequestForm({
  props,
  children,
}: {
  props: Props<"Form">;
  children?: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [submitOnce] = useState(() =>
    createRequestSubmission(async (input) => {
      const params = requestInputSchema.parse(input);
      let result: Record<string, unknown> = {};
      await executeAction(
        "submit_request",
        params,
        (
          update: (state: Record<string, unknown>) => Record<string, unknown>,
        ) => {
          result = update(result);
        },
      );
      return workRequestSchema.parse(result.created);
    }),
  );
  const [error, setError] = useState("");
  const { get, set } = useStateStore();
  const path = "/forms/" + (props.id ?? "form");
  const pending = get(path + "/pending") === true;
  const submission = workRequestSchema.safeParse(get(path + "/created"));
  const created = submission.success ? submission.data : undefined;
  const { refresh, busy } = useContext(DataContext);
  async function submit() {
    if (
      get(path + "/pending") === true ||
      get(path + "/created") ||
      busy ||
      !form.current?.reportValidity()
    )
      return;
    const data = new FormData(form.current);
    const parsed = requestInputSchema.safeParse(
      Object.fromEntries(
        ["title", "details", "team", "priority"].flatMap((name) =>
          data.has(name) ? [[name, data.get(name)]] : [],
        ),
      ),
    );
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    set(path + "/pending", true);
    setError("");
    try {
      const result = await submitOnce(parsed.data);
      set(path + "/created", result);
      await refresh().catch(() =>
        setError(
          "Solicitação cadastrada. Não foi possível atualizar o painel.",
        ),
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : "Falha no cadastro.");
    } finally {
      set(path + "/pending", false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{props.title}</CardTitle>
        {props.description && (
          <CardDescription>{props.description}</CardDescription>
        )}
      </CardHeader>
      <CardContent>
        <form
          ref={form}
          className="space-y-4"
          onSubmit={(event) => event.preventDefault()}
        >
          <FormContext.Provider
            value={{
              submit: () => void submit(),
              pending: pending || busy,
              completed: Boolean(created),
              path,
            }}
          >
            {children}
          </FormContext.Provider>
          {error && <Alert className={tones.danger}>{error}</Alert>}
          {created && (
            <p role="status" className="rounded-lg bg-muted p-3">
              Solicitação cadastrada.{" "}
              <Link href={`/requests/${created.id}`} className="underline">
                Ver {created.title}
              </Link>{" "}
              ·{" "}
              <Link href="/requests" className="underline">
                Todas as solicitações
              </Link>
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

function Field({
  props,
  kind,
}: {
  props:
    Props<"Input"> | Props<"Textarea"> | Props<"Select"> | Props<"Checkbox">;
  kind: "input" | "textarea" | "select" | "checkbox";
}) {
  const id = useId();
  const { get, set } = useStateStore();
  const form = useContext(FormContext);
  const name = props.name;
  const prefix = form?.path ?? "";
  const path = prefix + "/" + name;
  const defaultValue =
    name === "team"
      ? "operations"
      : name === "priority"
        ? "medium"
        : kind === "checkbox"
          ? false
          : "";
  const value = get(path) ?? get("/" + name) ?? defaultValue;
  if (props.when) {
    const conditionDefault =
      props.when.field === "team"
        ? "operations"
        : props.when.field === "priority"
          ? "medium"
          : false;
    if (
      (get(prefix + "/" + props.when.field) ??
        get("/" + props.when.field) ??
        conditionDefault) !== props.when.equals
    )
      return null;
  }
  const disabled = form?.pending || form?.completed;
  const common = {
    id,
    name,
    required: props.required || name === "title",
    disabled,
  };
  if (kind === "checkbox")
    return (
      <label htmlFor={id} className="flex gap-2 items-center text-sm">
        <input
          {...common}
          type="checkbox"
          checked={value === true}
          onChange={(event) => set(path, event.target.checked)}
          className="size-4 accent-primary"
        />
        {props.label}
      </label>
    );
  return (
    <div className="space-y-2 min-w-0">
      <label htmlFor={id} className="block font-medium text-sm">
        {props.label}
        {common.required ? " *" : ""}
      </label>
      {kind === "input" && (
        <Input
          {...common}
          value={String(value)}
          minLength={3}
          maxLength={120}
          placeholder={"placeholder" in props ? props.placeholder : undefined}
          onChange={(event) => set(path, event.target.value)}
        />
      )}
      {kind === "textarea" && (
        <Textarea
          {...common}
          value={String(value)}
          maxLength={5000}
          placeholder={"placeholder" in props ? props.placeholder : undefined}
          onChange={(event) => set(path, event.target.value)}
        />
      )}
      {kind === "select" && (
        <NativeSelect
          {...common}
          className="w-full"
          value={String(value)}
          onChange={(event) => set(path, event.target.value)}
        >
          {Object.entries(name === "team" ? teamLabels : priorityLabels).map(
            ([key, label]) => (
              <NativeSelectOption key={key} value={key}>
                {label}
              </NativeSelectOption>
            ),
          )}
        </NativeSelect>
      )}
    </div>
  );
}

function SubmitButton({ label }: Props<"Button">) {
  const form = useContext(FormContext);
  return (
    <Button
      type="button"
      disabled={!form || form.pending || form.completed}
      onClick={form?.submit}
    >
      {form?.pending ? "Aguarde…" : label}
    </Button>
  );
}

function GeneratedTabs({
  labels,
  id,
  children,
}: Props<"Tabs"> & { children?: ReactNode }) {
  const panels = Array.isArray(children)
    ? children
    : Children.toArray(children);
  const { get, set } = useStateStore();
  const path = "/tabs/" + (id ?? "tabs");
  const active = String(get(path) ?? "0");
  return (
    <Tabs
      value={Number(active) < labels.length ? active : "0"}
      onValueChange={(value) => set(path, String(value))}
    >
      <TabsList>
        {labels.map((label, i) => (
          <TabsTab key={i} value={String(i)}>
            {label}
          </TabsTab>
        ))}
      </TabsList>
      {labels.map((_, i) => (
        <TabsPanel key={i} value={String(i)} className="pt-4" keepMounted>
          {panels[i]}
        </TabsPanel>
      ))}
    </Tabs>
  );
}
function Metric({ label, group, category }: Props<"Metric">) {
  const { summary } = useContext(DataContext);
  const value = summary
    ? group && category
      ? counts(summary, group)[category]
      : summary.total
    : undefined;
  return (
    <Card>
      <CardContent>
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="text-3xl font-semibold tabular-nums">{value ?? "—"}</p>
      </CardContent>
    </Card>
  );
}
function LatestTable({ title, columns }: Props<"Table">) {
  const { summary } = useContext(DataContext);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {summary ? (
          <RequestsTable
            rows={summary.latest}
            total={summary.total}
            columns={columns}
          />
        ) : (
          <p>Dados indisponíveis.</p>
        )}
      </CardContent>
    </Card>
  );
}
function Timeline({ title }: Props<"Timeline">) {
  const { summary } = useContext(DataContext);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {summary ? (
          <>
            <p className="text-xs text-muted-foreground mb-4">
              Exibindo {summary.latest.length} de {summary.total} solicitações.
            </p>
            <ol className="ml-2 border-l space-y-5">
              {summary.latest.map((row) => (
                <li
                  key={row.id}
                  className="relative pl-5 before:absolute before:-left-1 before:top-2 before:size-2 before:rounded-full before:bg-primary"
                >
                  <time
                    dateTime={row.createdAt}
                    className="text-xs text-muted-foreground"
                  >
                    {cell(row, "createdAt")}
                  </time>
                  <p className="font-medium">
                    <Link
                      href={`/requests/${row.id}`}
                      className="underline underline-offset-2"
                    >
                      {row.title}
                    </Link>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {teamLabels[row.team]} · {priorityLabels[row.priority]} ·{" "}
                    {statusLabels[row.status]}
                  </p>
                </li>
              ))}
            </ol>
            {!summary.latest.length && <p>Nenhuma solicitação.</p>}
          </>
        ) : (
          <p>Dados indisponíveis.</p>
        )}
      </CardContent>
    </Card>
  );
}

type Renderers = {
  [K in keyof typeof componentDefinitions]: (args: {
    props: Props<K>;
    children?: ReactNode;
  }) => ReactNode;
};
const components: Renderers = {
  Page: ({ props, children }) => (
    <section className="space-y-6 min-w-0">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">{props.title}</h2>
        {props.description && (
          <p className="mt-1 text-muted-foreground">{props.description}</p>
        )}
      </header>
      {children}
    </section>
  ),
  Stack: ({ props, children }) => (
    <div
      className={cn(
        "flex gap-4 min-w-0",
        props.direction === "horizontal"
          ? "flex-col sm:flex-row sm:flex-wrap"
          : "flex-col",
      )}
    >
      {children}
    </div>
  ),
  Grid: ({ props, children }) => (
    <div
      className={cn(
        "grid grid-cols-1 gap-4 min-w-0 sm:grid-cols-2",
        props.columns === 3 && "lg:grid-cols-3",
        props.columns === 4 && "lg:grid-cols-4",
      )}
    >
      {children}
    </div>
  ),
  Card: ({ props, children }) => (
    <Card>
      {(props.title || props.description) && (
        <CardHeader>
          {props.title && <CardTitle>{props.title}</CardTitle>}
          {props.description && (
            <CardDescription>{props.description}</CardDescription>
          )}
        </CardHeader>
      )}
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  ),
  Heading: ({ props }) => {
    const Tag = props.level === "4" ? "h4" : props.level === "3" ? "h3" : "h2";
    return <Tag className="text-lg font-semibold">{props.text}</Tag>;
  },
  Text: ({ props }) => (
    <p
      className={cn(
        "text-sm whitespace-pre-wrap break-words",
        props.muted && "text-muted-foreground",
      )}
    >
      {props.text}
    </p>
  ),
  Metric: ({ props }) => <Metric {...props} />,
  Progress: ({ props }) => (
    <div className="space-y-2">
      <p className="flex justify-between gap-2 text-sm">
        <span>{props.label}</span>
        <span>{props.value}%</span>
      </p>
      <Progress {...props} />
    </div>
  ),
  Badge: ({ props }) => (
    <Badge className={tones[props.tone]}>{props.label}</Badge>
  ),
  Alert: ({ props }) => (
    <Alert className={tones[props.tone]}>
      <p className="font-medium">{props.title}</p>
      <p>{props.text}</p>
    </Alert>
  ),
  Table: ({ props }) => <LatestTable {...props} />,
  BarChart: ({ props }) => <Chart {...props} kind="bar" />,
  LineChart: ({ props }) => <Chart {...props} kind="line" />,
  PieChart: ({ props }) => <Chart {...props} kind="pie" />,
  Timeline: ({ props }) => <Timeline {...props} />,
  Tabs: ({ props, children }) => (
    <GeneratedTabs {...props}>{children}</GeneratedTabs>
  ),
  Form: ({ props, children }) => (
    <RequestForm props={props}>{children}</RequestForm>
  ),
  Input: ({ props }) => <Field props={props} kind="input" />,
  Textarea: ({ props }) => <Field props={props} kind="textarea" />,
  Select: ({ props }) => <Field props={props} kind="select" />,
  Checkbox: ({ props }) => <Field props={props} kind="checkbox" />,
  Button: ({ props }) => <SubmitButton {...props} />,
};
export const { registry, executeAction } = defineRegistry(catalog, {
  components,
  actions: {
    submit_request: async (
      params: unknown,
      setState: (
        update: (state: Record<string, unknown>) => Record<string, unknown>,
      ) => void,
    ) => {
      const created = await submitRequest(params);
      setState((state) => ({ ...state, created }));
    },
  },
});

export function GeneratedUI({
  spec,
  summary,
  refresh,
  busy,
  store,
}: {
  spec: GeneratedSpec;
  summary: RequestSummary | null;
  refresh: () => Promise<void>;
  busy: boolean;
  store: NonNullable<React.ComponentProps<typeof JSONUIProvider>["store"]>;
}) {
  return (
    <DataContext.Provider value={{ summary, refresh, busy }}>
      <JSONUIProvider registry={registry} store={store}>
        <Renderer
          spec={renderableSpec(spec)}
          registry={registry}
          loading={busy}
        />
      </JSONUIProvider>
    </DataContext.Provider>
  );
}
