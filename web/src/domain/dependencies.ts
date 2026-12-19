import { z } from "zod";
import { type GoalStateMap, isFinished } from "./goals.ts";

export const dependencyEdgeSchema = z.strictObject({
  blocker: z.string(),
  blocked: z.string(),
});

export type DependencyEdge = z.infer<typeof dependencyEdgeSchema>;

export const dependencyEdgeListSchema = z
  .array(dependencyEdgeSchema)
  .superRefine((edges, ctx) => {
    const seen = new Set<string>();
    for (const [index, edge] of edges.entries()) {
      const key = `${edge.blocker}\0${edge.blocked}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          message: "duplicate dependency edge",
          path: [index],
        });
        return;
      }
      seen.add(key);
    }
  });

export function sameEdge(left: DependencyEdge, right: DependencyEdge): boolean {
  return left.blocker === right.blocker && left.blocked === right.blocked;
}

export function addDependencyEdge(
  dependencies: readonly DependencyEdge[],
  edge: DependencyEdge,
): readonly DependencyEdge[] {
  if (dependencies.some((existing) => sameEdge(existing, edge)))
    return dependencies;
  return [...dependencies, edge].sort(compareEdges);
}

export function removeDependencyEdge(
  dependencies: readonly DependencyEdge[],
  edge: DependencyEdge,
): readonly DependencyEdge[] {
  const next = dependencies.filter((existing) => !sameEdge(existing, edge));
  return next.length === dependencies.length ? dependencies : next;
}

export function edgesWithoutGoal(
  edges: readonly DependencyEdge[],
  goal: string,
): readonly DependencyEdge[] {
  const filtered = edges.filter(
    (edge) => edge.blocker !== goal && edge.blocked !== goal,
  );
  return filtered.length === edges.length ? edges : filtered;
}

export function blockedByGoals(
  goal: string,
  blocks: readonly DependencyEdge[],
): readonly string[] {
  return blocks
    .filter((edge) => edge.blocked === goal)
    .map((edge) => edge.blocker);
}

export function blockedGoals(
  goal: string,
  blocks: readonly DependencyEdge[],
): readonly string[] {
  return blocks
    .filter((edge) => edge.blocker === goal)
    .map((edge) => edge.blocked);
}

export function downstreamBlockedIds(
  goal: string,
  blocks: readonly DependencyEdge[],
): ReadonlySet<string> {
  const children = new Map<string, string[]>();
  for (const edge of blocks) {
    const list = children.get(edge.blocker);
    if (list === undefined) children.set(edge.blocker, [edge.blocked]);
    else list.push(edge.blocked);
  }
  const found = new Set<string>();
  const stack = [...(children.get(goal) ?? [])];
  while (stack.length > 0) {
    const next = stack.pop();
    if (next === undefined) break;
    if (found.has(next)) continue;
    found.add(next);
    const nested = children.get(next);
    if (nested === undefined) continue;
    for (const child of nested) stack.push(child);
  }
  return found;
}

export function goalIsBlocked(
  goal: string,
  edges: readonly DependencyEdge[],
  goalStateMap: GoalStateMap,
): boolean {
  return edges.some((edge) => {
    if (edge.blocked !== goal) return false;
    const blockerState = goalStateMap.get(edge.blocker);
    if (blockerState === undefined) return true;
    return !isFinished(blockerState);
  });
}

function compareEdges(left: DependencyEdge, right: DependencyEdge): number {
  return (
    left.blocker.localeCompare(right.blocker) ||
    left.blocked.localeCompare(right.blocked)
  );
}
