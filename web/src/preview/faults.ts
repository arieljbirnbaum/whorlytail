import { match } from "ts-pattern";
import { z } from "zod";
import type { Transport, WireReply } from "../protocol/transport.ts";
import type { SimulatedServer } from "./simulatedServer.ts";

export const faultSchema = z.enum([
  "healthy",
  "slow",
  "offline",
  "serverError",
  "signedOut",
  "rateLimited",
]);
export type Fault = z.infer<typeof faultSchema>;

const HEALTHY_LATENCY_MS = 150;
const SLOW_LATENCY_MS = 2_500;
const RATE_LIMIT_SECONDS = 12;

function failed(
  status: number,
  error: Readonly<Record<string, unknown>>,
  retryAfterSeconds: number | null,
): WireReply {
  return { kind: "reply", status, body: { error }, retryAfterSeconds };
}

function answerOf(fault: Fault, answer: () => WireReply): WireReply {
  return match(fault)
    .returnType<WireReply>()
    .with("healthy", "slow", answer)
    .with("offline", () => ({ kind: "unreachable" }))
    .with("serverError", () => failed(500, { internal: {} }, null))
    .with("signedOut", () => failed(401, { sessionExpired: {} }, null))
    .with("rateLimited", () =>
      failed(
        429,
        {
          rateLimited: {
            retryAfterSeconds: RATE_LIMIT_SECONDS,
            scope: "account",
          },
        },
        RATE_LIMIT_SECONDS,
      ),
    )
    .exhaustive();
}

export function createFaultyTransport(
  server: SimulatedServer,
  currentFault: () => Fault,
  minimumLatencyMs: () => number,
): Transport {
  return async (_path, request) => {
    const fault = currentFault();
    const latencyMs = fault === "slow" ? SLOW_LATENCY_MS : HEALTHY_LATENCY_MS;
    await new Promise((resolve) => {
      setTimeout(resolve, Math.max(latencyMs, minimumLatencyMs()));
    });
    return answerOf(fault, () => server.answer(request));
  };
}
