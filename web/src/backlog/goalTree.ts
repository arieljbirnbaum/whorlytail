import { match } from "ts-pattern";
import { dependencyId } from "../domain/planTables.ts";
import type {
  BacklogCommand,
  BacklogStep,
  DependencyEdge,
  Goal,
  ParentEdge,
  PlanListing,
} from "../domain/types.ts";
import type { PlanVisibility } from "../preferences/ViewPreferences.tsx";

export type GoalGraph = {
  readonly plans: readonly PlanListing[];
  readonly goals: readonly Goal[];
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentEdge[];
};

export type GoalRow = {
  readonly goal: Goal;
  readonly plan: string;
  readonly depth: number;
  readonly visibility: PlanVisibility;
  readonly followsPrevious: boolean;
};

export type GoalTree = {
  readonly rows: readonly GoalRow[];
  readonly arcs: readonly DependencyEdge[];
  readonly matchCount: number;
};

export function planOfGoal(goal: string): string {
  const index = goal.lastIndexOf("/goal/");
  return index < 0 ? "" : goal.slice(0, index);
}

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

/** Sibling goals linked by `blocks` form flat sequences; other links stay arcs. */
export function sequenceLinks(
  goals: readonly Goal[],
  blocks: readonly DependencyEdge[],
  parents: readonly ParentEdge[],
): SequenceLinks {
  const present = new Set(goals.map((goal) => goal.goal));
  const parentOf = new Map(parents.map((edge) => [edge.child, edge.parent]));
  const order = new Map(goals.map((goal, index) => [goal.goal, index]));
  const candidates = blocks.filter(
    (edge) =>
      present.has(edge.blocker) &&
      present.has(edge.blocked) &&
      !isParentEdge(edge, parentOf) &&
      planOfGoal(edge.blocker) === planOfGoal(edge.blocked) &&
      parentOf.get(edge.blocker) === parentOf.get(edge.blocked),
  );
  candidates.sort(
    (left, right) =>
      (order.get(left.blocker) ?? 0) - (order.get(right.blocker) ?? 0) ||
      (order.get(left.blocked) ?? 0) - (order.get(right.blocked) ?? 0),
  );

  const next = new Map<string, string>();
  const previous = new Map<string, string>();
  for (const edge of candidates) {
    if (!next.has(edge.blocker) && !previous.has(edge.blocked)) {
      next.set(edge.blocker, edge.blocked);
      previous.set(edge.blocked, edge.blocker);
    }
  }
  return { next, previous };
}

export function normalizeSearch(query: string): string {
  return query.trim().toLocaleLowerCase();
}

export function goalMatches(goal: Goal, query: string): boolean {
  const needle = normalizeSearch(query);
  return needle.length > 0 && goal.title.toLocaleLowerCase().includes(needle);
}

export type TitlePart = {
  readonly start: number;
  readonly text: string;
  readonly highlighted: boolean;
};

export function highlightTitle(title: string, query: string): TitlePart[] {
  const needle = query.trim();
  if (needle.length === 0) {
    return [{ start: 0, text: title, highlighted: false }];
  }
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(escaped, "giu");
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
  const goals = graph.goals.filter((goal) =>
    visiblePlans.has(planOfGoal(goal.goal)),
  );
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
  const sequences = sequenceLinks(goals, graph.blocks, graph.parents);

  const ordered: GoalRow[] = [];
  const visited = new Set<string>();

  const visit = (id: string, depth: number, followsPrevious: boolean): void => {
    const goal = byId.get(id);
    if (goal === undefined || visited.has(id)) {
      return;
    }
    visited.add(id);
    const plan = planOfGoal(id);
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
    for (const child of ownChildren) {
      visit(child, depth + 1, false);
    }
    const next = sequences.next.get(id);
    if (next !== undefined) {
      visit(next, depth, true);
    }
  };

  for (const plan of graph.plans) {
    const own = goals.filter((goal) => planOfGoal(goal.goal) === plan.plan);
    for (const goal of own) {
      if (!parentOf.has(goal.goal) && !sequences.previous.has(goal.goal)) {
        visit(goal.goal, 0, false);
      }
    }
    for (const goal of own) {
      visit(goal.goal, 0, false);
    }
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
  | { readonly kind: "topLevel"; readonly plan: string }
  | {
      readonly kind: "subgoal";
      readonly plan: string;
      readonly anchor: string;
    }
  | {
      readonly kind: "sequence";
      readonly plan: string;
      readonly anchor: string;
    };

export function goalCreationCommand(
  creation: GoalCreation,
  id: string,
  title: string,
  graph: Pick<GoalGraph, "goals" | "blocks" | "parents">,
): BacklogCommand {
  const goal = `${creation.plan}/goal/${id}`;
  const create: BacklogStep = {
    command: "setGoal",
    goal,
    title,
    description: "",
  };
  return match(creation)
    .returnType<BacklogCommand>()
    .with({ kind: "topLevel" }, () => create)
    .with({ kind: "subgoal" }, ({ anchor }) => ({
      command: "bulk",
      commands: [create, { command: "setParent", child: goal, parent: anchor }],
    }))
    .with({ kind: "sequence" }, ({ anchor }) => {
      const sequences = sequenceLinks(graph.goals, graph.blocks, graph.parents);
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
}
