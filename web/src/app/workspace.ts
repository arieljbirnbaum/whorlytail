import type { WireDateTime } from "../domain/datetime.ts";
import type { GoalState } from "../domain/goals.ts";
import type { CycleRemark } from "../domain/review.ts";
import type { CycleInterval } from "../domain/tracks.ts";
import { visibleTracks } from "../sync/backlog.ts";
import type { AddedTrack, PuntGoalInput } from "../ui/contract.ts";
import { defaultCycleInterval } from "./default-cycle.ts";
import {
  addCycle,
  addGoal,
  addRequirement,
  addTrack,
  appendCycleRemark,
  editGoal,
  enqueuePlanCreation,
  enqueuePlanRename,
  finishCycle,
  loadPlan,
  moveCycle,
  moveTrack,
  puntGoal,
  putCycle,
  putGoal,
  putTrack,
  removeCycle,
  removeCycleRemark,
  removeGoal,
  removeRequirement,
  removeTrack,
  replaceCycleRemark,
  type Session,
  type SessionSink,
  setCycleInterval,
  setCycleOutcome,
  setDue,
  setGoalOutcome,
  setGoalState,
  setParent,
  setSchedule,
  unfinishCycle,
  unsetDue,
  unsetParent,
  unsetSchedule,
} from "./session.ts";

export type WorkspaceHandle = {
  createPlan(name: string): void;
  renamePlan(plan: string, name: string): void;
  openPlan(plan: string): void;
  addGoal(plan: string, title: string, description: string): string;
  editGoal(
    plan: string,
    goal: string,
    title: string,
    description: string,
  ): void;
  putGoal(plan: string, goal: string, title: string, description: string): void;
  setGoalState(plan: string, goal: string, state: GoalState): void;
  removeGoal(plan: string, goal: string): void;
  addRequirement(plan: string, blocker: string, blocked: string): void;
  removeRequirement(plan: string, blocker: string, blocked: string): void;
  setParent(plan: string, child: string, parent: string): void;
  unsetParent(plan: string, goal: string): void;
  setSchedule(plan: string, goal: string, cycle: string): void;
  unsetSchedule(plan: string, goal: string): void;
  setDue(plan: string, goal: string, due: WireDateTime): void;
  unsetDue(plan: string, goal: string): void;
  setCycleOutcome(plan: string, cycle: string, outcome: string): void;
  setGoalOutcome(plan: string, goal: string, outcome: string): void;
  appendCycleRemark(plan: string, cycle: string, remark: CycleRemark): void;
  removeCycleRemark(plan: string, cycle: string, remark: CycleRemark): void;
  replaceCycleRemark(
    plan: string,
    cycle: string,
    previous: CycleRemark,
    text: string,
  ): void;
  finishCycle(plan: string, cycle: string): void;
  unfinishCycle(plan: string, cycle: string): void;
  addTrack(plan: string): AddedTrack | null;
  putTrack(plan: string, track: string, index: number): void;
  removeTrack(plan: string, track: string): void;
  moveTrack(plan: string, track: string, index: number): void;
  addCycle(plan: string, track: string, timeZone: string): string | null;
  addCycleInterval(
    plan: string,
    track: string,
    interval: CycleInterval,
  ): string | null;
  putCycle(
    plan: string,
    track: string,
    cycle: string,
    interval: CycleInterval,
  ): void;
  removeCycle(plan: string, cycle: string): void;
  setCycleInterval(plan: string, cycle: string, interval: CycleInterval): void;
  moveCycle(plan: string, cycle: string, track: string): void;
  puntGoal(plan: string, input: PuntGoalInput): string;
};

export class Workspace implements WorkspaceHandle {
  constructor(
    private readonly session: Session,
    private readonly sink: SessionSink,
  ) {}

  createPlan(name: string): void {
    enqueuePlanCreation(this.session, this.sink, name);
  }

  renamePlan(plan: string, name: string): void {
    enqueuePlanRename(this.session, this.sink, plan, name);
  }

  openPlan(plan: string): void {
    void loadPlan(this.session, this.sink, plan);
  }

  addGoal(plan: string, title: string, description: string): string {
    return addGoal(this.session, this.sink, plan, title, description);
  }

  editGoal(
    plan: string,
    goal: string,
    title: string,
    description: string,
  ): void {
    editGoal(this.session, this.sink, plan, goal, title, description);
  }

  putGoal(
    plan: string,
    goal: string,
    title: string,
    description: string,
  ): void {
    putGoal(this.session, this.sink, plan, goal, title, description);
  }

  setGoalState(plan: string, goal: string, state: GoalState): void {
    setGoalState(this.session, this.sink, plan, goal, state);
  }

  removeGoal(plan: string, goal: string): void {
    removeGoal(this.session, this.sink, plan, goal);
  }

  addRequirement(plan: string, blocker: string, blocked: string): void {
    addRequirement(this.session, this.sink, plan, blocker, blocked);
  }

  removeRequirement(plan: string, blocker: string, blocked: string): void {
    removeRequirement(this.session, this.sink, plan, blocker, blocked);
  }

  setParent(plan: string, child: string, parent: string): void {
    setParent(this.session, this.sink, plan, child, parent);
  }

  unsetParent(plan: string, goal: string): void {
    unsetParent(this.session, this.sink, plan, goal);
  }

  setSchedule(plan: string, goal: string, cycle: string): void {
    setSchedule(this.session, this.sink, plan, { goal, cycle });
  }

  unsetSchedule(plan: string, goal: string): void {
    unsetSchedule(this.session, this.sink, plan, goal);
  }

  setDue(plan: string, goal: string, due: WireDateTime): void {
    setDue(this.session, this.sink, plan, goal, due);
  }

  unsetDue(plan: string, goal: string): void {
    unsetDue(this.session, this.sink, plan, goal);
  }

  setCycleOutcome(plan: string, cycle: string, outcome: string): void {
    setCycleOutcome(this.session, this.sink, plan, cycle, outcome);
  }

  setGoalOutcome(plan: string, goal: string, outcome: string): void {
    setGoalOutcome(this.session, this.sink, plan, goal, outcome);
  }

  appendCycleRemark(plan: string, cycle: string, remark: CycleRemark): void {
    appendCycleRemark(this.session, this.sink, plan, cycle, remark);
  }

  removeCycleRemark(plan: string, cycle: string, remark: CycleRemark): void {
    removeCycleRemark(this.session, this.sink, plan, cycle, remark);
  }

  replaceCycleRemark(
    plan: string,
    cycle: string,
    previous: CycleRemark,
    text: string,
  ): void {
    replaceCycleRemark(this.session, this.sink, plan, cycle, previous, text);
  }

  finishCycle(plan: string, cycle: string): void {
    finishCycle(this.session, this.sink, plan, cycle);
  }

  unfinishCycle(plan: string, cycle: string): void {
    unfinishCycle(this.session, this.sink, plan, cycle);
  }

  addTrack(plan: string): AddedTrack | null {
    const loaded = this.session.loaded;
    if (loaded === null || loaded.plan !== plan) return null;
    const interval = defaultCycleInterval(
      this.session.account.timeZone,
      Date.now(),
    );
    const track = addTrack(
      this.session,
      this.sink,
      plan,
      visibleTracks(loaded.backlog).length,
    );
    if (track === null) return null;
    const cycle = addCycle(this.session, this.sink, plan, track, interval);
    return { track, cycle, interval };
  }

  putTrack(plan: string, track: string, index: number): void {
    putTrack(this.session, this.sink, plan, track, index);
  }

  removeTrack(plan: string, track: string): void {
    removeTrack(this.session, this.sink, plan, track);
  }

  moveTrack(plan: string, track: string, index: number): void {
    moveTrack(this.session, this.sink, plan, track, index);
  }

  addCycle(plan: string, track: string, timeZone: string): string | null {
    const loaded = this.session.loaded;
    if (loaded === null || loaded.plan !== plan) return null;
    return addCycle(
      this.session,
      this.sink,
      plan,
      track,
      defaultCycleInterval(timeZone, Date.now()),
    );
  }

  addCycleInterval(
    plan: string,
    track: string,
    interval: CycleInterval,
  ): string | null {
    const loaded = this.session.loaded;
    if (loaded === null || loaded.plan !== plan) return null;
    return addCycle(this.session, this.sink, plan, track, interval);
  }

  putCycle(
    plan: string,
    track: string,
    cycle: string,
    interval: CycleInterval,
  ): void {
    putCycle(this.session, this.sink, plan, track, cycle, interval);
  }

  removeCycle(plan: string, cycle: string): void {
    removeCycle(this.session, this.sink, plan, cycle);
  }

  setCycleInterval(plan: string, cycle: string, interval: CycleInterval): void {
    setCycleInterval(this.session, this.sink, plan, cycle, interval);
  }

  moveCycle(plan: string, cycle: string, track: string): void {
    moveCycle(this.session, this.sink, plan, cycle, track);
  }

  puntGoal(plan: string, input: PuntGoalInput): string {
    return puntGoal(this.session, this.sink, plan, input);
  }
}

export class IdleWorkspace implements WorkspaceHandle {
  createPlan(_name: string): void {}

  renamePlan(_plan: string, _name: string): void {}

  openPlan(_plan: string): void {}

  addGoal(_plan: string, _title: string, _description: string): string {
    return "";
  }

  editGoal(
    _plan: string,
    _goal: string,
    _title: string,
    _description: string,
  ): void {}

  putGoal(
    _plan: string,
    _goal: string,
    _title: string,
    _description: string,
  ): void {}

  setGoalState(_plan: string, _goal: string, _state: GoalState): void {}

  removeGoal(_plan: string, _goal: string): void {}

  addRequirement(_plan: string, _blocker: string, _blocked: string): void {}

  removeRequirement(_plan: string, _blocker: string, _blocked: string): void {}

  setParent(_plan: string, _child: string, _parent: string): void {}

  unsetParent(_plan: string, _goal: string): void {}

  setSchedule(_plan: string, _goal: string, _cycle: string): void {}

  unsetSchedule(_plan: string, _goal: string): void {}

  setDue(_plan: string, _goal: string, _due: WireDateTime): void {}

  unsetDue(_plan: string, _goal: string): void {}

  setCycleOutcome(_plan: string, _cycle: string, _outcome: string): void {}

  setGoalOutcome(_plan: string, _goal: string, _outcome: string): void {}

  appendCycleRemark(
    _plan: string,
    _cycle: string,
    _remark: CycleRemark,
  ): void {}

  removeCycleRemark(
    _plan: string,
    _cycle: string,
    _remark: CycleRemark,
  ): void {}

  replaceCycleRemark(
    _plan: string,
    _cycle: string,
    _previous: CycleRemark,
    _text: string,
  ): void {}

  finishCycle(_plan: string, _cycle: string): void {}

  unfinishCycle(_plan: string, _cycle: string): void {}

  addTrack(_plan: string): AddedTrack | null {
    return null;
  }

  putTrack(_plan: string, _track: string, _index: number): void {}

  removeTrack(_plan: string, _track: string): void {}

  moveTrack(_plan: string, _track: string, _index: number): void {}

  addCycle(_plan: string, _track: string, _timeZone: string): string | null {
    return null;
  }

  addCycleInterval(
    _plan: string,
    _track: string,
    _interval: CycleInterval,
  ): string | null {
    return null;
  }

  putCycle(
    _plan: string,
    _track: string,
    _cycle: string,
    _interval: CycleInterval,
  ): void {}

  removeCycle(_plan: string, _cycle: string): void {}

  setCycleInterval(
    _plan: string,
    _cycle: string,
    _interval: CycleInterval,
  ): void {}

  moveCycle(_plan: string, _cycle: string, _track: string): void {}

  puntGoal(_plan: string, _input: PuntGoalInput): string {
    return "";
  }
}
