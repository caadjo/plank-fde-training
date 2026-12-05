import { Resolver } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { z } from "zod";
import { serverConfig } from "./config";

const maxPageBytes = 256 * 1024;
const maxPageCharacters = 16_000;
const nonPublic = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  nonPublic.addSubnet(network, bits);
}

async function publicAddress(url: URL) {
  const { hostname, protocol, username, password, port } = url;
  if (
    !["http:", "https:"].includes(protocol) ||
    username ||
    password ||
    port ||
    hostname.startsWith("[") ||
    !hostname.includes(".") ||
    /\.(?:localhost|local|internal|test|invalid|example|onion|home\.arpa)\.?$/i.test(
      hostname,
    )
  ) {
    throw new Error(
      "Use a public HTTP or HTTPS URL on its default port, without credentials.",
    );
  }

  const addresses = isIP(hostname)
    ? [hostname]
    : await new Resolver({ timeout: 2_000, tries: 1 })
        .resolve4(hostname)
        .catch(() => {
          throw new Error("The URL must resolve to a public IPv4 address.");
        });
  if (
    !addresses.length ||
    addresses.some((address) => nonPublic.check(address))
  ) {
    throw new Error("The URL must resolve to a public IPv4 address.");
  }
  return addresses[0];
}

async function openPage(
  url: URL,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  const address = await publicAddress(url);
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const connection = request(
      url,
      {
        agent: false,
        signal,
        family: 4,
        // Connect to the vetted address and retain the original Host and TLS name.
        lookup: (_hostname, _options, callback) => callback(null, address, 4),
        headers: {
          accept: "text/html, text/plain, text/markdown",
          "accept-encoding": "identity",
        },
      },
      resolve,
    );
    connection.once("error", reject);
    connection.end();
  });
}

function pageText(html: string) {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      " ",
    )
    .replace(/<[^<>]*>/g, " ")
    .replace(
      /&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi,
      (entity: string, key: string) => {
        const named: Record<string, string> = {
          amp: "&",
          lt: "<",
          gt: ">",
          quot: '"',
          apos: "'",
          nbsp: " ",
        };
        const value = key.toLowerCase();
        if (!value.startsWith("#")) return named[value];
        const code = value.startsWith("#x")
          ? Number.parseInt(value.slice(2), 16)
          : Number(value.slice(1));
        return code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : entity;
      },
    )
    .replace(/\s+/g, " ")
    .trim();
}

export async function readPage(input: string) {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Provide an absolute public HTTP or HTTPS URL.");
  }
  const signal = AbortSignal.timeout(10_000);
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await openPage(url, signal);
    try {
      const status = response.statusCode ?? 0;
      if (
        [301, 302, 303, 307, 308].includes(status) &&
        response.headers.location
      ) {
        url = new URL(response.headers.location, url);
        continue;
      }
      if (status < 200 || status >= 300)
        throw new Error(`The page returned HTTP ${status}. Try another URL.`);
      const mime = response.headers["content-type"]
        ?.split(";")[0]
        .trim()
        .toLowerCase();
      if (
        mime !== "text/plain" &&
        mime !== "text/html" &&
        mime !== "text/markdown"
      ) {
        throw new Error("The URL must return HTML or plain text.");
      }
      const encoding = response.headers["content-encoding"]
        ?.trim()
        .toLowerCase();
      if (encoding && encoding !== "identity")
        throw new Error("The page returned an unsupported content encoding.");
      if (Number(response.headers["content-length"]) > maxPageBytes) {
        throw new Error("The page exceeds the 256 KiB limit.");
      }

      let bytes = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of response) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buffer.length;
        if (bytes > maxPageBytes)
          throw new Error("The page exceeds the 256 KiB limit.");
        chunks.push(buffer);
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      const text = (mime === "text/html" ? pageText(raw) : raw.trim()).slice(
        0,
        maxPageCharacters,
      );
      if (!text)
        throw new Error("No readable text was found. Try another URL.");
      url.hash = "";
      return { url: url.href, text };
    } finally {
      response.destroy();
    }
  }
  throw new Error("The URL redirected too many times.");
}

const searchResponse = z.object({
  web: z
    .object({
      results: z.array(
        z.object({
          title: z.string(),
          url: z.url({ protocol: /^https?$/ }),
          description: z.string().optional(),
        }),
      ),
    })
    .optional(),
});

export async function searchWeb(
  query: string,
  apiKey = serverConfig.braveSearchApiKey,
) {
  if (!apiKey) throw new Error("Configure BRAVE_SEARCH_API_KEY in .env.local.");
  const url = new URL("https://api.search.brave.com/res/v1/web/search");
  url.search = new URLSearchParams({
    q: query,
    count: "5",
    result_filter: "web",
    text_decorations: "false",
  }).toString();
  const response = await fetch(url, {
    headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `Brave Search returned HTTP ${response.status}. Try again or check the API key.`,
    );
  }
  const result = searchResponse.safeParse(await response.json());
  if (!result.success)
    throw new Error("Brave Search returned an unexpected result format.");
  const results = result.data.web?.results.slice(0, 5);
  if (!results?.length)
    throw new Error(`No results for "${query}". Try a broader query.`);
  return results;
}
