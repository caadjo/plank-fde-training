import type {
  Completion,
  Message,
  Model,
  Provider,
  StreamEvents,
  Usage,
} from "./providers";
import { workBotSystemPrompt } from "./system-prompt";

type Options = Pick<
  Completion,
  "temperature" | "effort" | "maxTokens" | "tools"
>;
type Turn = { provider: string; model: Model; usage: Usage };

export class Session {
  private messages: Message[] = [];
  private turns: Turn[] = [];
  private model: Model;
  private sending = false;

  constructor(
    private provider: Provider,
    modelId = provider.models[0].id,
    public system = workBotSystemPrompt,
    private readonly options: Options = {},
  ) {
    this.model = this.findModel(provider, modelId);
  }

  use(provider: Provider, modelId = provider.models[0].id): void {
    this.provider = provider;
    this.model = this.findModel(provider, modelId);
  }

  async send(
    text: string,
    onText: StreamEvents["text"],
    onTool?: StreamEvents["tool"],
  ): Promise<Usage> {
    if (this.sending) throw new Error("A reply is already in progress.");

    const provider = this.provider;
    const model = this.model;
    const userMessage: Message = { role: "user", content: text };
    const messages = [...this.messages, userMessage];
    let reply = "";

    this.sending = true;
    try {
      const usage = await provider.stream(
        { ...this.options, model: model.id, system: this.system, messages },
        {
          text(chunk) {
            reply += chunk;
            onText(chunk);
          },
          tool: onTool,
        },
      );

      // A token limit can be reached before the model emits any visible text.
      if (reply.trim()) {
        this.messages = [...messages, { role: "assistant", content: reply }];
      }
      this.turns.push({ provider: provider.name, model, usage });
      return usage;
    } finally {
      this.sending = false;
    }
  }

  record(model: Model, usage: Usage): void {
    this.turns.push({ provider: this.provider.name, model, usage });
  }

  cost() {
    let inputTokens = 0;
    let outputTokens = 0;
    let weightedTokens = 0;
    const unpriced = new Set<string>();

    for (const { provider, model, usage } of this.turns) {
      inputTokens += usage.inputTokens;
      outputTokens += usage.outputTokens;

      if (model.pricePerMillion) {
        weightedTokens +=
          usage.inputTokens * model.pricePerMillion.input +
          usage.outputTokens * model.pricePerMillion.output;
      } else {
        unpriced.add(`${provider}/${model.id}`);
      }
    }

    return {
      inputTokens,
      outputTokens,
      estimatedUsd: weightedTokens / 1_000_000,
      unpriced: [...unpriced],
    };
  }

  private findModel(provider: Provider, id: string): Model {
    return provider.models.find((model) => model.id === id) ?? { id };
  }
}
