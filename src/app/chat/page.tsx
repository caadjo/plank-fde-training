import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatLoading } from "@/components/chat/chat";
import { Conversations } from "@/components/chat/conversations";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Chat",
  alternates: { canonical: "/chat" },
};

export default function ChatPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 sm:px-8">
      <SiteHeader />
      <main className="py-6 sm:py-8">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Chat com o WorkBot
        </h1>
        <div className="mt-4 h-[max(31rem,calc(100dvh-12rem))] max-h-[50rem] min-w-0 overflow-hidden rounded-xl border sm:mt-5">
          <Suspense fallback={<ChatLoading />}>
            <Conversations />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
