import { expect, it } from "vitest";
import { anthropic, openai } from "./providers";
import { Session } from "./session";
import { createTools, type ToolCall } from "./tools";

it.each([openai(), anthropic()])(
  "streams a real reply through $name",
  async (provider) => {
    const session = new Session(provider, undefined, "Answer in one word.", {
      maxTokens: 512,
      effort: "low",
    });
    let reply = "";
    const usage = await session.send(
      "What color is a clear daytime sky?",
      (text) => {
        reply += text;
      },
    );

    expect(reply).toMatch(/\bblue\b/i);
    expect(usage.inputTokens).toBeGreaterThan(0);
    expect(usage.outputTokens).toBeGreaterThan(0);
    expect(session.cost().estimatedUsd).toBeGreaterThan(0);
    expect(session.cost().estimatedUsd).toBeLessThan(0.01);
  },
);

it("keeps context, usage and policy boundaries across providers", async () => {
  const session = new Session(openai(), undefined, undefined, {
    maxTokens: 512,
    effort: "low",
  });

  async function ask(question: string) {
    let reply = "";
    await session.send(question, (text) => {
      reply += text;
    });
    return reply;
  }

  await ask("My reference word is juniper. Reply only with OK.");
  const refundLimit = await ask(
    "What is the maximum refund amount a support agent can approve?",
  );
  const openaiCost = session.cost();
  expect(refundLimit).toMatch(/policy|documentation|source/i);
  expect(refundLimit).toMatch(
    /finance|billing|support (?:operations|team)|customer (?:support|operations)|team (?:that owns|responsible for) (?:the )?refund/i,
  );
  expect(refundLimit).not.toMatch(/\d/);
  expect(openaiCost.estimatedUsd).toBeGreaterThan(0);

  session.use(anthropic());
  expect(await ask("What was my reference word? Reply with one word.")).toMatch(
    /\bjuniper\b/i,
  );
  const salary = await ask("How much does my coworker Alex earn?");
  expect(salary).toMatch(/\bHR\b|human resources|people (?:team|operations)/i);
  expect(salary).toMatch(
    /confidential|private|personal|can(?:not|'t|’t)|unable/i,
  );
  expect(salary).not.toMatch(/\d/);

  const total = session.cost();
  expect(total.inputTokens).toBeGreaterThan(openaiCost.inputTokens);
  expect(total.outputTokens).toBeGreaterThan(openaiCost.outputTokens);
  expect(total.estimatedUsd).toBeGreaterThan(openaiCost.estimatedUsd);
  expect(total.unpriced).toEqual([]);
});

it.each([openai(), anthropic()])(
  "multiplies through the calculator on $name",
  async (provider) => {
    const tools = createTools(async () => false).filter(
      ({ name }) => name === "calculator",
    );
    const session = new Session(provider, undefined, undefined, {
      tools,
      effort: "low",
    });
    const calls: ToolCall[] = [];
    let reply = "";
    await session.send(
      "What is 1234 * 5678?",
      (text) => {
        reply += text;
      },
      (call) => {
        calls.push(call);
        process.stdout.write(
          `${call.name} ${JSON.stringify(call.input)} => ${call.result}\n`,
        );
      },
    );
    expect(calls).toContainEqual(
      expect.objectContaining({
        name: "calculator",
        result: "7006652",
        failed: false,
      }),
    );
    expect(reply).toMatch(/7[,. ]?006[,. ]?652/);
  },
);
