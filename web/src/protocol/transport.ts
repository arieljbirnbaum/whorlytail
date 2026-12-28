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

export type Connection = {
  readonly transport: Transport;
  /** The server's part of every plan identity; null until the settings are read. */
  readonly serverName: () => string | null;
};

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

type ClientConfig = z.infer<typeof clientConfigSchema>;

type HostSettings =
  | { readonly kind: "found"; readonly config: ClientConfig }
  | { readonly kind: "missing"; readonly reply: WireReply };

async function readHostSettings(
  configUrl: string,
  nowMs: number,
): Promise<HostSettings> {
  const response = await fetch(configUrl, {
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (response.status >= 500) {
    return { kind: "missing", reply: await replyOf(response, nowMs) };
  }
  const config = clientConfigSchema.safeParse(parseJson(await response.text()));
  return response.ok && config.success
    ? { kind: "found", config: config.data }
    : { kind: "missing", reply: { kind: "misconfigured" } };
}

/**
 * The host settings are read on first use, so they never delay local data. A
 * site that leaves them empty is served by the server's own host.
 */
export function createHttpConnection(
  configUrl: string,
  pageHost: string,
  now: () => number,
): Connection {
  let known: ClientConfig | null = null;

  const transport: Transport = async (path, request) => {
    try {
      const settings: HostSettings =
        known === null
          ? await readHostSettings(configUrl, now())
          : { kind: "found", config: known };
      if (settings.kind === "missing") {
        return settings.reply;
      }
      known = settings.config;
      const response = await fetch(`${known.apiOrigin}${path}`, {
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

  return {
    transport,
    serverName: () => {
      if (known === null) {
        return null;
      }
      return known.serverName === "" ? pageHost : known.serverName;
    },
  };
}
