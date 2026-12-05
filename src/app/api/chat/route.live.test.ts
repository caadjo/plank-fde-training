import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";

afterEach(() => vi.unstubAllEnvs());

it.each(["anthropic", "openai"])(
  "streams calculator output through the %s adapter",
  async (provider) => {
    vi.stubEnv("CHAT_PROVIDER", provider);
    vi.stubEnv("CHAT_MODEL", "");
    const response = await POST(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({
          id: "live-calculator",
          messages: [
            {
              id: "live-1",
              role: "user",
              parts: [
                {
                  type: "text",
                  text: "Use the calculator to compute 1234 * 5678.",
                },
              ],
            },
          ],
        }),
      }),
    );
    expect(response.status).toBe(200);
    const chunks = (await response.text())
      .split("\n")
      .filter((line) => line.startsWith("data: {"))
      .map((line) => JSON.parse(line.slice(6)));
    const call = chunks.find(
      ({ toolName, type }) =>
        toolName === "calculator" && type === "tool-input-available",
    );
    expect(call).toBeDefined();
    expect(chunks).toContainEqual(
      expect.objectContaining({
        type: "tool-output-available",
        toolCallId: call.toolCallId,
        output: 7006652,
      }),
    );
    expect(chunks.some(({ type }) => type === "text-delta")).toBe(true);
    process.stdout.write(
      `${provider}: calculator ${JSON.stringify(call.input)} => 7006652\n`,
    );
  },
);
