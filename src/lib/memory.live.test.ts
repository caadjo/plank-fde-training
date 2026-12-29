import { expect, it } from "vitest";
import { chatModel } from "./chat";
import { extractMemories } from "./memory";
import { summarize } from "./context";

it("extracts a lasting fact from a real small model", async () => {
  const memories = await extractMemories(
    chatModel("small"),
    {
      user: "I work in finance and always prefer short answers.",
      assistant: "Understood. I'll keep my answers concise.",
    },
    [],
  );
  expect(memories.length).toBeGreaterThan(0);
  expect(memories.length).toBeLessThanOrEqual(3);
});

it("summarizes three conversation messages with a real small model", async () => {
  const summary = await summarize(chatModel("small"), [
    {
      id: "1",
      role: "user",
      parts: [
        {
          type: "text",
          text: "We need to review the finance approval process.",
        },
      ],
    },
    {
      id: "2",
      role: "assistant",
      parts: [
        {
          type: "text",
          text: "Let's identify the team responsible and review the policy.",
        },
      ],
    },
    {
      id: "3",
      role: "user",
      parts: [
        {
          type: "text",
          text: "Our next step is to contact the finance manager.",
        },
      ],
    },
  ]);
  expect(summary).toBeTruthy();
  expect(summary?.split(/\s+/).length).toBeLessThan(150);
  expect(summary).toMatch(/finance/i);
});
