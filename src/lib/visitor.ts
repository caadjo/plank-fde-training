import "server-only";
import { cookies } from "next/headers";

export const visitorCookie = "workbot_visitor";
export const isVisitorId = (value: string | undefined): value is string =>
  Boolean(
    value &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    ),
  );

export async function visitorId(): Promise<string | undefined> {
  const value = (await cookies()).get(visitorCookie)?.value;
  return isVisitorId(value) ? value : undefined;
}
