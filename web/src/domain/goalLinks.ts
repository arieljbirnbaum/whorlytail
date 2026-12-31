import { applyBacklogCommand } from "./applyBacklogCommand.ts";
import { ancestorsOf, sequenceLinks } from "./goalTree.ts";
import type { GoalId, PlanId } from "./ids.ts";
import { dependencyId, type PlanTables } from "./planTables.ts";
import type { BacklogStep, DependencyEdge, Goal } from "./types.ts";

export type GoalLinks = {
  readonly parent: Goal | null;
  readonly subgoals: readonly Goal[];
  readonly blockedBy: readonly Goal[];
  readonly blocks: readonly Goal[];
  readonly previous: Goal | null;
  readonly next: Goal | null;
};

function parentMap(tables: PlanTables): Map<GoalId, GoalId> {
  return new Map(
    Object.values(tables.parents).map(({ child, parent }) => [child, parent]),
  );
}

function goalsOf(tables: PlanTables, ids: readonly GoalId[]): Goal[] {
  return ids.flatMap((id) => {
    const goal = tables.goals[id];
    return goal === undefined ? [] : [goal];
  });
}

function goalOrNull(tables: PlanTables, id: GoalId | undefined): Goal | null {
  return id === undefined ? null : (tables.goals[id] ?? null);
}

function isHierarchyEdge(
  edge: DependencyEdge,
  parents: ReadonlyMap<GoalId, GoalId>,
): boolean {
  return parents.get(edge.blocker) === edge.blocked;
}

export function goalLinks(
  plan: PlanId,
  tables: PlanTables,
  goal: GoalId,
): GoalLinks {
  const parents = parentMap(tables);
  const goals = Object.values(tables.goals);
  const blocks = Object.values(tables.blocks);
  const dependencies = blocks.filter((edge) => !isHierarchyEdge(edge, parents));
  const sequence = sequenceLinks(
    goals,
    goals.map((entry) => ({ goal: entry.goal, plan })),
    blocks,
    Object.values(tables.parents),
  );
  return {
    parent: goalOrNull(tables, parents.get(goal)),
    subgoals: goalsOf(
      tables,
      Object.values(tables.parents)
        .filter(({ parent }) => parent === goal)
        .map(({ child }) => child),
    ),
    blockedBy: goalsOf(
      tables,
      dependencies
        .filter(({ blocked }) => blocked === goal)
        .map(({ blocker }) => blocker),
    ),
    blocks: goalsOf(
      tables,
      dependencies
        .filter(({ blocker }) => blocker === goal)
        .map(({ blocked }) => blocked),
    ),
    previous: goalOrNull(tables, sequence.previous.get(goal)),
    next: goalOrNull(tables, sequence.next.get(goal)),
  };
}

export function isLineage(
  tables: PlanTables,
  left: GoalId,
  right: GoalId,
): boolean {
  const parents = parentMap(tables);
  return (
    ancestorsOf(left, parents).includes(right) ||
    ancestorsOf(right, parents).includes(left)
  );
}

function applies(tables: PlanTables, steps: readonly BacklogStep[]): boolean {
  return (
    applyBacklogCommand(tables, { command: "bulk", commands: [...steps] })
      .kind === "applied"
  );
}

export function canDepend(tables: PlanTables, edge: DependencyEdge): boolean {
  return (
    edge.blocker !== edge.blocked &&
    tables.blocks[dependencyId(edge)] === undefined &&
    !isLineage(tables, edge.blocker, edge.blocked) &&
    applies(tables, [{ command: "addDependencyEdge", edge }])
  );
}

export function unlinkParentSteps(
  tables: PlanTables,
  goal: GoalId,
): readonly BacklogStep[] {
  const parent = tables.parents[goal]?.parent;
  if (parent === undefined) {
    return [];
  }
  return [
    { command: "unsetParent", goal },
    {
      command: "removeDependencyEdge",
      edge: { blocker: goal, blocked: parent },
    },
  ];
}

export function reparentSteps(
  tables: PlanTables,
  goal: GoalId,
  parent: GoalId,
): readonly BacklogStep[] {
  const parents = parentMap(tables);
  const chain = new Set([parent, ...ancestorsOf(parent, parents)]);
  const descendants = new Set(
    Object.keys(tables.goals).filter(
      (candidate) =>
        candidate === goal || ancestorsOf(candidate, parents).includes(goal),
    ),
  );
  const crossing = Object.values(tables.blocks).filter(
    ({ blocker, blocked }) =>
      (chain.has(blocker) && descendants.has(blocked)) ||
      (descendants.has(blocker) && chain.has(blocked)),
  );
  return [
    ...unlinkParentSteps(tables, goal),
    ...crossing.map(
      (edge): BacklogStep => ({ command: "removeDependencyEdge", edge }),
    ),
    { command: "setParent", child: goal, parent },
  ];
}

export function parentCandidates(
  tables: PlanTables,
  goal: GoalId,
): readonly Goal[] {
  const parents = parentMap(tables);
  const current = parents.get(goal);
  return Object.values(tables.goals).filter(
    (candidate) =>
      candidate.goal !== goal &&
      candidate.goal !== current &&
      !ancestorsOf(candidate.goal, parents).includes(goal) &&
      applies(tables, reparentSteps(tables, goal, candidate.goal)),
  );
}

export type DependencyDirection = "blockedBy" | "blocks";

export function dependencyEdge(
  goal: GoalId,
  other: GoalId,
  direction: DependencyDirection,
): DependencyEdge {
  return direction === "blockedBy"
    ? { blocker: other, blocked: goal }
    : { blocker: goal, blocked: other };
}

export function dependencyCandidates(
  tables: PlanTables,
  goal: GoalId,
  direction: DependencyDirection,
): readonly Goal[] {
  return Object.values(tables.goals).filter((candidate) =>
    canDepend(tables, dependencyEdge(goal, candidate.goal, direction)),
  );
}
