import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, expect, it, vi } from "vitest";
import { chatModel } from "@/lib/chat";
import { closeDatabase, query } from "@/lib/db";
import { POST } from "./route";

vi.mock(import("@/lib/chat"), async (original) => ({
  ...(await original()),
  chatModel: vi.fn(),
}));

const question = {
  id: "user-1",
  role: "user",
  parts: [{ type: "text", text: "Quanto é 1234 * 5678?" }],
};
const payload = { id: "chat-1", messages: [question] };

const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
type MockStep = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type MockPart =
  MockStep["stream"] extends ReadableStream<infer Part> ? Part : never;

function step(unified: "stop" | "tool-calls", ...chunks: MockPart[]): MockStep {
  return {
    stream: simulateReadableStream<MockPart>({
      chunks: [
        { type: "stream-start", warnings: [] },
        ...chunks,
        { type: "finish", usage, finishReason: { unified, raw: undefined } },
      ],
    }),
  };
}

function model(...steps: MockStep[]) {
  const mock = new MockLanguageModelV4({ doStream: steps });
  vi.mocked(chatModel).mockReturnValue(mock);
  return mock;
}

function request(body: unknown) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

async function readEvents(response: Response) {
  return (await response.text())
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)));
}

afterEach(async () => {
  vi.resetAllMocks();
  await closeDatabase();
  vi.unstubAllEnvs();
});

it("streams the tool lifecycle and the final response from the SDK", async () => {
  const mock = model(
    step(
      "tool-calls",
      { type: "tool-input-start", id: "call-1", toolName: "calculator" },
      {
        type: "tool-input-delta",
        id: "call-1",
        delta: '{"expression":"1234 * 5678"}',
      },
      { type: "tool-input-end", id: "call-1" },
      {
        type: "tool-call",
        toolCallId: "call-1",
        toolName: "calculator",
        input: '{"expression":"1234 * 5678"}',
      },
    ),
    step(
      "stop",
      { type: "text-start", id: "text-1" },
      { type: "text-delta", id: "text-1", delta: "**7.006.652**" },
      { type: "text-end", id: "text-1" },
    ),
  );
  const response = await POST(request(payload));
  expect(response.status).toBe(200);
  expect(response.headers.get("x-vercel-ai-ui-message-stream")).toBe("v1");
  const events = await readEvents(response);
  const running = events.findIndex(({ type }) => type === "tool-input-start");
  const result = events.findIndex(
    ({ type }) => type === "tool-output-available",
  );
  const answer = events.findIndex(({ type }) => type === "text-delta");
  expect(running).toBeGreaterThanOrEqual(0);
  expect(result).toBeGreaterThan(running);
  expect(answer).toBeGreaterThan(result);
  expect(events[running]).toMatchObject({
    toolCallId: "call-1",
    toolName: "calculator",
  });
  expect(events[result]).toMatchObject({
    toolCallId: "call-1",
    output: 7006652,
  });
  expect(events[answer]).toMatchObject({ delta: "**7.006.652**" });
  expect(mock.doStreamCalls).toHaveLength(2);
});

it("does not save a note until approval and persists a repeated approval only once", async () => {
  vi.stubEnv("DATABASE_URL", "memory://");
  vi.stubEnv("VERCEL", "");
  const note = { text: "Recordar o teste do chat." };
  model(
    step("tool-calls", {
      type: "tool-call",
      toolCallId: "note-1",
      toolName: "save_note",
      input: JSON.stringify(note),
    }),
  );
  const events = await readEvents(await POST(request(payload)));
  const approval = events.find(({ type }) => type === "tool-approval-request");
  expect(approval).toMatchObject({
    toolCallId: "note-1",
    approvalId: expect.any(String),
  });
  expect(await query("SELECT body FROM notes")).toEqual([]);

  const messageId = events.find(({ type }) => type === "start").messageId;
  const continuation = {
    ...payload,
    messages: [
      question,
      {
        id: messageId,
        role: "assistant",
        parts: [
          {
            type: "tool-save_note",
            toolCallId: "note-1",
            state: "approval-responded",
            input: note,
            approval: { id: approval.approvalId, approved: true },
          },
        ],
      },
    ],
  };
  for (const attempt of [1, 2]) {
    model(step("stop"));
    const response = await POST(request(continuation));
    expect(response.status, await response.clone().text()).toBe(200);
    const approved = await readEvents(response);
    expect(approved, `approval ${attempt}`).toContainEqual(
      expect.objectContaining({
        type: "tool-output-available",
        toolCallId: "note-1",
        output: { id: expect.any(String) },
      }),
    );
  }
  expect(await query("SELECT body FROM notes")).toEqual([{ body: note.text }]);
});

it("continues a conversation containing provider stream metadata", async () => {
  const mock = model(
    step(
      "stop",
      {
        type: "text-start",
        id: "continuation-text",
      },
      {
        type: "text-delta",
        id: "continuation-text",
        delta: "Ainda estou aqui.",
      },
      {
        type: "text-end",
        id: "continuation-text",
      },
    ),
  );
  const response = await POST(
    request({
      ...payload,
      messages: [
        question,
        {
          id: "assistant-1",
          role: "assistant",
          parts: [
            { type: "step-start" },
            {
              type: "custom",
              kind: "anthropic.message_start",
              providerMetadata: { anthropic: { id: "msg-test" } },
            },
            { type: "text", text: "A resposta é 7.006.652." },
          ],
        },
        {
          ...question,
          id: "user-2",
          parts: [{ type: "text", text: "Você ainda está aí?" }],
        },
      ],
    }),
  );
  expect(response.status).toBe(200);
  expect(await readEvents(response)).toContainEqual(
    expect.objectContaining({ type: "text-delta", delta: "Ainda estou aqui." }),
  );
  expect(mock.doStreamCalls[0].prompt).toContainEqual({
    role: "assistant",
    content: [{ type: "text", text: "A resposta é 7.006.652." }],
  });
});

it.each([
  { messages: [question] },
  { id: "chat-1", messages: [{ role: "user", id: "user-1" }] },
  { id: "chat-1", messages: [{ ...question, role: "system" }] },
  {
    ...payload,
    messages: [
      question,
      {
        id: "assistant-1",
        role: "assistant",
        parts: [{ type: "reasoning", text: 42 }],
      },
    ],
  },
  {
    ...payload,
    messages: [
      question,
      {
        id: "assistant-1",
        role: "assistant",
        parts: [{ type: "file", url: "https://internal.example.test/asset" }],
      },
    ],
  },
])(
  "rejects invalid request bodies without contacting the model",
  async (body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issues: expect.any(Array) });
    expect(chatModel).not.toHaveBeenCalled();
  },
);

it("rejects malformed and oversized JSON before reaching the model", async () => {
  const invalid = await POST(
    new Request("http://localhost/api/chat", { method: "POST", body: "{" }),
  );
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({
    error: "Envie um corpo JSON válido.",
  });
  const oversized = await POST(
    request({ ...payload, filler: "a".repeat(1024 * 1024) }),
  );
  expect(oversized.status).toBe(413);
  expect(chatModel).not.toHaveBeenCalled();
});
