import { expect, it } from "vitest";
import { anthropic, openai } from "./providers";
import { research } from "./research";

it.each([openai(), anthropic()])(
  "researches the sample refund policy through $name",
  async (provider) => {
    let report = "";
    await research(
      "How much can a support agent refund without approval?",
      {
        ...provider,
        models: [provider.models[0]],
      },
      {
        step: (message) => process.stdout.write(`${message}\n`),
        text: (delta) => {
          report += delta;
        },
        spend: () => {},
      },
    );
    const refundSource = report.match(
      /\[(\d+)\] Reembolsos — content\/policies\/reembolsos\.md/,
    );
    expect(refundSource).toBeTruthy();
    expect(report).toMatch(new RegExp(`200[^\\n]*\\[${refundSource?.[1]}\\]`));
  },
);
