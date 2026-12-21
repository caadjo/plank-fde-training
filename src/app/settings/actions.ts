"use server";

import { revalidatePath } from "next/cache";
import { forget, forgetAll } from "@/lib/memory";
import { visitorId } from "@/lib/visitor";

export async function forgetMemory(text: string) {
  const visitor = await visitorId();
  if (!visitor || typeof text !== "string" || !text.trim() || text.length > 500)
    return;
  await forget(visitor, text);
  revalidatePath("/settings");
}

export async function forgetAllMemories() {
  const visitor = await visitorId();
  if (!visitor) return;
  await forgetAll(visitor);
  revalidatePath("/settings");
}
