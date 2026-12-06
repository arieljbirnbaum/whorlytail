import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyBacklogCommand,
  emptyBacklog,
  type GoalRecord,
  mergeGoalRecords,
  overlayGoals,
  replaceBacklog,
  takeBacklog,
} from "../src/goals.ts";
import { messageFor } from "../src/messages.ts";
import { parseStoredAccount, parseStoredBacklog } from "../src/persist.ts";
import {
  type CreatePlanCommand,
  confirmCreate,
  mergePlans,
  type PlanRecord,
  visiblePlans,
} from "../src/plans.ts";
import {
  classifyFailure,
  endpoint,
  parseAccepted,
  parseGoalList,
  parseGoalsRead,
} from "../src/protocol.ts";
import { receipt } from "../src/receipt.ts";

const goalA: GoalRecord = {
  id: "goal-a",
  state: "needsAction",
  title: "Alpha",
  description: "",
};
const goalB: GoalRecord = {
  id: "goal-b",
  state: "inProgress",
  title: "Beta",
  description: "note",
};

test("merge keeps the same goal object when the fields match", () => {
  const previous = new Map<string, GoalRecord>([
    [goalA.id, goalA],
    [goalB.id, goalB],
  ]);
  const incoming = new Map<string, GoalRecord>([
    [
      goalA.id,
      {
        id: goalA.id,
        state: goalA.state,
        title: goalA.title,
        description: goalA.description,
      },
    ],
    [
      goalB.id,
      {
        id: goalB.id,
        state: "completed",
        title: goalB.title,
        description: goalB.description,
      },
    ],
  ]);
  const merged = mergeGoalRecords(previous, incoming);
  assert.equal(merged.get(goalA.id), goalA);
  assert.notEqual(merged.get(goalB.id), goalB);
  assert.equal(merged.get(goalB.id)?.state, "completed");
  assert.equal(merged.has("gone"), false);
});

test("overlay changes only the goal a command touches", () => {
  const confirmed = new Map<string, GoalRecord>([
    [goalA.id, goalA],
    [goalB.id, goalB],
  ]);
  const visible = overlayGoals(confirmed, [
    {
      kind: "setGoal",
      idempotencyKey: "k",
      goal: goalA.id,
      title: "Renamed",
      description: "more",
    },
  ]);
  assert.equal(visible.get(goalB.id), goalB);
  const renamed = visible.get(goalA.id);
  assert.notEqual(renamed, goalA);
  assert.equal(renamed?.title, "Renamed");
  assert.equal(renamed?.state, "needsAction");
  assert.equal(confirmed.get(goalA.id), goalA);
});

test("a new goal starts as needs action and removal drops only that goal", () => {
  const created = applyBacklogCommand(new Map(), {
    kind: "setGoal",
    idempotencyKey: "k",
    goal: goalA.id,
    title: "Alpha",
    description: "",
  });
  assert.equal(created.get(goalA.id)?.state, "needsAction");
  const withState = applyBacklogCommand(created, {
    kind: "setState",
    idempotencyKey: "s",
    goal: goalA.id,
    state: "completed",
  });
  assert.equal(withState.get(goalA.id)?.state, "completed");
  assert.equal(
    applyBacklogCommand(withState, {
      kind: "setState",
      idempotencyKey: "m",
      goal: "missing",
      state: "cancelled",
    }),
    withState,
  );
  const removed = applyBacklogCommand(withState, {
    kind: "removeGoal",
    idempotencyKey: "r",
    goal: goalA.id,
  });
  assert.equal(removed.has(goalA.id), false);
});

test("taking an acceptance applies the head command and a past receipt does not rewrite a newer snapshot", () => {
  const model = {
    version: 0,
    confirmed: new Map<string, GoalRecord>(),
    pending: [
      {
        kind: "setGoal" as const,
        idempotencyKey: "k",
        goal: goalA.id,
        title: "Alpha",
        description: "",
      },
    ],
  };
  const taken = takeBacklog(model, 1);
  assert.equal(taken.version, 1);
  assert.equal(taken.pending.length, 0);
  assert.equal(taken.confirmed.get(goalA.id)?.title, "Alpha");
  const replaced = replaceBacklog(
    { version: 4, confirmed: taken.confirmed, pending: model.pending },
    4,
    taken.confirmed,
  );
  assert.equal(replaced.confirmed.get(goalA.id), taken.confirmed.get(goalA.id));
  assert.equal(emptyBacklog().version, 0);
});

test("receipt distinguishes a stored repeat, the next version, and a gap", () => {
  assert.equal(receipt(3, 2), "past");
  assert.equal(receipt(3, 3), "take");
  assert.equal(receipt(3, 4), "take");
  assert.equal(receipt(3, 6), "gap");
});

test("plan merge keeps an unchanged record and create is idempotent", () => {
  const existing: PlanRecord = {
    plan: "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-000000000001",
    name: "Home",
    createdAt: "2026-12-04T00:00:00.000Z",
    timeZone: null,
    effectiveTimeZone: "Europe/Berlin",
  };
  const command: CreatePlanCommand = {
    kind: "createPlan",
    idempotencyKey: "k",
    plan: existing.plan,
    name: existing.name,
    createdAt: "2026-12-04T01:00:00.000Z",
    effectiveTimeZone: "Europe/Berlin",
  };
  const merged = mergePlans([existing], [{ ...existing }]);
  assert.equal(merged[0], existing);
  const confirmed = confirmCreate([], command);
  assert.equal(confirmCreate(confirmed, command), confirmed);
  const shown = visiblePlans({ version: 0, confirmed, pending: [] });
  assert.equal(shown[0], confirmed[0]);
});

test("a matching conditional read omits result and a miss keeps it", () => {
  assert.deepEqual(parseGoalsRead({ version: 7 }), { version: 7, goals: null });
  assert.deepEqual(parseGoalsRead({ version: 8, result: [] }), {
    version: 8,
    goals: [],
  });
  assert.throws(() => parseGoalsRead({ version: -1, result: [] }));
  assert.equal(endpoint("", "/rpc"), "/rpc");
  assert.equal(
    endpoint("https://api.example/", "/query"),
    "https://api.example/query",
  );
  assert.throws(() => parseGoalsRead({ version: 7, unexpected: true }));
  assert.throws(() => parseAccepted({ accepted: null, unexpected: true }));
  assert.throws(() =>
    parseGoalList([
      {
        goal: "g",
        state: "needsAction",
        title: "t",
        description: "",
        unexpected: true,
      },
    ]),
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
      { error: { rateLimited: { retryAfterSeconds: 3 } } },
      12,
    ),
    {
      kind: "rateLimited",
      retryAfterSeconds: 12,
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
    messageFor({ kind: "rateLimited", retryAfterSeconds: 12 }),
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
  assert.throws(() =>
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
    }),
  );
});
