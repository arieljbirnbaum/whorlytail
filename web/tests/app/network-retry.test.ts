import assert from "node:assert/strict";
import { test } from "node:test";
import { retryNetworkFailure } from "../../src/app/network-retry.ts";
import type { Failure } from "../../src/protocol/failure.ts";
import type { CallResult } from "../../src/protocol/result.ts";

test("retries once after a network failure", async () => {
  let calls = 0;
  const result = await retryNetworkFailure(async () => {
    calls += 1;
    if (calls === 1) {
      const failure: CallResult<string, Failure> = {
        kind: "failure",
        failure: { kind: "network" },
      };
      return failure;
    }
    const ok: CallResult<string, Failure> = { kind: "ok", value: "ready" };
    return ok;
  }, 0);
  assert.equal(calls, 2);
  assert.deepEqual(result, { kind: "ok", value: "ready" });
});

test("does not retry a non-network failure", async () => {
  let calls = 0;
  const result = await retryNetworkFailure(async () => {
    calls += 1;
    const failure: CallResult<string, Failure> = {
      kind: "failure",
      failure: { kind: "unauthorized" },
    };
    return failure;
  }, 0);
  assert.equal(calls, 1);
  assert.equal(result.kind, "failure");
});

test("waits the given delay before the single retry", async () => {
  let calls = 0;
  const started = Date.now();
  const result = await retryNetworkFailure(async () => {
    calls += 1;
    if (calls === 1) {
      const failure: CallResult<string, Failure> = {
        kind: "failure",
        failure: { kind: "network" },
      };
      return failure;
    }
    const ok: CallResult<string, Failure> = { kind: "ok", value: "ready" };
    return ok;
  }, 40);
  assert.equal(calls, 2);
  assert.deepEqual(result, { kind: "ok", value: "ready" });
  assert.ok(Date.now() - started >= 40);
});
