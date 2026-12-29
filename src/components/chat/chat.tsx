"use client";

import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type UIMessage,
} from "ai";
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  MessageCircle,
  Square,
  Workflow,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  getConversationPersistence,
  getServerConversationPersistence,
  subscribe,
  upsertConversation,
} from "@/lib/conversations";
import { Message } from "./message";

const suggestions = [
  {
    icon: Calculator,
    label: "Fazer um cálculo",
    text: "Quanto é 1234 × 5678?",
  },
  {
    icon: MessageCircle,
    label: "Pedir orientação",
    text: "Qual equipe pode me orientar sobre reembolsos?",
  },
];

const transport = new DefaultChatTransport({
  api: "/api/chat",
  // Reserve one slot for the first user goal when the transcript exceeds the transport limit.
  prepareSendMessagesRequest({ id, messages }) {
    if (messages.length <= 100) return { body: { id, messages } };
    const first = messages.find(({ role }) => role === "user");
    const recent = messages.slice(-99);
    const start = recent.findIndex(({ role }) => role === "user");
    const turns = start < 0 ? recent : recent.slice(start);
    return {
      body: {
        id,
        messages: first && !turns.includes(first) ? [first, ...turns] : turns,
      },
    };
  },
});

function errorMessage(error: Error) {
  try {
    const response = JSON.parse(error.message);
    if (typeof response.error === "string") return response.error;
  } catch {
    // The SDK also reports network and stream errors as plain text.
  }
  return error.message ===
    "O assistente não concluiu a resposta. Tente novamente."
    ? error.message
    : "Não foi possível concluir a resposta. Tente novamente.";
}

export function ChatLoading() {
  return (
    <div
      role="status"
      className="flex min-h-64 items-center justify-center p-5 text-sm text-muted-foreground"
    >
      Carregando conversa…
    </div>
  );
}

export function Chat({
  id,
  initialMessages,
}: {
  id: string;
  initialMessages?: UIMessage[];
}) {
  const {
    messages,
    status,
    error,
    sendMessage,
    stop,
    regenerate,
    addToolApprovalResponse,
  } = useChat({
    id,
    messages: initialMessages,
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });
  const [draft, setDraft] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const persisted = useSyncExternalStore(
    subscribe,
    getConversationPersistence,
    getServerConversationPersistence,
  );
  const scroll = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const following = useRef(true);
  const savedMessages = useRef(messages);
  const currentStop = useRef(stop);
  const busy = status === "submitted" || status === "streaming";
  const latest = messages.at(-1);
  const needsApproval =
    latest?.role === "assistant" &&
    latest.parts.some(
      (part) => isToolUIPart(part) && part.state === "approval-requested",
    );

  useEffect(() => {
    currentStop.current = stop;
  }, [stop]);

  useEffect(
    () => () => {
      void currentStop.current();
    },
    [],
  );

  useEffect(() => {
    if (
      savedMessages.current !== messages &&
      (!busy || latest?.role === "user")
    ) {
      savedMessages.current = messages;
      upsertConversation(id, messages);
    }
  }, [busy, id, latest, messages]);

  useEffect(() => {
    if (following.current && scroll.current) {
      scroll.current.scrollTop = scroll.current.scrollHeight;
    }
  }, [messages, status]);

  function followEnd() {
    following.current = true;
    setAtBottom(true);
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy || needsApproval) return;
    setDraft("");
    followEnd();
    void sendMessage({ text });
  }

  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      form.current?.requestSubmit();
    }
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-background">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroll}
          tabIndex={0}
          aria-label="Histórico da conversa"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:outline-offset-[-3px]"
          onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } =
              event.currentTarget;
            const nearEnd = scrollHeight - scrollTop - clientHeight < 48;
            following.current = nearEnd;
            setAtBottom(nearEnd);
          }}
        >
          {messages.length ? (
            <ol
              className="mx-auto w-full max-w-[46rem] space-y-6 px-4 py-6 sm:px-6"
              aria-label="Mensagens"
            >
              {messages.map((message, index) => (
                <Message
                  key={message.id}
                  message={message}
                  busy={busy && index === messages.length - 1}
                  resolve={(id, approved) => {
                    void addToolApprovalResponse({ id, approved });
                  }}
                />
              ))}
            </ol>
          ) : (
            <div className="mx-auto flex min-h-full max-w-[46rem] flex-col justify-center px-5 py-8 sm:px-8">
              <span className="flex size-10 items-center justify-center rounded-lg border bg-muted">
                <Workflow aria-hidden="true" className="size-5" />
              </span>
              <h2 className="mt-4 text-xl font-semibold tracking-tight">
                Como posso ajudar?
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                Pergunte sobre procedimentos, faça cálculos ou envie um link
                para consultar.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {suggestions.map(({ label, text, icon: Icon }) => (
                  <Button
                    key={label}
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => {
                      setDraft(text);
                      textarea.current?.focus();
                    }}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {status === "submitted" && (
            <div
              className="mx-auto flex w-full max-w-[46rem] items-center gap-2 px-4 pb-4 text-sm text-muted-foreground sm:px-6"
              role="status"
            >
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-current motion-safe:animate-pulse"
              />
              Preparando resposta…
            </div>
          )}
          {status === "streaming" && (
            <span className="sr-only" role="status">
              Recebendo resposta do WorkBot
            </span>
          )}
        </div>
        {!atBottom && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="absolute right-4 bottom-3 shadow-sm"
            onClick={followEnd}
          >
            <ArrowDown aria-hidden="true" /> Ir para o fim
          </Button>
        )}
      </div>
      <form
        ref={form}
        onSubmit={submit}
        className="shrink-0 border-t px-4 py-3 sm:px-6"
      >
        <div className="mx-auto max-w-[43rem]">
          {error && (
            <div
              className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-destructive"
              role="alert"
            >
              {errorMessage(error)}
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  followEnd();
                  void regenerate();
                }}
              >
                Tentar novamente
              </Button>
            </div>
          )}
          {!persisted && (
            <p className="mb-2 text-sm text-muted-foreground">
              O navegador não conseguiu salvar o histórico.
            </p>
          )}
          <div className="flex items-end gap-2 rounded-xl border p-2 focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
            <Textarea
              ref={textarea}
              aria-label="Mensagem"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKey}
              rows={1}
              maxLength={8_000}
              placeholder={
                needsApproval
                  ? "Confirme a nota para continuar"
                  : "Escreva sua mensagem"
              }
              disabled={needsApproval}
              className="max-h-32 min-h-10 resize-none border-0 bg-transparent py-2 focus-visible:ring-0 dark:bg-transparent"
            />
            {busy ? (
              <Button
                type="button"
                size="lg"
                variant="outline"
                onClick={() => {
                  void stop();
                }}
              >
                <Square aria-hidden="true" /> Parar
              </Button>
            ) : (
              <Button
                type="submit"
                size="lg"
                disabled={!draft.trim() || needsApproval}
              >
                <ArrowUp aria-hidden="true" /> Enviar
              </Button>
            )}
          </div>
          <p className="mt-1.5 hidden text-xs text-muted-foreground sm:block">
            Enter envia · Shift + Enter quebra a linha
          </p>
        </div>
      </form>
    </div>
  );
}
