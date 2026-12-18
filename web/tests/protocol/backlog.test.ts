import assert from "node:assert/strict";
import { test } from "node:test";
import type { DependencyEdge } from "../../src/domain/dependencies.ts";
import type { GoalRecord } from "../../src/domain/goals.ts";
import type { ParentLink } from "../../src/domain/parents.ts";
import { parseStoredBacklog } from "../../src/persist.ts";
import {
  blocksQuery,
  decideBacklogPair,
  encodeCommand,
  endpoint,
  parentsQuery,
  parseAccepted,
  parseBlockList,
  parseBlocksRead,
  parseGoalList,
  parseGoalsRead,
  parseParentList,
  parseParentsRead,
} from "../../src/protocol/index.ts";
import {
  applyDependencyCommand,
  applyGoalCommand,
  type BacklogSync,
  type DependencyCommand,
  dropPendingHead,
  emptyBacklog,
  overlayGoals,
  replaceBacklog,
  takeBacklog,
  visibleBlocks,
  visibleParents,
} from "../../src/sync/backlog.ts";

const plan =
  "whorlytail://ada@whorlytail.test/plan/00000000-0000-4000-8000-000000000001";
const goalA: GoalRecord = {
  id: "goal-a",
  state: "needsAction",
  title: "Alpha",
  description: "",
};
const goalB: GoalRecord = {
  id: "goal-b",
  state: "inProgress",
  title: "Bravo",
  description: "",
};

test("decodes a blocks query in wire order, and a version match is unmodified", () => {
  assert.deepEqual(blocksQuery(plan, null), {
    plan: { plan, query: "blocks" },
  });
  assert.deepEqual(blocksQuery(plan, 7), {
    plan: { plan, query: "blocks", version: 7 },
  });
  assert.deepEqual(parseBlocksRead({ unmodified: null, version: 7 }), {
    kind: "unmodified",
    version: 7,
  });
  assert.deepEqual(parseBlocksRead({ version: 8, result: [] }), {
    kind: "snapshot",
    version: 8,
    blocks: [],
  });
  assert.deepEqual(
    parseBlocksRead({
      version: 8,
      result: [
        { blocker: "goal-b", blocked: "goal-a" },
        { blocker: "goal-a", blocked: "goal-c" },
      ],
    }),
    {
      kind: "snapshot",
      version: 8,
      blocks: [
        { blocker: "goal-b", blocked: "goal-a" },
        { blocker: "goal-a", blocked: "goal-c" },
      ],
    },
  );
});

test("rejects a blocks payload that is not a distinct list of edges", () => {
  assert.equal(parseBlocksRead({ version: -1, result: [] }), null);
  assert.equal(parseBlocksRead({ version: 7 }), null);
  assert.equal(parseBlocksRead({ version: 7, unexpected: true }), null);
  assert.equal(parseBlocksRead({ version: 7, result: null }), null);
  assert.equal(
    parseBlockList([
      { blocker: "goal-b", blocked: "goal-a", unexpected: true },
    ]),
    null,
  );
  assert.equal(parseBlockList([{ blocker: "goal-b" }]), null);
  assert.equal(parseBlockList({ blocker: "goal-b", blocked: "goal-a" }), null);
  assert.equal(
    parseBlockList([
      { blocker: "goal-b", blocked: "goal-a" },
      { blocker: "goal-b", blocked: "goal-a" },
    ]),
    null,
  );
});

test("keeps dependency fields off a goal record", () => {
  assert.equal(
    parseGoalList([
      {
        goal: "goal-a",
        state: "needsAction",
        title: "Alpha",
        description: "",
        requires: ["goal-b"],
      },
    ]),
    null,
  );
});

test("sends add and remove dependency with an idempotency key and the planned version", () => {
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "edge-1",
      version: 4,
      mutation: {
        kind: "addDependencyEdge",
        edge: { blocker: "goal-b", blocked: "goal-a" },
      },
    }),
    {
      plan: {
        plan,
        command: "addDependencyEdge",
        edge: { blocker: "goal-b", blocked: "goal-a" },
        idempotencyKey: "edge-1",
        version: 4,
      },
    },
  );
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

test("applying one dependency command twice stores a single edge", () => {
  const add: DependencyCommand = {
    idempotencyKey: "edge-1",
    mutation: {
      kind: "addDependencyEdge",
      edge: { blocker: "goal-b", blocked: "goal-a" },
    },
  };
  const once = applyDependencyCommand([], add);
  const twice = applyDependencyCommand(once, add);
  assert.deepEqual(once, [edge("goal-b", "goal-a")]);
  assert.equal(twice, once);
  const remove: DependencyCommand = {
    idempotencyKey: "edge-2",
    mutation: {
      kind: "removeDependencyEdge",
      edge: { blocker: "goal-b", blocked: "goal-a" },
    },
  };
  const gone = applyDependencyCommand(twice, remove);
  assert.deepEqual(gone, []);
  assert.equal(applyDependencyCommand(gone, remove), gone);
});

test("an added edge keeps stored objects and sorts by blocker then blocked", () => {
  const kept = edge("goal-b", "goal-a");
  const added = applyDependencyCommand([kept], {
    idempotencyKey: "k",
    mutation: {
      kind: "addDependencyEdge",
      edge: { blocker: "goal-a", blocked: "goal-c" },
    },
  });
  assert.equal(added[1], kept);
  assert.deepEqual(added, [edge("goal-a", "goal-c"), kept]);
  const removingOther = applyDependencyCommand(added, {
    idempotencyKey: "m",
    mutation: {
      kind: "removeDependencyEdge",
      edge: { blocker: "goal-z", blocked: "goal-y" },
    },
  });
  assert.equal(removingOther, added);
});

test("accepting a dependency stores the edge and leaves the goal map in place", () => {
  const add: DependencyCommand = {
    idempotencyKey: "edge-1",
    mutation: {
      kind: "addDependencyEdge",
      edge: { blocker: goalB.id, blocked: goalA.id },
    },
  };
  const model: BacklogSync = {
    version: 4,
    goals: new Map([[goalA.id, goalA]]),
    blocks: [],
    parents: [],
    tracks: [],
    schedule: [],
    dues: [],
    pending: [add],
  };
  const taken = takeBacklog(model, 5);
  assert.equal(taken.version, 5);
  assert.deepEqual(taken.pending, []);
  assert.equal(taken.goals, model.goals);
  assert.deepEqual(taken.blocks, [edge(goalB.id, goalA.id)]);
  assert.deepEqual(emptyBacklog().blocks, []);
  assert.deepEqual(emptyBacklog().pending, []);

  const kept = edge("goal-c", "goal-a");
  const removed = takeBacklog(
    {
      version: 5,
      goals: model.goals,
      blocks: [edge(goalB.id, goalA.id), kept],
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
      pending: [
        {
          idempotencyKey: "edge-2",
          mutation: {
            kind: "removeDependencyEdge",
            edge: { blocker: goalB.id, blocked: goalA.id },
          },
        },
      ],
    },
    6,
  );
  assert.equal(removed.goals, model.goals);
  assert.deepEqual(removed.blocks, [kept]);
  assert.equal(removed.blocks[0], kept);
});

test("a stale replacement keeps the pending dependency and its idempotency key", () => {
  const kept = edge("goal-b", "goal-a");
  const command: DependencyCommand = {
    idempotencyKey: "edge-1",
    mutation: {
      kind: "addDependencyEdge",
      edge: { blocker: "goal-c", blocked: "goal-a" },
    },
  };
  const added = edge("goal-a", "goal-d");
  const replaced = replaceBacklog(
    {
      version: 4,
      goals: new Map([[goalA.id, goalA]]),
      blocks: [kept],
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
      pending: [command],
    },
    7,
    new Map([
      [
        goalA.id,
        {
          id: goalA.id,
          state: goalA.state,
          title: goalA.title,
          description: goalA.description,
        },
      ],
    ]),
    [added, edge("goal-b", "goal-a")],
    [],
    [],
    [],
    [],
  );
  assert.equal(replaced.version, 7);
  assert.equal(replaced.pending[0], command);
  assert.equal(replaced.goals.get(goalA.id), goalA);
  assert.equal(findEdge(replaced.blocks, "goal-b", "goal-a"), kept);
  assert.equal(findEdge(replaced.blocks, "goal-a", "goal-d"), added);
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: command.idempotencyKey,
      version: replaced.version,
      mutation: {
        kind: "addDependencyEdge",
        edge: command.mutation.edge,
      },
    }),
    {
      plan: {
        plan,
        command: "addDependencyEdge",
        edge: { blocker: "goal-c", blocked: "goal-a" },
        idempotencyKey: "edge-1",
        version: 7,
      },
    },
  );
});

test("a refused dependency leaves the version and the confirmed edges", () => {
  const blocks = [edge("goal-b", "goal-a")];
  const second: DependencyCommand = {
    idempotencyKey: "edge-8",
    mutation: {
      kind: "removeDependencyEdge",
      edge: { blocker: "goal-b", blocked: "goal-a" },
    },
  };
  const dropped = dropPendingHead({
    version: 4,
    goals: new Map([[goalA.id, goalA]]),
    blocks,
    parents: [],
    tracks: [],
    schedule: [],
    dues: [],
    pending: [
      {
        idempotencyKey: "edge-9",
        mutation: {
          kind: "addDependencyEdge",
          edge: { blocker: "goal-a", blocked: "goal-b" },
        },
      },
      second,
    ],
  });
  assert.equal(dropped.version, 4);
  assert.equal(dropped.blocks, blocks);
  assert.equal(dropped.goals.get(goalA.id), goalA);
  assert.deepEqual(dropped.pending, [second]);
});

test("removing a goal drops edges that touch it, and changing state leaves those edges", () => {
  const blocks = [edge("goal-b", "goal-a"), edge("goal-a", "goal-c")];
  const removed = takeBacklog(
    {
      version: 3,
      goals: new Map([
        [goalA.id, goalA],
        [goalB.id, goalB],
      ]),
      blocks,
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
      pending: [
        {
          idempotencyKey: "r",
          mutation: { kind: "removeGoal", goal: goalA.id },
        },
      ],
    },
    4,
  );
  assert.equal(removed.goals.has(goalA.id), false);
  assert.equal(removed.goals.get(goalB.id), goalB);
  assert.deepEqual(removed.blocks, []);

  const stated = takeBacklog(
    {
      version: 4,
      goals: new Map([[goalA.id, goalA]]),
      blocks,
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
      pending: [
        {
          idempotencyKey: "s",
          mutation: { kind: "setState", goal: goalA.id, state: "completed" },
        },
      ],
    },
    5,
  );
  assert.equal(stated.blocks, blocks);
  assert.equal(stated.goals.get(goalA.id)?.state, "completed");
});

test("pending dependency edits show on top of the confirmed edges", () => {
  const kept = edge("goal-b", "goal-d");
  const idle: BacklogSync = {
    version: 1,
    goals: new Map([[goalA.id, goalA]]),
    blocks: [kept],
    parents: [],
    tracks: [],
    schedule: [],
    dues: [],
    pending: [
      {
        idempotencyKey: "s",
        mutation: {
          kind: "setGoal",
          goal: goalA.id,
          title: "Renamed",
          description: "",
        },
      },
      {
        idempotencyKey: "t",
        mutation: { kind: "setState", goal: goalA.id, state: "completed" },
      },
    ],
  };
  assert.equal(visibleBlocks(idle), idle.blocks);

  const confirmedEdge = edge("goal-b", "goal-a");
  const editing: BacklogSync = {
    version: 2,
    goals: new Map([
      [goalA.id, goalA],
      [goalB.id, goalB],
    ]),
    blocks: [confirmedEdge],
    parents: [],
    tracks: [],
    schedule: [],
    dues: [],
    pending: [
      {
        idempotencyKey: "r",
        mutation: {
          kind: "removeDependencyEdge",
          edge: { blocker: "goal-b", blocked: "goal-a" },
        },
      },
      {
        idempotencyKey: "a",
        mutation: {
          kind: "addDependencyEdge",
          edge: { blocker: "goal-c", blocked: "goal-a" },
        },
      },
      { idempotencyKey: "g", mutation: { kind: "removeGoal", goal: "goal-a" } },
    ],
  };
  assert.deepEqual(visibleBlocks(editing), []);
  assert.equal(editing.blocks[0], confirmedEdge);
});

test("a stored backlog round-trips its blocks in wire order", () => {
  const stored = parseStoredBacklog({
    version: 3,
    goals: [
      { id: "goal-a", state: "needsAction", title: "Alpha", description: "" },
    ],
    blocks: [
      { blocker: "goal-b", blocked: "goal-a" },
      { blocker: "goal-a", blocked: "goal-c" },
    ],
    parents: [],
    tracks: [],
    schedule: [],
    dues: [],
  });
  assert.ok(stored);
  const first = stored.goals[0];
  assert.ok(first);
  assert.equal(first.title, "Alpha");
  assert.deepEqual(stored.blocks, [
    { blocker: "goal-b", blocked: "goal-a" },
    { blocker: "goal-a", blocked: "goal-c" },
  ]);
});

test("a stored backlog without blocks, or with a damaged edge, is rejected", () => {
  assert.equal(
    parseStoredBacklog({
      version: 1,
      goals: [
        { id: "goal-a", state: "needsAction", title: "Alpha", description: "" },
      ],
    }),
    null,
  );
  assert.equal(
    parseStoredBacklog({
      version: 1,
      goals: [
        { id: "goal-a", state: "needsAction", title: "Alpha", description: "" },
      ],
      blocks: [{ blocker: "goal-b", blocked: "goal-a", note: true }],
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
    }),
    null,
  );
  assert.equal(
    parseStoredBacklog({
      version: 1,
      goals: [
        {
          id: "goal-a",
          state: "needsAction",
          title: "Alpha",
          description: "",
          note: true,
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
  assert.equal(
    parseStoredBacklog({
      version: 1,
      goals: [],
      blocks: [
        { blocker: "goal-b", blocked: "goal-a" },
        { blocker: "goal-b", blocked: "goal-a" },
      ],
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
    }),
    null,
  );
});

test("overlay changes only the goal a command touches", () => {
  const goals = new Map<string, GoalRecord>([
    [goalA.id, goalA],
    [goalB.id, goalB],
  ]);
  const visible = overlayGoals(
    goals,
    [],
    [],
    [],
    [],
    [],
    [
      {
        idempotencyKey: "k",
        mutation: {
          kind: "setGoal",
          goal: goalA.id,
          title: "Renamed",
          description: "more",
        },
      },
    ],
  );
  assert.equal(visible.get(goalB.id), goalB);
  const renamed = visible.get(goalA.id);
  assert.notEqual(renamed, goalA);
  assert.equal(renamed?.title, "Renamed");
  assert.equal(renamed?.state, "needsAction");
  assert.equal(goals.get(goalA.id), goalA);
});

test("a new goal starts as needs action and removal drops only that goal", () => {
  const created = applyGoalCommand(new Map(), {
    idempotencyKey: "k",
    mutation: {
      kind: "setGoal",
      goal: goalA.id,
      title: "Alpha",
      description: "",
    },
  });
  assert.equal(created.get(goalA.id)?.state, "needsAction");
  const withState = applyGoalCommand(created, {
    idempotencyKey: "s",
    mutation: { kind: "setState", goal: goalA.id, state: "completed" },
  });
  assert.equal(withState.get(goalA.id)?.state, "completed");
  assert.equal(
    applyGoalCommand(withState, {
      idempotencyKey: "m",
      mutation: { kind: "setState", goal: "missing", state: "cancelled" },
    }),
    withState,
  );
  const removed = applyGoalCommand(withState, {
    idempotencyKey: "r",
    mutation: { kind: "removeGoal", goal: goalA.id },
  });
  assert.equal(removed.has(goalA.id), false);
});

test("taking an acceptance applies the head command and a past receipt does not rewrite a newer snapshot", () => {
  const model: BacklogSync = {
    version: 0,
    goals: new Map(),
    blocks: [],
    parents: [],
    tracks: [],
    schedule: [],
    dues: [],
    pending: [
      {
        idempotencyKey: "k",
        mutation: {
          kind: "setGoal",
          goal: goalA.id,
          title: "Alpha",
          description: "",
        },
      },
    ],
  };
  const taken = takeBacklog(model, 1);
  assert.equal(taken.version, 1);
  assert.equal(taken.pending.length, 0);
  assert.equal(taken.goals.get(goalA.id)?.title, "Alpha");
  const replaced = replaceBacklog(
    {
      version: 4,
      goals: taken.goals,
      blocks: [],
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
      pending: model.pending,
    },
    4,
    taken.goals,
    [],
    [],
    [],
    [],
    [],
  );
  assert.equal(replaced.goals.get(goalA.id), taken.goals.get(goalA.id));
  assert.equal(emptyBacklog().version, 0);
});

test("a matching conditional read is unmodified and a miss keeps the snapshot", () => {
  assert.deepEqual(parseGoalsRead({ unmodified: null, version: 7 }), {
    kind: "unmodified",
    version: 7,
  });
  assert.deepEqual(parseGoalsRead({ version: 8, result: [] }), {
    kind: "snapshot",
    version: 8,
    goals: [],
  });
  assert.equal(parseGoalsRead({ version: 7 }), null);
  assert.equal(parseGoalsRead({ version: -1, result: [] }), null);
  assert.equal(endpoint("", "/rpc"), "/rpc");
  assert.equal(
    endpoint("https://api.example/", "/query"),
    "https://api.example/query",
  );
  assert.equal(parseGoalsRead({ version: 7, unexpected: true }), null);
  assert.throws(() => parseAccepted({ accepted: null, unexpected: true }));
  assert.equal(
    parseGoalList([
      {
        goal: "g",
        state: "needsAction",
        title: "t",
        description: "",
        unexpected: true,
      },
    ]),
    null,
  );
});

test("matching goals, blocks, and parents snapshots replace local state", () => {
  const goals = [
    {
      goal: goalA.id,
      state: goalA.state,
      title: goalA.title,
      description: goalA.description,
    },
  ] as const;
  const blocks = [edge(goalB.id, goalA.id)];
  assert.deepEqual(
    decideBacklogPair({
      localVersion: 3,
      goals: { kind: "snapshot", version: 8, goals },
      blocks: { kind: "snapshot", version: 8, blocks },
      parents: { kind: "snapshot", version: 8, parents: [] },
      tracks: { kind: "snapshot", version: 8, tracks: [] },
      schedule: { kind: "snapshot", version: 8, schedule: [] },
      dues: { kind: "snapshot", version: 8, dues: [] },
    }),
    {
      kind: "replace",
      version: 8,
      goals,
      blocks,
      parents: [],
      tracks: [],
      schedule: [],
      dues: [],
    },
  );
});

test("matching unmodified goals, blocks, and parents keep local state", () => {
  assert.deepEqual(
    decideBacklogPair({
      localVersion: 7,
      goals: { kind: "unmodified", version: 7 },
      blocks: { kind: "unmodified", version: 7 },
      parents: { kind: "unmodified", version: 7 },
      tracks: { kind: "unmodified", version: 7 },
      schedule: { kind: "unmodified", version: 7 },
      dues: { kind: "unmodified", version: 7 },
    }),
    { kind: "keep", version: 7 },
  );
});

test("disagreeing goals and blocks versions ask for a retry", () => {
  assert.deepEqual(
    decideBacklogPair({
      localVersion: 0,
      goals: { kind: "snapshot", version: 8, goals: [] },
      blocks: { kind: "snapshot", version: 9, blocks: [] },
      parents: { kind: "snapshot", version: 8, parents: [] },
      tracks: { kind: "snapshot", version: 8, tracks: [] },
      schedule: { kind: "snapshot", version: 8, schedule: [] },
      dues: { kind: "snapshot", version: 8, dues: [] },
    }),
    { kind: "retry" },
  );
});

test("an unexpected blocks snapshot beside unmodified goals asks for a retry", () => {
  assert.deepEqual(
    decideBacklogPair({
      localVersion: 7,
      goals: { kind: "unmodified", version: 7 },
      blocks: { kind: "snapshot", version: 8, blocks: [] },
      parents: { kind: "unmodified", version: 7 },
      tracks: { kind: "unmodified", version: 7 },
      schedule: { kind: "unmodified", version: 7 },
      dues: { kind: "unmodified", version: 7 },
    }),
    { kind: "retry" },
  );
});

test("unmodified blocks beside a goals snapshot ask for a retry", () => {
  assert.deepEqual(
    decideBacklogPair({
      localVersion: 4,
      goals: { kind: "snapshot", version: 5, goals: [] },
      blocks: { kind: "unmodified", version: 4 },
      parents: { kind: "snapshot", version: 5, parents: [] },
      tracks: { kind: "snapshot", version: 5, tracks: [] },
      schedule: { kind: "snapshot", version: 5, schedule: [] },
      dues: { kind: "snapshot", version: 5, dues: [] },
    }),
    { kind: "retry" },
  );
});

test("an unmodified goals confirmation for the wrong local version fails", () => {
  const decision = decideBacklogPair({
    localVersion: 3,
    goals: { kind: "unmodified", version: 7 },
    blocks: { kind: "unmodified", version: 7 },
    parents: { kind: "unmodified", version: 7 },
    tracks: { kind: "unmodified", version: 7 },
    schedule: { kind: "unmodified", version: 7 },
    dues: { kind: "unmodified", version: 7 },
  });
  assert.equal(decision.kind, "fail");
});

test("decodes a parents query in wire order, and a version match is unmodified", () => {
  assert.deepEqual(parentsQuery(plan, null), {
    plan: { plan, query: "parents" },
  });
  assert.deepEqual(parentsQuery(plan, 7), {
    plan: { plan, query: "parents", version: 7 },
  });
  assert.deepEqual(parseParentsRead({ unmodified: null, version: 7 }), {
    kind: "unmodified",
    version: 7,
  });
  assert.deepEqual(parseParentsRead({ version: 8, result: [] }), {
    kind: "snapshot",
    version: 8,
    parents: [],
  });
  assert.deepEqual(
    parseParentsRead({
      version: 8,
      result: [
        { child: "goal-a", parent: "goal-b" },
        { child: "goal-c", parent: "goal-d" },
      ],
    }),
    {
      kind: "snapshot",
      version: 8,
      parents: [
        { child: "goal-a", parent: "goal-b" },
        { child: "goal-c", parent: "goal-d" },
      ],
    },
  );
});

test("rejects a parents payload that is not a distinct list of links", () => {
  assert.equal(parseParentsRead({ version: -1, result: [] }), null);
  assert.equal(parseParentsRead({ version: 7 }), null);
  assert.equal(parseParentsRead({ version: 7, unexpected: true }), null);
  assert.equal(parseParentsRead({ version: 7, result: null }), null);
  assert.equal(
    parseParentList([{ child: "goal-a", parent: "goal-b", unexpected: true }]),
    null,
  );
  assert.equal(parseParentList([{ child: "goal-a" }]), null);
  assert.equal(
    parseParentList([
      { child: "goal-a", parent: "goal-b" },
      { child: "goal-a", parent: "goal-c" },
    ]),
    null,
  );
});

test("setParent and unsetParent bodies match the live wire", () => {
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "p1",
      version: 3,
      mutation: {
        kind: "setParent",
        link: { child: "goal-a", parent: "goal-b" },
      },
    }),
    {
      plan: {
        plan,
        command: "setParent",
        child: "goal-a",
        parent: "goal-b",
        idempotencyKey: "p1",
        version: 3,
      },
    },
  );
  assert.deepEqual(
    encodeCommand({
      plan,
      idempotencyKey: "p2",
      version: 4,
      mutation: { kind: "unsetParent", goal: "goal-a" },
    }),
    {
      plan: {
        plan,
        command: "unsetParent",
        goal: "goal-a",
        idempotencyKey: "p2",
        version: 4,
      },
    },
  );
});

test("setParent adds the dependency edge and the parent link", () => {
  const model: BacklogSync = {
    version: 2,
    goals: new Map([
      [goalA.id, goalA],
      [goalB.id, goalB],
    ]),
    blocks: [],
    parents: [],
    tracks: [],
    schedule: [],
    dues: [],
    pending: [
      {
        idempotencyKey: "p1",
        mutation: {
          kind: "setParent",
          link: { child: goalA.id, parent: goalB.id },
        },
      },
    ],
  };
  const taken = takeBacklog(model, 3);
  assert.deepEqual(taken.parents, [{ child: goalA.id, parent: goalB.id }]);
  assert.deepEqual(taken.blocks, [edge(goalA.id, goalB.id)]);
  assert.deepEqual(visibleParents(model), [
    { child: goalA.id, parent: goalB.id },
  ]);
});

test("removing a dependency that carried a parent drops that parent link", () => {
  const link: ParentLink = { child: goalA.id, parent: goalB.id };
  const kept = edge("goal-c", "goal-d");
  const model: BacklogSync = {
    version: 4,
    goals: new Map([
      [goalA.id, goalA],
      [goalB.id, goalB],
    ]),
    blocks: [edge(goalA.id, goalB.id), kept],
    parents: [link],
    tracks: [],
    schedule: [],
    dues: [],
    pending: [
      {
        idempotencyKey: "r1",
        mutation: {
          kind: "removeDependencyEdge",
          edge: { blocker: goalA.id, blocked: goalB.id },
        },
      },
    ],
  };
  const taken = takeBacklog(model, 5);
  assert.deepEqual(taken.blocks, [kept]);
  assert.deepEqual(taken.parents, []);
  assert.deepEqual(visibleParents(model), []);
});

test("unsetParent keeps the dependency edge", () => {
  const edgeAB = edge(goalA.id, goalB.id);
  const model: BacklogSync = {
    version: 5,
    goals: new Map([
      [goalA.id, goalA],
      [goalB.id, goalB],
    ]),
    blocks: [edgeAB],
    parents: [{ child: goalA.id, parent: goalB.id }],
    tracks: [],
    schedule: [],
    dues: [],
    pending: [
      {
        idempotencyKey: "u1",
        mutation: { kind: "unsetParent", goal: goalA.id },
      },
    ],
  };
  const taken = takeBacklog(model, 6);
  assert.equal(taken.blocks[0], edgeAB);
  assert.deepEqual(taken.parents, []);
});

test("removing a goal drops parent links that touch it", () => {
  const model: BacklogSync = {
    version: 3,
    goals: new Map([
      [goalA.id, goalA],
      [goalB.id, goalB],
    ]),
    blocks: [edge(goalA.id, goalB.id)],
    parents: [
      { child: goalA.id, parent: goalB.id },
      { child: "goal-c", parent: goalA.id },
    ],
    tracks: [],
    schedule: [],
    dues: [],
    pending: [
      { idempotencyKey: "r", mutation: { kind: "removeGoal", goal: goalA.id } },
    ],
  };
  const taken = takeBacklog(model, 4);
  assert.deepEqual(taken.blocks, []);
  assert.deepEqual(taken.parents, []);
});

test("a stored backlog round-trips its parents", () => {
  const stored = parseStoredBacklog({
    version: 3,
    goals: [
      { id: "goal-a", state: "needsAction", title: "Alpha", description: "" },
    ],
    blocks: [{ blocker: "goal-a", blocked: "goal-b" }],
    parents: [{ child: "goal-a", parent: "goal-b" }],
    tracks: [],
    schedule: [],
    dues: [],
  });
  assert.ok(stored);
  assert.deepEqual(stored.parents, [{ child: "goal-a", parent: "goal-b" }]);
});

test("an unexpected parents snapshot beside unmodified goals asks for a retry", () => {
  assert.deepEqual(
    decideBacklogPair({
      localVersion: 7,
      goals: { kind: "unmodified", version: 7 },
      blocks: { kind: "unmodified", version: 7 },
      parents: { kind: "snapshot", version: 8, parents: [] },
      tracks: { kind: "unmodified", version: 7 },
      schedule: { kind: "unmodified", version: 7 },
      dues: { kind: "unmodified", version: 7 },
    }),
    { kind: "retry" },
  );
});

function edge(blocker: string, blocked: string): DependencyEdge {
  return { blocker, blocked };
}

function findEdge(
  edges: readonly DependencyEdge[],
  blocker: string,
  blocked: string,
): DependencyEdge | undefined {
  return edges.find(
    (item) => item.blocker === blocker && item.blocked === blocked,
  );
}
