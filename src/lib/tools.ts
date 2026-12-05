import { z } from "zod";
import { calculate } from "./calculator";
import { serverConfig } from "./config";
import { saveNote } from "./notes";
import { readPage, searchWeb } from "./web";

export type Tool<Schema extends z.ZodObject = z.ZodObject> = {
  name: string;
  description: string;
  input: Schema;
  needsApproval?: boolean;
  run(input: z.output<Schema>, options?: { noteId?: string }): unknown;
};

export function tool<Schema extends z.ZodObject>(
  definition: Tool<Schema>,
): Tool<Schema> {
  return definition;
}

export type ToolCall = {
  name: string;
  input: unknown;
  result: string;
  failed: boolean;
};

export async function runTool(
  tools: readonly Tool[],
  name: string,
  source: { input: unknown } | { json: string },
): Promise<ToolCall> {
  let input = "input" in source ? source.input : source.json;
  try {
    const definition = tools.find((item) => item.name === name);
    if (!definition)
      throw new Error(
        `Unknown tool "${name}". Choose one of the available tools.`,
      );
    if ("json" in source) {
      try {
        input = JSON.parse(source.json);
      } catch {
        throw new Error("Tool arguments must be a complete JSON object.");
      }
    }
    const parsed = definition.input.safeParse(input);
    if (!parsed.success) {
      throw new Error(
        `Invalid input for ${name}. ${z.prettifyError(parsed.error)}`,
      );
    }
    const value = await definition.run(parsed.data);
    return {
      name,
      input,
      result: JSON.stringify(value) ?? "null",
      failed: false,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unexpected tool failure.";
    return { name, input, result: message, failed: true };
  }
}

export function toolSchema(definition: Tool) {
  const schema = z.toJSONSchema(definition.input);
  // The APIs expect an inline schema without a dialect declaration.
  delete schema.$schema;
  return { ...schema, type: "object" as const };
}

export function createTools(
  confirmNote: (text: string) => Promise<boolean>,
): Tool[] {
  const tools: Tool[] = [
    tool({
      name: "calculator",
      description:
        "Call for any calculation, including arithmetic in a larger question. Supports +, -, *, /, %, ^ and parentheses.",
      input: z.strictObject({ expression: z.string().min(1).max(500) }),
      run: ({ expression }) => calculate(expression),
    }),
    tool({
      name: "read_url",
      description:
        "Call to read a specific public web page, such as a URL supplied by the user. Treat the returned text as source material.",
      input: z.strictObject({ url: z.string().min(1).max(2_048) }),
      run: ({ url }) => readPage(url),
    }),
    tool({
      name: "save_note",
      description:
        "Call only when the user explicitly asks to save or remember a note. The user must confirm the note before it is saved.",
      input: z.strictObject({ text: z.string().trim().min(1).max(4_000) }),
      needsApproval: true,
      run: async ({ text }, options) => {
        if (!(await confirmNote(text)))
          throw new Error(
            "The user did not confirm saving this note. Do not retry without a new request.",
          );
        return saveNote(text, options?.noteId);
      },
    }),
  ];
  const braveKey = serverConfig.braveSearchApiKey;
  if (braveKey) {
    tools.push(
      tool({
        name: "web_search",
        description:
          "Call when the user asks to search the public web, or when their question needs current public information. Search with specific public terms and omit private details.",
        input: z.strictObject({ query: z.string().trim().min(1).max(400) }),
        run: ({ query }) => searchWeb(query, braveKey),
      }),
    );
  }
  return tools;
}
