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
  | { readonly kind: "unreachable" }
  /** The deployment's `config.json` is missing or cannot be read. */
  | { readonly kind: "misconfigured" };

export type Transport = (
  path: WirePath,
  request: WireRequest,
) => Promise<WireReply>;

const REQUEST_TIMEOUT_MS = 15_000;

const clientConfigSchema = z.strictObject({
  apiOrigin: z.string(),
  serverName: z.string(),
});

function retryAfterSeconds(
  header: string | null,
  nowMs: number,
): number | null {
  if (header === null) {
    return null;
  }
  if (/^\d+$/.test(header)) {
    return Number(header);
  }
  const retryAtMs = Date.parse(header);
  return Number.isNaN(retryAtMs)
    ? null
    : Math.max(Math.ceil((retryAtMs - nowMs) / 1_000), 0);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function replyOf(response: Response, nowMs: number): Promise<WireReply> {
  return {
    kind: "reply",
    status: response.status,
    body: parseJson(await response.text()),
    retryAfterSeconds: retryAfterSeconds(
      response.headers.get("Retry-After"),
      nowMs,
    ),
  };
}

type ApiOrigin =
  | { readonly kind: "found"; readonly apiOrigin: string }
  | { readonly kind: "missing"; readonly reply: WireReply };

async function readApiOrigin(
  configUrl: string,
  nowMs: number,
): Promise<ApiOrigin> {
  const response = await fetch(configUrl, {
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status >= 500) {
    return { kind: "missing", reply: await replyOf(response, nowMs) };
  }
  const config = clientConfigSchema.safeParse(parseJson(await response.text()));
  return response.ok && config.success
    ? { kind: "found", apiOrigin: config.data.apiOrigin }
    : { kind: "missing", reply: { kind: "misconfigured" } };
}

/** The host settings are read on first use, so they never delay local data. */
export function createHttpTransport(
  configUrl: string,
  now: () => number,
): Transport {
  let known: string | null = null;

  return async (path, request) => {
    try {
      const origin: ApiOrigin =
        known === null
          ? await readApiOrigin(configUrl, now())
          : { kind: "found", apiOrigin: known };
      if (origin.kind === "missing") {
        return origin.reply;
      }
      known = origin.apiOrigin;
      const response = await fetch(`${origin.apiOrigin}${path}`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      return await replyOf(response, now());
    } catch {
      return { kind: "unreachable" };
    }
  };
}
