import {
  isToolUIPart,
  readUIMessageStream,
  simulateReadableStream,
  type UIMessage,
} from "ai";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closeDatabase } from "@/lib/db";
import { listMemories } from "@/lib/memory";
import { POST } from "./route";

const { cookies, after } = vi.hoisted(() => ({
  cookies: vi.fn(),
  after: vi.fn(),
}));
vi.mock("next/headers", () => ({ cookies }));
vi.mock("next/server", () => ({ after }));
beforeEach(() => {
  cookies.mockResolvedValue({ get: () => undefined });
  after.mockClear();
});
afterEach(async () => {
  await closeDatabase();
  vi.unstubAllEnvs();
});

function question(id: string, text: string): UIMessage {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

async function send(messages: UIMessage[]) {
  const response = await POST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({ id: "live-calculator", messages }),
    }),
  );
  expect(
    response.status,
    response.status === 200 ? undefined : await response.clone().text(),
  ).toBe(200);
  const chunks = (await response.text())
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)));
  let assistant: UIMessage | undefined;
  for await (const message of readUIMessageStream({
    stream: simulateReadableStream({ chunks }),
    terminateOnError: true,
  })) {
    assistant = message;
  }
  if (!assistant) throw new Error("The assistant stream was empty.");
  return assistant;
}

function expectCalculator(message: UIMessage, result: number) {
  const call = message.parts
    .filter(isToolUIPart)
    .find(({ type }) => type === "tool-calculator");
  expect(call).toMatchObject({ state: "output-available", output: result });
  expect(message.parts.some(({ type }) => type === "text")).toBe(true);
  return call;
}

it.each(["anthropic", "openai"])(
  "streams calculator output and continues the conversation through the %s adapter",
  async (provider) => {
    vi.stubEnv("CHAT_PROVIDER", provider);
    vi.stubEnv("CHAT_MODEL", "");
    const first = question(
      "live-1",
      "Use the calculator to compute 1234 * 5678.",
    );
    const reply = await send([first]);
    const call = expectCalculator(reply, 7006652);
    const followUp = question(
      "live-2",
      "Now use the calculator to compute 2 + 3.",
    );
    expectCalculator(await send([first, reply, followUp]), 5);
    process.stdout.write(
      `${provider}: calculator ${JSON.stringify(call?.input)} => 7006652; follow-up => 5\n`,
    );
  },
);

it("stores a real reply's memory for the visitor", async () => {
  const visitor = "c0b91ad0-04c6-4e2a-8a78-fcda241411ac";
  cookies.mockResolvedValue({ get: () => ({ value: visitor }) });
  vi.stubEnv("DATABASE_URL", "memory://");
  vi.stubEnv("VERCEL", "");
  await send([
    question(
      "memory-question",
      "I work on the finance team and I prefer short answers. Please remember this.",
    ),
  ]);
  expect(after).toHaveBeenCalledTimes(1);
  await after.mock.calls[0][0]();
  expect((await listMemories(visitor)).length).toBeGreaterThan(0);
});
