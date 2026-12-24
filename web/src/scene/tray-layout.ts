import type { DependencyEdge } from "../domain/dependencies.ts";
import type { GoalRecord } from "../domain/goals.ts";
import type { ParentLink } from "../domain/parents.ts";
import type { SchedulePlacement } from "../domain/schedule.ts";

export type TrayNodeLayout = {
  readonly goal: string;
  readonly level: number;
  readonly row: number;
};

export type TrayComponentLayout = {
  readonly id: string;
  readonly goals: readonly string[];
  readonly nodes: readonly TrayNodeLayout[];
  readonly levelCount: number;
  readonly rowCount: number;
};

export type TrayGraphLayout = {
  readonly components: readonly TrayComponentLayout[];
};

export function layoutTrayGraph(input: {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly parents: readonly ParentLink[];
  readonly blocks: readonly DependencyEdge[];
  readonly schedule: readonly SchedulePlacement[];
}): TrayGraphLayout {
  const scheduled = new Set(input.schedule.map((row) => row.goal));
  const trayIds: string[] = [];
  for (const id of input.goals.keys()) {
    if (!scheduled.has(id)) trayIds.push(id);
  }
  trayIds.sort((left, right) => compareGoalTitles(left, right, input.goals));

  if (trayIds.length === 0) {
    return { components: [] };
  }

  const traySet = new Set(trayIds);
  const adjacency = buildAdjacency({
    traySet,
    parents: input.parents,
    blocks: input.blocks,
  });
  const components = connectedComponents(trayIds, adjacency);
  const parentOf = new Map(
    input.parents
      .filter((link) => traySet.has(link.child))
      .map((link) => [link.child, link.parent] as const),
  );

  const laid = components.map((memberIds) =>
    layoutComponent({
      memberIds,
      parentOf,
      blocks: input.blocks,
      goals: input.goals,
    }),
  );

  laid.sort((left, right) => {
    const leftKey = componentSortKey(left, input.goals);
    const rightKey = componentSortKey(right, input.goals);
    return leftKey.localeCompare(rightKey);
  });

  return { components: laid };
}

export function matchingGoalIds(input: {
  readonly goals: ReadonlyMap<string, GoalRecord>;
  readonly schedule: readonly SchedulePlacement[];
  readonly query: string;
}): readonly string[] {
  const needle = input.query.trim().toLowerCase();
  if (needle.length === 0) return [];
  const scheduled = new Set(input.schedule.map((row) => row.goal));
  const matches: string[] = [];
  for (const [id, record] of input.goals) {
    if (scheduled.has(id)) continue;
    const title = record.title.toLowerCase();
    const description = record.description.toLowerCase();
    if (title.includes(needle) || description.includes(needle)) {
      matches.push(id);
    }
  }
  matches.sort((left, right) => compareGoalTitles(left, right, input.goals));
  return matches;
}

export function trayComponentId(goals: readonly string[]): string {
  let smallest: string | null = null;
  for (const id of goals) {
    if (smallest === null || id < smallest) smallest = id;
  }
  return smallest === null ? "" : smallest;
}

function layoutComponent(input: {
  readonly memberIds: readonly string[];
  readonly parentOf: ReadonlyMap<string, string>;
  readonly blocks: readonly DependencyEdge[];
  readonly goals: ReadonlyMap<string, GoalRecord>;
}): TrayComponentLayout {
  const memberSet = new Set(input.memberIds);
  const depthByGoal = new Map<string, number>();
  for (const id of input.memberIds) {
    depthByGoal.set(
      id,
      ancestryDepth({
        goal: id,
        memberSet,
        parentOf: input.parentOf,
        seen: new Set(),
      }),
    );
  }

  const byLevel = new Map<number, string[]>();
  let maxLevel = 0;
  for (const id of input.memberIds) {
    const level = depthByGoal.get(id) ?? 0;
    maxLevel = Math.max(maxLevel, level);
    const bucket = byLevel.get(level);
    if (bucket === undefined) byLevel.set(level, [id]);
    else bucket.push(id);
  }

  const rankByGoal = blockedDepths({
    memberIds: input.memberIds,
    memberSet,
    blocks: input.blocks,
  });

  const nodes: TrayNodeLayout[] = [];
  let maxRow = 0;
  for (let level = 0; level <= maxLevel; level += 1) {
    const bucket = byLevel.get(level);
    if (bucket === undefined) continue;
    bucket.sort((left, right) => {
      const leftParent = input.parentOf.get(left) ?? "";
      const rightParent = input.parentOf.get(right) ?? "";
      if (leftParent !== rightParent)
        return leftParent.localeCompare(rightParent);
      const leftRank = rankByGoal.get(left) ?? 0;
      const rightRank = rankByGoal.get(right) ?? 0;
      if (leftRank !== rightRank) return leftRank - rightRank;
      return compareGoalTitles(left, right, input.goals);
    });
    for (const [row, goal] of bucket.entries()) {
      maxRow = Math.max(maxRow, row);
      nodes.push({ goal, level, row });
    }
  }

  return {
    id: trayComponentId(input.memberIds),
    goals: input.memberIds,
    nodes,
    levelCount: maxLevel + 1,
    rowCount: maxRow + 1,
  };
}

function blockedDepths(input: {
  readonly memberIds: readonly string[];
  readonly memberSet: ReadonlySet<string>;
  readonly blocks: readonly DependencyEdge[];
}): Map<string, number> {
  const depths = new Map<string, number>();
  const inProgress = new Set<string>();
  const visit = (goal: string): number => {
    const cached = depths.get(goal);
    if (cached !== undefined) return cached;
    if (inProgress.has(goal)) return 0;
    inProgress.add(goal);
    let deepest = 0;
    for (const edge of input.blocks) {
      if (edge.blocked !== goal) continue;
      if (!input.memberSet.has(edge.blocker)) continue;
      deepest = Math.max(deepest, 1 + visit(edge.blocker));
    }
    inProgress.delete(goal);
    depths.set(goal, deepest);
    return deepest;
  };
  for (const id of input.memberIds) visit(id);
  return depths;
}

function ancestryDepth(input: {
  readonly goal: string;
  readonly memberSet: ReadonlySet<string>;
  readonly parentOf: ReadonlyMap<string, string>;
  readonly seen: Set<string>;
}): number {
  if (input.seen.has(input.goal)) return 0;
  input.seen.add(input.goal);
  const parent = input.parentOf.get(input.goal);
  if (parent === undefined || !input.memberSet.has(parent)) return 0;
  return (
    1 +
    ancestryDepth({
      goal: parent,
      memberSet: input.memberSet,
      parentOf: input.parentOf,
      seen: input.seen,
    })
  );
}

function buildAdjacency(input: {
  readonly traySet: ReadonlySet<string>;
  readonly parents: readonly ParentLink[];
  readonly blocks: readonly DependencyEdge[];
}): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  for (const id of input.traySet) adjacency.set(id, new Set());

  const link = (left: string, right: string): void => {
    if (!input.traySet.has(left) || !input.traySet.has(right)) return;
    adjacency.get(left)?.add(right);
    adjacency.get(right)?.add(left);
  };

  for (const edge of input.parents) link(edge.child, edge.parent);
  for (const edge of input.blocks) link(edge.blocker, edge.blocked);
  return adjacency;
}

function connectedComponents(
  ids: readonly string[],
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
): readonly (readonly string[])[] {
  const remaining = new Set(ids);
  const components: string[][] = [];
  for (const start of ids) {
    if (!remaining.has(start)) continue;
    const stack = [start];
    remaining.delete(start);
    const members: string[] = [];
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) break;
      members.push(current);
      const neighbors = adjacency.get(current);
      if (neighbors === undefined) continue;
      for (const next of neighbors) {
        if (!remaining.has(next)) continue;
        remaining.delete(next);
        stack.push(next);
      }
    }
    members.sort((left, right) => left.localeCompare(right));
    components.push(members);
  }
  return components;
}

function componentSortKey(
  component: TrayComponentLayout,
  goals: ReadonlyMap<string, GoalRecord>,
): string {
  const roots = component.nodes
    .filter((node) => node.level === 0)
    .map((node) => node.goal);
  const sample = roots.length > 0 ? roots : [...component.goals];
  sample.sort((left, right) => compareGoalTitles(left, right, goals));
  const first = sample[0];
  if (first === undefined) return "";
  const record = goals.get(first);
  const title = record === undefined ? first : record.title;
  return `${title}\0${first}`;
}

function compareGoalTitles(
  left: string,
  right: string,
  goals: ReadonlyMap<string, GoalRecord>,
): number {
  const leftRecord = goals.get(left);
  const rightRecord = goals.get(right);
  const leftTitle = leftRecord === undefined ? left : leftRecord.title;
  const rightTitle = rightRecord === undefined ? right : rightRecord.title;
  const byTitle = leftTitle.localeCompare(rightTitle);
  if (byTitle !== 0) return byTitle;
  return left.localeCompare(right);
}
