import { z } from "zod";

const id = z.string().min(1).max(128);
const text = z.object({ type: z.literal("text"), text: z.string() });
const user = z.object({
  id,
  role: z.literal("user"),
  parts: z
    .array(text.extend({ text: z.string().trim().min(1).max(8_000) }))
    .min(1)
    .max(8),
});
const assistant = z.object({
  id,
  role: z.literal("assistant"),
  parts: z
    .array(
      z.looseObject({
        type: z
          .string()
          .regex(
            /^(?:text|reasoning|step-start|custom|dynamic-tool|tool-[a-zA-Z0-9_-]+)$/,
          ),
      }),
    )
    .min(1)
    .max(160)
    // Transport metadata can be in SDK history, but is not part of the prompt.
    .transform((parts) => parts.filter(({ type }) => type !== "custom")),
});
export const chatRequestSchema = z.object({
  id,
  messages: z
    .array(z.discriminatedUnion("role", [user, assistant]))
    .min(1)
    .max(120)
    .transform((messages) => messages.filter(({ parts }) => parts.length > 0)),
});
