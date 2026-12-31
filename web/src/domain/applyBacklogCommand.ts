import { match } from "ts-pattern";
import type { Rejection } from "../protocol/client.ts";
import type { CycleId, GoalId, TrackId } from "./ids.ts";
import {
  dependencyId,
  type PlacedCycle,
  type PlanTables,
} from "./planTables.ts";
import { rowsWhere, sameValue, withoutRow, withRow } from "./rows.ts";
import { firstUnknownZone, instantMs } from "./time.ts";
import type {
  BacklogCommand,
  BacklogStep,
  CycleInterval,
  CycleReview,
  DateTime,
  DependencyEdge,
  GoalState,
  ParentEdge,
} from "./types.ts";

type CommandFailure = Extract<
  Rejection,
  { readonly commandFailed: unknown }
>["commandFailed"];

type WithoutIndex<Failure> = Failure extends CommandFailure
  ? Omit<Failure, "index">
  : never;

/** Refusals a step can raise inside a bulk, where they gain an index. */
type StepRefusal = WithoutIndex<
  Exclude<CommandFailure, { readonly nestedBulk: unknown }>
>;

type BacklogEdit = Extract<
  BacklogStep,
  {
    readonly command:
      | "setGoal"
      | "removeGoal"
      | "addDependencyEdge"
      | "removeDependencyEdge"
      | "setParent"
      | "unsetParent"
      | "setState";
  }
>;

type PlanStep = Exclude<BacklogStep, BacklogEdit>;

type GraphRefusal = Extract<Rejection, { readonly dependencyCycle: unknown }>;

export type Applied<Refusal> =
  | { readonly kind: "applied"; readonly tables: PlanTables }
  | { readonly kind: "rejected"; readonly rejection: Refusal };

export const NEW_GOAL_STATE: GoalState = "needsAction";

export function emptyReview(cycle: CycleId): CycleReview {
  return { cycle, outcome: "", remarks: [], finished: false };
}

function applied(tables: PlanTables): Applied<never> {
  return { kind: "applied", tables };
}

function rejected<Refusal>(rejection: Refusal): Applied<Refusal> {
  return { kind: "rejected", rejection };
}

function edgeOfParent(parent: ParentEdge): DependencyEdge {
  return { blocker: parent.child, blocked: parent.parent };
}

type Graph = ReadonlyMap<GoalId, readonly DependencyEdge[]>;

function inIdOrder(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/** Edges by blocker. The server visits goals in id order, and reports what it meets first. */
function graphOf(tables: PlanTables): Graph {
  const edges = Object.values(tables.blocks).sort(
    (left, right) =>
      inIdOrder(left.blocker, right.blocker) ||
      inIdOrder(left.blocked, right.blocked),
  );
  const graph = new Map<GoalId, DependencyEdge[]>();
  for (const edge of edges) {
    const known = graph.get(edge.blocker);
    if (known === undefined) {
      graph.set(edge.blocker, [edge]);
    } else {
      known.push(edge);
    }
  }
  return graph;
}

/** The path that `edge` would close, ending with `edge` itself. */
function cycleWitness(
  graph: Graph,
  edge: DependencyEdge,
): DependencyEdge[] | null {
  if (edge.blocker === edge.blocked) {
    return [edge];
  }
  const visited = new Set<GoalId>([edge.blocked]);
  const queue: { readonly goal: GoalId; readonly path: DependencyEdge[] }[] = [
    { goal: edge.blocked, path: [] },
  ];
  for (const { goal, path } of queue) {
    for (const next of graph.get(goal) ?? []) {
      if (next.blocked === edge.blocker) {
        return [...path, next, edge];
      }
      if (!visited.has(next.blocked)) {
        visited.add(next.blocked);
        queue.push({ goal: next.blocked, path: [...path, next] });
      }
    }
  }
  return null;
}

function newEdgeRefusal(
  tables: PlanTables,
  edge: DependencyEdge,
): StepRefusal | GraphRefusal | null {
  const missing = [edge.blocker, edge.blocked].find(
    (goal) => tables.goals[goal] === undefined,
  );
  if (missing !== undefined) {
    return { goalNotFound: missing };
  }
  const witness = cycleWitness(graphOf(tables), edge);
  return witness === null ? null : { dependencyCycle: witness };
}

function withBlock(tables: PlanTables, edge: DependencyEdge): PlanTables {
  return {
    ...tables,
    blocks: withRow(tables.blocks, dependencyId(edge), edge),
  };
}

/** Writes an edit without checking the graph or the rows that name its goal. */
function writeEdit(
  tables: PlanTables,
  edit: BacklogEdit,
): Applied<StepRefusal> {
  return match(edit)
    .returnType<Applied<StepRefusal>>()
    .with({ command: "setGoal" }, ({ goal, title, description }) =>
      applied({
        ...tables,
        goals: withRow(tables.goals, goal, {
          goal,
          title,
          description,
          state: tables.goals[goal]?.state ?? NEW_GOAL_STATE,
        }),
      }),
    )
    .with({ command: "removeGoal" }, ({ goal }) =>
      applied({
        ...tables,
        goals: withoutRow(tables.goals, goal),
        blocks: rowsWhere(
          tables.blocks,
          (edge) => edge.blocker !== goal && edge.blocked !== goal,
        ),
        parents: rowsWhere(
          tables.parents,
          (parent) => parent.child !== goal && parent.parent !== goal,
        ),
      }),
    )
    .with({ command: "addDependencyEdge" }, ({ edge }) =>
      applied(withBlock(tables, edge)),
    )
    .with({ command: "removeDependencyEdge" }, ({ edge }) =>
      applied({
        ...tables,
        blocks: withoutRow(tables.blocks, dependencyId(edge)),
        parents: rowsWhere(
          tables.parents,
          (parent) =>
            parent.child !== edge.blocker || parent.parent !== edge.blocked,
        ),
      }),
    )
    .with({ command: "setParent" }, ({ child, parent }) =>
      applied({
        ...withBlock(tables, edgeOfParent({ child, parent })),
        parents: withRow(tables.parents, child, { child, parent }),
      }),
    )
    .with({ command: "unsetParent" }, ({ goal }) =>
      applied({ ...tables, parents: withoutRow(tables.parents, goal) }),
    )
    .with({ command: "setState" }, ({ goal, state }) => {
      const existing = tables.goals[goal];
      return existing === undefined
        ? rejected({ goalNotFound: goal })
        : applied({
            ...tables,
            goals: withRow(tables.goals, goal, { ...existing, state }),
          });
    })
    .exhaustive();
}

function withoutRowsOfMissingGoals(tables: PlanTables): PlanTables {
  const exists = ({ goal }: { readonly goal: GoalId }) =>
    tables.goals[goal] !== undefined;
  return {
    ...tables,
    schedule: rowsWhere(tables.schedule, exists),
    dues: rowsWhere(tables.dues, exists),
    goalOutcomes: rowsWhere(tables.goalOutcomes, exists),
  };
}

function edgeAddedBy(edit: BacklogEdit): DependencyEdge | null {
  return match(edit)
    .returnType<DependencyEdge | null>()
    .with({ command: "addDependencyEdge" }, ({ edge }) => edge)
    .with({ command: "setParent" }, edgeOfParent)
    .otherwise(() => null);
}

function applyEdit(
  tables: PlanTables,
  edit: BacklogEdit,
): Applied<StepRefusal | GraphRefusal> {
  const edge = edgeAddedBy(edit);
  const refusal = edge === null ? null : newEdgeRefusal(tables, edge);
  if (refusal !== null) {
    return rejected(refusal);
  }
  const written = writeEdit(tables, edit);
  return written.kind === "rejected"
    ? written
    : applied(withoutRowsOfMissingGoals(written.tables));
}

function insertTrack(
  tables: PlanTables,
  order: readonly TrackId[],
  track: TrackId,
  index: number,
): Applied<StepRefusal> {
  return index < 0 || index > order.length
    ? rejected({ trackIndexInvalid: index })
    : applied({ ...tables, trackOrder: order.toSpliced(index, 0, track) });
}

function intervalsOverlap(left: CycleInterval, right: CycleInterval): boolean {
  return (
    instantMs(left.startTime) < instantMs(right.endTime) &&
    instantMs(right.startTime) < instantMs(left.endTime)
  );
}

function placeCycle(
  tables: PlanTables,
  placed: PlacedCycle,
): Applied<StepRefusal> {
  const { cycle, interval, track } = placed;
  const existing = Object.values(tables.cycles).find(
    (other) =>
      other.cycle !== cycle &&
      other.track === track &&
      intervalsOverlap(interval, other.interval),
  );
  return existing === undefined
    ? applied({ ...tables, cycles: withRow(tables.cycles, cycle, placed) })
    : rejected({
        cycleOverlap: {
          track,
          existing: { cycle: existing.cycle, interval: existing.interval },
          attempted: { cycle, interval },
        },
      });
}

function isValidInterval(interval: CycleInterval): boolean {
  return instantMs(interval.startTime) < instantMs(interval.endTime);
}

function reviewCycle(
  tables: PlanTables,
  cycle: CycleId,
  update: (review: CycleReview) => CycleReview,
): PlanTables {
  const review = update(tables.cycleReviews[cycle] ?? emptyReview(cycle));
  const isEmpty =
    review.outcome === "" && review.remarks.length === 0 && !review.finished;
  return {
    ...tables,
    cycleReviews: isEmpty
      ? withoutRow(tables.cycleReviews, cycle)
      : withRow(tables.cycleReviews, cycle, review),
  };
}

function reviewExistingCycle(
  tables: PlanTables,
  cycle: CycleId,
  update: (review: CycleReview) => CycleReview,
): Applied<StepRefusal> {
  return tables.cycles[cycle] === undefined
    ? rejected({ cycleNotFound: cycle })
    : applied(reviewCycle(tables, cycle, update));
}

function zoneRefusal(dates: readonly DateTime[]): StepRefusal | null {
  const zone = firstUnknownZone(dates);
  return zone === null ? null : { timeZoneInvalid: zone };
}

function applyPlanStep(
  tables: PlanTables,
  step: PlanStep,
): Applied<StepRefusal> {
  return match(step)
    .returnType<Applied<StepRefusal>>()
    .with({ command: "addTrack" }, ({ track, index }) =>
      tables.trackOrder.includes(track)
        ? rejected({ trackIndexInvalid: index })
        : insertTrack(tables, tables.trackOrder, track, index),
    )
    .with({ command: "removeTrack" }, ({ track }) =>
      Object.values(tables.cycles).some((cycle) => cycle.track === track)
        ? rejected({ trackNotEmpty: track })
        : applied({
            ...tables,
            trackOrder: tables.trackOrder.filter((other) => other !== track),
            trackScales: withoutRow(tables.trackScales, track),
          }),
    )
    .with({ command: "setTrackScale" }, ({ track, scale }) =>
      tables.trackOrder.includes(track)
        ? applied({
            ...tables,
            trackScales: withRow(tables.trackScales, track, { track, scale }),
          })
        : rejected({ trackNotFound: track }),
    )
    .with({ command: "unsetTrackScale" }, ({ track }) =>
      applied({
        ...tables,
        trackScales: withoutRow(tables.trackScales, track),
      }),
    )
    .with({ command: "moveTrack" }, ({ track, index }) =>
      tables.trackOrder.includes(track)
        ? insertTrack(
            tables,
            tables.trackOrder.filter((other) => other !== track),
            track,
            index,
          )
        : rejected({ trackNotFound: track }),
    )
    .with({ command: "addCycle" }, ({ cycle, track, interval }) => {
      const unknownZone = zoneRefusal([interval.startTime, interval.endTime]);
      if (unknownZone !== null) {
        return rejected(unknownZone);
      }
      if (!tables.trackOrder.includes(track)) {
        return rejected({ trackNotFound: track });
      }
      if (!isValidInterval(interval)) {
        return rejected({ cycleIntervalInvalid: interval });
      }
      return tables.cycles[cycle] === undefined
        ? placeCycle(tables, { cycle, interval, track })
        : rejected({ cycleAlreadyExists: cycle });
    })
    .with({ command: "removeCycle" }, ({ cycle }) =>
      applied({
        ...tables,
        cycles: withoutRow(tables.cycles, cycle),
        schedule: rowsWhere(
          tables.schedule,
          (placement) => placement.cycle !== cycle,
        ),
        cycleReviews: withoutRow(tables.cycleReviews, cycle),
      }),
    )
    .with({ command: "setCycleInterval" }, ({ cycle, interval }) => {
      const unknownZone = zoneRefusal([interval.startTime, interval.endTime]);
      if (unknownZone !== null) {
        return rejected(unknownZone);
      }
      const existing = tables.cycles[cycle];
      if (existing === undefined) {
        return rejected({ cycleNotFound: cycle });
      }
      return isValidInterval(interval)
        ? placeCycle(tables, { ...existing, interval })
        : rejected({ cycleIntervalInvalid: interval });
    })
    .with({ command: "moveCycle" }, ({ cycle, track }) => {
      const existing = tables.cycles[cycle];
      if (existing === undefined) {
        return rejected({ cycleNotFound: cycle });
      }
      if (!tables.trackOrder.includes(track)) {
        return rejected({ trackNotFound: track });
      }
      return existing.track === track
        ? applied(tables)
        : placeCycle(
            { ...tables, cycles: withoutRow(tables.cycles, cycle) },
            { ...existing, track },
          );
    })
    .with({ command: "setSchedule" }, ({ placement }) => {
      if (tables.goals[placement.goal] === undefined) {
        return rejected({ goalNotFound: placement.goal });
      }
      return tables.cycles[placement.cycle] === undefined
        ? rejected({ cycleNotFound: placement.cycle })
        : applied({
            ...tables,
            schedule: withRow(tables.schedule, placement.goal, placement),
          });
    })
    .with({ command: "unsetSchedule" }, ({ goal }) =>
      applied({ ...tables, schedule: withoutRow(tables.schedule, goal) }),
    )
    .with({ command: "setDue" }, ({ goal, due }) => {
      const unknownZone = zoneRefusal([due]);
      if (unknownZone !== null) {
        return rejected(unknownZone);
      }
      return tables.goals[goal] === undefined
        ? rejected({ goalNotFound: goal })
        : applied({
            ...tables,
            dues: withRow(tables.dues, goal, { goal, due }),
          });
    })
    .with({ command: "unsetDue" }, ({ goal }) =>
      applied({ ...tables, dues: withoutRow(tables.dues, goal) }),
    )
    .with({ command: "setGoalOutcome" }, ({ goal, outcome }) => {
      if (tables.goals[goal] === undefined) {
        return rejected({ goalNotFound: goal });
      }
      return applied({
        ...tables,
        goalOutcomes:
          outcome === ""
            ? withoutRow(tables.goalOutcomes, goal)
            : withRow(tables.goalOutcomes, goal, { goal, outcome }),
      });
    })
    .with({ command: "setCycleOutcome" }, ({ cycle, outcome }) =>
      reviewExistingCycle(tables, cycle, (review) => ({ ...review, outcome })),
    )
    .with({ command: "appendCycleRemark" }, ({ cycle, remark }) =>
      reviewExistingCycle(tables, cycle, (review) => ({
        ...review,
        remarks: [...review.remarks, remark],
      })),
    )
    .with({ command: "removeCycleRemark" }, ({ cycle, remark }) =>
      applied(
        reviewCycle(tables, cycle, (review) => {
          const last = review.remarks.findLastIndex((other) =>
            sameValue(other, remark),
          );
          return last === -1
            ? review
            : { ...review, remarks: review.remarks.toSpliced(last, 1) };
        }),
      ),
    )
    .with({ command: "finishCycle" }, ({ cycle }) =>
      reviewExistingCycle(tables, cycle, (review) => ({
        ...review,
        finished: true,
      })),
    )
    .with({ command: "unfinishCycle" }, ({ cycle }) =>
      applied(
        reviewCycle(tables, cycle, (review) => ({
          ...review,
          finished: false,
        })),
      ),
    )
    .exhaustive();
}

function invalidGraph(tables: PlanTables): Rejection | null {
  const graph = graphOf(tables);
  const edges = [...graph.values()].flat();
  const missing = edges
    .flatMap(({ blocker, blocked }) => [blocker, blocked])
    .find((goal) => tables.goals[goal] === undefined);
  if (missing !== undefined) {
    return { invalidBacklog: { unknownGoal: missing } };
  }
  for (const edge of edges) {
    const witness = cycleWitness(graph, edge);
    if (witness !== null) {
      return { invalidBacklog: { dependencyCycle: witness } };
    }
  }
  return null;
}

function isBacklogEdit(step: BacklogStep): step is BacklogEdit {
  return match(step)
    .with(
      { command: "setGoal" },
      { command: "removeGoal" },
      { command: "addDependencyEdge" },
      { command: "removeDependencyEdge" },
      { command: "setParent" },
      { command: "unsetParent" },
      { command: "setState" },
      () => true,
    )
    .otherwise(() => false);
}

function stepFailure(index: number, refusal: StepRefusal): Applied<Rejection> {
  const commandFailed: CommandFailure = { index, ...refusal };
  return rejected({ commandFailed });
}

/** Inside a run, an edge may come before its goals and a loop may be undone later. */
function applyRun(
  tables: PlanTables,
  edits: readonly BacklogEdit[],
  firstIndex: number,
): Applied<Rejection> {
  if (edits.length === 0) {
    return applied(tables);
  }
  let current = tables;
  for (const [offset, edit] of edits.entries()) {
    const written = writeEdit(current, edit);
    if (written.kind === "rejected") {
      return stepFailure(firstIndex + offset, written.rejection);
    }
    current = written.tables;
  }
  const invalid = invalidGraph(current);
  return invalid === null
    ? applied(withoutRowsOfMissingGoals(current))
    : rejected(invalid);
}

/**
 * The server numbers a run's edits from the step that ends the run, or from 0
 * when the bulk ends it, so a reported index can be off. This gives the same one.
 */
function applyBulk(
  tables: PlanTables,
  steps: readonly BacklogStep[],
): Applied<Rejection> {
  let current = tables;
  let run: BacklogEdit[] = [];
  for (const [index, step] of steps.entries()) {
    if (isBacklogEdit(step)) {
      run.push(step);
      continue;
    }
    const edited = applyRun(current, run, index);
    if (edited.kind === "rejected") {
      return edited;
    }
    const next = applyPlanStep(edited.tables, step);
    if (next.kind === "rejected") {
      return stepFailure(index, next.rejection);
    }
    current = next.tables;
    run = [];
  }
  return applyRun(current, run, 0);
}

/** Mirrors `applyBacklogCommand` in the Haskell server. */
export function applyBacklogCommand(
  tables: PlanTables,
  command: BacklogCommand,
): Applied<Rejection> {
  if (command.command === "bulk") {
    return applyBulk(tables, command.commands);
  }
  return isBacklogEdit(command)
    ? applyEdit(tables, command)
    : applyPlanStep(tables, command);
}
