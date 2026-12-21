import { z } from "zod";
import type { Spec } from "@json-render/core";
import { requestGroupSchema, groupCategories } from "./request-summary-model";
import { requestInputSchema } from "./request-model";

const text = z.string().max(500);
const label = z.string().min(1).max(120);
const key = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/)
  .refine(
    (value) => !["__proto__", "prototype", "constructor"].includes(value),
  );
const condition = z
  .strictObject({
    field: z.enum(["team", "priority", "includeDetails", "confirm"]),
    equals: z.union([z.boolean(), z.string().max(30)]),
  })
  .optional();
const field = { label, required: z.boolean().optional(), when: condition };
const chart = z.strictObject({ title: label, group: requestGroupSchema });
const slot = ["default"];
export const componentDefinitions = {
  Page: {
    props: z.strictObject({ title: label, description: text.optional() }),
    slots: slot,
    description: "Página principal.",
  },
  Stack: {
    props: z.strictObject({
      direction: z.enum(["vertical", "horizontal"]).optional(),
    }),
    slots: slot,
    description: "Agrupa componentes.",
  },
  Grid: {
    props: z.strictObject({ columns: z.number().int().min(2).max(4) }),
    slots: slot,
    description: "Grade responsiva de 2 a 4 colunas.",
  },
  Card: {
    props: z.strictObject({
      title: label.optional(),
      description: text.optional(),
    }),
    slots: slot,
    description: "Agrupa conteúdo relacionado.",
  },
  Heading: {
    props: z.strictObject({
      text: label,
      level: z.enum(["2", "3", "4"]).optional(),
    }),
    description: "Título de seção.",
  },
  Text: {
    props: z.strictObject({ text, muted: z.boolean().optional() }),
    description: "Texto simples.",
  },
  Metric: {
    props: z.strictObject({
      label,
      group: requestGroupSchema.optional(),
      category: z.string().max(30).optional(),
    }),
    description:
      "Contagem real: omita group/category para total ou use ambos para uma categoria.",
  },
  Progress: {
    props: z.strictObject({ label, value: z.number().min(0).max(100) }),
    description: "Percentual conhecido entre 0 e 100.",
  },
  Badge: {
    props: z.strictObject({
      label,
      tone: z.enum(["neutral", "success", "warning", "danger", "info"]),
    }),
    description: "Indicador textual.",
  },
  Alert: {
    props: z.strictObject({
      title: label,
      text,
      tone: z.enum(["info", "success", "warning", "danger"]),
    }),
    description: "Aviso contextual.",
  },
  Table: {
    props: z.strictObject({
      title: label,
      columns: z
        .array(z.enum(["title", "team", "priority", "status", "createdAt"]))
        .min(1)
        .max(5),
    }),
    description: "Tabela das dez solicitações recentes, filtros e ordenação.",
  },
  BarChart: {
    props: chart,
    description: "Contagens reais por team, status ou priority.",
  },
  LineChart: {
    props: chart,
    description: "Série por categoria (não representa evolução temporal).",
  },
  PieChart: {
    props: chart,
    description: "Distribuição real por team, status ou priority.",
  },
  Timeline: {
    props: z.strictObject({ title: label }),
    description:
      "Últimas dez solicitações com data, equipe, prioridade e status.",
  },
  Tabs: {
    props: z.strictObject({
      id: key.optional(),
      labels: z.array(label).min(1).max(8),
    }),
    slots: slot,
    description: "Uma aba para cada filho, na mesma ordem.",
  },
  Form: {
    props: z.strictObject({
      id: key.optional(),
      title: label,
      description: text.optional(),
    }),
    slots: slot,
    description:
      "Formulário de abertura: Input title, Textarea details, Select team/priority e Button submit_request.",
  },
  Input: {
    props: z.strictObject({
      ...field,
      name: z.literal("title"),
      placeholder: label.optional(),
    }),
    description: "Título da solicitação.",
  },
  Textarea: {
    props: z.strictObject({
      ...field,
      name: z.literal("details"),
      placeholder: label.optional(),
    }),
    description:
      "Detalhes da solicitação; when permite visibilidade condicional.",
  },
  Select: {
    props: z.strictObject({ ...field, name: z.enum(["team", "priority"]) }),
    description: "Escolha entre opções autorizadas da equipe ou prioridade.",
  },
  Checkbox: {
    props: z.strictObject({
      ...field,
      name: z.enum(["includeDetails", "confirm"]),
    }),
    description: "Controle booleano opcional para condições do formulário.",
  },
  Button: {
    props: z.strictObject({ label, action: z.literal("submit_request") }),
    description: "Botão de confirmação explícita dentro de Form.",
  },
} satisfies Record<
  string,
  { props: z.ZodType; slots?: string[]; description: string }
>;

export const actionDefinitions = {
  submit_request: {
    params: requestInputSchema,
    description:
      "Cadastra a solicitação validada após clicar no botão do formulário.",
  },
};

const componentNames = Object.keys(componentDefinitions) as [
  keyof typeof componentDefinitions,
  ...(keyof typeof componentDefinitions)[],
];
const elementSchema = z
  .strictObject({
    type: z.enum(componentNames),
    props: z.record(z.string(), z.unknown()),
    children: z.array(key).max(40).optional(),
  })
  .superRefine((element, ctx) => {
    const definition = componentDefinitions[element.type];
    if (!definition.props.safeParse(element.props).success)
      ctx.addIssue({
        code: "custom",
        path: ["props"],
        message: "Propriedades inválidas.",
      });
    if (element.children?.length && !("slots" in definition))
      ctx.addIssue({
        code: "custom",
        path: ["children"],
        message: "Componente sem slot.",
      });
    if (element.type === "Metric") {
      const parsed = componentDefinitions.Metric.props.safeParse(element.props);
      if (!parsed.success) return;
      const props = parsed.data;
      if (
        Boolean(props.group) !== Boolean(props.category) ||
        (props.group &&
          !(groupCategories[props.group] as readonly string[]).includes(
            props.category ?? "",
          ))
      )
        ctx.addIssue({ code: "custom", message: "Categoria inválida." });
    }
  });

export const generatedStateSchema = z.strictObject({
  title: z.string().max(120).optional(),
  details: z.string().max(5000).optional(),
  team: requestInputSchema.shape.team.unwrap().optional(),
  priority: requestInputSchema.shape.priority.unwrap().optional(),
  includeDetails: z.boolean().optional(),
  confirm: z.boolean().optional(),
});

export const partialSpecSchema = z
  .strictObject({
    root: key.nullable(),
    elements: z.record(key, elementSchema),
    state: generatedStateSchema.optional(),
  })
  .superRefine((spec, ctx) => {
    if (
      Object.keys(spec.elements).length > 120 ||
      JSON.stringify(spec).length > 96_000
    )
      ctx.addIssue({ code: "custom", message: "Página excede o limite." });
    const parents = new Map<string, string>();
    for (const [id, element] of Object.entries(spec.elements)) {
      for (const child of element.children ?? []) {
        if (parents.has(child))
          ctx.addIssue({ code: "custom", message: "Referência repetida." });
        parents.set(child, id);
      }
    }
    for (const id of Object.keys(spec.elements)) {
      const seen = new Set<string>();
      let cursor: string | undefined = id;
      while (cursor !== undefined) {
        if (seen.has(cursor) || seen.size > 16) {
          ctx.addIssue({
            code: "custom",
            message: "Árvore cíclica ou profunda.",
          });
          break;
        }
        seen.add(cursor);
        cursor = parents.get(cursor);
      }
    }
  });

export type GeneratedSpec = z.infer<typeof partialSpecSchema>;
export const generatedSpecSchema = partialSpecSchema.superRefine(
  (spec, ctx) => {
    function issue(message: string) {
      ctx.addIssue({ code: "custom", message });
    }
    if (!spec.root || !Object.hasOwn(spec.elements, spec.root)) {
      issue("Raiz ausente.");
      return;
    }
    if (spec.elements[spec.root].type !== "Page")
      issue("A raiz deve ser Page.");
    const seen = new Set<string>();
    type FormFields = { fields: Set<string>; hasSubmit: boolean };
    function visit(id: string, form?: FormFields) {
      if (!Object.hasOwn(spec.elements, id) || seen.has(id)) {
        issue("Referência ausente ou repetida.");
        return;
      }
      seen.add(id);
      const element = spec.elements[id];
      if (element.type === "Page" && id !== spec.root)
        issue("Page deve ser raiz.");
      if (element.type === "Form" && form) issue("Formulário aninhado.");
      const currentForm =
        element.type === "Form"
          ? { fields: new Set<string>(), hasSubmit: false }
          : form;
      if (
        ["Input", "Textarea", "Select", "Checkbox", "Button"].includes(
          element.type,
        )
      ) {
        if (!currentForm) issue("Campo fora do formulário.");
        else if (element.type === "Button") currentForm.hasSubmit = true;
        else if (typeof element.props.name === "string") {
          if (currentForm.fields.has(element.props.name))
            issue("Campo repetido.");
          currentForm.fields.add(element.props.name);
          if (element.type === "Input" && element.props.when)
            issue("O título deve estar sempre disponível.");
        }
      }
      if (
        element.type === "Tabs" &&
        Array.isArray(element.props.labels) &&
        element.props.labels.length !== (element.children?.length ?? 0)
      )
        issue("Abas sem conteúdo correspondente.");
      for (const child of element.children ?? []) visit(child, currentForm);
      if (
        element.type === "Form" &&
        (!currentForm?.fields.has("title") || !currentForm.hasSubmit)
      )
        issue("O formulário precisa de título e botão de cadastro.");
    }
    visit(spec.root);
    if (seen.size !== Object.keys(spec.elements).length)
      issue("Há componentes sem referência.");
  },
);

export const emptySpec = (): GeneratedSpec => ({ root: null, elements: {} });

const patchSchema = z.union([
  z.strictObject({
    op: z.enum(["add", "replace"]),
    path: z.string().max(150),
    value: z.json(),
  }),
  z.strictObject({ op: z.literal("remove"), path: z.string().max(150) }),
]);
export type GeneratedPatch = z.infer<typeof patchSchema>;

/** Restricted RFC 6902 subset. Whole elements or their props/children/type can be edited. */
export function applyGeneratedPatch(
  spec: GeneratedSpec,
  input: unknown,
): GeneratedSpec {
  const patch = patchSchema.parse(input);
  const segments = patch.path.split("/").slice(1);
  const [section, id, property] = segments;
  const allowed =
    patch.path.startsWith("/") &&
    ((section === "root" && segments.length === 1) ||
      (section === "state" && segments.length === 1) ||
      (section === "elements" &&
        key.safeParse(id).success &&
        (segments.length === 2 ||
          (segments.length === 3 &&
            ["type", "props", "children"].includes(property)))));
  if (!allowed) throw new Error("Caminho de patch inválido.");
  const next = structuredClone(spec);
  let target = next as Record<string, unknown>;
  for (const segment of segments.slice(0, -1)) {
    if (
      !Object.hasOwn(target, segment) ||
      typeof target[segment] !== "object" ||
      target[segment] === null
    )
      throw new Error("Caminho inexistente.");
    target = target[segment] as Record<string, unknown>;
  }
  const last = segments.at(-1)!;
  if (patch.op !== "add" && !Object.hasOwn(target, last))
    throw new Error("Caminho inexistente.");
  if (patch.op === "remove") delete target[last];
  else target[last] = patch.value;
  return partialSpecSchema.parse(next);
}

/** Hide references whose elements have not arrived yet. */
export function renderableSpec(spec: GeneratedSpec): Spec | null {
  if (
    !spec.root ||
    !Object.hasOwn(spec.elements, spec.root) ||
    spec.elements[spec.root].type !== "Page"
  )
    return null;
  const elements = Object.fromEntries(
    Object.entries(spec.elements).map(([id, element]) => [
      id,
      {
        ...element,
        props:
          element.type === "Form" || element.type === "Tabs"
            ? { ...element.props, id }
            : element.props,
        children:
          element.type === "Tabs"
            ? element.children
            : element.children?.filter((child) =>
                Object.hasOwn(spec.elements, child),
              ),
      },
    ]),
  );
  return { ...spec, root: spec.root, elements };
}
