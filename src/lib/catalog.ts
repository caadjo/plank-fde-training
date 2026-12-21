import { defineCatalog, defineSchema } from "@json-render/core";
import { actionDefinitions, componentDefinitions } from "./generated-spec";

// The React renderer understands this flat tree. A restricted generation schema
// avoids advertising json-render's built-in navigation and state mutation actions.
const schema = defineSchema(
  (s) => ({
    spec: s.object({
      root: s.string(),
      elements: s.record(
        s.object({
          type: s.ref("catalog.components"),
          props: s.propsOf("catalog.components"),
          children: s.array(s.string()),
        }),
      ),
      state: { ...s.record(s.any()), ...s.optional() },
    }),
    catalog: s.object({
      components: s.map({
        props: s.zod(),
        slots: s.array(s.string()),
        description: s.string(),
      }),
      actions: s.map({
        params: s.zod(),
        description: s.string(),
      }),
    }),
  }),
  {
    builtInActions: [],
    defaultRules: [
      "Use somente os componentes e propriedades do catálogo.",
      "Referencie filhos por identificadores únicos; a raiz é Page.",
      "A única ação permitida é submit_request, no Button de um Form.",
      "Não invente dados. Use os componentes de dados vinculados ao resumo real.",
    ],
  },
);

export const catalog = defineCatalog(schema, {
  components: componentDefinitions,
  actions: actionDefinitions,
});
