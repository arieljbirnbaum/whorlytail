import { applyBacklogCommand } from "./applyBacklogCommand.ts";
import {
  ancestorsOf,
  buildGoalTree,
  type GoalGraph,
  sequenceLinks,
} from "./goalTree.ts";
import { type GoalId, goalIdIn, type PlanId } from "./ids.ts";
import {
  dependencyId,
  EMPTY_PLAN_TABLES,
  type PlanTables,
} from "./planTables.ts";
import { rowsBy } from "./rows.ts";
import type {
  BacklogCommand,
  BacklogStep,
  DependencyEdge,
  Goal,
} from "./types.ts";

export type OutlineEdit = {
  readonly plan: PlanId;
  readonly steps: readonly BacklogStep[];
};

export type NewGoal = {
  readonly goal: GoalId;
  readonly edit: OutlineEdit;
};

export function outlineCommand(steps: readonly BacklogStep[]): BacklogCommand {
  const [only, ...rest] = steps;
  return only !== undefined && rest.length === 0
    ? only
    : { command: "bulk", commands: [...steps] };
}

function tablesOf(graph: GoalGraph): PlanTables {
  return {
    ...EMPTY_PLAN_TABLES,
    goals: rowsBy(graph.goals, (goal) => goal.goal),
    blocks: rowsBy(graph.blocks, dependencyId),
    parents: rowsBy(graph.parents, (edge) => edge.child),
  };
}

function applyEdit(graph: GoalGraph, edit: OutlineEdit): GoalGraph | null {
  const result = applyBacklogCommand(tablesOf(graph), {
    command: "bulk",
    commands: [...edit.steps],
  });
  if (result.kind === "rejected") {
    return null;
  }
  const goals = Object.values(result.tables.goals);
  const planOf = new Map(
    graph.goalPlans.map((entry) => [entry.goal, entry.plan]),
  );
  return {
    plans: graph.plans,
    goals,
    goalPlans: goals.map(({ goal }) => ({
      goal,
      plan: planOf.get(goal) ?? edit.plan,
    })),
    blocks: Object.values(result.tables.blocks),
    parents: Object.values(result.tables.parents),
  };
}

export function projectOutline(
  graph: GoalGraph,
  edits: readonly OutlineEdit[],
): GoalGraph {
  return edits.reduce(
    (projected, edit) => applyEdit(projected, edit) ?? projected,
    graph,
  );
}

function validEdit(graph: GoalGraph, edit: OutlineEdit): OutlineEdit | null {
  return applyEdit(graph, edit) === null ? null : edit;
}

function planOfGoal(graph: GoalGraph, goal: GoalId): PlanId | null {
  return graph.goalPlans.find((entry) => entry.goal === goal)?.plan ?? null;
}

function parentOf(graph: GoalGraph, goal: GoalId): GoalId | null {
  return graph.parents.find((edge) => edge.child === goal)?.parent ?? null;
}

export function renameSteps(goal: Goal, title: string): readonly BacklogStep[] {
  const trimmed = title.trim();
  if (trimmed.length === 0 || trimmed === goal.title) {
    return [];
  }
  return [
    {
      command: "setGoal",
      goal: goal.goal,
      title: trimmed,
      description: goal.description,
    },
  ];
}

function createStep(goal: GoalId, title: string): BacklogStep {
  return { command: "setGoal", goal, title, description: "" };
}

export function titledSteps(
  steps: readonly BacklogStep[],
  goal: GoalId,
  title: string,
): readonly BacklogStep[] {
  return steps.map((step) =>
    step.command === "setGoal" && step.goal === goal
      ? { ...step, title }
      : step,
  );
}

export function topLevelGoal(
  plan: PlanId,
  uuid: string,
  title: string,
): NewGoal {
  const goal = goalIdIn(plan, uuid);
  return { goal, edit: { plan, steps: [createStep(goal, title)] } };
}

export function nextGoal(
  graph: GoalGraph,
  anchor: GoalId,
  uuid: string,
  title: string,
): NewGoal | null {
  const plan = planOfGoal(graph, anchor);
  if (plan === null) {
    return null;
  }
  const goal = goalIdIn(plan, uuid);
  const successor = sequenceLinks(
    graph.goals,
    graph.goalPlans,
    graph.blocks,
    graph.parents,
  ).next.get(anchor);
  const parent = parentOf(graph, anchor);
  const steps: BacklogStep[] = [createStep(goal, title)];
  if (parent !== null) {
    steps.push({ command: "setParent", child: goal, parent });
  }
  steps.push({
    command: "addDependencyEdge",
    edge: { blocker: anchor, blocked: goal },
  });
  if (successor !== undefined) {
    steps.push(
      {
        command: "removeDependencyEdge",
        edge: { blocker: anchor, blocked: successor },
      },
      {
        command: "addDependencyEdge",
        edge: { blocker: goal, blocked: successor },
      },
    );
  }
  return { goal, edit: { plan, steps } };
}

function previousSibling(graph: GoalGraph, goal: GoalId): GoalId | null {
  const plan = planOfGoal(graph, goal);
  const parent = parentOf(graph, goal);
  const siblings = buildGoalTree(
    graph,
    (candidate) => (candidate === plan ? "show" : "hide"),
    "",
  )
    .rows.map((row) => row.goal.goal)
    .filter((candidate) => parentOf(graph, candidate) === parent);
  const index = siblings.indexOf(goal);
  return index > 0 ? (siblings[index - 1] ?? null) : null;
}

function removals(edges: readonly DependencyEdge[]): BacklogStep[] {
  return edges.map((edge) => ({ command: "removeDependencyEdge", edge }));
}

function leavingSequence(
  graph: GoalGraph,
  goal: GoalId,
): {
  readonly dropped: readonly DependencyEdge[];
  readonly restitched: readonly BacklogStep[];
} {
  const links = sequenceLinks(
    graph.goals,
    graph.goalPlans,
    graph.blocks,
    graph.parents,
  );
  const predecessor = links.previous.get(goal);
  const successor = links.next.get(goal);
  return {
    dropped: [
      ...(predecessor === undefined
        ? []
        : [{ blocker: predecessor, blocked: goal }]),
      ...(successor === undefined
        ? []
        : [{ blocker: goal, blocked: successor }]),
    ],
    restitched:
      predecessor === undefined || successor === undefined
        ? []
        : [
            {
              command: "addDependencyEdge",
              edge: { blocker: predecessor, blocked: successor },
            },
          ],
  };
}

export function indentEdit(graph: GoalGraph, goal: GoalId): OutlineEdit | null {
  const plan = planOfGoal(graph, goal);
  const parent = previousSibling(graph, goal);
  if (plan === null || parent === null) {
    return null;
  }
  const chain = new Set([
    parent,
    ...ancestorsOf(
      parent,
      new Map(graph.parents.map((edge) => [edge.child, edge.parent])),
    ),
  ]);
  const { dropped, restitched } = leavingSequence(graph, goal);
  const droppedIds = new Set(dropped.map(dependencyId));
  const between = graph.blocks.filter(
    (edge) =>
      !droppedIds.has(dependencyId(edge)) &&
      ((chain.has(edge.blocker) && edge.blocked === goal) ||
        (edge.blocker === goal && chain.has(edge.blocked))),
  );
  return validEdit(graph, {
    plan,
    steps: [
      ...removals([...dropped, ...between]),
      ...restitched,
      { command: "setParent", child: goal, parent },
    ],
  });
}

export function outdentEdit(
  graph: GoalGraph,
  goal: GoalId,
): OutlineEdit | null {
  const plan = planOfGoal(graph, goal);
  const parent = parentOf(graph, goal);
  if (plan === null || parent === null) {
    return null;
  }
  const grandparent = parentOf(graph, parent);
  const promote: BacklogStep =
    grandparent === null
      ? { command: "unsetParent", goal }
      : { command: "setParent", child: goal, parent: grandparent };
  const { dropped, restitched } = leavingSequence(graph, goal);
  return validEdit(graph, {
    plan,
    steps: [
      promote,
      ...removals([{ blocker: goal, blocked: parent }, ...dropped]),
      ...restitched,
    ],
  });
}

export function removeLeafEdit(
  graph: GoalGraph,
  goal: GoalId,
): OutlineEdit | null {
  const plan = planOfGoal(graph, goal);
  if (plan === null || graph.parents.some((edge) => edge.parent === goal)) {
    return null;
  }
  return { plan, steps: [{ command: "removeGoal", goal }] };
}
