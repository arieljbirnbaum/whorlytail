import { match } from "ts-pattern";
import type { TransportResult } from "../transport.ts";
import { classifyFailure, type Failure } from "./failure.ts";

export type CallResult<Ok, Err> =
  | { readonly kind: "ok"; readonly value: Ok }
  | { readonly kind: "failure"; readonly failure: Err };

export function decodeTransport<Ok, Err>(
  result: TransportResult,
  parseOk: (body: unknown) => Ok,
  mapFailure: (failure: Failure) => Err,
): CallResult<Ok, Err> {
  const failed = (failure: Failure): CallResult<Ok, Err> => ({
    kind: "failure",
    failure: mapFailure(failure),
  });

  return match(result)
    .with({ kind: "network" }, () => failed({ kind: "network" }))
    .with({ kind: "unreadable" }, () => failed({ kind: "unreadable" }))
    .with({ kind: "json", status: 200 }, ({ body }) => {
      try {
        return { kind: "ok" as const, value: parseOk(body) };
      } catch (error) {
        console.error(error);
        return failed({ kind: "unreadable" });
      }
    })
    .with({ kind: "json" }, ({ status, body, retryAfter }) => {
      try {
        return failed(classifyFailure(status, body, retryAfter));
      } catch (error) {
        console.error(error);
        return failed({ kind: "unreadable" });
      }
    })
    .exhaustive();
}

export function asFailure(failure: Failure): Failure {
  return failure;
}
