import type { WireDateTime } from "../domain/datetime.ts";
import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord, GoalState } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { PlanRecord } from "../domain/plans.ts";
import type { CycleRemark, ReviewPlanNotes } from "../domain/review.ts";
import type { DueRow, SchedulePlacement } from "../domain/schedule.ts";
import type { CycleInterval, WireTrackRow } from "../domain/tracks.ts";
import type { CalendarBoard } from "./calendar-live.ts";

export type PuntGoalInput = {
  readonly deferredTitle: string;
  readonly deferredDescription: string;
  readonly link: {
    readonly kind: "dependency";
    readonly blocker: string;
  } | null;
  readonly cycle: string | null;
  readonly due: WireDateTime | null;
  readonly cancelGoal: string;
};

export type SignUpInput = {
  readonly invite: string;
  readonly username: string;
  readonly password: string;
  readonly timeZone: string;
};

/** Session / workspace callbacks. Presentation never talks to protocol directly. */
export type ViewActions = {
  logIn(username: string, password: string): void;
  signUp(input: SignUpInput): void;
  logOut(): void;
  changePassword(currentPassword: string, newPassword: string): void;
  requestPasswordReset(username: string): void;
  completePasswordReset(token: string, newPassword: string): void;
  verifyEmail(token: string): void;
  requestEmailChange(email: string): void;
  createPlan(name: string): void;
  renamePlan(plan: string, name: string): void;
  openPlan(plan: string): void;
  retryLoad(): void;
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

export type AddedTrack = {
  readonly track: string;
  readonly cycle: string;
  readonly interval: CycleInterval;
};

export type NoticeTone = "error" | "info" | "clear";

export type PlanPhase = "saving" | "loading" | "ready";

/** Imperative facade ClientApp already speaks. Implemented by writing the UI model. */
export type View = {
  bind(actions: ViewActions): void;
  setMode(mode: "boot" | "auth" | "workspace"): void;
  setRetryVisible(visible: boolean): void;
  setNotice(text: string, tone: NoticeTone): void;
  setWho(username: string | null): void;
  setVerifiedEmail(email: string | null): void;
  clearAuthFields(): void;
  clearUndoHistory(): void;
  setPlansVersion(version: number): void;
  setBacklogVersion(version: number | null): void;
  setQueuedWrites(count: number): void;
  setQueuedGoals(goals: ReadonlySet<string>): void;
  paintPlans(plans: readonly PlanRecord[], openPlan: string | null): void;
  showPlan(plan: PlanRecord | null, phase: PlanPhase): void;
  paintCalendarBoards(boards: readonly CalendarBoard[]): void;
  paintGoals(
    goals: ReadonlyMap<string, GoalRecord>,
    blocks: readonly DependencyEdge[],
    parents: readonly ParentLink[],
    tracks: readonly WireTrackRow[],
    schedule: readonly SchedulePlacement[],
    dues: readonly DueRow[],
    notes: ReviewPlanNotes,
    timeZone: string | null,
  ): void;
};
