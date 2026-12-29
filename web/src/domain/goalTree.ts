import type { PlanVisibility } from "../preferences/visibility.ts";
import type { GoalId, GoalPlan, PlanId } from "./ids.ts";
import { dependencyId } from "./planTables.ts";
import type { DependencyEdge, Goal, ParentEdge, PlanListing } from "./types.ts";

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
  readonly predecessor: GoalId | null;
  readonly hasChildren: boolean;
};

export type PlanSection = {
  readonly plan: PlanListing;
  readonly visibility: PlanVisibility;
  readonly expanded: boolean;
  readonly rows: readonly GoalRow[];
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

export function ancestorsOf(
  goal: GoalId,
  parentOf: ReadonlyMap<GoalId, GoalId>,
): readonly GoalId[] {
  const ancestors: GoalId[] = [];
  let cursor = parentOf.get(goal);
  while (cursor !== undefined && !ancestors.includes(cursor)) {
    ancestors.push(cursor);
    cursor = parentOf.get(cursor);
  }
  return ancestors;
}

function joinsAncestor(
  edge: DependencyEdge,
  parentOf: ReadonlyMap<GoalId, GoalId>,
): boolean {
  return (
    ancestorsOf(edge.blocker, parentOf).includes(edge.blocked) ||
    ancestorsOf(edge.blocked, parentOf).includes(edge.blocker)
  );
}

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
    const ownChildren = children.get(id) ?? [];
    ordered.push({
      goal,
      plan,
      depth,
      visibility: visibilityOf(plan),
      followsPrevious,
      predecessor: sequences.previous.get(id) ?? null,
      hasChildren: ownChildren.length > 0,
    });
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
      !joinsAncestor(edge, parentOf) &&
      !sequenceEdges.has(dependencyId(edge)),
  );
  return { rows, arcs, matchCount: matches.size };
}

export function planSections(
  plans: readonly PlanListing[],
  tree: GoalTree,
  visibilityOf: (plan: string) => PlanVisibility,
  query: string,
  collapsed: ReadonlySet<GoalId>,
): readonly PlanSection[] {
  const searching = normalizeSearch(query).length > 0;
  const shown: GoalRow[] = [];
  let hiddenBelow: number | null = null;
  for (const row of tree.rows) {
    if (hiddenBelow !== null && row.depth > hiddenBelow) {
      continue;
    }
    hiddenBelow =
      !searching && row.hasChildren && collapsed.has(row.goal.goal)
        ? row.depth
        : null;
    shown.push(row);
  }
  return plans.flatMap((plan) => {
    const visibility = visibilityOf(plan.plan);
    const rows = shown.filter((row) => row.plan === plan.plan);
    if (visibility === "hide" || (searching && rows.length === 0)) {
      return [];
    }
    const expanded = searching || !collapsed.has(plan.plan);
    return [
      {
        plan,
        visibility,
        expanded,
        rows: expanded
          ? rows.map((row, index) => ({
              ...row,
              followsPrevious:
                row.predecessor !== null &&
                rows[index - 1]?.goal.goal === row.predecessor,
            }))
          : [],
      },
    ];
  });
}

export function visibleRows(
  sections: readonly PlanSection[],
): readonly GoalRow[] {
  return sections.flatMap((section) => section.rows);
}

export function neighbourRow(
  rows: readonly GoalRow[],
  goal: GoalId,
  step: -1 | 1,
): GoalRow | null {
  const index = rows.findIndex((row) => row.goal.goal === goal);
  return index < 0 ? null : (rows[index + step] ?? null);
}

export function connectedPeers(
  arcs: readonly DependencyEdge[],
  goal: GoalId | null,
): ReadonlySet<GoalId> {
  return new Set(
    arcs.flatMap((edge) => {
      if (edge.blocker === goal) {
        return [edge.blocked];
      }
      return edge.blocked === goal ? [edge.blocker] : [];
    }),
  );
}

export function withoutAncestors(
  collapsed: ReadonlySet<string>,
  parents: readonly ParentEdge[],
  active: { readonly goal: GoalId; readonly plan: PlanId } | null,
): ReadonlySet<string> {
  if (active === null || collapsed.size === 0) {
    return collapsed;
  }
  const parentOf = new Map(parents.map((edge) => [edge.child, edge.parent]));
  const remaining = new Set(collapsed);
  for (const id of [active.plan, ...ancestorsOf(active.goal, parentOf)]) {
    remaining.delete(id);
  }
  return remaining;
}
