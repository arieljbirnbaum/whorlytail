import { describe, expect, test } from "vitest";
import { applyBacklogCommand } from "../../src/domain/applyBacklogCommand.ts";
import {
  EMPTY_PLAN_TABLES,
  type PlanTables,
  snapshotFromTables,
  tablesFromSnapshot,
} from "../../src/domain/planTables.ts";
import type {
  BacklogCommand,
  BacklogStep,
  CycleInterval,
} from "../../src/domain/types.ts";

function hours(start: number, end: number): CycleInterval {
  const at = (hour: number) => ({
    fixed: {
      instant: new Date(Date.UTC(2026, 0, 1, hour)).toISOString(),
      timeZone: "UTC",
    },
  });
  return { startTime: at(start), endTime: at(end) };
}

function goal(name: string): BacklogStep {
  return { command: "setGoal", goal: name, title: name, description: "" };
}

function apply(
  tables: PlanTables,
  ...commands: readonly BacklogCommand[]
): PlanTables {
  return commands.reduce((current, command) => {
    const result = applyBacklogCommand(current, command);
    if (result.kind === "rejected") {
      throw new Error(JSON.stringify(result.rejection));
    }
    return result.tables;
  }, tables);
}

function rejection(tables: PlanTables, command: BacklogCommand): unknown {
  const result = applyBacklogCommand(tables, command);
  return result.kind === "rejected" ? result.rejection : null;
}

const plan = apply(
  EMPTY_PLAN_TABLES,
  goal("a"),
  goal("b"),
  goal("c"),
  { command: "addDependencyEdge", edge: { blocker: "a", blocked: "b" } },
  { command: "addTrack", track: "days", index: 0 },
  { command: "addTrack", track: "weeks", index: 0 },
  { command: "addCycle", cycle: "one", track: "days", interval: hours(0, 4) },
  { command: "addCycle", cycle: "two", track: "days", interval: hours(4, 8) },
  { command: "setSchedule", placement: { goal: "a", cycle: "one" } },
);

test("a snapshot survives the trip through the tables", () => {
  const snapshot = snapshotFromTables(plan);
  expect(snapshot.tracks.map(({ track }) => track)).toEqual(["weeks", "days"]);
  expect(snapshotFromTables(tablesFromSnapshot(snapshot))).toEqual(snapshot);
});

describe("goals", () => {
  test("editing a goal keeps its state", () => {
    const edited = apply(
      plan,
      { command: "setState", goal: "a", state: "completed" },
      { command: "setGoal", goal: "a", title: "A", description: "x" },
    );
    expect(edited.goals.a).toEqual({
      goal: "a",
      title: "A",
      description: "x",
      state: "completed",
    });
  });

  test("removing a goal removes every row about it", () => {
    const removed = apply(plan, { command: "removeGoal", goal: "a" });
    expect(removed.blocks).toEqual({});
    expect(removed.schedule).toEqual({});
  });

  test("a missing goal is refused", () => {
    expect(
      rejection(plan, { command: "setState", goal: "x", state: "completed" }),
    ).toEqual({ goalNotFound: "x" });
  });
});

describe("dependencies", () => {
  test("a loop is refused with its whole path", () => {
    const chain = apply(plan, {
      command: "addDependencyEdge",
      edge: { blocker: "b", blocked: "c" },
    });
    expect(
      rejection(chain, {
        command: "addDependencyEdge",
        edge: { blocker: "c", blocked: "a" },
      }),
    ).toEqual({
      dependencyCycle: [
        { blocker: "a", blocked: "b" },
        { blocker: "b", blocked: "c" },
        { blocker: "c", blocked: "a" },
      ],
    });
  });

  test("a parent waits on its child until the edge is removed", () => {
    const nested = apply(plan, {
      command: "setParent",
      child: "c",
      parent: "a",
    });
    expect(Object.values(nested.blocks)).toContainEqual({
      blocker: "c",
      blocked: "a",
    });
    const unset = apply(nested, { command: "unsetParent", goal: "c" });
    expect(unset.parents).toEqual({});
    expect(unset.blocks).toEqual(nested.blocks);
    const unlinked = apply(nested, {
      command: "removeDependencyEdge",
      edge: { blocker: "c", blocked: "a" },
    });
    expect(unlinked.parents).toEqual({});
  });
});

describe("tracks and cycles", () => {
  test("track positions are checked", () => {
    expect(
      rejection(plan, { command: "addTrack", track: "days", index: 0 }),
    ).toEqual({ trackIndexInvalid: 0 });
    expect(
      rejection(plan, { command: "moveTrack", track: "days", index: 2 }),
    ).toEqual({ trackIndexInvalid: 2 });
    expect(
      apply(plan, { command: "moveTrack", track: "days", index: 0 }).trackOrder,
    ).toEqual(["days", "weeks"]);
    expect(rejection(plan, { command: "removeTrack", track: "days" })).toEqual({
      trackNotEmpty: "days",
    });
  });

  test("cycles may touch but not overlap", () => {
    expect(
      rejection(plan, {
        command: "setCycleInterval",
        cycle: "two",
        interval: hours(3, 8),
      }),
    ).toEqual({
      cycleOverlap: {
        track: "days",
        existing: { cycle: "one", interval: hours(0, 4) },
        attempted: { cycle: "two", interval: hours(3, 8) },
      },
    });
    expect(
      rejection(plan, {
        command: "addCycle",
        cycle: "three",
        track: "days",
        interval: hours(9, 9),
      }),
    ).toEqual({ cycleIntervalInvalid: hours(9, 9) });
  });

  test("a moved cycle leaves its old track", () => {
    const moved = apply(plan, {
      command: "moveCycle",
      cycle: "one",
      track: "weeks",
    });
    expect(moved.cycles.one?.track).toBe("weeks");
    expect(Object.keys(moved.cycles)).toEqual(["two", "one"]);
  });

  test("a review that says nothing is not stored", () => {
    const finished = apply(plan, { command: "finishCycle", cycle: "one" });
    expect(finished.cycleReviews.one?.finished).toBe(true);
    expect(
      apply(finished, { command: "unfinishCycle", cycle: "one" }).cycleReviews,
    ).toEqual({});
  });
});

describe("bulk", () => {
  test("an edge may come before the goals it joins", () => {
    const result = apply(EMPTY_PLAN_TABLES, {
      command: "bulk",
      commands: [
        { command: "addDependencyEdge", edge: { blocker: "x", blocked: "y" } },
        goal("x"),
        goal("y"),
      ],
    });
    expect(Object.keys(result.blocks)).toEqual(["x->y"]);
  });

  test("a run of edits must hold together before any other step", () => {
    expect(
      rejection(EMPTY_PLAN_TABLES, {
        command: "bulk",
        commands: [
          {
            command: "addDependencyEdge",
            edge: { blocker: "x", blocked: "y" },
          },
          { command: "addTrack", track: "t", index: 0 },
          goal("x"),
          goal("y"),
        ],
      }),
    ).toEqual({ invalidBacklog: { unknownGoal: "x" } });
  });

  test("a refused step names its position and changes nothing", () => {
    expect(
      rejection(plan, {
        command: "bulk",
        commands: [goal("d"), { command: "removeTrack", track: "days" }],
      }),
    ).toEqual({ commandFailed: { index: 1, trackNotEmpty: "days" } });
  });
});
