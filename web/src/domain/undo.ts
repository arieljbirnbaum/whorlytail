import { match } from "ts-pattern";
import type { WorkspaceChange } from "../replica/replica.ts";
import { emptyReview, NEW_GOAL_STATE } from "./applyBacklogCommand.ts";
import {
  dependencyId,
  EMPTY_PLAN_TABLES,
  type PlanTables,
} from "./planTables.ts";
import { type Rows, sameValue } from "./rows.ts";
import type {
  BacklogCommand,
  BacklogStep,
  CycleReview,
  PlanCommand,
  PlanListing,
} from "./types.ts";

export function stepsCommand(steps: readonly BacklogStep[]): BacklogCommand {
  const [only] = steps;
  return only !== undefined && steps.length === 1
    ? only
    : { command: "bulk", commands: [...steps] };
}

function changedRows<Row>(from: Rows<Row>, to: Rows<Row>): readonly Row[] {
  return Object.entries(to)
    .filter(([id, row]) => !sameValue(from[id], row))
    .map(([, row]) => row);
}

function droppedRows<Row>(from: Rows<Row>, to: Rows<Row>): readonly Row[] {
  return Object.entries(from)
    .filter(([id]) => to[id] === undefined)
    .map(([, row]) => row);
}

function trackSteps(from: PlanTables, to: PlanTables): BacklogStep[] {
  const steps: BacklogStep[] = [];
  const order = from.trackOrder.filter((track) =>
    to.trackOrder.includes(track),
  );
  for (const [index, track] of to.trackOrder.entries()) {
    const current = order.indexOf(track);
    if (current === -1) {
      order.splice(index, 0, track);
      steps.push({ command: "addTrack", track, index });
    } else if (current !== index) {
      order.splice(current, 1);
      order.splice(index, 0, track);
      steps.push({ command: "moveTrack", track, index });
    }
  }
  for (const { track, scale } of changedRows(
    from.trackScales,
    to.trackScales,
  )) {
    steps.push({ command: "setTrackScale", track, scale });
  }
  for (const { track } of droppedRows(from.trackScales, to.trackScales)) {
    if (to.trackOrder.includes(track)) {
      steps.push({ command: "unsetTrackScale", track });
    }
  }
  return steps;
}

function cycleSteps(from: PlanTables, to: PlanTables): BacklogStep[] {
  const steps: BacklogStep[] = [];
  for (const { cycle, track, interval } of changedRows(
    from.cycles,
    to.cycles,
  )) {
    const existing = from.cycles[cycle];
    if (existing === undefined) {
      steps.push({ command: "addCycle", cycle, track, interval });
      continue;
    }
    if (existing.track !== track) {
      steps.push({ command: "moveCycle", cycle, track });
    }
    if (!sameValue(existing.interval, interval)) {
      steps.push({ command: "setCycleInterval", cycle, interval });
    }
  }
  return steps;
}

function reviewSteps(
  cycle: string,
  from: CycleReview | undefined,
  to: CycleReview | undefined,
): BacklogStep[] {
  const before = from ?? emptyReview(cycle);
  const after = to ?? emptyReview(cycle);
  const steps: BacklogStep[] = [];
  if (before.outcome !== after.outcome) {
    steps.push({ command: "setCycleOutcome", cycle, outcome: after.outcome });
  }
  const diverges = before.remarks.findIndex(
    (remark, index) => !sameValue(remark, after.remarks[index]),
  );
  const kept = diverges === -1 ? before.remarks.length : diverges;
  for (const remark of before.remarks.slice(kept).toReversed()) {
    steps.push({ command: "removeCycleRemark", cycle, remark });
  }
  for (const remark of after.remarks.slice(kept)) {
    steps.push({ command: "appendCycleRemark", cycle, remark });
  }
  if (before.finished !== after.finished) {
    steps.push({
      command: after.finished ? "finishCycle" : "unfinishCycle",
      cycle,
    });
  }
  return steps;
}

function goalSteps(from: PlanTables, to: PlanTables): BacklogStep[] {
  const steps: BacklogStep[] = [];
  for (const { goal, title, description, state } of changedRows(
    from.goals,
    to.goals,
  )) {
    const existing = from.goals[goal];
    if (
      existing === undefined ||
      existing.title !== title ||
      existing.description !== description
    ) {
      steps.push({ command: "setGoal", goal, title, description });
    }
    if ((existing?.state ?? NEW_GOAL_STATE) !== state) {
      steps.push({ command: "setState", goal, state });
    }
  }
  for (const { goal } of droppedRows(from.goals, to.goals)) {
    steps.push({ command: "removeGoal", goal });
  }
  const survives = (goal: string) => to.goals[goal] !== undefined;
  const removedEdges = droppedRows(from.blocks, to.blocks).filter(
    ({ blocker, blocked }) => survives(blocker) && survives(blocked),
  );
  for (const edge of removedEdges) {
    steps.push({ command: "removeDependencyEdge", edge });
  }
  const removedIds = new Set(removedEdges.map(dependencyId));
  for (const { child, parent } of droppedRows(from.parents, to.parents)) {
    const isRemovedWithEdge = removedIds.has(
      dependencyId({ blocker: child, blocked: parent }),
    );
    if (survives(child) && survives(parent) && !isRemovedWithEdge) {
      steps.push({ command: "unsetParent", goal: child });
    }
  }
  const impliedEdges = new Set<string>();
  for (const { child, parent } of changedRows(from.parents, to.parents)) {
    steps.push({ command: "setParent", child, parent });
    impliedEdges.add(dependencyId({ blocker: child, blocked: parent }));
  }
  for (const edge of changedRows(from.blocks, to.blocks)) {
    if (!impliedEdges.has(dependencyId(edge))) {
      steps.push({ command: "addDependencyEdge", edge });
    }
  }
  return steps;
}

function metadataSteps(from: PlanTables, to: PlanTables): BacklogStep[] {
  const steps: BacklogStep[] = [];
  const survives = (goal: string) => to.goals[goal] !== undefined;
  for (const placement of changedRows(from.schedule, to.schedule)) {
    steps.push({ command: "setSchedule", placement });
  }
  for (const { goal, cycle } of droppedRows(from.schedule, to.schedule)) {
    if (survives(goal) && to.cycles[cycle] !== undefined) {
      steps.push({ command: "unsetSchedule", goal });
    }
  }
  for (const { goal, due } of changedRows(from.dues, to.dues)) {
    steps.push({ command: "setDue", goal, due });
  }
  for (const { goal } of droppedRows(from.dues, to.dues)) {
    if (survives(goal)) {
      steps.push({ command: "unsetDue", goal });
    }
  }
  for (const { goal, outcome } of changedRows(
    from.goalOutcomes,
    to.goalOutcomes,
  )) {
    steps.push({ command: "setGoalOutcome", goal, outcome });
  }
  for (const { goal } of droppedRows(from.goalOutcomes, to.goalOutcomes)) {
    if (survives(goal)) {
      steps.push({ command: "setGoalOutcome", goal, outcome: "" });
    }
  }
  const reviewed = new Set([
    ...Object.keys(from.cycleReviews),
    ...Object.keys(to.cycleReviews),
  ]);
  for (const cycle of reviewed) {
    if (to.cycles[cycle] !== undefined) {
      steps.push(
        ...reviewSteps(cycle, from.cycleReviews[cycle], to.cycleReviews[cycle]),
      );
    }
  }
  return steps;
}

export function transitionSteps(
  from: PlanTables,
  to: PlanTables,
): BacklogStep[] {
  const removedTracks: BacklogStep[] = from.trackOrder
    .filter((track) => !to.trackOrder.includes(track))
    .map((track) => ({ command: "removeTrack", track }));
  const removedCycles: BacklogStep[] = droppedRows(from.cycles, to.cycles).map(
    ({ cycle }) => ({ command: "removeCycle", cycle }),
  );
  return [
    ...removedCycles,
    ...removedTracks,
    ...trackSteps(from, to),
    ...cycleSteps(from, to),
    ...goalSteps(from, to),
    ...metadataSteps(from, to),
  ];
}

export function planChange(
  plan: string,
  steps: readonly BacklogStep[],
): WorkspaceChange {
  return { scope: "plan", plan, command: stepsCommand(steps) };
}

export function plansChange(command: PlanCommand): WorkspaceChange {
  return { scope: "plans", command };
}

export function inversePlanChanges(
  command: PlanCommand,
  before: PlanListing | undefined,
  tables: PlanTables,
): readonly WorkspaceChange[] {
  if (command.command === "createPlan") {
    return [plansChange({ command: "deletePlan", plan: command.plan })];
  }
  if (before === undefined) {
    return [];
  }
  const { plan } = before;
  const timeZoneChange = plansChange(
    before.timeZone === null
      ? { command: "clearPlanTimeZone", plan }
      : { command: "setPlanTimeZone", plan, timeZone: before.timeZone },
  );
  const accentChange = plansChange(
    before.accent === null
      ? { command: "clearPlanAccent", plan }
      : { command: "setPlanAccent", plan, accent: before.accent },
  );
  return match(command)
    .returnType<readonly WorkspaceChange[]>()
    .with({ command: "renamePlan" }, () => [
      plansChange({ command: "renamePlan", plan, name: before.name }),
    ])
    .with(
      { command: "setPlanTimeZone" },
      { command: "clearPlanTimeZone" },
      () => [timeZoneChange],
    )
    .with({ command: "setPlanAccent" }, { command: "clearPlanAccent" }, () => [
      accentChange,
    ])
    .with({ command: "deletePlan" }, () => {
      const contents = transitionSteps(EMPTY_PLAN_TABLES, tables);
      return [
        plansChange({ command: "createPlan", plan, name: before.name }),
        ...(before.timeZone === null ? [] : [timeZoneChange]),
        ...(before.accent === null ? [] : [accentChange]),
        ...(contents.length === 0 ? [] : [planChange(plan, contents)]),
      ];
    })
    .exhaustive();
}
