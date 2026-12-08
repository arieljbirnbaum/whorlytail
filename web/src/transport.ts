import { versionSchema } from "./json.ts";
import { endpoint } from "./protocol/config.ts";

export type TransportResult =
  | {
      readonly kind: "json";
      readonly status: number;
      readonly body: unknown;
      readonly retryAfter: number | null;
    }
  | { readonly kind: "unreadable"; readonly status: number }
  | { readonly kind: "network" };

export async function postJson(
  apiOrigin: string,
  path: "/rpc" | "/query",
  body: unknown,
): Promise<TransportResult> {
  let response: Response;
  try {
    response = await fetch(endpoint(apiOrigin, path), {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { kind: "network" };
  }
  const retryAfter = parseRetryAfter(response.headers.get("Retry-After"));
  let text: string;
  try {
    text = await response.text();
  } catch {
    return { kind: "network" };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return { kind: "json", status: response.status, body: parsed, retryAfter };
  } catch {
    return { kind: "unreadable", status: response.status };
  }
}

function parseRetryAfter(header: string | null): number | null {
  if (header === null) return null;
  if (!/^[0-9]+$/.test(header)) return null;
  const parsed = versionSchema.safeParse(Number(header));
  return parsed.success ? parsed.data : null;
}
