import type { GoalState } from "../domain/goals.ts";
import { visibleTracks } from "../protocol/index.ts";
import { defaultCycleInterval } from "./default-cycle.ts";
import {
  addCycle,
  addGoal,
  addRequirement,
  addTrack,
  editGoal,
  enqueuePlanCreation,
  loadPlan,
  removeGoal,
  removeRequirement,
  type Session,
  type SessionSink,
  setGoalState,
  setParent,
  unsetParent,
} from "./session.ts";

export type WorkspaceHandle = {
  createPlan(name: string): void;
  openPlan(plan: string): void;
  addGoal(plan: string, title: string, description: string): void;
  editGoal(
    plan: string,
    goal: string,
    title: string,
    description: string,
  ): void;
  setGoalState(plan: string, goal: string, state: GoalState): void;
  removeGoal(plan: string, goal: string): void;
  addRequirement(plan: string, blocker: string, blocked: string): void;
  removeRequirement(plan: string, blocker: string, blocked: string): void;
  setParent(plan: string, child: string, parent: string): void;
  unsetParent(plan: string, goal: string): void;
  addTrack(plan: string): void;
  addCycle(plan: string, track: string, timeZone: string): void;
};

export class Workspace implements WorkspaceHandle {
  constructor(
    private readonly session: Session,
    private readonly sink: SessionSink,
  ) {}

  createPlan(name: string): void {
    enqueuePlanCreation(this.session, this.sink, name);
  }

  openPlan(plan: string): void {
    void loadPlan(this.session, this.sink, plan);
  }

  addGoal(plan: string, title: string, description: string): void {
    addGoal(this.session, this.sink, plan, title, description);
  }

  editGoal(
    plan: string,
    goal: string,
    title: string,
    description: string,
  ): void {
    editGoal(this.session, this.sink, plan, goal, title, description);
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

  addTrack(plan: string): void {
    const loaded = this.session.loaded;
    if (loaded === null || loaded.plan !== plan) return;
    const track = addTrack(
      this.session,
      this.sink,
      plan,
      visibleTracks(loaded.backlog).length,
    );
    if (track === null) return;
    addCycle(
      this.session,
      this.sink,
      plan,
      track,
      defaultCycleInterval(this.session.account.timeZone),
    );
  }

  addCycle(plan: string, track: string, timeZone: string): void {
    addCycle(
      this.session,
      this.sink,
      plan,
      track,
      defaultCycleInterval(timeZone),
    );
  }
}

export class IdleWorkspace implements WorkspaceHandle {
  createPlan(_name: string): void {}

  openPlan(_plan: string): void {}

  addGoal(_plan: string, _title: string, _description: string): void {}

  editGoal(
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

  addTrack(_plan: string): void {}

  addCycle(_plan: string, _track: string, _timeZone: string): void {}
}
