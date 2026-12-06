import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  generateId,
  isStepCount,
  safeValidateUIMessages,
  streamText,
} from "ai";
import { chatModel, chatTools, ChatToolError } from "@/lib/chat";
import { workBotSystemPrompt } from "@/lib/system-prompt";
import { chatRequestSchema } from "./types";

export const maxDuration = 60;

const byteLimit = 1024 * 1024;

export async function POST(request: Request) {
  let body: unknown;
  const errors = { error: "Envie um corpo JSON válido." };
  if (!request.body) return Response.json(errors, { status: 400 });

  const reader = request.body.getReader();
  try {
    let bytes = 0;
    let text = "";
    const decoder = new TextDecoder("utf-8", { fatal: true });
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > byteLimit) {
        void reader.cancel().catch(() => {});
        return Response.json(
          { error: "A conversa excedeu o limite. Comece uma nova conversa." },
          { status: 413 },
        );
      }
      text += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch {
    return Response.json(errors, { status: 400 });
  } finally {
    reader.releaseLock();
  }

  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Conversa inválida.",
        issues: parsed.error.issues.map(({ code, path }) => ({
          code,
          path,
          message: "Campo inválido no corpo da conversa.",
        })),
      },
      { status: 400 },
    );
  }

  const { id, messages } = parsed.data;
  const tools = chatTools(id);
  const validated = await safeValidateUIMessages({ messages, tools });
  if (!validated.success || messages[0]?.role !== "user") {
    return Response.json(
      {
        error: "Mensagens inválidas.",
        issues: [
          {
            code: "custom",
            path: ["messages"],
            message: "Há uma mensagem inválida na conversa.",
          },
        ],
      },
      { status: 400 },
    );
  }

  let model;
  try {
    model = chatModel();
  } catch {
    return Response.json(
      {
        error:
          "O assistente está indisponível. Confira a configuração do provedor.",
      },
      { status: 503 },
    );
  }
  const result = streamText({
    model,
    system: workBotSystemPrompt,
    messages: await convertToModelMessages(validated.data, {
      tools,
      ignoreIncompleteToolCalls: true,
    }),
    tools,
    providerOptions: {
      openai: { store: false, include: ["reasoning.encrypted_content"] },
    },
    stopWhen: isStepCount(8),
    maxOutputTokens: 2_048,
    abortSignal: request.signal,
  });

  return createUIMessageStreamResponse({
    stream: result.toUIMessageStream({
      originalMessages: validated.data,
      generateMessageId: generateId,
      onError: (error) =>
        error instanceof ChatToolError
          ? error.message
          : "O assistente não concluiu a resposta. Tente novamente.",
    }),
  });
}
