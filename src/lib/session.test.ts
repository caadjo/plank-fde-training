import { describe, expect, it } from "vitest";
import type { Completion, Provider } from "./providers";
import { Session } from "./session";

function fakeProvider(name: string, input: number, output: number) {
  const calls: Completion[] = [];
  const provider: Provider = {
    name,
    models: [{ id: "small", pricePerMillion: { input, output } }],
    async stream(completion, onText) {
      calls.push(completion);
      onText("Partial");
      if (completion.messages.at(-1)?.content === "fail") {
        throw new Error("Provider failed");
      }
      onText(" reply");
      return { inputTokens: 100, outputTokens: 50 };
    },
  };

  return { provider, calls };
}

describe("Session", () => {
  it("streams chunks in order and transfers the conversation across providers", async () => {
    const first = fakeProvider("first", 1, 2);
    const second = fakeProvider("second", 2, 4);
    const session = new Session(first.provider);
    const chunks: string[] = [];

    await session.send("Hello", (chunk) => chunks.push(chunk));
    session.use(second.provider);
    await session.send("Continue", () => {});

    expect(chunks).toEqual(["Partial", " reply"]);
    expect(second.calls[0].messages).toEqual([
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Partial reply" },
      { role: "user", content: "Continue" },
    ]);
    expect(session.cost()).toEqual({
      inputTokens: 200,
      outputTokens: 100,
      estimatedUsd: 0.0006,
      unpriced: [],
    });
  });

  it("discards failed turns and counts usage for unpriced models", async () => {
    const { provider, calls } = fakeProvider("first", 1, 2);
    const session = new Session(provider, "unknown");

    await expect(session.send("fail", () => {})).rejects.toThrow(
      "Provider failed",
    );
    expect(session.cost().inputTokens).toBe(0);

    await session.send("Retry", () => {});
    expect(calls[1].messages).toEqual([{ role: "user", content: "Retry" }]);
    expect(session.cost()).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      estimatedUsd: 0,
      unpriced: ["first/unknown"],
    });
  });
});
