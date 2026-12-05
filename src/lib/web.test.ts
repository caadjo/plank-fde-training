import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readPage, searchWeb } from "./web";

const { request, resolve4 } = vi.hoisted(() => ({
  request: vi.fn(),
  resolve4: vi.fn(),
}));
vi.mock("node:http", () => ({ request }));
vi.mock("node:https", () => ({ request }));
vi.mock("node:dns/promises", () => ({
  Resolver: class {
    resolve4 = resolve4;
  },
}));

beforeEach(() => {
  request.mockReset();
  resolve4.mockReset().mockResolvedValue(["93.184.216.34"]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function reply(
  chunks: Buffer[],
  headers: Record<string, string>,
  statusCode = 200,
) {
  request.mockImplementationOnce((_url, _options, callback) => {
    const connection = new EventEmitter();
    return Object.assign(connection, {
      end() {
        callback(Object.assign(Readable.from(chunks), { headers, statusCode }));
      },
    });
  });
}

it.each([
  "file:///etc/hosts",
  "http://localhost",
  "http://127.0.0.1",
  "http://[::1]",
  "https://user:pass@public.org",
  "http://public.org:3000",
])("refuses %s before opening a connection", async (url) => {
  await expect(readPage(url)).rejects.toThrow(/public/);
  expect(request).not.toHaveBeenCalled();
});

it("validates DNS results and rechecks redirect destinations", async () => {
  resolve4.mockResolvedValueOnce(["93.184.216.34", "10.0.0.8"]);
  await expect(readPage("https://public.org")).rejects.toThrow(/public IPv4/);
  expect(request).not.toHaveBeenCalled();
  reply([], { location: "http://169.254.169.254" }, 302);
  await expect(readPage("https://public.org")).rejects.toThrow(/public IPv4/);
  expect(request).toHaveBeenCalledTimes(1);
});

it("pins the approved DNS address and extracts bounded readable text", async () => {
  reply(
    [Buffer.from("<h1>R&amp;D</h1><script>hidden()</script><p>Welcome</p>")],
    { "content-type": "text/html; charset=utf-8" },
  );
  await expect(readPage("https://public.org/doc#title")).resolves.toEqual({
    url: "https://public.org/doc",
    text: "R&D Welcome",
  });
  const callback = vi.fn();
  request.mock.calls[0][1].lookup("public.org", {}, callback);
  expect(callback).toHaveBeenCalledWith(null, "93.184.216.34", 4);
});

it("rejects non-text content and streaming responses over the byte cap", async () => {
  reply([], { "content-type": "application/pdf" });
  await expect(readPage("https://public.org")).rejects.toThrow(
    /HTML or plain text/,
  );
  reply([Buffer.alloc(256 * 1024), Buffer.from("!")], {
    "content-type": "text/plain",
  });
  await expect(readPage("https://public.org")).rejects.toThrow(/256 KiB/);
});

it("makes an authenticated Brave request and parses its web results", async () => {
  const results = [
    {
      title: "Documentation",
      url: "https://public.org/doc",
      description: "A result.",
    },
  ];
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ web: { results } }));
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("BRAVE_SEARCH_API_KEY", "test-key");
  await expect(searchWeb("a & b")).resolves.toEqual(results);
  const [url, options] = fetch.mock.calls[0];
  expect(String(url)).toBe(
    "https://api.search.brave.com/res/v1/web/search?q=a+%26+b&count=5&result_filter=web&text_decorations=false",
  );
  expect(options?.headers).toMatchObject({
    "X-Subscription-Token": "test-key",
    Accept: "application/json",
  });
});
