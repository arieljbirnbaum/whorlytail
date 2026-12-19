import type { Failure } from "../protocol/failure.ts";
import type { CallResult } from "../protocol/result.ts";

export const NETWORK_RETRY_DELAY_MS = 300;

export async function retryNetworkFailure<Ok>(
  run: () => Promise<CallResult<Ok, Failure>>,
  delayMs: number,
): Promise<CallResult<Ok, Failure>> {
  const first = await run();
  if (first.kind !== "failure") return first;
  if (first.failure.kind !== "network") return first;
  await waitMs(delayMs);
  return run();
}

function waitMs(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
