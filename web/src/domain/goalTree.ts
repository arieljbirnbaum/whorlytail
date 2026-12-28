import { match } from "ts-pattern";
import type { PlanVisibility } from "../preferences/visibility.ts";
import { type GoalId, type GoalPlan, goalIdIn, type PlanId } from "./ids.ts";
import { dependencyId } from "./planTables.ts";
import type {
  BacklogCommand,
  BacklogStep,
  DependencyEdge,
  Goal,
  ParentEdge,
  PlanListing,
} from "./types.ts";

export type GoalGraph = {
  readonly plans: readonly PlanListing[];
  readonly goals: readonly Goal[];
  readonly goalPlans: readonly GoalPlan[];
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentEdge[];
};

function planMap(goalPlans: readonly GoalPlan[]): ReadonlyMap<GoalId, PlanId> {
  return new Map(goalPlans.map((entry) => [entry.goal, entry.plan]));
}

export type GoalRow = {
  readonly goal: Goal;
  readonly plan: PlanId;
  readonly depth: number;
  readonly visibility: PlanVisibility;
  readonly followsPrevious: boolean;
};

export type GoalTree = {
  readonly rows: readonly GoalRow[];
  readonly arcs: readonly DependencyEdge[];
  readonly matchCount: number;
};

export type SequenceLinks = {
  readonly next: ReadonlyMap<string, string>;
  readonly previous: ReadonlyMap<string, string>;
};

function isParentEdge(
  edge: DependencyEdge,
  parents: ReadonlyMap<string, string>,
): boolean {
  return parents.get(edge.blocker) === edge.blocked;
}

/** Display heuristic only: sibling goals linked by `blocks` form flat sequences. */
export function sequenceLinks(
  goals: readonly Goal[],
  goalPlans: readonly GoalPlan[],
  blocks: readonly DependencyEdge[],
  parents: readonly ParentEdge[],
): SequenceLinks {
  const planOf = planMap(goalPlans);
  const parentOf = new Map(parents.map((edge) => [edge.child, edge.parent]));
  const order = new Map(goals.map((goal, index) => [goal.goal, index]));
  const candidates = blocks.flatMap((edge) => {
    const blockerOrder = order.get(edge.blocker);
    const blockedOrder = order.get(edge.blocked);
    if (
      blockerOrder === undefined ||
      blockedOrder === undefined ||
      isParentEdge(edge, parentOf) ||
      planOf.get(edge.blocker) !== planOf.get(edge.blocked) ||
      parentOf.get(edge.blocker) !== parentOf.get(edge.blocked)
    ) {
      return [];
    }
    return [{ edge, blockerOrder, blockedOrder }];
  });
  candidates.sort(
    (left, right) =>
      left.blockerOrder - right.blockerOrder ||
      left.blockedOrder - right.blockedOrder,
  );

  const next = new Map<string, string>();
  const previous = new Map<string, string>();
  for (const { edge } of candidates) {
    if (!next.has(edge.blocker) && !previous.has(edge.blocked)) {
      next.set(edge.blocker, edge.blocked);
      previous.set(edge.blocked, edge.blocker);
    }
  }
  return { next, previous };
}

export function normalizeSearch(query: string): string {
  return query.trim();
}

function searchPattern(query: string): RegExp | null {
  const needle = normalizeSearch(query);
  if (needle.length === 0) {
    return null;
  }
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(escaped, "giu");
}

export function goalMatches(goal: Goal, query: string): boolean {
  const pattern = searchPattern(query);
  if (pattern === null) {
    return false;
  }
  return pattern.test(goal.title);
}

export type TitlePart = {
  readonly start: number;
  readonly text: string;
  readonly highlighted: boolean;
};

export function highlightTitle(title: string, query: string): TitlePart[] {
  const pattern = searchPattern(query);
  if (pattern === null) {
    return [{ start: 0, text: title, highlighted: false }];
  }
  const parts: TitlePart[] = [];
  let cursor = 0;
  for (const found of title.matchAll(pattern)) {
    const start = found.index;
    if (start > cursor) {
      parts.push({
        start: cursor,
        text: title.slice(cursor, start),
        highlighted: false,
      });
    }
    parts.push({ start, text: found[0], highlighted: true });
    cursor = start + found[0].length;
  }
  if (cursor < title.length) {
    parts.push({
      start: cursor,
      text: title.slice(cursor),
      highlighted: false,
    });
  }
  return parts;
}

export function buildGoalTree(
  graph: GoalGraph,
  visibilityOf: (plan: string) => PlanVisibility,
  query: string,
): GoalTree {
  const visiblePlans = new Set(
    graph.plans
      .filter((plan) => visibilityOf(plan.plan) !== "hide")
      .map((plan) => plan.plan),
  );
  const planOf = planMap(graph.goalPlans);
  const goals = graph.goals.filter((goal) => {
    const plan = planOf.get(goal.goal);
    return plan !== undefined && visiblePlans.has(plan);
  });
  const byId = new Map(goals.map((goal) => [goal.goal, goal]));
  const parentOf = new Map<string, string>();
  const children = new Map<string, string[]>();
  for (const edge of graph.parents) {
    if (byId.has(edge.child) && byId.has(edge.parent)) {
      parentOf.set(edge.child, edge.parent);
      const siblings = children.get(edge.parent);
      if (siblings === undefined) {
        children.set(edge.parent, [edge.child]);
      } else {
        siblings.push(edge.child);
      }
    }
  }
  const sequences = sequenceLinks(
    goals,
    graph.goalPlans,
    graph.blocks,
    graph.parents,
  );

  const ordered: GoalRow[] = [];
  const visited = new Set<string>();

  const visit = (id: string, depth: number, followsPrevious: boolean): void => {
    const goal = byId.get(id);
    const plan = planOf.get(id);
    if (goal === undefined || plan === undefined || visited.has(id)) {
      return;
    }
    visited.add(id);
    ordered.push({
      goal,
      plan,
      depth,
      visibility: visibilityOf(plan),
      followsPrevious,
    });
    const ownChildren = children.get(id) ?? [];
    for (const child of ownChildren) {
      if (!sequences.previous.has(child)) {
        visit(child, depth + 1, false);
      }
    }
    visitRemaining(ownChildren, depth + 1);
    const next = sequences.next.get(id);
    if (next !== undefined) {
      visit(next, depth, true);
    }
  };

  const visitRemaining = (ids: readonly string[], depth: number): void => {
    for (const id of ids) {
      if (!visited.has(id)) {
        visit(id, depth, false);
      }
    }
  };

  for (const plan of graph.plans) {
    const own = goals.filter((goal) => planOf.get(goal.goal) === plan.plan);
    for (const goal of own) {
      if (!parentOf.has(goal.goal) && !sequences.previous.has(goal.goal)) {
        visit(goal.goal, 0, false);
      }
    }
    visitRemaining(
      own.map((goal) => goal.goal),
      0,
    );
  }

  const searching = normalizeSearch(query).length > 0;
  const matches = new Set(
    goals.filter((goal) => goalMatches(goal, query)).map((goal) => goal.goal),
  );
  const included = new Set<string>();
  if (searching) {
    for (const id of matches) {
      let cursor: string | undefined = id;
      while (cursor !== undefined && !included.has(cursor)) {
        included.add(cursor);
        cursor = parentOf.get(cursor);
      }
    }
  }
  const filtered = searching
    ? ordered.filter((row) => included.has(row.goal.goal))
    : ordered;
  const rows = filtered.map((row, index) => {
    const before = filtered[index - 1];
    return {
      ...row,
      followsPrevious:
        before !== undefined &&
        sequences.next.get(before.goal.goal) === row.goal.goal,
    };
  });
  const shown = new Set(rows.map((row) => row.goal.goal));
  const sequenceEdges = new Set(
    [...sequences.next].map(([blocker, blocked]) =>
      dependencyId({ blocker, blocked }),
    ),
  );
  const arcs = graph.blocks.filter(
    (edge) =>
      shown.has(edge.blocker) &&
      shown.has(edge.blocked) &&
      !isParentEdge(edge, parentOf) &&
      !sequenceEdges.has(dependencyId(edge)),
  );
  return { rows, arcs, matchCount: matches.size };
}

export type GoalCreationKind = "topLevel" | "subgoal" | "sequence";

export type GoalCreation =
  | { readonly kind: "topLevel"; readonly plan: PlanId }
  | {
      readonly kind: "subgoal";
      readonly plan: PlanId;
      readonly anchor: GoalId;
    }
  | {
      readonly kind: "sequence";
      readonly plan: PlanId;
      readonly anchor: GoalId;
    };

export type CreatedGoalCommand = {
  readonly goal: GoalId;
  readonly command: BacklogCommand;
};

export function goalCreationCommand(
  creation: GoalCreation,
  id: string,
  title: string,
  graph: Pick<GoalGraph, "goals" | "goalPlans" | "blocks" | "parents">,
): CreatedGoalCommand {
  const goal = goalIdIn(creation.plan, id);
  const create: BacklogStep = {
    command: "setGoal",
    goal,
    title,
    description: "",
  };
  const command = match(creation)
    .returnType<BacklogCommand>()
    .with({ kind: "topLevel" }, () => create)
    .with({ kind: "subgoal" }, ({ anchor }) => ({
      command: "bulk",
      commands: [create, { command: "setParent", child: goal, parent: anchor }],
    }))
    .with({ kind: "sequence" }, ({ anchor }) => {
      const sequences = sequenceLinks(
        graph.goals,
        graph.goalPlans,
        graph.blocks,
        graph.parents,
      );
      const successor = sequences.next.get(anchor);
      const parent = graph.parents.find((edge) => edge.child === anchor);
      const commands: BacklogStep[] = [create];
      if (parent !== undefined) {
        commands.push({
          command: "setParent",
          child: goal,
          parent: parent.parent,
        });
      }
      commands.push({
        command: "addDependencyEdge",
        edge: { blocker: anchor, blocked: goal },
      });
      if (successor !== undefined) {
        commands.push(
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
      return { command: "bulk", commands };
    })
    .exhaustive();
  return { goal, command };
}
