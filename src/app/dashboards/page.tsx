import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { Generator } from "@/components/generator";

export const metadata: Metadata = { title: "Páginas geradas" };

export default function DashboardsPage() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 sm:px-8">
      <SiteHeader />
      <main className="py-8 sm:py-12">
        <h1 className="text-3xl font-semibold tracking-tight">
          Páginas geradas
        </h1>
        <p className="mt-2 text-muted-foreground">
          Descreva um painel ou formulário e personalize a página em português.
        </p>
        <Generator />
      </main>
    </div>
  );
}
