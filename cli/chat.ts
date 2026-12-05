import { createInterface } from "node:readline/promises";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { anthropic, openai } from "../src/lib/providers";
import { closeDatabase } from "../src/lib/db";
import { research } from "../src/lib/research";
import { createTools } from "../src/lib/tools";
import { Session } from "../src/lib/session";

const help = `pnpm chat [--provider openai|anthropic] [--model ID]
          [--effort LEVEL] [--temperature 0..1] [--max-tokens N]

/model [provider] [model]  List models or switch within the conversation
/system [text]             Show or replace the system prompt
/research <question>       Research company policies and public sources
/cost                      Show total tokens and estimated cost in USD
/help                      Show commands
/exit                      Exit the chat

Sampling and effort support depends on the model.`;

const providers = new Map([
  ["openai", openai()],
  ["anthropic", anthropic()],
]);

function getProvider(name: string) {
  const provider = providers.get(name);
  if (!provider)
    throw new Error(`Unknown provider: ${name}. Choose openai or anthropic.`);
  return provider;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function main() {
  const { values } = parseArgs({
    options: {
      provider: { type: "string", default: "openai" },
      model: { type: "string" },
      effort: { type: "string" },
      temperature: { type: "string" },
      "max-tokens": { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(help);
    return;
  }

  const temperature =
    values.temperature === undefined ? undefined : Number(values.temperature);
  const maxTokens =
    values["max-tokens"] === undefined
      ? undefined
      : Number(values["max-tokens"]);
  if (
    temperature !== undefined &&
    (!values.temperature?.trim() ||
      !Number.isFinite(temperature) ||
      temperature < 0 ||
      temperature > 1)
  ) {
    throw new Error("--temperature must be a number from 0 to 1.");
  }
  if (
    maxTokens !== undefined &&
    (!Number.isSafeInteger(maxTokens) || maxTokens < 1)
  ) {
    throw new Error("--max-tokens must be a positive integer.");
  }

  let provider = getProvider(values.provider);
  let model = values.model ?? provider.models[0].id;
  const interactive = Boolean(process.stdin.isTTY);
  const lines = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: interactive,
  });
  const writeText = (chunk: string) => process.stdout.write(chunk);
  const notePrompt = (text: string) =>
    `Save this note? ${JSON.stringify(text)} [y/N] `;
  let pendingConfirmation = Promise.resolve(false);
  const session = new Session(provider, model, undefined, {
    effort: values.effort,
    temperature,
    maxTokens,
    tools: createTools((text) => {
      if (!interactive) return Promise.resolve(false);
      pendingConfirmation = pendingConfirmation
        .then(async () => {
          const answer = await lines.question(notePrompt(text));
          return /^(y|yes)$/i.test(answer.trim());
        })
        .catch(() => false);
      return pendingConfirmation;
    }),
  });
  const writeStatus = (text: string) =>
    process.stderr.write(interactive ? `\x1b[2m${text}\x1b[0m\n` : `${text}\n`);
  const prompt = () => {
    if (interactive) lines.prompt();
  };
  lines.setPrompt("You> ");
  prompt();

  try {
    for await (const raw of lines) {
      const line = raw.trim();
      const space = line.search(/\s/);
      const command = space < 0 ? line : line.slice(0, space);
      const argument = space < 0 ? "" : line.slice(space).trim();
      try {
        switch (command) {
          case "":
            break;
          case "/exit":
            return;
          case "/help":
            console.log(help);
            break;
          case "/model": {
            if (!argument) {
              console.log(`Active: ${provider.name}/${model}`);
              for (const item of providers.values()) {
                console.log(
                  `${item.name}: ${item.models.map(({ id }) => id).join(", ")}`,
                );
              }
              break;
            }
            const [first, second, extra] = argument.split(/\s+/);
            if (extra) throw new Error("Usage: /model [provider] [model]");
            const nextProvider =
              second || providers.has(first) ? getProvider(first) : provider;
            const nextModel =
              second ??
              (providers.has(first) ? nextProvider.models[0].id : first);
            session.use(nextProvider, nextModel);
            provider = nextProvider;
            model = nextModel;
            console.log(`Active: ${provider.name}/${model}`);
            break;
          }
          case "/system":
            if (argument) {
              session.system = argument;
              console.log("System prompt updated.");
            } else {
              console.log(session.system);
            }
            break;
          case "/research":
            try {
              await research(argument, provider, {
                step: writeStatus,
                text: writeText,
                spend: (researchModel, usage) =>
                  session.record(researchModel, usage),
              });
            } finally {
              writeText("\n");
            }
            break;
          case "/cost": {
            const { inputTokens, outputTokens, estimatedUsd, unpriced } =
              session.cost();
            console.log(
              `Input: ${inputTokens} tokens | Output: ${outputTokens} tokens | Estimated: $${estimatedUsd.toFixed(6)} USD`,
            );
            if (unpriced.length)
              console.log(`Unpriced models: ${unpriced.join(", ")}`);
            break;
          }
          default:
            if (line.startsWith("/"))
              throw new Error("Unknown command. See /help.");
            try {
              await session.send(line, writeText, ({ name, input, failed }) => {
                const label = `${name} ${JSON.stringify(input)}${failed ? " (failed)" : ""}`;
                writeStatus(
                  stripVTControlCharacters(label).replace(/[\r\n]/g, " "),
                );
              });
            } finally {
              process.stdout.write("\n");
            }
        }
      } catch (error) {
        console.error(errorMessage(error));
      }
      prompt();
    }
  } finally {
    lines.close();
    await closeDatabase();
  }
}

main().catch((error: unknown) => {
  console.error(errorMessage(error));
  process.exitCode = 1;
});
