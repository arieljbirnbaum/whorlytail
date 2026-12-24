import { sameIntervalMinutes } from "../domain/cycle-geometry.ts";
import type { WireDateTime } from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import {
  cycleNotesOf,
  goalOutcomeOf,
  type ReviewPlanNotes,
} from "../domain/review.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { CycleInterval, WireTrackRow } from "../domain/tracks.ts";
import { findCycleTrack } from "../domain/tracks.ts";
import type { UndoStack } from "../domain/undo.ts";
import type { PuntGoalInput, ViewActions } from "./contract.ts";

const COALESCE_MS = 500;

export type UndoSnapshot = {
  readonly goal: (id: string) => GoalRecord | null;
  readonly parentOf: (child: string) => string | null;
  readonly scheduleOf: (goal: string) => string | null;
  readonly dueOf: (goal: string) => WireDateTime | null;
  readonly edgesTouching: (goal: string) => readonly DependencyEdge[];
  readonly notes: () => ReviewPlanNotes;
  readonly tracks: () => readonly WireTrackRow[];
  readonly schedule: () => readonly SchedulePlacement[];
  readonly planName: (plan: string) => string | null;
};

export type UndoHint = (label: string) => void;

/** Wrap workspace mutations so successful local acts land on the undo stack. */
export function wrapViewActionsForUndo(input: {
  readonly actions: ViewActions;
  readonly stack: UndoStack;
  readonly snapshot: UndoSnapshot;
  readonly hint: UndoHint;
}): ViewActions {
  const { actions, stack, snapshot } = input;
  let applyingHistory = false;

  function runHistory(run: () => void): void {
    applyingHistory = true;
    try {
      run();
    } finally {
      applyingHistory = false;
    }
  }

  function push(entry: {
    readonly label: string;
    readonly undo: () => void;
    readonly redo: () => void;
  }): void {
    if (applyingHistory) return;
    stack.push({
      label: entry.label,
      undo: () => {
        runHistory(entry.undo);
      },
      redo: () => {
        runHistory(entry.redo);
      },
    });
  }

  function hint(label: string): void {
    if (applyingHistory) return;
    input.hint(label);
  }

  function pushCoalesced(
    key: string,
    entry: {
      readonly label: string;
      readonly undo: () => void;
      readonly redo: () => void;
    },
  ): void {
    if (applyingHistory) return;
    stack.pushCoalesced({
      key,
      windowMs: COALESCE_MS,
      entry: {
        label: entry.label,
        undo: () => {
          runHistory(entry.undo);
        },
        redo: () => {
          runHistory(entry.redo);
        },
      },
    });
  }

  return {
    logIn: (username, password) => {
      stack.clear();
      actions.logIn(username, password);
    },
    signUp: (signUpInput) => {
      stack.clear();
      actions.signUp(signUpInput);
    },
    logOut: () => {
      stack.clear();
      actions.logOut();
    },
    changePassword: (currentPassword, newPassword) => {
      actions.changePassword(currentPassword, newPassword);
    },
    requestPasswordReset: (username) => {
      actions.requestPasswordReset(username);
    },
    completePasswordReset: (token, newPassword) => {
      actions.completePasswordReset(token, newPassword);
    },
    verifyEmail: (token) => {
      actions.verifyEmail(token);
    },
    requestEmailChange: (email) => {
      actions.requestEmailChange(email);
    },
    createPlan: (name) => {
      stack.clear();
      actions.createPlan(name);
    },
    renamePlan: (plan, name) => {
      const before = snapshot.planName(plan);
      actions.renamePlan(plan, name);
      if (before === null || before === name) return;
      pushCoalesced(`renamePlan:${plan}`, {
        label: "Rename plan",
        undo: () => {
          actions.renamePlan(plan, before);
        },
        redo: () => {
          actions.renamePlan(plan, name);
        },
      });
    },
    openPlan: (plan) => {
      stack.clear();
      actions.openPlan(plan);
    },
    retryLoad: () => {
      actions.retryLoad();
    },
    addGoal: (plan, title, description) => {
      const goal = actions.addGoal(plan, title, description);
      if (goal.length === 0) return goal;
      push({
        label: "Add goal",
        undo: () => {
          actions.removeGoal(plan, goal);
        },
        redo: () => {
          actions.putGoal(plan, goal, title, description);
        },
      });
      return goal;
    },
    editGoal: (plan, goal, title, description) => {
      const prior = snapshot.goal(goal);
      if (prior === null) {
        actions.editGoal(plan, goal, title, description);
        return;
      }
      if (prior.title === title && prior.description === description) return;
      const beforeTitle = prior.title;
      const beforeDescription = prior.description;
      actions.editGoal(plan, goal, title, description);
      pushCoalesced(`editGoal:${plan}:${goal}`, {
        label: "Edit goal",
        undo: () => {
          actions.editGoal(plan, goal, beforeTitle, beforeDescription);
        },
        redo: () => {
          actions.editGoal(plan, goal, title, description);
        },
      });
    },
    putGoal: (plan, goal, title, description) => {
      actions.putGoal(plan, goal, title, description);
    },
    setGoalState: (plan, goal, state) => {
      const prior = snapshot.goal(goal);
      if (prior === null || prior.state === state) {
        actions.setGoalState(plan, goal, state);
        return;
      }
      const before = prior.state;
      actions.setGoalState(plan, goal, state);
      push({
        label: "Set goal state",
        undo: () => {
          actions.setGoalState(plan, goal, before);
        },
        redo: () => {
          actions.setGoalState(plan, goal, state);
        },
      });
    },
    removeGoal: (plan, goal) => {
      const prior = snapshot.goal(goal);
      if (prior === null) {
        actions.removeGoal(plan, goal);
        return;
      }
      const restore = captureGoalGraph(snapshot, prior);
      actions.removeGoal(plan, goal);
      push({
        label: "Remove goal",
        undo: () => {
          restoreGoalGraph(actions, plan, restore);
        },
        redo: () => {
          actions.removeGoal(plan, goal);
        },
      });
      hint(`Deleted "${prior.title}"`);
    },
    addRequirement: (plan, blocker, blocked) => {
      actions.addRequirement(plan, blocker, blocked);
      push({
        label: "Add dependency",
        undo: () => {
          actions.removeRequirement(plan, blocker, blocked);
        },
        redo: () => {
          actions.addRequirement(plan, blocker, blocked);
        },
      });
    },
    removeRequirement: (plan, blocker, blocked) => {
      actions.removeRequirement(plan, blocker, blocked);
      push({
        label: "Remove dependency",
        undo: () => {
          actions.addRequirement(plan, blocker, blocked);
        },
        redo: () => {
          actions.removeRequirement(plan, blocker, blocked);
        },
      });
    },
    setParent: (plan, child, parent) => {
      const before = snapshot.parentOf(child);
      actions.setParent(plan, child, parent);
      push({
        label: "Set parent",
        undo: () => {
          if (before === null) actions.unsetParent(plan, child);
          else actions.setParent(plan, child, before);
        },
        redo: () => {
          actions.setParent(plan, child, parent);
        },
      });
    },
    unsetParent: (plan, goal) => {
      const before = snapshot.parentOf(goal);
      actions.unsetParent(plan, goal);
      if (before === null) return;
      push({
        label: "Unset parent",
        undo: () => {
          actions.setParent(plan, goal, before);
        },
        redo: () => {
          actions.unsetParent(plan, goal);
        },
      });
    },
    setSchedule: (plan, goal, cycle) => {
      const before = snapshot.scheduleOf(goal);
      actions.setSchedule(plan, goal, cycle);
      push({
        label: "Schedule",
        undo: () => {
          if (before === null) actions.unsetSchedule(plan, goal);
          else actions.setSchedule(plan, goal, before);
        },
        redo: () => {
          actions.setSchedule(plan, goal, cycle);
        },
      });
      hint("Scheduled");
    },
    unsetSchedule: (plan, goal) => {
      const before = snapshot.scheduleOf(goal);
      actions.unsetSchedule(plan, goal);
      if (before === null) return;
      push({
        label: "Unschedule",
        undo: () => {
          actions.setSchedule(plan, goal, before);
        },
        redo: () => {
          actions.unsetSchedule(plan, goal);
        },
      });
      hint("Unscheduled");
    },
    setDue: (plan, goal, due) => {
      const before = snapshot.dueOf(goal);
      actions.setDue(plan, goal, due);
      push({
        label: "Set due",
        undo: () => {
          if (before === null) actions.unsetDue(plan, goal);
          else actions.setDue(plan, goal, before);
        },
        redo: () => {
          actions.setDue(plan, goal, due);
        },
      });
    },
    unsetDue: (plan, goal) => {
      const before = snapshot.dueOf(goal);
      actions.unsetDue(plan, goal);
      if (before === null) return;
      push({
        label: "Unset due",
        undo: () => {
          actions.setDue(plan, goal, before);
        },
        redo: () => {
          actions.unsetDue(plan, goal);
        },
      });
    },
    setCycleOutcome: (plan, cycle, outcome) => {
      const before = cycleNotesOf(snapshot.notes(), cycle).outcome;
      if (before === outcome) return;
      actions.setCycleOutcome(plan, cycle, outcome);
      pushCoalesced(`cycleOutcome:${cycle}`, {
        label: "Cycle outcome",
        undo: () => {
          actions.setCycleOutcome(plan, cycle, before);
        },
        redo: () => {
          actions.setCycleOutcome(plan, cycle, outcome);
        },
      });
    },
    setGoalOutcome: (plan, goal, outcome) => {
      const before = goalOutcomeOf(snapshot.notes(), goal);
      if (before === outcome) return;
      actions.setGoalOutcome(plan, goal, outcome);
      pushCoalesced(`goalOutcome:${goal}`, {
        label: "Goal outcome",
        undo: () => {
          actions.setGoalOutcome(plan, goal, before);
        },
        redo: () => {
          actions.setGoalOutcome(plan, goal, outcome);
        },
      });
    },
    appendCycleRemark: (plan, cycle, remark) => {
      const trimmed = remark.text.trim();
      if (trimmed.length === 0) return;
      const stored = { atMs: remark.atMs, text: trimmed };
      actions.appendCycleRemark(plan, cycle, stored);
      push({
        label: "Cycle remark",
        undo: () => {
          actions.removeCycleRemark(plan, cycle, stored);
        },
        redo: () => {
          actions.appendCycleRemark(plan, cycle, stored);
        },
      });
      hint("Cycle remark");
    },
    removeCycleRemark: (plan, cycle, remark) => {
      actions.removeCycleRemark(plan, cycle, remark);
    },
    replaceCycleRemark: (plan, cycle, previous, text) => {
      const trimmed = text.trim();
      if (trimmed.length === 0 || trimmed === previous.text) return;
      const replaced = { atMs: previous.atMs, text: trimmed };
      actions.replaceCycleRemark(plan, cycle, previous, trimmed);
      push({
        label: "Cycle remark",
        undo: () => {
          actions.replaceCycleRemark(plan, cycle, replaced, previous.text);
        },
        redo: () => {
          actions.replaceCycleRemark(plan, cycle, previous, trimmed);
        },
      });
      hint("Cycle remark");
    },
    finishCycle: (plan, cycle) => {
      if (cycleNotesOf(snapshot.notes(), cycle).finished) return;
      actions.finishCycle(plan, cycle);
      push({
        label: "Finish cycle",
        undo: () => {
          actions.unfinishCycle(plan, cycle);
        },
        redo: () => {
          actions.finishCycle(plan, cycle);
        },
      });
    },
    unfinishCycle: (plan, cycle) => {
      actions.unfinishCycle(plan, cycle);
    },
    addTrack: (plan) => {
      const added = actions.addTrack(plan);
      if (added === null) return added;
      const index = snapshot
        .tracks()
        .findIndex((row) => row.track === added.track);
      const restoreIndex = index < 0 ? snapshot.tracks().length : index;
      push({
        label: "Add track",
        undo: () => {
          actions.removeCycle(plan, added.cycle);
          actions.removeTrack(plan, added.track);
        },
        redo: () => {
          actions.putTrack(plan, added.track, restoreIndex);
          actions.putCycle(plan, added.track, added.cycle, added.interval);
        },
      });
      hint("Added track");
      return added;
    },
    putTrack: (plan, track, index) => {
      actions.putTrack(plan, track, index);
    },
    removeTrack: (plan, track) => {
      const rows = snapshot.tracks();
      const index = rows.findIndex((row) => row.track === track);
      const row = index < 0 ? undefined : rows[index];
      const cycles = row === undefined ? [] : [...row.cycles];
      const cycleIds = new Set(cycles.map((item) => item.cycle));
      const occupants = snapshot
        .schedule()
        .filter((item) => cycleIds.has(item.cycle));
      for (const cycle of cycles) {
        actions.removeCycle(plan, cycle.cycle);
      }
      actions.removeTrack(plan, track);
      if (index < 0) return;
      push({
        label: "Remove track",
        undo: () => {
          actions.putTrack(plan, track, index);
          for (const cycle of cycles) {
            actions.putCycle(plan, track, cycle.cycle, cycle.interval);
          }
          for (const item of occupants) {
            actions.setSchedule(plan, item.goal, item.cycle);
          }
        },
        redo: () => {
          for (const cycle of cycles) {
            actions.removeCycle(plan, cycle.cycle);
          }
          actions.removeTrack(plan, track);
        },
      });
      hint("Removed track");
    },
    moveTrack: (plan, track, index) => {
      const before = snapshot.tracks().findIndex((row) => row.track === track);
      actions.moveTrack(plan, track, index);
      if (before < 0 || before === index) return;
      push({
        label: "Move track",
        undo: () => {
          actions.moveTrack(plan, track, before);
        },
        redo: () => {
          actions.moveTrack(plan, track, index);
        },
      });
    },
    addCycle: (plan, track, timeZone) => {
      const cycle = actions.addCycle(plan, track, timeZone);
      if (cycle === null) return cycle;
      const interval = cycleIntervalOnTracks(snapshot.tracks(), cycle);
      if (interval === null) return cycle;
      push({
        label: "Add cycle",
        undo: () => {
          actions.removeCycle(plan, cycle);
        },
        redo: () => {
          actions.putCycle(plan, track, cycle, interval);
        },
      });
      hint("Added cycle");
      return cycle;
    },
    addCycleInterval: (plan, track, interval) => {
      const cycle = actions.addCycleInterval(plan, track, interval);
      if (cycle === null) return cycle;
      push({
        label: "Add cycle",
        undo: () => {
          actions.removeCycle(plan, cycle);
        },
        redo: () => {
          actions.putCycle(plan, track, cycle, interval);
        },
      });
      hint("Added cycle");
      return cycle;
    },
    putCycle: (plan, track, cycle, interval) => {
      actions.putCycle(plan, track, cycle, interval);
    },
    removeCycle: (plan, cycle) => {
      const track = findCycleTrack(snapshot.tracks(), cycle);
      const interval = cycleIntervalOnTracks(snapshot.tracks(), cycle);
      const occupants = snapshot
        .schedule()
        .filter((row) => row.cycle === cycle)
        .map((row) => row.goal);
      actions.removeCycle(plan, cycle);
      if (track === null || interval === null) return;
      push({
        label: "Remove cycle",
        undo: () => {
          actions.putCycle(plan, track, cycle, interval);
          for (const goal of occupants) {
            actions.setSchedule(plan, goal, cycle);
          }
        },
        redo: () => {
          actions.removeCycle(plan, cycle);
        },
      });
      hint("Removed cycle");
    },
    setCycleInterval: (plan, cycle, interval) => {
      const before = cycleIntervalOnTracks(snapshot.tracks(), cycle);
      if (before !== null && sameIntervalMinutes(before, interval)) return;
      actions.setCycleInterval(plan, cycle, interval);
      if (before === null) return;
      push({
        label: "Resize cycle",
        undo: () => {
          actions.setCycleInterval(plan, cycle, before);
        },
        redo: () => {
          actions.setCycleInterval(plan, cycle, interval);
        },
      });
      hint("Resized cycle");
    },
    moveCycle: (plan, cycle, track) => {
      const before = findCycleTrack(snapshot.tracks(), cycle);
      actions.moveCycle(plan, cycle, track);
      if (before === null || before === track) return;
      push({
        label: "Move cycle",
        undo: () => {
          actions.moveCycle(plan, cycle, before);
        },
        redo: () => {
          actions.moveCycle(plan, cycle, track);
        },
      });
    },
    puntGoal: (plan, puntInput) => {
      const prior = snapshot.goal(puntInput.cancelGoal);
      const beforeState: GoalState | null = prior === null ? null : prior.state;
      const beforeSchedule = snapshot.scheduleOf(puntInput.cancelGoal);
      const beforeDue = snapshot.dueOf(puntInput.cancelGoal);
      const deferred = actions.puntGoal(plan, puntInput);
      if (deferred.length === 0) return deferred;
      push({
        label: "Punt",
        undo: () => {
          actions.removeGoal(plan, deferred);
          if (beforeState !== null) {
            actions.setGoalState(plan, puntInput.cancelGoal, beforeState);
          }
          if (beforeSchedule !== null) {
            actions.setSchedule(plan, puntInput.cancelGoal, beforeSchedule);
          }
          if (beforeDue !== null) {
            actions.setDue(plan, puntInput.cancelGoal, beforeDue);
          }
        },
        redo: () => {
          replayPunt(actions, plan, deferred, puntInput);
        },
      });
      hint("Punted");
      return deferred;
    },
  };
}

type GoalGraphSnapshot = {
  readonly goal: GoalRecord;
  readonly parent: string | null;
  readonly schedule: string | null;
  readonly due: WireDateTime | null;
  readonly edges: readonly DependencyEdge[];
};

function captureGoalGraph(
  snapshot: UndoSnapshot,
  goal: GoalRecord,
): GoalGraphSnapshot {
  return {
    goal,
    parent: snapshot.parentOf(goal.id),
    schedule: snapshot.scheduleOf(goal.id),
    due: snapshot.dueOf(goal.id),
    edges: snapshot.edgesTouching(goal.id),
  };
}

function restoreGoalGraph(
  actions: ViewActions,
  plan: string,
  restore: GoalGraphSnapshot,
): void {
  actions.putGoal(
    plan,
    restore.goal.id,
    restore.goal.title,
    restore.goal.description,
  );
  actions.setGoalState(plan, restore.goal.id, restore.goal.state);
  if (restore.parent !== null) {
    actions.setParent(plan, restore.goal.id, restore.parent);
  }
  if (restore.schedule !== null) {
    actions.setSchedule(plan, restore.goal.id, restore.schedule);
  }
  if (restore.due !== null) {
    actions.setDue(plan, restore.goal.id, restore.due);
  }
  for (const edge of restore.edges) {
    actions.addRequirement(plan, edge.blocker, edge.blocked);
  }
}

function replayPunt(
  actions: ViewActions,
  plan: string,
  deferred: string,
  puntInput: PuntGoalInput,
): void {
  actions.putGoal(
    plan,
    deferred,
    puntInput.deferredTitle,
    puntInput.deferredDescription,
  );
  if (puntInput.link !== null) {
    actions.addRequirement(plan, puntInput.link.blocker, deferred);
  }
  if (puntInput.cycle !== null) {
    actions.setSchedule(plan, deferred, puntInput.cycle);
  }
  if (puntInput.due !== null) {
    actions.setDue(plan, deferred, puntInput.due);
  }
  actions.setGoalState(plan, puntInput.cancelGoal, "cancelled");
}

/** Snapshot helpers shared by the Vue model. */
export function undoSnapshotFromMaps(input: {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly parents: readonly ParentLink[];
  readonly blocks: readonly DependencyEdge[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly notes: ReviewPlanNotes;
  readonly tracks: readonly WireTrackRow[];
}): UndoSnapshot {
  return {
    goal: (id) => {
      const found = input.goals.get(id);
      return found === undefined ? null : found;
    },
    parentOf: (child) => {
      const link = input.parents.find((row) => row.child === child);
      return link === undefined ? null : link.parent;
    },
    scheduleOf: (goal) => {
      const row = input.schedule.find((item) => item.goal === goal);
      return row === undefined ? null : row.cycle;
    },
    dueOf: (goal) => {
      const row = input.dues.find((item) => item.goal === goal);
      return row === undefined ? null : row.due;
    },
    edgesTouching: (goal) =>
      input.blocks.filter(
        (edge) => edge.blocker === goal || edge.blocked === goal,
      ),
    notes: () => input.notes,
    tracks: () => input.tracks,
    schedule: () => input.schedule,
    planName: () => null,
  };
}

function cycleIntervalOnTracks(
  tracks: readonly WireTrackRow[],
  cycle: string,
): CycleInterval | null {
  for (const track of tracks) {
    for (const row of track.cycles) {
      if (row.cycle === cycle) return row.interval;
    }
  }
  return null;
}
