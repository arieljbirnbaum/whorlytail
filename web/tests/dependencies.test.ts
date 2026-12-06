import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyDependencyCommand,
  type DependencyCommand,
  type DependencyEdge,
  edgesWithoutGoal,
  goalIsBlocked,
  mergeEdges,
} from "../src/dependencies.ts";
import {
  type BacklogModel,
  dropPendingHead,
  emptyBacklog,
  type GoalRecord,
  type GoalState,
  replaceBacklog,
  takeBacklog,
  visibleBlocks,
} from "../src/goals.ts";
import { messageFor } from "../src/messages.ts";
import { parseStoredBacklog } from "../src/persist.ts";
import {
  addDependencyEdgeBody,
  blocksQuery,
  classifyFailure,
  type Failure,
  parseBlockList,
  parseBlocksRead,
  parseGoalList,
  removeDependencyEdgeBody,
} from "../src/protocol.ts";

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

test("decodes a blocks query in wire order, and a version match omits the edges", () => {
  assert.deepEqual(blocksQuery(plan, null), {
    backlog: { plan, query: "blocks" },
  });
  assert.deepEqual(blocksQuery(plan, 7), {
    backlog: { plan, query: "blocks", version: 7 },
  });
  assert.deepEqual(parseBlocksRead({ version: 7 }), {
    version: 7,
    blocks: null,
  });
  assert.deepEqual(parseBlocksRead({ version: 8, result: [] }), {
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
  assert.deepEqual(addDependencyEdgeBody(edgeBody("edge-1", 4)), {
    backlog: {
      plan,
      command: "addDependencyEdge",
      edge: { blocker: "goal-b", blocked: "goal-a" },
      idempotencyKey: "edge-1",
      version: 4,
    },
  });
  assert.deepEqual(removeDependencyEdgeBody(edgeBody("edge-2", 5)), {
    backlog: {
      plan,
      command: "removeDependencyEdge",
      edge: { blocker: "goal-b", blocked: "goal-a" },
      idempotencyKey: "edge-2",
      version: 5,
    },
  });
});

test("a replay after 412 keeps the idempotency key and uses the server version", () => {
  const failure = classifyFailure(
    412,
    { error: { versionMismatch: { version: 7 } } },
    null,
  );
  assert.deepEqual(failure, { kind: "versionMismatch", version: 7 });
  if (failure.kind !== "versionMismatch") return;
  const command: DependencyCommand = {
    kind: "addDependencyEdge",
    idempotencyKey: "edge-1",
    edge: { blocker: "goal-b", blocked: "goal-a" },
  };
  const replay = addDependencyEdgeBody({
    plan,
    edge: command.edge,
    idempotencyKey: command.idempotencyKey,
    version: failure.version,
  });
  assert.deepEqual(replay, {
    backlog: {
      plan,
      command: "addDependencyEdge",
      edge: { blocker: "goal-b", blocked: "goal-a" },
      idempotencyKey: "edge-1",
      version: 7,
    },
  });
});

test("merge keeps an unchanged edge object and drops edges the snapshot left out", () => {
  const kept = edge("goal-b", "goal-a");
  const incomingNew = edge("goal-a", "goal-d");
  const merged = mergeEdges(
    [edge("goal-c", "goal-a"), kept],
    [incomingNew, edge("goal-b", "goal-a")],
  );
  assert.equal(findEdge(merged, "goal-b", "goal-a"), kept);
  assert.equal(findEdge(merged, "goal-a", "goal-d"), incomingNew);
  assert.equal(findEdge(merged, "goal-c", "goal-a"), undefined);
  assert.deepEqual(
    merged.map((item: DependencyEdge) => item.blocker),
    ["goal-a", "goal-b"],
  );
});

test("applying one dependency command twice stores a single edge", () => {
  const add: DependencyCommand = {
    kind: "addDependencyEdge",
    idempotencyKey: "edge-1",
    edge: { blocker: "goal-b", blocked: "goal-a" },
  };
  const once = applyDependencyCommand([], add);
  const twice = applyDependencyCommand(once, add);
  assert.deepEqual(once, [edge("goal-b", "goal-a")]);
  assert.equal(twice, once);
  const remove: DependencyCommand = {
    kind: "removeDependencyEdge",
    idempotencyKey: "edge-2",
    edge: { blocker: "goal-b", blocked: "goal-a" },
  };
  const gone = applyDependencyCommand(twice, remove);
  assert.deepEqual(gone, []);
  assert.equal(applyDependencyCommand(gone, remove), gone);
});

test("an added edge keeps stored objects and sorts by blocker then blocked", () => {
  const kept = edge("goal-b", "goal-a");
  const added = applyDependencyCommand([kept], {
    kind: "addDependencyEdge",
    idempotencyKey: "k",
    edge: { blocker: "goal-a", blocked: "goal-c" },
  });
  assert.equal(added[1], kept);
  assert.deepEqual(added, [edge("goal-a", "goal-c"), kept]);
  const removingOther = applyDependencyCommand(added, {
    kind: "removeDependencyEdge",
    idempotencyKey: "m",
    edge: { blocker: "goal-z", blocked: "goal-y" },
  });
  assert.equal(removingOther, added);
});

test("accepting a dependency stores the edge and leaves the goal map in place", () => {
  const add: DependencyCommand = {
    kind: "addDependencyEdge",
    idempotencyKey: "edge-1",
    edge: { blocker: goalB.id, blocked: goalA.id },
  };
  const model: BacklogModel = {
    version: 4,
    confirmed: new Map([[goalA.id, goalA]]),
    blocks: [],
    pending: [add],
  };
  const taken = takeBacklog(model, 5);
  assert.equal(taken.version, 5);
  assert.deepEqual(taken.pending, []);
  assert.equal(taken.confirmed, model.confirmed);
  assert.deepEqual(taken.blocks, [edge(goalB.id, goalA.id)]);
  assert.deepEqual(emptyBacklog().blocks, []);
  assert.deepEqual(emptyBacklog().pending, []);

  const kept = edge("goal-c", "goal-a");
  const removed = takeBacklog(
    {
      version: 5,
      confirmed: model.confirmed,
      blocks: [edge(goalB.id, goalA.id), kept],
      pending: [
        {
          kind: "removeDependencyEdge",
          idempotencyKey: "edge-2",
          edge: { blocker: goalB.id, blocked: goalA.id },
        },
      ],
    },
    6,
  );
  assert.equal(removed.confirmed, model.confirmed);
  assert.deepEqual(removed.blocks, [kept]);
  assert.equal(removed.blocks[0], kept);
});

test("a stale replacement keeps the pending dependency and its idempotency key", () => {
  const failure = classifyFailure(
    412,
    { error: { versionMismatch: { version: 7 } } },
    null,
  );
  assert.deepEqual(failure, { kind: "versionMismatch", version: 7 });
  if (failure.kind !== "versionMismatch") return;
  const kept = edge("goal-b", "goal-a");
  const command: DependencyCommand = {
    kind: "addDependencyEdge",
    idempotencyKey: "edge-1",
    edge: { blocker: "goal-c", blocked: "goal-a" },
  };
  const added = edge("goal-a", "goal-d");
  const replaced = replaceBacklog(
    {
      version: 4,
      confirmed: new Map([[goalA.id, goalA]]),
      blocks: [kept],
      pending: [command],
    },
    failure.version,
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
  );
  assert.equal(replaced.version, 7);
  assert.equal(replaced.pending[0], command);
  assert.equal(replaced.confirmed.get(goalA.id), goalA);
  assert.equal(findEdge(replaced.blocks, "goal-b", "goal-a"), kept);
  assert.equal(findEdge(replaced.blocks, "goal-a", "goal-d"), added);
  assert.deepEqual(
    addDependencyEdgeBody({
      plan,
      edge: command.edge,
      idempotencyKey: command.idempotencyKey,
      version: replaced.version,
    }),
    {
      backlog: {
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
    kind: "removeDependencyEdge",
    idempotencyKey: "edge-8",
    edge: { blocker: "goal-b", blocked: "goal-a" },
  };
  const dropped = dropPendingHead({
    version: 4,
    confirmed: new Map([[goalA.id, goalA]]),
    blocks,
    pending: [
      {
        kind: "addDependencyEdge",
        idempotencyKey: "edge-9",
        edge: { blocker: "goal-a", blocked: "goal-b" },
      },
      second,
    ],
  });
  assert.equal(dropped.version, 4);
  assert.equal(dropped.blocks, blocks);
  assert.equal(dropped.confirmed.get(goalA.id), goalA);
  assert.deepEqual(dropped.pending, [second]);
});

test("removing a goal drops edges that touch it, and changing state leaves those edges", () => {
  const blocks = [edge("goal-b", "goal-a"), edge("goal-a", "goal-c")];
  assert.equal(edgesWithoutGoal(blocks, "goal-z"), blocks);
  assert.deepEqual(edgesWithoutGoal(blocks, goalA.id), []);
  const removed = takeBacklog(
    {
      version: 3,
      confirmed: new Map([
        [goalA.id, goalA],
        [goalB.id, goalB],
      ]),
      blocks,
      pending: [{ kind: "removeGoal", idempotencyKey: "r", goal: goalA.id }],
    },
    4,
  );
  assert.equal(removed.confirmed.has(goalA.id), false);
  assert.equal(removed.confirmed.get(goalB.id), goalB);
  assert.deepEqual(removed.blocks, []);

  const stated = takeBacklog(
    {
      version: 4,
      confirmed: new Map([[goalA.id, goalA]]),
      blocks,
      pending: [
        {
          kind: "setState",
          idempotencyKey: "s",
          goal: goalA.id,
          state: "completed",
        },
      ],
    },
    5,
  );
  assert.equal(stated.blocks, blocks);
  assert.equal(stated.confirmed.get(goalA.id)?.state, "completed");
});

test("pending dependency edits show on top of the confirmed edges", () => {
  const kept = edge("goal-b", "goal-d");
  const idle: BacklogModel = {
    version: 1,
    confirmed: new Map([[goalA.id, goalA]]),
    blocks: [kept],
    pending: [
      {
        kind: "setGoal",
        idempotencyKey: "s",
        goal: goalA.id,
        title: "Renamed",
        description: "",
      },
      {
        kind: "setState",
        idempotencyKey: "t",
        goal: goalA.id,
        state: "completed",
      },
    ],
  };
  assert.equal(visibleBlocks(idle), idle.blocks);

  const confirmedEdge = edge("goal-b", "goal-a");
  const editing: BacklogModel = {
    version: 2,
    confirmed: new Map([
      [goalA.id, goalA],
      [goalB.id, goalB],
    ]),
    blocks: [confirmedEdge],
    pending: [
      {
        kind: "removeDependencyEdge",
        idempotencyKey: "r",
        edge: { blocker: "goal-b", blocked: "goal-a" },
      },
      {
        kind: "addDependencyEdge",
        idempotencyKey: "a",
        edge: { blocker: "goal-c", blocked: "goal-a" },
      },
      { kind: "removeGoal", idempotencyKey: "g", goal: "goal-a" },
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
    }),
    null,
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

test("a needs-action or in-progress requirement blocks the dependent goal", () => {
  const edges = [edge("goal-b", "goal-a"), edge("goal-c", "goal-a")];
  assert.equal(
    goalIsBlocked(
      "goal-a",
      edges,
      stateMap([
        ["goal-a", "needsAction"],
        ["goal-b", "needsAction"],
        ["goal-c", "cancelled"],
      ]),
    ),
    true,
  );
  assert.equal(
    goalIsBlocked(
      "goal-a",
      [edge("goal-b", "goal-a")],
      stateMap([
        ["goal-a", "needsAction"],
        ["goal-b", "inProgress"],
      ]),
    ),
    true,
  );
});

test("a completed requirement leaves the goal unblocked", () => {
  const edges = [edge("goal-b", "goal-a")];
  assert.equal(
    goalIsBlocked(
      "goal-a",
      edges,
      stateMap([
        ["goal-a", "needsAction"],
        ["goal-b", "completed"],
      ]),
    ),
    false,
  );
  assert.deepEqual(edges, [edge("goal-b", "goal-a")]);
});

test("a cancelled requirement leaves the goal unblocked", () => {
  const edges = [edge("goal-b", "goal-a"), edge("goal-c", "goal-a")];
  assert.equal(
    goalIsBlocked(
      "goal-a",
      edges,
      stateMap([
        ["goal-a", "inProgress"],
        ["goal-b", "cancelled"],
        ["goal-c", "completed"],
      ]),
    ),
    false,
  );
});

test("a requirement missing from the goal map blocks the dependent goal", () => {
  assert.equal(
    goalIsBlocked(
      "goal-a",
      [edge("goal-b", "goal-a")],
      stateMap([["goal-a", "needsAction"]]),
    ),
    true,
  );
});

test("the dependent goal is the blocked end of the edge", () => {
  const edges = [edge("goal-b", "goal-a")];
  const open = stateMap([
    ["goal-a", "needsAction"],
    ["goal-b", "needsAction"],
  ]);
  assert.equal(goalIsBlocked("goal-a", edges, open), true);
  assert.equal(goalIsBlocked("goal-b", edges, open), false);
});

test("a goal with no requirements is unblocked", () => {
  assert.equal(
    goalIsBlocked("goal-a", [], stateMap([["goal-a", "needsAction"]])),
    false,
  );
  assert.equal(
    goalIsBlocked(
      "goal-z",
      [edge("goal-b", "goal-a")],
      stateMap([
        ["goal-a", "needsAction"],
        ["goal-b", "needsAction"],
      ]),
    ),
    false,
  );
});

test("a finished goal with an unfinished requirement is blocked", () => {
  assert.equal(
    goalIsBlocked(
      "goal-a",
      [edge("goal-b", "goal-a")],
      stateMap([
        ["goal-a", "completed"],
        ["goal-b", "needsAction"],
      ]),
    ),
    true,
  );
  assert.equal(
    goalIsBlocked(
      "goal-a",
      [edge("goal-b", "goal-a")],
      stateMap([
        ["goal-a", "cancelled"],
        ["goal-b", "inProgress"],
      ]),
    ),
    true,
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

function edgeBody(idempotencyKey: string, version: number) {
  return {
    plan,
    edge: { blocker: "goal-b", blocked: "goal-a" },
    idempotencyKey,
    version,
  };
}

function stateMap(
  entries: readonly (readonly [string, GoalState])[],
): ReadonlyMap<string, GoalState> {
  return new Map(entries);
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
