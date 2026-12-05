import type Anthropic from "@anthropic-ai/sdk";
import type OpenAI from "openai";
import { serverConfig } from "./config";
import { runTool, toolSchema, type Tool, type ToolCall } from "./tools";

const maxRounds = 8;
const roundLimitMessage = "\nTool round limit reached. Try a narrower request.";

export type Model = {
  id: string;
  pricePerMillion?: { input: number; output: number };
};

export type Message = Readonly<{
  role: "user" | "assistant";
  content: string;
}>;

export type Usage = Readonly<{ inputTokens: number; outputTokens: number }>;

export type Completion = {
  model: string;
  system: string;
  messages: readonly Message[];
  maxTokens?: number;
  temperature?: number;
  effort?: string;
  tools?: readonly Tool[];
};

export type StreamEvents = {
  text(delta: string): void;
  tool?(call: ToolCall): void;
};

export type Provider = {
  name: string;
  models: readonly [Model, ...Model[]];
  stream(completion: Completion, events: StreamEvents): Promise<Usage>;
};

type SdkOptions = { apiKey?: string; fetch?: typeof fetch };

export function openai(options: SdkOptions = {}): Provider {
  let client: OpenAI | undefined;
  return {
    name: "openai",
    models: [
      { id: "gpt-5.4-mini", pricePerMillion: { input: 0.75, output: 4.5 } },
      { id: "gpt-5.4", pricePerMillion: { input: 2.5, output: 15 } },
    ],
    async stream(completion, on) {
      const { model, system, messages, maxTokens, temperature, effort } =
        completion;
      if (
        effort !== undefined &&
        effort !== "none" &&
        effort !== "minimal" &&
        effort !== "low" &&
        effort !== "medium" &&
        effort !== "high" &&
        effort !== "xhigh" &&
        effort !== "max"
      ) {
        throw new Error(
          "OpenAI effort must be none, minimal, low, medium, high, xhigh or max.",
        );
      }

      if (!client) {
        const apiKey = options.apiKey ?? serverConfig.openaiApiKey;
        if (!apiKey) throw new Error("Configure OPENAI_API_KEY in .env.local.");
        const { default: OpenAIClient } = await import("openai");
        client ??= new OpenAIClient({
          apiKey,
          fetch: options.fetch,
          maxRetries: 3,
        });
      }
      const tools = completion.tools ?? [];
      const definitions = tools.map((item): OpenAI.Responses.FunctionTool => ({
        type: "function",
        name: item.name,
        description: item.description,
        parameters: toolSchema(item),
        strict: true,
      }));
      const input: OpenAI.Responses.ResponseInput = [...messages];
      const total = { inputTokens: 0, outputTokens: 0 };

      for (let round = 1; round <= maxRounds; round++) {
        const events = await client.responses.create({
          model,
          instructions: system,
          input,
          max_output_tokens: maxTokens ?? 1024,
          temperature,
          reasoning: effort ? { effort } : undefined,
          tools: definitions.length ? definitions : undefined,
          include: definitions.length
            ? ["reasoning.encrypted_content"]
            : undefined,
          store: false,
          stream: true,
        });

        let final: OpenAI.Responses.Response | undefined;
        let completed = false;
        for await (const event of events) {
          switch (event.type) {
            case "response.output_text.delta":
            case "response.refusal.delta":
              on.text(event.delta);
              break;
            case "response.completed":
            case "response.incomplete":
              final = event.response;
              completed = event.type === "response.completed";
              break;
            case "response.failed":
              throw new Error(
                event.response.error?.message ?? "OpenAI response failed.",
              );
            case "error":
              throw new Error(event.message);
          }
          if (final) break;
        }
        if (!final)
          throw new Error("OpenAI stream ended before the final response.");
        if (!final.usage)
          throw new Error("OpenAI response is missing token usage.");
        total.inputTokens += final.usage.input_tokens;
        total.outputTokens += final.usage.output_tokens;

        const calls =
          final.output?.filter((item) => item.type === "function_call") ?? [];
        if (
          !completed ||
          !calls.length ||
          calls.some((call) => call.status && call.status !== "completed")
        ) {
          return total;
        }
        if (round === maxRounds) {
          on.text(roundLimitMessage);
          return total;
        }
        const results = await Promise.all(
          calls.map(async (call) => {
            const result = await runTool(tools, call.name, {
              json: call.arguments,
            });
            on.tool?.(result);
            return {
              type: "function_call_output" as const,
              call_id: call.call_id,
              output: result.failed
                ? JSON.stringify({ error: result.result })
                : result.result,
            };
          }),
        );
        const context = final.output.filter(
          (item) =>
            item.type === "message" ||
            item.type === "reasoning" ||
            item.type === "function_call",
        );
        input.push(...context, ...results);
      }
      return total;
    },
  };
}

export function anthropic(options: SdkOptions = {}): Provider {
  let client: Anthropic | undefined;
  return {
    name: "anthropic",
    models: [
      // Base rates for Haiku prompts up to 100k tokens.
      { id: "claude-haiku-5-5", pricePerMillion: { input: 0.1, output: 0.5 } },
      { id: "claude-sonnet-5-5", pricePerMillion: { input: 2, output: 10 } },
    ],
    async stream(completion, on) {
      const { model, system, messages, maxTokens, temperature, effort } =
        completion;
      if (
        effort !== undefined &&
        effort !== "low" &&
        effort !== "medium" &&
        effort !== "high" &&
        effort !== "xhigh" &&
        effort !== "max"
      ) {
        throw new Error(
          "Anthropic effort must be low, medium, high, xhigh or max.",
        );
      }
      if (
        temperature !== undefined &&
        /^claude-(haiku|sonnet)-5-5(?:$|-)/.test(model)
      ) {
        throw new Error(
          `${model} does not support temperature. Use --effort instead.`,
        );
      }
      if (!client) {
        const apiKey = options.apiKey ?? serverConfig.anthropicApiKey;
        if (!apiKey)
          throw new Error("Configure ANTHROPIC_API_KEY in .env.local.");
        const { default: AnthropicClient } = await import("@anthropic-ai/sdk");
        client ??= new AnthropicClient({
          apiKey,
          fetch: options.fetch,
          maxRetries: 3,
        });
      }

      const tools = completion.tools ?? [];
      const definitions = tools.map((item): Anthropic.Tool => ({
        name: item.name,
        description: item.description,
        input_schema: toolSchema(item),
      }));
      const history: Anthropic.MessageParam[] = [...messages];
      const total = { inputTokens: 0, outputTokens: 0 };
      for (let round = 1; round <= maxRounds; round++) {
        const stream = client.messages.stream({
          model,
          system,
          messages: history,
          max_tokens: maxTokens ?? 1024,
          temperature,
          output_config: effort ? { effort } : undefined,
          tools: definitions.length ? definitions : undefined,
        });

        let stopped = false;
        for await (const event of stream) {
          if (
            event.type === "content_block_delta" &&
            event.delta.type === "text_delta"
          ) {
            on.text(event.delta.text);
          }
          if (event.type === "message_stop") stopped = true;
        }
        if (!stopped)
          throw new Error("Anthropic stream ended before message_stop.");
        const {
          usage,
          content,
          stop_reason: stopReason,
        } = await stream.finalMessage();
        total.inputTokens +=
          usage.input_tokens +
          (usage.cache_creation_input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0);
        total.outputTokens += usage.output_tokens;

        if (stopReason !== "tool_use") return total;
        const calls = content.filter((block) => block.type === "tool_use");
        if (!calls.length) return total;
        if (round === maxRounds) {
          on.text(roundLimitMessage);
          return total;
        }
        const results = await Promise.all(
          calls.map(async (call): Promise<Anthropic.ToolResultBlockParam> => {
            const result = await runTool(tools, call.name, {
              input: call.input,
            });
            on.tool?.(result);
            return {
              type: "tool_result",
              tool_use_id: call.id,
              content: result.result,
              is_error: result.failed,
            };
          }),
        );
        history.push(
          { role: "assistant", content },
          { role: "user", content: results },
        );
      }
      return total;
    },
  };
}
