"use client";

import { MessageSquare, Plus, Trash2 } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  adminConversationId,
  getConversations,
  getServerConversations,
  saveConversations,
  subscribe,
} from "@/lib/conversations";
import { cn } from "@/lib/utils";
import { Chat, ChatLoading } from "./chat";

export function ConversationsPanel({ initialId }: { initialId: string }) {
  const allConversations = useSyncExternalStore(
    subscribe,
    getConversations,
    getServerConversations,
  );
  const [selection, setSelection] = useState<string>();
  if (!allConversations) return <ChatLoading />;

  const conversations = allConversations.filter(
    ({ id }) => id !== adminConversationId,
  );
  const active = conversations.find(
    ({ id }) => id === (selection ?? conversations[0]?.id),
  );
  const id = active?.id ?? selection ?? initialId;

  function startChat() {
    setSelection(crypto.randomUUID());
  }

  function deleteChat() {
    if (!active) return;
    const remaining = getConversations().filter(({ id }) => id !== active.id);
    const next = remaining.find(({ id }) => id !== adminConversationId);
    setSelection(next?.id ?? crypto.randomUUID());
    saveConversations(remaining);
  }

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-1 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside
        aria-label="Conversas"
        className="min-w-0 border-b bg-sidebar px-3 py-3 md:flex md:flex-col md:gap-4 md:border-r md:border-b-0 md:p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="hidden text-sm font-semibold md:block">Conversas</h2>
          <label htmlFor="chat-conversation" className="sr-only">
            Selecionar conversa
          </label>
          <select
            id="chat-conversation"
            value={active?.id ?? ""}
            onChange={(event) =>
              event.target.value && setSelection(event.target.value)
            }
            className="h-10 min-w-0 flex-1 truncate rounded-lg border bg-background px-2 text-base md:hidden"
          >
            <option value="" disabled>
              Nova conversa
            </option>
            {conversations.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="h-10"
            onClick={startChat}
          >
            <Plus aria-hidden="true" /> Nova{" "}
            <span className="sr-only">conversa</span>
          </Button>
          {active && (
            <Button
              type="button"
              size="icon-lg"
              variant="ghost"
              className="size-10 md:hidden"
              aria-label="Excluir conversa atual"
              onClick={deleteChat}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="hidden min-h-0 flex-1 overflow-y-auto md:block">
          {conversations.length ? (
            <ul className="space-y-1">
              {conversations.map(({ id, title }) => (
                <li key={id}>
                  <button
                    type="button"
                    aria-current={active?.id === id ? "true" : undefined}
                    title={title}
                    onClick={() => setSelection(id)}
                    className={cn(
                      "flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-muted focus-visible:outline-2",
                      active?.id === id && "bg-muted font-medium",
                    )}
                  >
                    <MessageSquare
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0 truncate">{title}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm leading-relaxed text-muted-foreground">
              Suas conversas ficam neste navegador.
            </p>
          )}
        </div>
        {active && (
          <Button
            type="button"
            variant="ghost"
            className="hidden h-10 justify-start text-muted-foreground md:inline-flex"
            onClick={deleteChat}
          >
            <Trash2 aria-hidden="true" /> Excluir conversa
          </Button>
        )}
      </aside>
      <Chat key={id} id={id} initialMessages={active?.messages} />
    </div>
  );
}
