"use client";

import { useSyncExternalStore } from "react";
import {
  adminConversationId,
  getConversations,
  getServerConversations,
  subscribe,
} from "@/lib/conversations";
import { Chat, ChatLoading } from "./chat";

export function AdminAssistant() {
  const conversations = useSyncExternalStore(
    subscribe,
    getConversations,
    getServerConversations,
  );
  if (!conversations) return <ChatLoading />;

  const history = conversations.find(({ id }) => id === adminConversationId);
  return <Chat id={adminConversationId} initialMessages={history?.messages} />;
}
