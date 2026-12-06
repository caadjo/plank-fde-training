import { io } from "next/cache";
import { ConversationsPanel } from "./conversations-panel";

export async function Conversations() {
  await io();
  return <ConversationsPanel initialId={crypto.randomUUID()} />;
}
