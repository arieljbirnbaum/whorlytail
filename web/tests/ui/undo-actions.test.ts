import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultCycleInterval } from "../../src/app/default-cycle.ts";
import {
  resolveInstantMs,
  wallDateTimeFromMs,
} from "../../src/domain/datetime.ts";
import type { GoalRecord } from "../../src/domain/goals.ts";
import {
  cycleNotesOf,
  emptyReviewPlanNotes,
  type ReviewPlanNotes,
  replaceRemarkInList,
  withAppendedRemark,
} from "../../src/domain/review.ts";
import type { SchedulePlacement } from "../../src/domain/schedule.ts";
import type { CycleInterval, WireTrackRow } from "../../src/domain/tracks.ts";
import { UndoStack } from "../../src/domain/undo.ts";
import type { ViewActions } from "../../src/ui/contract.ts";
import { wrapViewActionsForUndo } from "../../src/ui/undo-actions.ts";

const plan = "plan-1";
const zone = "Europe/Berlin";
const interval = defaultCycleInterval(
  zone,
  Date.parse("2026-12-16T12:00:00.000Z"),
);

type Memory = {
  tracks: WireTrackRow[];
  schedule: SchedulePlacement[];
  goals: Map<string, GoalRecord>;
  notes: ReviewPlanNotes;
  nextId: number;
};

function createMemory(): Memory {
  return {
    tracks: [],
    schedule: [],
    goals: new Map(),
    notes: emptyReviewPlanNotes(),
    nextId: 1,
  };
}

function nextUri(memory: Memory, kind: string): string {
  const id = `${kind}-${String(memory.nextId)}`;
  memory.nextId += 1;
  return id;
}

function replaceTrack(
  memory: Memory,
  track: string,
  update: (row: WireTrackRow) => WireTrackRow,
): void {
  memory.tracks = memory.tracks.map((row) =>
    row.track === track ? update(row) : row,
  );
}

function memoryActions(memory: Memory): ViewActions {
  return {
    logIn: () => {},
    signUp: () => {},
    logOut: () => {},
    changePassword: () => {},
    requestPasswordReset: () => {},
    completePasswordReset: () => {},
    verifyEmail: () => {},
    requestEmailChange: () => {},
    createPlan: () => {},
    renamePlan: () => {},
    openPlan: () => {},
    retryLoad: () => {},
    addGoal: (_plan, title, description) => {
      const id = nextUri(memory, "goal");
      memory.goals.set(id, {
        id,
        state: "needsAction",
        title,
        description,
      });
      return id;
    },
    editGoal: () => {},
    putGoal: (_plan, goal, title, description) => {
      memory.goals.set(goal, {
        id: goal,
        state: "needsAction",
        title,
        description,
      });
    },
    setGoalState: () => {},
    removeGoal: () => {},
    addRequirement: () => {},
    removeRequirement: () => {},
    setParent: () => {},
    unsetParent: () => {},
    setSchedule: (_plan, goal, cycle) => {
      memory.schedule = [
        ...memory.schedule.filter((row) => row.goal !== goal),
        { goal, cycle },
      ];
    },
    unsetSchedule: (_plan, goal) => {
      memory.schedule = memory.schedule.filter((row) => row.goal !== goal);
    },
    setDue: () => {},
    unsetDue: () => {},
    setCycleOutcome: () => {},
    setGoalOutcome: () => {},
    appendCycleRemark: (_plan, cycle, remark) => {
      memory.notes = withAppendedRemark(memory.notes, cycle, remark);
    },
    removeCycleRemark: (_plan, cycle, remark) => {
      const prior = cycleNotesOf(memory.notes, cycle);
      const cycles = new Map(memory.notes.cycles);
      cycles.set(cycle, {
        outcome: prior.outcome,
        remarks: prior.remarks.filter(
          (row) => row.atMs !== remark.atMs || row.text !== remark.text,
        ),
        finished: prior.finished,
      });
      memory.notes = { cycles, goalOutcomes: memory.notes.goalOutcomes };
    },
    replaceCycleRemark: (_plan, cycle, previous, text) => {
      const remarks = cycleNotesOf(memory.notes, cycle).remarks;
      const next = replaceRemarkInList({ remarks, previous, text });
      if (next === null) return;
      const prior = cycleNotesOf(memory.notes, cycle);
      const cycles = new Map(memory.notes.cycles);
      cycles.set(cycle, {
        outcome: prior.outcome,
        remarks: next,
        finished: prior.finished,
      });
      memory.notes = { cycles, goalOutcomes: memory.notes.goalOutcomes };
    },
    finishCycle: () => {},
    unfinishCycle: () => {},
    addTrack: () => {
      const track = nextUri(memory, "track");
      const cycle = nextUri(memory, "cycle");
      memory.tracks = [
        ...memory.tracks,
        { track, cycles: [{ cycle, interval }] },
      ];
      return { track, cycle, interval };
    },
    putTrack: (_plan, track, index) => {
      const existing = memory.tracks.find((row) => row.track === track);
      const row = existing === undefined ? { track, cycles: [] } : existing;
      const without = memory.tracks.filter((item) => item.track !== track);
      const next = without.slice();
      next.splice(index, 0, row);
      memory.tracks = next;
    },
    removeTrack: (_plan, track) => {
      memory.tracks = memory.tracks.filter((row) => row.track !== track);
    },
    moveTrack: () => {},
    addCycle: (_plan, track) => {
      const cycle = nextUri(memory, "cycle");
      replaceTrack(memory, track, (row) => ({
        track: row.track,
        cycles: [...row.cycles, { cycle, interval }],
      }));
      return cycle;
    },
    addCycleInterval: (_plan, track, nextInterval) => {
      const cycle = nextUri(memory, "cycle");
      replaceTrack(memory, track, (row) => ({
        track: row.track,
        cycles: [...row.cycles, { cycle, interval: nextInterval }],
      }));
      return cycle;
    },
    putCycle: (_plan, track, cycle, nextInterval) => {
      const owner = memory.tracks.find((row) =>
        row.cycles.some((item) => item.cycle === cycle),
      );
      if (owner === undefined) {
        replaceTrack(memory, track, (row) => ({
          track: row.track,
          cycles: [...row.cycles, { cycle, interval: nextInterval }],
        }));
        return;
      }
      replaceTrack(memory, owner.track, (row) => ({
        track: row.track,
        cycles: row.cycles.map((item) =>
          item.cycle === cycle ? { cycle, interval: nextInterval } : item,
        ),
      }));
    },
    removeCycle: (_plan, cycle) => {
      memory.tracks = memory.tracks.map((row) => ({
        track: row.track,
        cycles: row.cycles.filter((item) => item.cycle !== cycle),
      }));
      memory.schedule = memory.schedule.filter((row) => row.cycle !== cycle);
    },
    setCycleInterval: (_plan, cycle, nextInterval) => {
      memory.tracks = memory.tracks.map((row) => ({
        track: row.track,
        cycles: row.cycles.map((item) =>
          item.cycle === cycle ? { cycle, interval: nextInterval } : item,
        ),
      }));
    },
    moveCycle: (_plan, cycle, track) => {
      let moved: {
        readonly cycle: string;
        readonly interval: CycleInterval;
      } | null = null;
      memory.tracks = memory.tracks.map((row) => {
        const found = row.cycles.find((item) => item.cycle === cycle);
        if (found !== undefined) moved = found;
        return {
          track: row.track,
          cycles: row.cycles.filter((item) => item.cycle !== cycle),
        };
      });
      if (moved === null) return;
      const placed = moved;
      replaceTrack(memory, track, (row) => ({
        track: row.track,
        cycles: [...row.cycles, placed],
      }));
    },
    puntGoal: () => "",
  };
}

function wrapMemory(memory: Memory): {
  readonly actions: ViewActions;
  readonly stack: UndoStack;
  readonly hints: string[];
} {
  const stack = new UndoStack();
  const hints: string[] = [];
  const actions = wrapViewActionsForUndo({
    actions: memoryActions(memory),
    stack,
    snapshot: {
      goal: (id) => {
        const found = memory.goals.get(id);
        return found === undefined ? null : found;
      },
      parentOf: () => null,
      scheduleOf: (goal) => {
        const row = memory.schedule.find((item) => item.goal === goal);
        return row === undefined ? null : row.cycle;
      },
      dueOf: () => null,
      edgesTouching: () => [],
      notes: () => memory.notes,
      tracks: () => memory.tracks,
      schedule: () => memory.schedule,
      planName: () => "Home",
    },
    hint: (label) => {
      hints.push(label);
    },
  });
  return { actions, stack, hints };
}

function seedCycleRemarks(
  memory: Memory,
  cycle: string,
  remarks: readonly { readonly atMs: number; readonly text: string }[],
): void {
  for (const remark of remarks) {
    memory.notes = withAppendedRemark(memory.notes, cycle, remark);
  }
}

function remarkTexts(memory: Memory, cycle: string): readonly string[] {
  return cycleNotesOf(memory.notes, cycle).remarks.map((row) => row.text);
}

test("replaceCycleRemark undo and redo keep timestamp and order", () => {
  const memory = createMemory();
  const { actions, stack } = wrapMemory(memory);
  const cycle = "cycle-1";
  seedCycleRemarks(memory, cycle, [
    { atMs: 10, text: "first" },
    { atMs: 20, text: "second" },
    { atMs: 30, text: "third" },
  ]);
  actions.replaceCycleRemark(
    plan,
    cycle,
    { atMs: 20, text: "second" },
    "revised",
  );
  assert.deepEqual(remarkTexts(memory, cycle), ["first", "revised", "third"]);
  assert.deepEqual(cycleNotesOf(memory.notes, cycle).remarks[1], {
    atMs: 20,
    text: "revised",
  });
  stack.undo();
  assert.deepEqual(remarkTexts(memory, cycle), ["first", "second", "third"]);
  stack.redo();
  assert.deepEqual(remarkTexts(memory, cycle), ["first", "revised", "third"]);
});

test("addTrack undo removes the created track and cycle, redo restores them", () => {
  const memory = createMemory();
  const { actions, stack, hints } = wrapMemory(memory);
  const added = actions.addTrack(plan);
  assert.notEqual(added, null);
  if (added === null) return;
  assert.deepEqual(hints, ["Added track"]);
  assert.equal(memory.tracks.length, 1);
  assert.equal(stack.canUndo(), true);
  stack.undo();
  assert.equal(memory.tracks.length, 0);
  stack.redo();
  assert.equal(memory.tracks.length, 1);
  assert.equal(memory.tracks[0]?.track, added.track);
  assert.equal(memory.tracks[0]?.cycles[0]?.cycle, added.cycle);
});

test("addCycleInterval undo removes the cycle and redo restores it", () => {
  const memory = createMemory();
  const { actions, stack } = wrapMemory(memory);
  const added = actions.addTrack(plan);
  assert.notEqual(added, null);
  if (added === null) return;
  stack.clear();
  const cycle = actions.addCycleInterval(plan, added.track, interval);
  assert.notEqual(cycle, null);
  if (cycle === null) return;
  assert.equal(memory.tracks[0]?.cycles.length, 2);
  stack.undo();
  assert.equal(memory.tracks[0]?.cycles.length, 1);
  stack.redo();
  assert.equal(
    memory.tracks[0]?.cycles.some((row) => row.cycle === cycle),
    true,
  );
});

test("removeCycle undo restores the cycle and its occupants", () => {
  const memory = createMemory();
  const { actions, stack, hints } = wrapMemory(memory);
  const added = actions.addTrack(plan);
  assert.notEqual(added, null);
  if (added === null) return;
  const goal = actions.addGoal(plan, "Ship notes", "");
  actions.setSchedule(plan, goal, added.cycle);
  stack.clear();
  hints.length = 0;
  actions.removeCycle(plan, added.cycle);
  assert.deepEqual(hints, ["Removed cycle"]);
  assert.equal(memory.tracks[0]?.cycles.length, 0);
  assert.equal(memory.schedule.length, 0);
  stack.undo();
  assert.equal(memory.tracks[0]?.cycles[0]?.cycle, added.cycle);
  assert.deepEqual(memory.schedule, [{ goal, cycle: added.cycle }]);
});

test("setCycleInterval ignores an unchanged interval", () => {
  const memory = createMemory();
  const { actions, stack, hints } = wrapMemory(memory);
  const first = actions.addTrack(plan);
  assert.notEqual(first, null);
  if (first === null) return;
  stack.clear();
  hints.length = 0;
  actions.setCycleInterval(plan, first.cycle, first.interval);
  assert.deepEqual(hints, []);
  assert.equal(stack.canUndo(), false);
  const startMs = resolveInstantMs(first.interval.startTime);
  const endMs = resolveInstantMs(first.interval.endTime);
  assert.notEqual(startMs, null);
  assert.notEqual(endMs, null);
  if (startMs === null || endMs === null) return;
  const startWall = wallDateTimeFromMs(startMs, zone);
  const endWall = wallDateTimeFromMs(endMs, zone);
  assert.notEqual(startWall, null);
  assert.notEqual(endWall, null);
  if (startWall === null || endWall === null) return;
  actions.setCycleInterval(plan, first.cycle, {
    startTime: startWall,
    endTime: endWall,
  });
  assert.deepEqual(hints, []);
  assert.equal(stack.canUndo(), false);
});

test("removeTrack undoes cycles and the track together", () => {
  const memory = createMemory();
  const { actions, stack, hints } = wrapMemory(memory);
  const first = actions.addTrack(plan);
  assert.notEqual(first, null);
  if (first === null) return;
  const goal = actions.addGoal(plan, "Ship notes", "");
  actions.setSchedule(plan, goal, first.cycle);
  stack.clear();
  hints.length = 0;
  actions.removeTrack(plan, first.track);
  assert.equal(memory.tracks.length, 0);
  assert.equal(memory.schedule.length, 0);
  assert.deepEqual(hints, ["Removed track"]);
  assert.equal(stack.canUndo(), true);
  stack.undo();
  assert.equal(memory.tracks[0]?.track, first.track);
  assert.equal(memory.tracks[0]?.cycles[0]?.cycle, first.cycle);
  assert.deepEqual(memory.schedule, [{ goal, cycle: first.cycle }]);
});

test("setCycleInterval and moveCycle undo restore the prior placement", () => {
  const memory = createMemory();
  const { actions, stack, hints } = wrapMemory(memory);
  const first = actions.addTrack(plan);
  const second = actions.addTrack(plan);
  assert.notEqual(first, null);
  assert.notEqual(second, null);
  if (first === null || second === null) return;
  stack.clear();
  hints.length = 0;
  const later = defaultCycleInterval(
    zone,
    Date.parse("2026-12-23T12:00:00.000Z"),
  );
  actions.setCycleInterval(plan, first.cycle, later);
  assert.deepEqual(hints, ["Resized cycle"]);
  assert.deepEqual(memory.tracks[0]?.cycles[0]?.interval, later);
  stack.undo();
  assert.deepEqual(memory.tracks[0]?.cycles[0]?.interval, first.interval);
  stack.redo();
  actions.moveCycle(plan, first.cycle, second.track);
  assert.equal(
    memory.tracks[0]?.cycles.some((row) => row.cycle === first.cycle),
    false,
  );
  stack.undo();
  assert.equal(
    memory.tracks[0]?.cycles.some((row) => row.cycle === first.cycle),
    true,
  );
});

test("undo and redo do not push extra history entries", () => {
  const memory = createMemory();
  const { actions, stack } = wrapMemory(memory);
  actions.addTrack(plan);
  assert.equal(stack.canUndo(), true);
  stack.undo();
  assert.equal(stack.canUndo(), false);
  assert.equal(stack.canRedo(), true);
  stack.redo();
  assert.equal(stack.canUndo(), true);
  assert.equal(stack.canRedo(), false);
});
