import { match } from "ts-pattern";
import type { Rejection } from "../protocol/client.ts";
import type { CycleId, GoalId, TrackId } from "./ids.ts";
import {
  dependencyId,
  type PlacedCycle,
  type PlanTables,
} from "./planTables.ts";
import { rowsWhere, sameValue, withoutRow, withRow } from "./rows.ts";
import { instantMs } from "./time.ts";
import type {
  BacklogCommand,
  BacklogStep,
  CycleInterval,
  CycleReview,
  DependencyEdge,
  Goal,
  ParentEdge,
} from "./types.ts";

type CommandFailure = Extract<
  Rejection,
  { readonly commandFailed: unknown }
>["commandFailed"];

/** Refusals a step can raise inside a bulk, where they gain an index. */
type StepRefusal =
  | { readonly goalNotFound: GoalId }
  | { readonly trackNotFound: TrackId }
  | { readonly cycleNotFound: CycleId }
  | { readonly cycleIntervalInvalid: CycleInterval }
  | { readonly cycleAlreadyExists: CycleId }
  | { readonly trackIndexInvalid: number }
  | { readonly trackNotEmpty: TrackId }
  | Extract<Rejection, { readonly cycleOverlap: unknown }>;

type GraphRefusal = Extract<Rejection, { readonly dependencyCycle: unknown }>;

export type Applied<Refusal> =
  | { readonly kind: "applied"; readonly tables: PlanTables }
  | { readonly kind: "rejected"; readonly rejection: Refusal };

function applied(tables: PlanTables): Applied<never> {
  return { kind: "applied", tables };
}

function rejected<Refusal>(rejection: Refusal): Applied<Refusal> {
  return { kind: "rejected", rejection };
}

function edgeOfParent(parent: ParentEdge): DependencyEdge {
  return { blocker: parent.child, blocked: parent.parent };
}

/** The path that `edge` would close, ending with `edge` itself. */
function cycleWitness(
  tables: PlanTables,
  edge: DependencyEdge,
): DependencyEdge[] | null {
  if (edge.blocker === edge.blocked) {
    return [edge];
  }
  const edges = Object.values(tables.blocks);
  const visited = new Set<GoalId>([edge.blocked]);
  const queue: { readonly goal: GoalId; readonly path: DependencyEdge[] }[] = [
    { goal: edge.blocked, path: [] },
  ];
  for (const { goal, path } of queue) {
    for (const next of edges) {
      if (next.blocker !== goal) {
        continue;
      }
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

function withBlock(tables: PlanTables, edge: DependencyEdge): PlanTables {
  return {
    ...tables,
    blocks: withRow(tables.blocks, dependencyId(edge), edge),
  };
}

function withParent(tables: PlanTables, parent: ParentEdge): PlanTables {
  return {
    ...tables,
    parents: withRow(tables.parents, parent.child, parent),
  };
}

function addEdge(
  tables: PlanTables,
  edge: DependencyEdge,
): Applied<StepRefusal | GraphRefusal> {
  for (const goal of [edge.blocker, edge.blocked]) {
    if (tables.goals[goal] === undefined) {
      return rejected({ goalNotFound: goal });
    }
  }
  const witness = cycleWitness(tables, edge);
  return witness === null
    ? applied(withBlock(tables, edge))
    : rejected({ dependencyCycle: witness });
}

function removeEdge(tables: PlanTables, edge: DependencyEdge): PlanTables {
  return {
    ...tables,
    blocks: withoutRow(tables.blocks, dependencyId(edge)),
    parents: rowsWhere(
      tables.parents,
      (parent) =>
        parent.child !== edge.blocker || parent.parent !== edge.blocked,
    ),
  };
}

function removeGoal(tables: PlanTables, goal: GoalId): PlanTables {
  return {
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
    schedule: withoutRow(tables.schedule, goal),
    dues: withoutRow(tables.dues, goal),
    goalOutcomes: withoutRow(tables.goalOutcomes, goal),
  };
}

function updateGoal(
  tables: PlanTables,
  goal: GoalId,
  update: (existing: Goal) => Goal,
): Applied<StepRefusal> {
  const existing = tables.goals[goal];
  return existing === undefined
    ? rejected({ goalNotFound: goal })
    : applied({
        ...tables,
        goals: withRow(tables.goals, goal, update(existing)),
      });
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
  const review = update(
    tables.cycleReviews[cycle] ?? {
      cycle,
      outcome: "",
      remarks: [],
      finished: false,
    },
  );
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

function applyStep(
  tables: PlanTables,
  step: BacklogStep,
): Applied<StepRefusal | GraphRefusal> {
  return match(step)
    .returnType<Applied<StepRefusal | GraphRefusal>>()
    .with({ command: "setGoal" }, ({ goal, title, description }) =>
      applied({
        ...tables,
        goals: withRow(tables.goals, goal, {
          goal,
          title,
          description,
          state: tables.goals[goal]?.state ?? "needsAction",
        }),
      }),
    )
    .with({ command: "removeGoal" }, ({ goal }) =>
      applied(removeGoal(tables, goal)),
    )
    .with({ command: "addDependencyEdge" }, ({ edge }) => addEdge(tables, edge))
    .with({ command: "removeDependencyEdge" }, ({ edge }) =>
      applied(removeEdge(tables, edge)),
    )
    .with({ command: "setParent" }, ({ child, parent }) => {
      const linked = addEdge(tables, edgeOfParent({ child, parent }));
      return linked.kind === "rejected"
        ? linked
        : applied(withParent(linked.tables, { child, parent }));
    })
    .with({ command: "unsetParent" }, ({ goal }) =>
      applied({ ...tables, parents: withoutRow(tables.parents, goal) }),
    )
    .with({ command: "setState" }, ({ goal, state }) =>
      updateGoal(tables, goal, (existing) => ({ ...existing, state })),
    )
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
    .with({ command: "setDue" }, ({ goal, due }) =>
      tables.goals[goal] === undefined
        ? rejected({ goalNotFound: goal })
        : applied({
            ...tables,
            dues: withRow(tables.dues, goal, { goal, due }),
          }),
    )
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

/** Graph checks that a bulk makes once per run of backlog edits. */
function invalidGraph(tables: PlanTables): Rejection | null {
  const edges = Object.values(tables.blocks);
  for (const { blocker, blocked } of edges) {
    for (const goal of [blocker, blocked]) {
      if (tables.goals[goal] === undefined) {
        return { invalidBacklog: { unknownGoal: goal } };
      }
    }
  }
  for (const edge of edges) {
    const witness = cycleWitness(tables, edge);
    if (witness !== null) {
      return { invalidBacklog: { dependencyCycle: witness } };
    }
  }
  return null;
}

const BACKLOG_EDITS: ReadonlySet<BacklogStep["command"]> = new Set([
  "setGoal",
  "removeGoal",
  "addDependencyEdge",
  "removeDependencyEdge",
  "setParent",
  "unsetParent",
  "setState",
]);

/** Inside a run, an edge may come before the goals it joins. */
function applyUnchecked(
  tables: PlanTables,
  step: BacklogStep,
): Applied<StepRefusal | GraphRefusal> {
  if (step.command === "addDependencyEdge") {
    return applied(withBlock(tables, step.edge));
  }
  if (step.command === "setParent") {
    const parent = { child: step.child, parent: step.parent };
    return applied(withParent(withBlock(tables, edgeOfParent(parent)), parent));
  }
  return applyStep(tables, step);
}

function bulkFailure(
  index: number,
  refusal: StepRefusal | GraphRefusal,
): Rejection {
  if ("dependencyCycle" in refusal) {
    return { invalidBacklog: refusal };
  }
  const commandFailed: CommandFailure = { index, ...refusal };
  return { commandFailed };
}

function applyBulk(
  tables: PlanTables,
  steps: readonly BacklogStep[],
): Applied<Rejection> {
  let current = tables;
  for (const [index, step] of steps.entries()) {
    const invalid = BACKLOG_EDITS.has(step.command)
      ? null
      : invalidGraph(current);
    if (invalid !== null) {
      return rejected(invalid);
    }
    const next = applyUnchecked(current, step);
    if (next.kind === "rejected") {
      return rejected(bulkFailure(index, next.rejection));
    }
    current = next.tables;
  }
  const invalid = invalidGraph(current);
  return invalid === null ? applied(current) : rejected(invalid);
}

/** Mirrors `applyBacklogCommand` in the Haskell core. */
export function applyBacklogCommand(
  tables: PlanTables,
  command: BacklogCommand,
): Applied<Rejection> {
  return command.command === "bulk"
    ? applyBulk(tables, command.commands)
    : applyStep(tables, command);
}
