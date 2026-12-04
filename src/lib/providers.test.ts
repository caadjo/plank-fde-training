import { describe, expect, it, vi } from "vitest";
import { anthropic, openai, type Completion } from "./providers";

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

function mockSse(events: object[]) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const stream = events.map((event) => {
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
    request() {
      expect(fetch).toHaveBeenCalledTimes(1);
      const [url, init] = fetch.mock.calls[0];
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
      const usage = await openai(mock).stream(completion, (text) =>
        chunks.push(text),
      );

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
    await expect(openai(failure).stream(completion, vi.fn())).rejects.toThrow(
      "Response failed",
    );

    const truncated = mockSse([
      { type: "response.output_text.delta", delta: "Partial" },
    ]);
    await expect(openai(truncated).stream(completion, vi.fn())).rejects.toThrow(
      "before the final response",
    );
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
    const usage = await provider.stream({ ...completion, model }, (text) =>
      chunks.push(text),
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
      provider.stream({ ...completion, model: provider.models[0].id }, vi.fn()),
    ).rejects.toThrow("before message_stop");
  });
});
