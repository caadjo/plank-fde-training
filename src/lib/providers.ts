import type Anthropic from "@anthropic-ai/sdk";
import type OpenAI from "openai";
import { serverConfig } from "./config";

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
};

export type Provider = {
  name: string;
  models: readonly [Model, ...Model[]];
  stream(
    completion: Completion,
    onText: (text: string) => void,
  ): Promise<Usage>;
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
    async stream(completion, onText) {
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
      const events = await client.responses.create({
        model,
        instructions: system,
        input: [...messages],
        max_output_tokens: maxTokens ?? 1024,
        temperature,
        reasoning: effort ? { effort } : undefined,
        store: false,
        stream: true,
      });

      for await (const event of events) {
        switch (event.type) {
          case "response.output_text.delta":
          case "response.refusal.delta":
            onText(event.delta);
            break;
          case "response.completed":
          case "response.incomplete": {
            const usage = event.response.usage;
            if (!usage)
              throw new Error("OpenAI response is missing token usage.");
            return {
              inputTokens: usage.input_tokens,
              outputTokens: usage.output_tokens,
            };
          }
          case "response.failed":
            throw new Error(
              event.response.error?.message ?? "OpenAI response failed.",
            );
          case "error":
            throw new Error(event.message);
        }
      }
      throw new Error("OpenAI stream ended before the final response.");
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
    async stream(completion, onText) {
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

      const stream = client.messages.stream({
        model,
        system,
        messages: [...messages],
        max_tokens: maxTokens ?? 1024,
        temperature,
        output_config: effort ? { effort } : undefined,
      });

      let stopped = false;
      for await (const event of stream) {
        if (
          event.type === "content_block_delta" &&
          event.delta.type === "text_delta"
        ) {
          onText(event.delta.text);
        }
        if (event.type === "message_stop") stopped = true;
      }
      if (!stopped)
        throw new Error("Anthropic stream ended before message_stop.");
      const { usage } = await stream.finalMessage();
      return {
        inputTokens:
          usage.input_tokens +
          (usage.cache_creation_input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0),
        outputTokens: usage.output_tokens,
      };
    },
  };
}
