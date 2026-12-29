import { createHash } from "node:crypto";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { tool, type LanguageModel } from "ai";
import { serverConfig } from "./config";
import { anthropic, openai } from "./providers";
import { createTools } from "./tools";

export function chatModel(size?: "small"): LanguageModel {
  const { chatProvider, chatModel } = serverConfig;
  const configuredModel = size === "small" ? "" : chatModel;
  switch (chatProvider) {
    case "anthropic": {
      const apiKey = serverConfig.anthropicApiKey;
      if (!apiKey) throw new Error("Configure ANTHROPIC_API_KEY.");
      return createAnthropic({ apiKey })(
        configuredModel || anthropic().models[0].id,
      );
    }
    case "openai": {
      const apiKey = serverConfig.openaiApiKey;
      if (!apiKey) throw new Error("Configure OPENAI_API_KEY.");
      return createOpenAI({ apiKey }).responses(
        configuredModel || openai().models[0].id,
      );
    }
    default:
      throw new Error("CHAT_PROVIDER must be anthropic or openai.");
  }
}

// The SDK enforces approval before execute. The terminal enforces it in its own loop.
export function chatTools(conversationId: string) {
  return Object.fromEntries(
    createTools(async () => true).map((definition) => [
      definition.name,
      tool({
        description: definition.description,
        inputSchema: definition.input,
        needsApproval: definition.needsApproval,
        async execute(input, { toolCallId }) {
          try {
            if (!definition.needsApproval) return await definition.run(input);
            // Reconnecting or repeating an approval must not insert the same note twice.
            const key = createHash("sha256")
              .update(JSON.stringify([conversationId, toolCallId]))
              .digest("hex");
            const noteId = `${key.slice(0, 8)}-${key.slice(8, 12)}-${key.slice(12, 16)}-${key.slice(16, 20)}-${key.slice(20, 32)}`;
            return await definition.run(input, { noteId });
          } catch (error) {
            throw new ChatToolError(
              error instanceof Error
                ? error.message
                : "Erro ao executar a ferramenta.",
            );
          }
        },
      }),
    ]),
  );
}

export class ChatToolError extends Error {}
