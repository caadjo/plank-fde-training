import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listMemories, memoryKinds } from "@/lib/memory";
import { visitorId } from "@/lib/visitor";
import { MemoryForm } from "@/components/memory-form";

export const metadata: Metadata = { title: "Memória" };

const labels = {
  preference: "Preferências",
  entity: "Pessoas e sistemas",
  case: "Casos",
} as const;

async function Memories() {
  await io();
  let memories;
  try {
    const visitor = await visitorId();
    memories = visitor ? await listMemories(visitor) : [];
  } catch {
    return (
      <p role="alert" className="text-destructive">
        Não foi possível carregar as memórias. Atualize a página para tentar
        novamente.
      </p>
    );
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {`${memories.length} ${memories.length === 1 ? "memória" : "memórias"}`}
      </p>
      {!memories.length && (
        <Card>
          <CardContent>
            <p className="text-muted-foreground">
              Nenhuma memória registrada. Conte ao WorkBot sobre sua equipe,
              preferências ou casos no chat.
            </p>
          </CardContent>
        </Card>
      )}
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
                    <Button
                      type="submit"
                      name="memory"
                      value={text}
                      variant="outline"
                      size="sm"
                      aria-label={`Esquecer: ${text}`}
                    >
                      Esquecer
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}
      {memories.length > 0 && (
        <div className="flex justify-end">
          <Button type="submit" name="all" value="yes" variant="destructive">
            Esquecer tudo
          </Button>
        </div>
      )}
    </>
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
          <MemoryForm>
            <Memories />
          </MemoryForm>
        </Suspense>
      </main>
    </div>
  );
}
