import { match } from "ts-pattern";
import z from "zod";

export const dependencyEdgeSchema = z.strictObject({
  blocker: z.string(),
  blocked: z.string(),
});

export type DependencyEdge = z.infer<typeof dependencyEdgeSchema>;

export const dependencyCommandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("addDependencyEdge"),
    idempotencyKey: z.string(),
    edge: dependencyEdgeSchema,
  }),
  z.object({
    kind: z.literal("removeDependencyEdge"),
    idempotencyKey: z.string(),
    edge: dependencyEdgeSchema,
  }),
]);

export type DependencyCommand = z.infer<typeof dependencyCommandSchema>;

export function mergeEdges(
  left: readonly DependencyEdge[],
  right: readonly DependencyEdge[],
): readonly DependencyEdge[] {
  return [
    ...left.filter((edge) => !right.some((e) => sameEdge(e, edge))),
    ...right.filter((edge) => !left.some((e) => sameEdge(e, edge))),
  ];
}

export function sameEdge(left: DependencyEdge, right: DependencyEdge): boolean {
  return left.blocker === right.blocker && left.blocked === right.blocked;
}

export function applyDependencyCommand(
  dependencies: readonly DependencyEdge[],
  command: DependencyCommand,
): readonly DependencyEdge[] {
  return match(command)
    .with({ kind: "addDependencyEdge" }, (add) =>
      addDependencyEdge(dependencies, add.edge),
    )
    .with({ kind: "removeDependencyEdge" }, (remove) =>
      removeDependencyEdge(dependencies, remove.edge),
    )
    .exhaustive();
}

function addDependencyEdge(
  dependencies: readonly DependencyEdge[],
  edge: DependencyEdge,
): readonly DependencyEdge[] {
  if (dependencies.some((existing) => sameEdge(existing, edge)))
    return dependencies;
  return [...dependencies, edge].sort(compareEdges);
}

function removeDependencyEdge(
  dependencies: readonly DependencyEdge[],
  edge: DependencyEdge,
): readonly DependencyEdge[] {
  const next = dependencies.filter((existing) => !sameEdge(existing, edge));
  return next.length === dependencies.length ? dependencies : next;
}

function compareEdges(left: DependencyEdge, right: DependencyEdge): number {
  return (
    left.blocker.localeCompare(right.blocker) ||
    left.blocked.localeCompare(right.blocked)
  );
}
