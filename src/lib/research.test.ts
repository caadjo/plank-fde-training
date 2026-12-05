import { afterEach, expect, it, vi } from "vitest";
import type { Completion, Provider } from "./providers";
import { research } from "./research";
import { Session } from "./session";

afterEach(() => vi.unstubAllEnvs());

function scripted(replies: string[]) {
  const requests: Completion[] = [];
  const provider: Provider = {
    name: "scripted",
    models: [
      { id: "small", pricePerMillion: { input: 1, output: 2 } },
      { id: "large", pricePerMillion: { input: 3, output: 4 } },
    ],
    async stream(completion, on) {
      requests.push(completion);
      const reply = replies.shift();
      if (reply === undefined) throw new Error("Unexpected scripted call");
      on.text(reply);
      return { inputTokens: 10, outputTokens: 5 };
    },
  };
  return { provider, requests };
}

it("retries a malformed plan, streams a cited report and accounts for every call", async () => {
  vi.stubEnv("BRAVE_SEARCH_API_KEY", "");
  const { provider, requests } = scripted([
    "not JSON",
    '{"policies":["reembolsos"],"searches":[]}',
    "Verify the refund limit.",
    "- The sample refund limit is US$ 200. [1]",
    "## Refund limit\nSupport agents can issue refunds of up to US$ 200. [1]",
  ]);
  const session = new Session(provider);
  const step = vi.fn();
  const text = vi.fn();
  await research(
    "How much can a support agent refund without approval?",
    provider,
    {
      step,
      text,
      spend: (model, usage) => session.record(model, usage),
    },
  );
  expect(step.mock.calls.flat()).toEqual([
    "Planning research…",
    "Collecting sources…",
    "Extracting evidence…",
    "Writing the report…",
  ]);
  expect(requests.map(({ model }) => model)).toEqual([
    "small",
    "small",
    "small",
    "large",
    "large",
  ]);
  expect(requests[1].messages[0].content).toContain("validationError");
  expect(requests[3].messages[0].content).toContain("US$ 200");
  expect(requests[4].messages[0].content).toContain(
    "refund limit is US$ 200. [1]",
  );
  expect(text.mock.calls.flat().join("")).toMatch(
    /US\$ 200\. \[1\][\s\S]*\[1\] Reembolsos — content\/policies\/reembolsos\.md/,
  );
  expect(session.cost()).toMatchObject({
    inputTokens: 50,
    outputTokens: 25,
    estimatedUsd: 0.00016,
  });
});

it("reports when no readable sources are available", async () => {
  vi.stubEnv("BRAVE_SEARCH_API_KEY", "");
  const { provider } = scripted(['{"policies":[],"searches":[]}']);
  await expect(
    research("Unknown question", provider, {
      step: vi.fn(),
      text: vi.fn(),
      spend: vi.fn(),
    }),
  ).rejects.toThrow(/no readable sources/);
});
