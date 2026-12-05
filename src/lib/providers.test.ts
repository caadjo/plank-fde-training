import { describe, expect, it, vi } from "vitest";
import { anthropic, openai, type Completion } from "./providers";
import { z } from "zod";
import { tool } from "./tools";

const completion: Completion = {
  model: "gpt-5.4-mini",
  system: "Answer briefly.",
  messages: [
    { role: "user", content: "Hello" },
    { role: "assistant", content: "Hi!" },
    { role: "user", content: "Continue" },
  ],
  maxTokens: 256,
  effort: "low",
};

function mockSse(...rounds: object[][]) {
  let round = 0;
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const stream = rounds[round++].map((event) => {
      const { type } = event as { type: string };
      return `event: ${type}\ndata: ${JSON.stringify(event)}\n\n`;
    });
    return new Response(stream.join(""), {
      headers: { "content-type": "text/event-stream" },
    });
  });

  return {
    fetch,
    apiKey: "offline-test-key",
    request(index = 0) {
      expect(fetch).toHaveBeenCalledTimes(rounds.length);
      const [url, init] = fetch.mock.calls[index];
      return { url: String(url), body: JSON.parse(String(init?.body)) };
    },
  };
}

describe("OpenAI Responses API", () => {
  it.each(["response.completed", "response.incomplete"])(
    "streams text and reads usage on %s",
    async (type) => {
      const mock = mockSse([
        { type: "response.output_text.delta", delta: "Hello" },
        { type: "response.output_text.delta", delta: " there" },
        { type, response: { usage: { input_tokens: 42, output_tokens: 5 } } },
      ]);
      const chunks: string[] = [];
      const usage = await openai(mock).stream(completion, {
        text: (text) => chunks.push(text),
      });

      expect(chunks).toEqual(["Hello", " there"]);
      expect(usage).toEqual({ inputTokens: 42, outputTokens: 5 });
      expect(mock.request()).toEqual({
        url: "https://api.openai.com/v1/responses",
        body: {
          model: completion.model,
          instructions: completion.system,
          input: completion.messages,
          max_output_tokens: 256,
          reasoning: { effort: "low" },
          store: false,
          stream: true,
        },
      });
    },
  );

  it("rejects a failed or prematurely closed stream", async () => {
    const failure = mockSse([
      {
        type: "response.failed",
        response: { error: { message: "Response failed" } },
      },
    ]);
    await expect(
      openai(failure).stream(completion, { text: vi.fn() }),
    ).rejects.toThrow("Response failed");

    const truncated = mockSse([
      { type: "response.output_text.delta", delta: "Partial" },
    ]);
    await expect(
      openai(truncated).stream(completion, { text: vi.fn() }),
    ).rejects.toThrow("before the final response");
  });
});

describe("Anthropic Messages API", () => {
  const events = [
    {
      type: "message_start",
      message: {
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: 39,
          cache_creation_input_tokens: 2,
          cache_read_input_tokens: 1,
          output_tokens: 1,
        },
      },
    },
    {
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: "Hello" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: " there" },
    },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 5 },
    },
    { type: "message_stop" },
  ];

  it("streams text and reads cumulative usage from the final message", async () => {
    const mock = mockSse(events);
    const provider = anthropic(mock);
    const model = provider.models[0].id;
    const chunks: string[] = [];
    const usage = await provider.stream(
      { ...completion, model },
      { text: (text) => chunks.push(text) },
    );

    expect(chunks).toEqual(["Hello", " there"]);
    expect(usage).toEqual({ inputTokens: 42, outputTokens: 5 });
    expect(mock.request()).toEqual({
      url: "https://api.anthropic.com/v1/messages",
      body: {
        model,
        system: completion.system,
        messages: completion.messages,
        max_tokens: 256,
        output_config: { effort: "low" },
        stream: true,
      },
    });
  });

  it("rejects a stream cut off before message_stop", async () => {
    const provider = anthropic(mockSse(events.slice(0, -1)));
    await expect(
      provider.stream(
        { ...completion, model: provider.models[0].id },
        { text: vi.fn() },
      ),
    ).rejects.toThrow("before message_stop");
  });
});

function fixtureTool() {
  const run = vi.fn(
    ({ expression }: { expression: string }) => Number(expression) * 2,
  );
  return {
    run,
    double: tool({
      name: "double",
      description: "Double the number.",
      input: z.strictObject({ expression: z.string() }),
      run,
    }),
  };
}

const schema = {
  type: "object",
  properties: { expression: { type: "string" } },
  required: ["expression"],
  additionalProperties: false,
};

const openaiCall = {
  type: "function_call",
  id: "fc_1",
  call_id: "call_1",
  name: "double",
  arguments: '{"expression":"21"}',
  status: "completed",
};
const reasoning = {
  type: "reasoning",
  id: "rs_1",
  summary: [],
  encrypted_content: "encrypted",
};

function openaiRound(type: string, output: object[], delta?: string) {
  return [
    ...(delta ? [{ type: "response.output_text.delta", delta }] : []),
    {
      type,
      response: { output, usage: { input_tokens: 10, output_tokens: 5 } },
    },
  ];
}

it("passes OpenAI reasoning, function calls and corresponding results into the next round", async () => {
  const mock = mockSse(
    openaiRound("response.completed", [reasoning, openaiCall]),
    openaiRound("response.completed", [], "42"),
  );
  const { double, run } = fixtureTool();
  const on = { text: vi.fn(), tool: vi.fn() };
  await expect(
    openai(mock).stream({ ...completion, tools: [double] }, on),
  ).resolves.toEqual({ inputTokens: 20, outputTokens: 10 });
  expect(run).toHaveBeenCalledExactlyOnceWith({ expression: "21" });
  expect(on.tool).toHaveBeenCalledWith({
    name: "double",
    input: { expression: "21" },
    result: "42",
    failed: false,
  });
  expect(on.text).toHaveBeenCalledWith("42");
  expect(mock.request().body).toMatchObject({
    include: ["reasoning.encrypted_content"],
    tools: [
      {
        type: "function",
        name: "double",
        description: "Double the number.",
        strict: true,
        parameters: schema,
      },
    ],
  });
  expect(mock.request(1).body.input).toEqual([
    ...completion.messages,
    reasoning,
    openaiCall,
    { type: "function_call_output", call_id: "call_1", output: "42" },
  ]);
});

it("ignores OpenAI function calls from incomplete responses", async () => {
  const { double, run } = fixtureTool();
  const mock = mockSse(
    openaiRound("response.incomplete", [
      {
        ...openaiCall,
        arguments: '{"expression":',
        status: "incomplete",
      },
    ]),
  );
  await openai(mock).stream(
    { ...completion, tools: [double] },
    { text: vi.fn() },
  );
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  expect(run).not.toHaveBeenCalled();
});

it("caps the OpenAI tool loop at eight requests", async () => {
  const { double, run } = fixtureTool();
  const mock = mockSse(
    ...Array.from({ length: 8 }, () =>
      openaiRound("response.completed", [openaiCall]),
    ),
  );
  const on = { text: vi.fn() };
  await expect(
    openai(mock).stream({ ...completion, tools: [double] }, on),
  ).resolves.toEqual({ inputTokens: 80, outputTokens: 40 });
  expect(mock.fetch).toHaveBeenCalledTimes(8);
  expect(run).toHaveBeenCalledTimes(7);
  expect(on.text).toHaveBeenCalledWith(
    expect.stringContaining("limit reached"),
  );
});

function anthropicRound(reason: string, blocks: object[]) {
  return [
    {
      type: "message_start",
      message: {
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 1 },
      },
    },
    ...blocks,
    {
      type: "message_delta",
      delta: { stop_reason: reason, stop_sequence: null },
      usage: { output_tokens: 5 },
    },
    { type: "message_stop" },
  ];
}

function anthropicCall(
  index: number,
  id: string,
  name: string,
  partialJson: string,
) {
  return [
    {
      type: "content_block_start",
      index,
      content_block: { type: "tool_use", id, name, input: {} },
    },
    {
      type: "content_block_delta",
      index,
      delta: { type: "input_json_delta", partial_json: partialJson },
    },
    { type: "content_block_stop", index },
  ];
}

it("returns Anthropic tool results in one message, matching each tool ID", async () => {
  const { double, run } = fixtureTool();
  const mock = mockSse(
    anthropicRound("tool_use", [
      ...anthropicCall(0, "tool_1", "double", '{"expression":"21"}'),
      ...anthropicCall(1, "tool_2", "missing", "{}"),
    ]),
    anthropicRound("end_turn", [
      {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
      {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: "42" },
      },
      { type: "content_block_stop", index: 0 },
    ]),
  );
  const on = { text: vi.fn(), tool: vi.fn() };
  await expect(
    anthropic(mock).stream({ ...completion, tools: [double] }, on),
  ).resolves.toEqual({ inputTokens: 20, outputTokens: 10 });
  expect(run).toHaveBeenCalledExactlyOnceWith({ expression: "21" });
  expect(on.text).toHaveBeenCalledWith("42");
  expect(mock.request().body.tools).toEqual([
    { name: "double", description: "Double the number.", input_schema: schema },
  ]);
  expect(mock.request(1).body.messages).toEqual([
    ...completion.messages,
    {
      role: "assistant",
      content: [
        {
          type: "tool_use",
          id: "tool_1",
          name: "double",
          input: { expression: "21" },
        },
        { type: "tool_use", id: "tool_2", name: "missing", input: {} },
      ],
    },
    {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "tool_1",
          content: "42",
          is_error: false,
        },
        {
          type: "tool_result",
          tool_use_id: "tool_2",
          content: 'Unknown tool "missing". Choose one of the available tools.',
          is_error: true,
        },
      ],
    },
  ]);
});

it("ignores a Claude tool call truncated by the token limit", async () => {
  const { double, run } = fixtureTool();
  const mock = mockSse(
    anthropicRound(
      "max_tokens",
      anthropicCall(0, "tool_1", "double", '{"expression":"2'),
    ),
  );
  await anthropic(mock).stream(
    { ...completion, tools: [double] },
    { text: vi.fn() },
  );
  expect(mock.fetch).toHaveBeenCalledTimes(1);
  expect(run).not.toHaveBeenCalled();
});
