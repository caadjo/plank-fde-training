import { createRequestResponseSchema } from "@/app/api/requests/types";
import { requestInputSchema, type WorkRequest } from "./request-model";

/** The action uses the existing request API and validates both sides of the contract. */
export async function submitRequest(input: unknown): Promise<WorkRequest> {
  const data = requestInputSchema.parse(input);
  const response = await fetch("/api/requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!response.ok)
    throw new Error(
      "Não foi possível cadastrar. Revise os campos e tente novamente.",
    );
  return createRequestResponseSchema.parse(await response.json()).request;
}

/** One confirmed submission per form; a failed request can be retried. */
export function createRequestSubmission(
  action: (input: unknown) => Promise<WorkRequest> = submitRequest,
) {
  let submission: Promise<WorkRequest> | undefined;
  return (input: unknown) => {
    submission ??= action(input).catch((error) => {
      submission = undefined;
      throw error;
    });
    return submission;
  };
}
