import type { UIMessage } from "ai";

export type Conversation = {
  id: string;
  title: string;
  messages: UIMessage[];
};

const storageKey = "workbot.conversations.v1";
const empty: Conversation[] = [];
let snapshot: Conversation[] | undefined;
let persisted = true;
const subscribers = new Set<() => void>();

export const adminConversationId = "workbot-admin-assistant";

function read(raw: string | null): Conversation[] {
  if (!raw) return empty;
  try {
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) return empty;
    return entries.filter(
      (entry): entry is Conversation =>
        entry &&
        typeof entry.id === "string" &&
        typeof entry.title === "string" &&
        Array.isArray(entry.messages) &&
        entry.messages.every(
          (message: UIMessage) =>
            message &&
            typeof message.id === "string" &&
            (message.role === "user" || message.role === "assistant") &&
            Array.isArray(message.parts) &&
            message.parts.every(
              (part) => part && typeof part.type === "string",
            ),
        ),
    );
  } catch {
    return empty;
  }
}

export function getConversations() {
  if (!snapshot) {
    try {
      snapshot = read(window.localStorage.getItem(storageKey));
    } catch {
      snapshot = empty;
      persisted = false;
    }
  }
  return snapshot;
}

export function getServerConversations() {
  return null;
}

export const getConversationPersistence = () => persisted;
export const getServerConversationPersistence = () => true;

function notify() {
  for (const subscriber of subscribers) subscriber();
}

function onStorage(event: StorageEvent) {
  if (event.key === storageKey || event.key === null) {
    snapshot = read(event.newValue);
    notify();
  }
}

export function subscribe(listener: () => void) {
  if (subscribers.size === 0) {
    window.addEventListener("storage", onStorage);
    // Read again after navigating back to a chat surface where storage may have changed.
    // Keep the in-memory history if browser storage was unavailable.
    if (persisted) {
      snapshot = undefined;
      getConversations();
    }
  }
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
    if (subscribers.size === 0)
      window.removeEventListener("storage", onStorage);
  };
}

export function saveConversations(conversations: Conversation[]) {
  snapshot = conversations;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(conversations));
    persisted = true;
  } catch {
    persisted = false;
  }
  notify();
}

export function upsertConversation(id: string, messages: UIMessage[]) {
  const firstQuestion = messages.find(({ role }) => role === "user");
  if (!firstQuestion) return;
  const conversations = getConversations();
  const previous = conversations.find((item) => item.id === id);
  const question = firstQuestion.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const title = previous?.title ?? (question.slice(0, 80) || "Nova conversa");
  saveConversations([
    { id, title, messages },
    ...conversations.filter((item) => item.id !== id),
  ]);
}
