import { z } from "zod";
import { generatedSpecSchema } from "@/lib/generated-spec";

const empty = z.strictObject({
  root: z.union([z.literal(""), z.null()]),
  elements: z.strictObject({}),
});
const incomingSpec = z
  .union([generatedSpecSchema, empty])
  .nullable()
  .optional();

// json-render 0.24 sends currentSpec plus context.previousSpec, including an empty root on a first request.
export const generateRequestSchema = z
  .strictObject({
    prompt: z.string().trim().min(1).max(4000),
    currentSpec: incomingSpec,
    previousSpec: incomingSpec,
    context: z.strictObject({ previousSpec: incomingSpec }).optional(),
  })
  .superRefine((input, ctx) => {
    const specs = [
      input.currentSpec,
      input.previousSpec,
      input.context?.previousSpec,
    ].filter((spec) => spec?.root);
    if (
      specs.some((spec) => JSON.stringify(spec) !== JSON.stringify(specs[0]))
    ) {
      ctx.addIssue({ code: "custom", message: "Especificações conflitantes." });
    }
  })
  .transform(({ prompt, currentSpec, previousSpec, context }) => {
    const candidates = [currentSpec, previousSpec, context?.previousSpec];
    const spec = candidates.find((candidate) => candidate?.root);
    return {
      prompt,
      currentSpec: spec ? generatedSpecSchema.parse(spec) : undefined,
    };
  });
