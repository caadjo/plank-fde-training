import {
  applyGeneratedPatch,
  emptySpec,
  generatedSpecSchema,
  type GeneratedSpec,
} from "./generated-spec";

/** Consume JSONL patches incrementally, committing only after the final root test. */
export async function readGeneratedStream(
  response: Response,
  previous: GeneratedSpec | null,
  onPatch: (spec: GeneratedSpec) => void,
): Promise<GeneratedSpec> {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      typeof body?.error === "string"
        ? body.error
        : "Não foi possível gerar a página.",
    );
  }
  if (!response.body) throw new Error("Resposta sem conteúdo.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let spec = previous ?? emptySpec();
  let pending = "";
  let completed = false;
  let patches = 0;
  function consume(line: string) {
    if (!line.trim()) return;
    if (completed || ++patches > 241 || line.length > 96_000)
      throw new Error("Resposta inválida.");
    const patch = JSON.parse(line);
    if (patch.op === "test") {
      if (patch.path !== "/root" || patch.value !== spec.root || patches < 2)
        throw new Error("Resposta incompleta.");
      spec = generatedSpecSchema.parse(spec);
      completed = true;
      return;
    }
    if (
      !previous &&
      patches === 1 &&
      (patch.path !== "/root" ||
        patch.op !== "add" ||
        typeof patch.value !== "string" ||
        !patch.value)
    )
      throw new Error("Raiz inválida.");
    spec = applyGeneratedPatch(spec, patch);
    onPatch(spec);
  }
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) consume(line);
      if (pending.length > 96_000) throw new Error("Patch muito grande.");
    }
    consume(pending + decoder.decode());
    if (!completed) throw new Error("O assistente não concluiu a página.");
    return spec;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
