import type { Failure } from "../protocol/failure.ts";
import type { CallResult } from "../protocol/result.ts";

export async function retryNetworkFailure<Ok>(
  run: () => Promise<CallResult<Ok, Failure>>,
): Promise<CallResult<Ok, Failure>> {
  const first = await run();
  if (first.kind !== "failure") return first;
  if (first.failure.kind !== "network") return first;
  return run();
}
