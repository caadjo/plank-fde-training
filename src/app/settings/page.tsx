import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listMemories, memoryKinds } from "@/lib/memory";
import { visitorId } from "@/lib/visitor";
import { forgetMemory, forgetAllMemories } from "./actions";

export const metadata: Metadata = { title: "Memória" };

const labels = {
  preference: "Preferências",
  entity: "Pessoas e sistemas",
  case: "Casos",
} as const;

async function Memories() {
  await io();
  const visitor = await visitorId();
  const memories = visitor ? await listMemories(visitor) : [];
  if (!memories.length)
    return (
      <Card>
        <CardContent>
          <p className="text-muted-foreground">
            Nenhuma memória registrada. Conte ao WorkBot sobre sua equipe,
            preferências ou casos no chat.
          </p>
        </CardContent>
      </Card>
    );

  return (
    <div className="space-y-4">
      {memoryKinds.map((kind) => {
        const facts = memories.filter((memory) => memory.kind === kind);
        if (!facts.length) return null;
        return (
          <Card key={kind}>
            <CardHeader>
              <CardTitle>{labels[kind]}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {facts.map(({ text }) => (
                  <li
                    key={text}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <p className="min-w-0 flex-1 break-words text-sm">{text}</p>
                    <form action={forgetMemory.bind(null, text)}>
                      <Button
                        type="submit"
                        variant="outline"
                        size="sm"
                        aria-label={`Esquecer: ${text}`}
                      >
                        Esquecer
                      </Button>
                    </form>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}
      <form action={forgetAllMemories} className="flex justify-end">
        <Button type="submit" variant="destructive">
          Esquecer tudo
        </Button>
      </form>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 sm:px-8">
      <SiteHeader />
      <main className="max-w-3xl space-y-6 py-8 sm:py-12">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">
            Memória do WorkBot
          </h1>
          <p className="mt-2 text-muted-foreground">
            Confira o que o assistente lembra sobre você entre conversas e
            remova o que quiser.
          </p>
        </div>
        <Suspense
          fallback={
            <p role="status" className="text-muted-foreground">
              Carregando memórias…
            </p>
          }
        >
          <Memories />
        </Suspense>
      </main>
    </div>
  );
}
