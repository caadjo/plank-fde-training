"use client";

import { useActionState, type ReactNode } from "react";
import { removeMemory } from "@/app/settings/actions";

export function MemoryForm({ children }: { children: ReactNode }) {
  const [feedback, action, pending] = useActionState(removeMemory, "");
  return (
    <form
      action={action}
      aria-busy={pending}
      onSubmit={(event) => {
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        if (
          submitter?.getAttribute("name") === "all" &&
          !window.confirm(
            "Excluir todas as suas memórias? Esta ação é permanente.",
          )
        )
          event.preventDefault();
      }}
    >
      <p role="status" className="mb-3 text-sm">
        {pending ? "Excluindo…" : feedback}
      </p>
      <fieldset disabled={pending} className="min-w-0 space-y-4">
        {children}
      </fieldset>
    </form>
  );
}
