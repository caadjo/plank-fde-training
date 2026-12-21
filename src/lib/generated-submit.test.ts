import "@/testing/database";
import { afterEach, expect, it, vi } from "vitest";
import { POST, GET } from "@/app/api/requests/route";
import { createRequestSubmission } from "./generated-submit";
vi.mock("next/cache", () => ({ io: vi.fn().mockResolvedValue(undefined) }));
afterEach(() => vi.unstubAllGlobals());

it("valida, impede POST duplicado e persiste pela API de solicitações", async () => {
  const client = vi.fn(async (_url: string, init: RequestInit) =>
    POST(new Request("http://localhost/api/requests", init)),
  );
  vi.stubGlobal("fetch", client);
  const submit = createRequestSubmission();
  await expect(submit({ title: "" })).rejects.toThrow();
  expect(client).not.toHaveBeenCalled();
  const input = {
    title: "Solicitação gerada",
    team: "support",
    priority: "high",
    details: "Descrição",
  };
  const [first, second] = await Promise.all([submit(input), submit(input)]);
  expect(first.id).toBe(second.id);
  expect((await submit(input)).id).toBe(first.id);
  expect(client).toHaveBeenCalledTimes(1);
  const response = await GET();
  expect(await response.json()).toMatchObject({
    requests: [{ ...input, id: first.id }],
  });
});

it("permite nova tentativa após erro e preserva o payload validado", async () => {
  const client = vi.fn(async (_url: string, init: RequestInit) =>
    POST(new Request("http://localhost/api/requests", init)),
  );
  client.mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", client);
  const submit = createRequestSubmission();
  const input = {
    title: "Nova tentativa",
    details: "Texto digitado",
    team: "finance",
    priority: "low",
  };
  await expect(submit(input)).rejects.toThrow();
  expect((await submit(input)).title).toBe(input.title);
  expect(client).toHaveBeenCalledTimes(2);
  expect(client.mock.calls[0][1].body).toEqual(client.mock.calls[1][1].body);
});
