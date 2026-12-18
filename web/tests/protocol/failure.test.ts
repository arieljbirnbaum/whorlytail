import assert from "node:assert/strict";
import { test } from "node:test";
import { messageFor } from "../../src/app/messages.ts";
import type { DependencyEdge } from "../../src/domain/dependencies.ts";
import { parseStoredAccount, parseStoredBacklog } from "../../src/persist.ts";
import {
  classifyFailure,
  encodeCommand,
  type Failure,
} from "../../src/protocol/index.ts";

const plan =
  "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-000000000001";

test("a replay after 412 keeps the idempotency key and uses the server version", () => {
  const failure = classifyFailure(
    412,
    { error: { versionMismatch: { version: 7 } } },
    null,
  );
  assert.deepEqual(failure, { kind: "versionMismatch", version: 7 });
  if (failure.kind !== "versionMismatch") return;
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "edge-2",
      version: 5,
      mutation: {
        kind: "removeDependencyEdge",
        edge: { blocker: "goal-b", blocked: "goal-a" },
      },
    }),
    {
      plan: {
        plan,
        command: "removeDependencyEdge",
        edge: { blocker: "goal-b", blocked: "goal-a" },
        idempotencyKey: "edge-2",
        version: 5,
      },
    },
  );
});

test("a dependency cycle is shown with its witness, and an unknown endpoint is explained", () => {
  const edges = [edge("goal-b", "goal-a"), edge("goal-a", "goal-b")];
  const cycle = classifyFailure(
    422,
    { rejected: { dependencyCycle: edges }, version: 4 },
    null,
  );
  assert.deepEqual(cycle, {
    kind: "refused",
    rejection: { kind: "dependencyCycle", edges },
    version: 4,
  });
  assert.equal(messageFor(cycle), cycleMessage(edges));
  assert.equal(
    messageFor(cycleFailure([edge("goal-a", "goal-a")])),
    cycleMessage([edge("goal-a", "goal-a")]),
  );

  const unknown = classifyFailure(
    422,
    { rejected: { unknownGoal: "goal-x" }, version: 4 },
    null,
  );
  assert.deepEqual(unknown, {
    kind: "refused",
    rejection: { kind: "unknownGoal", goal: "goal-x" },
    version: 4,
  });
  assert.equal(
    messageFor(unknown),
    "That dependency names a goal that is not in the plan: goal-x. The change was dropped.",
  );
});

test("a missing goal on a dependency command keeps its explanation", () => {
  const failure = classifyFailure(
    422,
    { rejected: { goalNotFound: "goal-b" }, version: 4 },
    null,
  );
  assert.deepEqual(failure, {
    kind: "refused",
    rejection: { kind: "goalNotFound", goal: "goal-b" },
    version: 4,
  });
  assert.equal(
    messageFor(failure),
    "That goal is no longer in the plan. The change was dropped.",
  );
});

test("a non-object failure body is rejected", () => {
  assert.throws(
    () => classifyFailure(400, [], null),
    /failure body is not an object/,
  );
  assert.throws(
    () => classifyFailure(400, null, null),
    /failure body is not an object/,
  );
});

test("a non-object rejection payload is rejected", () => {
  assert.throws(
    () => classifyFailure(422, { rejected: 42 }, null),
    /rejection is not an object/,
  );
});

test("a malformed cycle witness stays unreadable", () => {
  assert.equal(
    classifyFailure(
      422,
      { rejected: { dependencyCycle: [] }, version: 4 },
      null,
    ).kind,
    "unreadable",
  );
  assert.equal(
    classifyFailure(
      422,
      { rejected: { dependencyCycle: [{ blocker: "goal-b" }] }, version: 4 },
      null,
    ).kind,
    "unreadable",
  );
  assert.equal(
    classifyFailure(
      422,
      {
        rejected: {
          dependencyCycle: [
            { blocker: "goal-b", blocked: "goal-a", note: true },
          ],
        },
        version: 4,
      },
      null,
    ).kind,
    "unreadable",
  );
  assert.equal(
    classifyFailure(
      422,
      {
        rejected: {
          dependencyCycle: [{ blocker: "goal-b", blocked: "goal-a" }],
          note: true,
        },
        version: 4,
      },
      null,
    ).kind,
    "unreadable",
  );
});

test("typed errors keep session expiry, rate limits, and origin apart from a bad password", () => {
  assert.equal(
    classifyFailure(401, { error: { sessionExpired: {} } }, null).kind,
    "sessionExpired",
  );
  assert.equal(
    classifyFailure(401, { rejected: "invalidCredentials" }, null).kind,
    "refused",
  );
  assert.deepEqual(
    classifyFailure(
      429,
      { error: { rateLimited: { retryAfterSeconds: 3, scope: "client" } } },
      12,
    ),
    {
      kind: "rateLimited",
      retryAfterSeconds: 12,
      scope: "client",
    },
  );
  assert.equal(
    classifyFailure(403, { error: { originNotAllowed: {} } }, null).kind,
    "originNotAllowed",
  );
  assert.equal(
    classifyFailure(503, { error: { serverBusy: { retryAfterSeconds: 1 } } }, 1)
      .kind,
    "serverBusy",
  );
  assert.deepEqual(
    classifyFailure(412, { error: { versionMismatch: { version: 4 } } }, null),
    {
      kind: "versionMismatch",
      version: 4,
    },
  );
  assert.equal(
    messageFor({ kind: "sessionExpired" }),
    "Your session has ended. Sign in again.",
  );
  assert.equal(
    messageFor({
      kind: "rateLimited",
      retryAfterSeconds: 12,
      scope: "username",
    }),
    "Too many attempts. Try again in 12 seconds.",
  );
  assert.equal(
    messageFor({ kind: "originNotAllowed" }),
    "This page is not allowed to call the server from here.",
  );
  assert.equal(
    messageFor({
      kind: "refused",
      rejection: { kind: "code", code: "timeZoneInvalid" },
      version: null,
    }),
    "That time zone is not in the time zone database.",
  );
  assert.equal(
    messageFor({
      kind: "refused",
      rejection: { kind: "goalNotFound", goal: "goal" },
      version: 2,
    }),
    "That goal is no longer in the plan. The change was dropped.",
  );
  assert.throws(() =>
    classifyFailure(
      401,
      { error: { sessionExpired: {} }, unexpected: true },
      null,
    ),
  );
  assert.throws(() =>
    classifyFailure(
      401,
      { error: { sessionExpired: { unexpected: true } } },
      null,
    ),
  );
  assert.throws(() =>
    classifyFailure(
      412,
      { error: { versionMismatch: { version: 4, unexpected: true } } },
      null,
    ),
  );
  assert.throws(() =>
    classifyFailure(
      422,
      { rejected: { goalNotFound: "g", unexpected: true }, version: 2 },
      null,
    ),
  );
  assert.throws(() =>
    parseStoredAccount({ timeZone: "UTC", openPlan: null, unexpected: true }),
  );
  assert.equal(
    parseStoredAccount({ timeZone: "UTC", openPlan: null }).timeZone,
    "UTC",
  );
  assert.equal(
    parseStoredBacklog({
      version: 1,
      goals: [
        {
          id: "g",
          state: "needsAction",
          title: "t",
          description: "",
          unexpected: true,
        },
      ],
      blocks: [],
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
    }),
    null,
  );
});

function edge(blocker: string, blocked: string): DependencyEdge {
  return { blocker, blocked };
}

function cycleFailure(edges: readonly DependencyEdge[]): Failure {
  return {
    kind: "refused",
    rejection: { kind: "dependencyCycle", edges },
    version: 4,
  };
}

function cycleMessage(edges: readonly DependencyEdge[]): string {
  const steps = edges
    .map((item) => `${item.blocked} requires ${item.blocker}`)
    .join("; ");
  return `That dependency would form a cycle: ${steps}. The change was dropped.`;
}
