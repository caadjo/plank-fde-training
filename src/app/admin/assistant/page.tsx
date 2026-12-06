import type { Metadata } from "next";
import { AdminAssistant } from "@/components/chat/admin-assistant";

export const metadata: Metadata = { title: "Assistente da administração" };

export default function AdminAssistantPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        Assistente da administração
      </h1>
      <div className="mt-5 h-[36rem] overflow-hidden rounded-xl border">
        <AdminAssistant />
      </div>
    </>
  );
}
