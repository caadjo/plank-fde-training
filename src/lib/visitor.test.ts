import { expect, it, vi } from "vitest";
import { cookies } from "next/headers";
import { visitorId, visitorCookie } from "./visitor";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));

it.each(["c0b91ad0-04c6-4e2a-8a78-fcda241411ac", undefined, "invalid"])(
  "reads only a valid anonymous cookie (%s)",
  async (value) => {
    const get = vi.fn(() =>
      value ? { name: visitorCookie, value } : undefined,
    );
    vi.mocked(cookies, { partial: true }).mockResolvedValue({ get });
    expect(await visitorId()).toBe(value === "invalid" ? undefined : value);
    expect(get).toHaveBeenCalledWith(visitorCookie);
  },
);
