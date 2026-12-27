import { z } from "zod";
import type { WireRequest } from "./requests.ts";

export type WirePath = "/query" | "/rpc";

export type WireReply =
  | {
      readonly kind: "reply";
      readonly status: number;
      readonly body: unknown;
      readonly retryAfterSeconds: number | null;
    }
  | { readonly kind: "unreachable" };

export type Transport = (
  path: WirePath,
  request: WireRequest,
) => Promise<WireReply>;

const REQUEST_TIMEOUT_MS = 15_000;

const clientConfigSchema = z.strictObject({
  apiOrigin: z.string(),
  serverName: z.string(),
});

/** Seconds only; the server never sends the HTTP-date form. */
function parseRetryAfter(header: string | null): number | null {
  return header !== null && /^\d+$/.test(header) ? Number(header) : null;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The host settings are read on first use, so they never delay local data. */
export function createHttpTransport(configUrl: string): Transport {
  let apiOrigin: string | null = null;

  const resolveApiOrigin = async (): Promise<string> => {
    if (apiOrigin === null) {
      const response = await fetch(configUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const config = clientConfigSchema.parse(await response.json());
      apiOrigin = config.apiOrigin;
    }
    return apiOrigin;
  };

  return async (path, request) => {
    try {
      const response = await fetch(`${await resolveApiOrigin()}${path}`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      return {
        kind: "reply",
        status: response.status,
        body: parseJson(await response.text()),
        retryAfterSeconds: parseRetryAfter(response.headers.get("Retry-After")),
      };
    } catch {
      return { kind: "unreachable" };
    }
  };
}
