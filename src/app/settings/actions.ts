"use server";

import { revalidatePath } from "next/cache";
import { forget, forgetAll } from "@/lib/memory";
import { visitorId } from "@/lib/visitor";

export async function forgetMemory(text: string) {
  const visitor = await visitorId();
  if (!visitor || typeof text !== "string" || !text.trim() || text.length > 500)
    return false;
  await forget(visitor, text);
  revalidatePath("/settings");
  return true;
}

export async function forgetAllMemories() {
  const visitor = await visitorId();
  if (!visitor) return false;
  await forgetAll(visitor);
  revalidatePath("/settings");
  return true;
}

export async function removeMemory(_: string, data: FormData) {
  const error =
    "Não foi possível excluir. Atualize a página e tente novamente.";
  try {
    const text = data.get("memory");
    if (typeof text === "string")
      return (await forgetMemory(text)) ? "Memória excluída." : error;
    if (data.get("all") === "yes")
      return (await forgetAllMemories())
        ? "Todas as memórias foram excluídas."
        : error;
  } catch {
    return error;
  }
  return error;
}
